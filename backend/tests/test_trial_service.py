"""Behavior of the trial service against fake verifier, writer and store."""

import asyncio
import base64

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

import trial
from play_integrity import IntegrityValidationError

NOW = 1_787_310_000_000
NONCE = "AAAAAAAAAAAAAAAAAAAAAA"
OTHER = "BBBBBBBBBBBBBBBBBBBBBB"


class MemoryStore:
    def __init__(self):
        self.records = {}

    async def find(self, value):
        record = self.records.get(value)
        return dict(record) if record else None

    async def insert_pending(self, record):
        if record["nonceHash"] in self.records:
            return False
        self.records[record["nonceHash"]] = dict(record)
        return True

    async def mark_issued(self, value):
        self.records[value]["status"] = "issued"


class Harness:
    def __init__(self, *, licensed=True, integral=True, bit=False, write_error=False, propagate=True):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.verdict = {"meetsDeviceIntegrity": integral, "licensed": licensed, "recallBitSet": bit}
        self.write_error = write_error
        self.propagate = propagate
        self.writes = 0
        self.store = MemoryStore()
        self.actions = []
        pem = self.key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
        self.service = trial.TrialService(
            store=self.store,
            secret="s" * 32,
            package_name="com.nokialauncher",
            private_key_pem=pem,
            key_id="test-key-1",
            verifier=self._verify,
            writer=self._write,
            clock=lambda: NOW,
        )

    def _verify(self, token, challenge, **kwargs):
        self.actions.append(kwargs["expected_action"])
        return dict(self.verdict)

    def _write(self, token, package_name):
        self.writes += 1
        if self.write_error:
            raise trial.TrialError("trial_write_failed", 503)
        if self.propagate:
            self.verdict["recallBitSet"] = True

    def verify_grant(self, grant, nonce):
        message = trial.grant_message(
            grant["packageName"], grant["nonceHash"], grant["issuedAtMs"], grant["durationMs"], grant["keyId"]
        )
        signature = base64.urlsafe_b64decode(grant["signature"] + "=" * (-len(grant["signature"]) % 4))
        self.key.public_key().verify(signature, message, ec.ECDSA(hashes.SHA256()))
        assert grant["nonceHash"] == trial.nonce_hash(nonce)


def run(coroutine):
    return asyncio.run(coroutine)


def test_eligible_device_gets_a_verifiable_72_hour_grant_and_the_bit_is_written_once():
    h = Harness()
    grant = run(h.service.start("token", "challenge", NONCE))
    h.verify_grant(grant, NONCE)
    assert grant["durationMs"] == 72 * 3600 * 1000
    assert grant["issuedAtMs"] == NOW
    assert h.writes == 1
    assert h.actions == ["trial-start"]
    assert h.store.records[trial.nonce_hash(NONCE)]["status"] == "issued"


def test_used_device_without_a_record_is_rejected_and_never_written():
    h = Harness(bit=True)
    with pytest.raises(trial.TrialError) as error:
        run(h.service.start("token", "challenge", NONCE))
    assert (error.value.code, error.value.status) == ("trial_used", 409)
    assert h.writes == 0 and h.store.records == {}


@pytest.mark.parametrize("kwargs", [{"licensed": False}, {"integral": False}])
def test_unlicensed_or_non_integral_devices_get_no_trial_and_no_record(kwargs):
    h = Harness(**kwargs)
    with pytest.raises(trial.TrialError) as error:
        run(h.service.start("token", "challenge", NONCE))
    assert (error.value.code, error.value.status) == ("trial_unavailable", 403)
    assert h.writes == 0 and h.store.records == {}


def test_same_nonce_retry_returns_the_same_grant_even_after_the_bit_is_set():
    h = Harness()
    first = run(h.service.start("token", "challenge", NONCE))
    second = run(h.service.start("token2", "challenge2", NONCE))
    assert second["issuedAtMs"] == first["issuedAtMs"]
    h.verify_grant(second, NONCE)
    assert len(h.store.records) == 1


def test_write_failure_keeps_the_record_pending_and_a_retry_completes_it():
    h = Harness(write_error=True)
    with pytest.raises(trial.TrialError) as error:
        run(h.service.start("token", "challenge", NONCE))
    assert (error.value.code, error.value.status) == ("trial_write_failed", 503)
    assert h.store.records[trial.nonce_hash(NONCE)]["status"] == "pending"
    h.write_error = False
    grant = run(h.service.start("token", "challenge", NONCE))
    h.verify_grant(grant, NONCE)
    assert h.store.records[trial.nonce_hash(NONCE)]["status"] == "issued"


def test_a_different_nonce_after_a_successful_start_is_rejected_as_used():
    h = Harness()
    run(h.service.start("token", "challenge", NONCE))
    with pytest.raises(trial.TrialError) as error:
        run(h.service.start("token", "challenge", OTHER))
    assert error.value.code == "trial_used"


class RaceStore(MemoryStore):
    """find() answers from a script; insert_pending() always loses the race."""

    def __init__(self, finds):
        super().__init__()
        self.finds = list(finds)

    async def find(self, value):
        found = self.finds.pop(0) if self.finds else None
        return dict(found) if found else None

    async def insert_pending(self, record):
        return False

    async def mark_issued(self, value):
        for record in self.finds_seen:
            record["status"] = "issued"


def _race_harness(winner):
    h = Harness()
    store = RaceStore([None, winner] if winner else [])
    store.finds_seen = [winner] if winner else []
    h.store = store
    h.service._store = store
    return h


