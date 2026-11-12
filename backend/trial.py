"""No-card trial: nonce hashing, signed grants and Device Recall handling.

The server never stores a device identifier. Recall bit ``bitFirst`` on Google's side records
"trial used"; Mongo keeps only sha256(nonce) so a retry with the same nonce is idempotent.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import re
import time
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional

import requests
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

from play_integrity import (
    IntegrityValidationError,
    _service_account_credentials,
    build_request_hash,
    decode_integrity_token,
    parse_integrity_payload,
    verify_challenge,
)

TRIAL_DURATION_MS = 72 * 60 * 60 * 1000
GRANT_VERSION = 1
GRANT_PREFIX = "nokia-trial-v1"
RECALL_BIT = "bitFirst"
_NONCE = re.compile(r"^[A-Za-z0-9_-]{22,43}$")


class TrialError(Exception):
    """A user-visible trial failure: a stable ``code`` and an HTTP ``status``."""

    def __init__(self, code: str, status: int):
        super().__init__(code)
        self.code = code
        self.status = status


def _b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def nonce_hash(nonce: Any) -> str:
    if not isinstance(nonce, str) or not _NONCE.fullmatch(nonce):
        raise TrialError("trial_invalid_nonce", 400)
    return _b64url(hashlib.sha256(nonce.encode("ascii")).digest())


def grant_message(
    package_name: str, nonce_hash_value: str, issued_at_ms: int, duration_ms: int, key_id: str
) -> bytes:
    return (
        f"{GRANT_PREFIX}|{package_name}|{nonce_hash_value}|{issued_at_ms}|{duration_ms}|{key_id}"
    ).encode("utf-8")


def sign_grant(
    private_key_pem: bytes | str,
    *,
    package_name: str,
    nonce_hash_value: str,
    issued_at_ms: int,
    key_id: str,
    duration_ms: int = TRIAL_DURATION_MS,
) -> Dict[str, Any]:
    pem = private_key_pem.encode("utf-8") if isinstance(private_key_pem, str) else private_key_pem
    try:
        key = serialization.load_pem_private_key(pem, password=None)
    except (ValueError, TypeError) as exc:
        raise TrialError("trial_unconfigured", 503) from exc
    if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
        raise TrialError("trial_unconfigured", 503)
    signature = key.sign(
        grant_message(package_name, nonce_hash_value, issued_at_ms, duration_ms, key_id),
        ec.ECDSA(hashes.SHA256()),
    )
    return {
        "v": GRANT_VERSION,
        "packageName": package_name,
        "nonceHash": nonce_hash_value,
        "issuedAtMs": issued_at_ms,
        "durationMs": duration_ms,
        "keyId": key_id,
        "signature": _b64url(signature),
    }


def verify_trial_token(
    integrity_token: str,
    challenge: str,
    *,
    secret: str,
    package_name: str,
    expected_action: str,
    decoder=None,
    now_ms: Optional[int] = None,
) -> Dict[str, bool]:
    """Verify the signed challenge and token, then read only what the trial needs."""
    claims = verify_challenge(challenge, secret, now_ms=now_ms)
    if claims.get("action") != expected_action:
        raise IntegrityValidationError("challenge action does not match")
    payload = (decoder or decode_integrity_token)(integrity_token, package_name)
    normalized = parse_integrity_payload(
        payload,
        expected_package=package_name,
        expected_request_hash=build_request_hash(challenge),
        now_ms=now_ms,
    )
    recall = (payload.get("deviceIntegrity") or {}).get("deviceRecall") or {}
    values = recall.get("values") or {}
    licensing = (payload.get("accountDetails") or {}).get("appLicensingVerdict")
    return {
        "meetsDeviceIntegrity": bool(normalized["deviceIntegrity"]["meetsDeviceIntegrity"]),
        "licensed": licensing == "LICENSED",
        "recallBitSet": values.get(RECALL_BIT) is True,
    }


def write_recall_bit(integrity_token: str, package_name: str, *, post=None, credentials=None) -> None:
    """Set the Device Recall bit. Raises TrialError when Google refuses or is unreachable."""
    creds = credentials or _service_account_credentials()
    sender = post or requests.post
    try:
        response = sender(
            f"https://playintegrity.googleapis.com/v1/{package_name}/deviceRecall:write",
            headers={
                "Authorization": f"Bearer {creds.token}",
                "Content-Type": "application/json",
            },
            json={"integrityToken": integrity_token, "newValues": {RECALL_BIT: True}},
            timeout=20,
        )
    except requests.RequestException as exc:
        raise TrialError("trial_write_failed", 503) from exc
    if not response.ok:
        raise TrialError("trial_write_failed", 503)


class MongoTrialStore:
    """Idempotency records only: sha256(nonce) and timestamps, never a device identifier."""

    TTL_SECONDS = 7 * 24 * 3600

    def __init__(self, collection):
        self._collection = collection

    async def ensure_indexes(self) -> None:
        await self._collection.create_index("nonceHash", unique=True)
        await self._collection.create_index("createdAt", expireAfterSeconds=self.TTL_SECONDS)

    async def find(self, value: str) -> Optional[Dict[str, Any]]:
        return await self._collection.find_one({"nonceHash": value}, {"_id": 0})

    async def insert_pending(self, record: Dict[str, Any]) -> bool:
        from pymongo.errors import DuplicateKeyError

        try:
            await self._collection.insert_one(dict(record))
        except DuplicateKeyError:
            return False
        return True

    async def mark_issued(self, value: str) -> None:
        await self._collection.update_one({"nonceHash": value}, {"$set": {"status": "issued"}})


class TrialService:
    def __init__(
        self,
        *,
        store,
        secret: str,
        package_name: str,
        private_key_pem: bytes | str,
        key_id: str,
        verifier: Callable[..., Dict[str, bool]] = verify_trial_token,
        writer: Callable[[str, str], None] = write_recall_bit,
        clock: Optional[Callable[[], int]] = None,
    ):
        self._store = store
        self._secret = secret
        self._package = package_name
        self._key_pem = private_key_pem
        self._key_id = key_id
        self._verifier = verifier
        self._writer = writer
        self._clock = clock or (lambda: int(time.time() * 1000))

    async def _verify(self, token: str, challenge: str, action: str) -> Dict[str, bool]:
        return await asyncio.to_thread(
            self._verifier,
            token,
            challenge,
            secret=self._secret,
            package_name=self._package,
            expected_action=action,
        )

    @staticmethod
    def _require_device(verdict: Dict[str, bool]) -> None:
        if not verdict["meetsDeviceIntegrity"] or not verdict["licensed"]:
            raise TrialError("trial_unavailable", 403)

    async def eligibility(self, integrity_token: str, challenge: str) -> Dict[str, bool]:
        verdict = await self._verify(integrity_token, challenge, "trial-eligibility")
        eligible = (
            verdict["meetsDeviceIntegrity"] and verdict["licensed"] and not verdict["recallBitSet"]
        )
        return {"eligible": bool(eligible)}

    async def start(self, integrity_token: str, challenge: str, nonce: str) -> Dict[str, Any]:
        hashed = nonce_hash(nonce)
        verdict = await self._verify(integrity_token, challenge, "trial-start")
        self._require_device(verdict)
        record = await self._store.find(hashed)
        if record is None:
            if verdict["recallBitSet"]:
                raise TrialError("trial_used", 409)
            candidate = {
                "nonceHash": hashed,
                "issuedAtMs": self._clock(),
                "durationMs": TRIAL_DURATION_MS,
                "status": "pending",
                "createdAt": datetime.now(timezone.utc),
            }
            if await self._store.insert_pending(candidate):
                record = candidate
            else:
                record = await self._store.find(hashed)
                if record is None:
                    raise TrialError("trial_unavailable", 503)
        if record["status"] != "issued":
            if not verdict["recallBitSet"]:
                await asyncio.to_thread(self._writer, integrity_token, self._package)
            await self._store.mark_issued(hashed)
        return sign_grant(
            self._key_pem,
            package_name=self._package,
            nonce_hash_value=hashed,
            issued_at_ms=record["issuedAtMs"],
            duration_ms=record["durationMs"],
            key_id=self._key_id,
        )
