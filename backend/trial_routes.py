"""Trial HTTP endpoints. Disabled (404) unless TRIAL_ENABLED=true."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
from typing import Any, Dict

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from play_integrity import (
    IntegrityConfigurationError,
    IntegrityDecodeError,
    IntegrityValidationError,
)
from trial import MongoTrialStore, TrialError, TrialService

router = APIRouter(prefix="/trial")
# Module-level state: tests must call set_service(None) (and configure(None)) to reset it.
_state: Dict[str, Any] = {"db": None, "service": None}
_lock = asyncio.Lock()


class TrialEligibilityRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    integrityToken: str = Field(min_length=1, max_length=16_384)
    challenge: str = Field(min_length=1, max_length=2_048)


class TrialStartRequest(TrialEligibilityRequest):
    nonce: str = Field(min_length=22, max_length=43)


def configure(db) -> None:
    _state["db"] = db


def set_service(service) -> None:
    _state["service"] = service


def trial_enabled() -> bool:
    return os.environ.get("TRIAL_ENABLED", "false").strip().lower() == "true"


def _signing_key() -> str:
    inline = os.environ.get("TRIAL_SIGNING_KEY_PEM", "").replace("\\n", "\n").strip()
    if inline:
        return inline
    path = os.environ.get("TRIAL_SIGNING_KEY_FILE", "").strip()
    if path and Path(path).is_file():
        return Path(path).read_text(encoding="utf-8")
    raise TrialError("trial_unconfigured", 503)


async def _service() -> TrialService:
    if not trial_enabled():
        raise HTTPException(status_code=404, detail="trial_disabled")
    if _state["service"] is not None:
        return _state["service"]
    async with _lock:
        if _state["service"] is None:
            db = _state["db"]
            key_id = os.environ.get("TRIAL_KEY_ID", "").strip()
            if db is None or not key_id:
                raise HTTPException(status_code=503, detail="trial_unconfigured")
            try:
                pem = _signing_key()
            except TrialError as exc:
                raise HTTPException(status_code=exc.status, detail=exc.code) from exc
            try:
                key = serialization.load_pem_private_key(pem.encode("utf-8"), password=None)
                if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
                    raise ValueError("trial signing key must be ECDSA P-256")
                store = MongoTrialStore(db["trial_grants"])
                await store.ensure_indexes()
                _state["service"] = TrialService(
                    store=store,
                    secret=os.environ.get("PLAY_INTEGRITY_CHALLENGE_SECRET", ""),
                    package_name=os.environ.get("PLAY_INTEGRITY_PACKAGE_NAME", "com.nokialauncher"),
                    private_key_pem=pem,
                    key_id=key_id,
                )
            except Exception as exc:
                raise HTTPException(status_code=503, detail="trial_unconfigured") from exc
    return _state["service"]


async def _guard(awaitable):
    try:
        return await awaitable
    except TrialError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.code) from exc
    except IntegrityValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except IntegrityConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except IntegrityDecodeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post("/eligibility")
async def trial_eligibility(request: TrialEligibilityRequest):
    service = await _service()
    return await _guard(service.eligibility(request.integrityToken, request.challenge))


@router.post("/start")
async def trial_start(request: TrialStartRequest):
    service = await _service()
    return await _guard(service.start(request.integrityToken, request.challenge, request.nonce))