def test_a_lost_insert_race_uses_the_winners_record():
    winner = {
        "nonceHash": trial.nonce_hash(NONCE),
        "issuedAtMs": NOW - 12_345,
        "durationMs": 1_000,
        "status": "pending",
    }
    h = _race_harness(winner)
    grant = run(h.service.start("token", "challenge", NONCE))
    assert grant["issuedAtMs"] == NOW - 12_345 and grant["issuedAtMs"] != NOW
    assert grant["durationMs"] == 1_000
    h.verify_grant(grant, NONCE)
    assert winner["status"] == "issued"


def test_a_lost_insert_race_with_a_vanished_record_is_a_503():
    h = _race_harness(None)
    with pytest.raises(trial.TrialError) as error:
        run(h.service.start("token", "challenge", NONCE))
    assert (error.value.code, error.value.status) == ("trial_unavailable", 503)
    assert h.writes == 0


def test_a_pending_record_whose_bit_is_already_set_is_completed_without_a_second_write():
    h = Harness(bit=True)
    key = trial.nonce_hash(NONCE)
    h.store.records[key] = {
        "nonceHash": key, "issuedAtMs": NOW - 5, "durationMs": 1_000, "status": "pending",
    }
    grant = run(h.service.start("token", "challenge", NONCE))
    assert h.writes == 0
    assert grant["issuedAtMs"] == NOW - 5
    h.verify_grant(grant, NONCE)
    assert h.store.records[key]["status"] == "issued"


# The writer may run twice here (both calls see the bit unset); the write is idempotent.
def test_concurrent_starts_with_one_nonce_issue_one_record_and_matching_grants():
    h = Harness(propagate=False)

    async def both():
        return await asyncio.gather(
            h.service.start("t1", "c1", NONCE), h.service.start("t2", "c2", NONCE)
        )

    first, second = run(both())
    assert len(h.store.records) == 1
    assert first["issuedAtMs"] == second["issuedAtMs"]
    h.verify_grant(first, NONCE)
    h.verify_grant(second, NONCE)


def test_invalid_nonce_is_a_400_before_any_remote_work():
    h = Harness()
    with pytest.raises(trial.TrialError) as error:
        run(h.service.start("token", "challenge", "bad"))
    assert error.value.status == 400
    assert h.actions == []


def test_eligibility_is_read_only_and_uses_its_own_challenge_action():
    h = Harness()
    assert run(h.service.eligibility("token", "challenge")) == {"eligible": True}
    assert h.writes == 0 and h.store.records == {} and h.actions == ["trial-eligibility"]
    h.verdict["recallBitSet"] = True
    assert run(h.service.eligibility("token", "challenge")) == {"eligible": False}
    h.verdict.update(recallBitSet=False, licensed=False)
    assert run(h.service.eligibility("token", "challenge")) == {"eligible": False}


def test_token_verifier_requires_the_matching_challenge_action():
    secret = "s" * 32
    from play_integrity import build_request_hash, create_challenge

    challenge = create_challenge("trial-eligibility", secret, now_ms=NOW)
    payload = {
        "requestDetails": {
            "requestPackageName": "com.nokialauncher",
            "requestHash": build_request_hash(challenge),
            "timestampMillis": str(NOW),
        },
        "deviceIntegrity": {
            "deviceRecognitionVerdict": ["MEETS_DEVICE_INTEGRITY"],
            "deviceRecall": {"values": {"bitFirst": True}, "writeDates": {"yyyymmFirst": 202611}},
        },
        "accountDetails": {"appLicensingVerdict": "LICENSED"},
    }
    verdict = trial.verify_trial_token(
        "token", challenge, secret=secret, package_name="com.nokialauncher",
        expected_action="trial-eligibility", decoder=lambda token, package: payload, now_ms=NOW,
    )
    assert verdict == {"meetsDeviceIntegrity": True, "licensed": True, "recallBitSet": True}
    with pytest.raises(IntegrityValidationError, match="action"):
        trial.verify_trial_token(
            "token", challenge, secret=secret, package_name="com.nokialauncher",
            expected_action="trial-start", decoder=lambda token, package: payload, now_ms=NOW,
        )
    payload["deviceIntegrity"]["deviceRecall"] = {"values": {}, "writeDates": {}}
    payload["accountDetails"] = {"appLicensingVerdict": "UNEVALUATED"}
    verdict = trial.verify_trial_token(
        "token", challenge, secret=secret, package_name="com.nokialauncher",
        expected_action="trial-eligibility", decoder=lambda token, package: payload, now_ms=NOW,
    )
    assert verdict == {"meetsDeviceIntegrity": True, "licensed": False, "recallBitSet": False}


def test_recall_write_posts_the_documented_body_and_maps_failure():
    calls = []

    class Response:
        def __init__(self, ok):
            self.ok = ok

    class Credentials:
        token = "access-token"

    def post(url, headers, json, timeout):
        calls.append((url, headers, json))
        return Response(len(calls) == 1)

    trial.write_recall_bit("tok", "com.nokialauncher", post=post, credentials=Credentials())
    url, headers, body = calls[0]
    assert url == "https://playintegrity.googleapis.com/v1/com.nokialauncher/deviceRecall:write"
    assert headers["Authorization"] == "Bearer access-token"
    assert body == {"integrityToken": "tok", "newValues": {"bitFirst": True}}
    with pytest.raises(trial.TrialError) as error:
        trial.write_recall_bit("tok", "com.nokialauncher", post=post, credentials=Credentials())
    assert error.value.code == "trial_write_failed"
