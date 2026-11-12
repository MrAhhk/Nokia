"""HTTP contract of the trial endpoints with an injected service."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import trial
import trial_routes
from play_integrity import IntegrityConfigurationError, IntegrityDecodeError, IntegrityValidationError


class FakeService:
    def __init__(self):
        self.error = None
        self.calls = []

    async def eligibility(self, token, challenge):
        self.calls.append(("eligibility", token, challenge))
        if self.error:
            raise self.error
        return {"eligible": True}

    async def start(self, token, challenge, nonce):
        self.calls.append(("start", token, challenge, nonce))
        if self.error:
            raise self.error
        return {"v": 1, "signature": "sig"}


@pytest.fixture()
def client(monkeypatch):
    service = FakeService()
    trial_routes.set_service(service)
    app = FastAPI()
    app.include_router(trial_routes.router, prefix="/api")
    yield TestClient(app), service, monkeypatch
    trial_routes.set_service(None)


BODY = {"integrityToken": "t" * 10, "challenge": "c" * 10}
START = {**BODY, "nonce": "AAAAAAAAAAAAAAAAAAAAAA"}


def test_endpoints_are_404_when_the_flag_is_off(client):
    http, service, patch = client
    patch.delenv("TRIAL_ENABLED", raising=False)
    assert http.post("/api/trial/eligibility", json=BODY).status_code == 404
    assert http.post("/api/trial/start", json=START).status_code == 404
    assert service.calls == []


def test_eligibility_and_start_succeed_when_enabled(client):
    http, service, patch = client
    patch.setenv("TRIAL_ENABLED", "true")
    assert http.post("/api/trial/eligibility", json=BODY).json() == {"eligible": True}
    assert http.post("/api/trial/start", json=START).json() == {"v": 1, "signature": "sig"}
    assert [call[0] for call in service.calls] == ["eligibility", "start"]


@pytest.mark.parametrize(
    "error,status,detail",
    [
        (trial.TrialError("trial_used", 409), 409, "trial_used"),
        (trial.TrialError("trial_unavailable", 403), 403, "trial_unavailable"),
        (trial.TrialError("trial_write_failed", 503), 503, "trial_write_failed"),
        (IntegrityValidationError("challenge has expired"), 400, "challenge has expired"),
        (IntegrityDecodeError("decode failed"), 502, "decode failed"),
        (IntegrityConfigurationError("x"), 503, "x"),
    ],
)
def test_errors_map_to_stable_status_and_detail(client, error, status, detail):
    http, service, patch = client
    patch.setenv("TRIAL_ENABLED", "true")
    service.error = error
    response = http.post("/api/trial/start", json=START)
    assert response.status_code == status
    assert response.json()["detail"] == detail


def test_request_models_are_strict(client):
    http, _service, patch = client
    patch.setenv("TRIAL_ENABLED", "true")
    assert http.post("/api/trial/start", json={**START, "extra": 1}).status_code == 422
    assert http.post("/api/trial/start", json={"integrityToken": "x", "challenge": "y"}).status_code == 422
    assert http.post("/api/trial/eligibility", json={**BODY, "nonce": "x"}).status_code == 422


# ---- lazy service build (flag on, no injected service) ----

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


def _pem() -> str:
    key = ec.generate_private_key(ec.SECP256R1())
    return key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ).decode("ascii")


def _escaped_pem() -> str:
    """Single-line env form: real newlines replaced by backslash + n (two characters)."""
    return _pem().strip().replace(chr(10), chr(92) + "n")


class _FakeCollection:
    def __init__(self):
        self.indexes = []

    async def create_index(self, *args, **kwargs):
        self.indexes.append(args)


class _FakeDb:
    def __init__(self):
        self.collection = _FakeCollection()

    def __getitem__(self, name):
        assert name == "trial_grants"
        return self.collection


@pytest.fixture()
def lazy(monkeypatch):
    trial_routes.set_service(None)
    trial_routes.configure(None)
    for name in (
        "TRIAL_SIGNING_KEY_PEM",
        "TRIAL_SIGNING_KEY_FILE",
        "TRIAL_KEY_ID",
        "PLAY_INTEGRITY_CHALLENGE_SECRET",
    ):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("TRIAL_ENABLED", "true")
    app = FastAPI()
    app.include_router(trial_routes.router, prefix="/api")
    yield TestClient(app), monkeypatch
    trial_routes.set_service(None)
    trial_routes.configure(None)


def test_signing_key_unescapes_literal_backslash_n(monkeypatch):
    escaped = _escaped_pem()
    assert "\n" not in escaped
    monkeypatch.setenv("TRIAL_SIGNING_KEY_PEM", escaped)
    monkeypatch.delenv("TRIAL_SIGNING_KEY_FILE", raising=False)
    loaded = serialization.load_pem_private_key(trial_routes._signing_key().encode("ascii"), password=None)
    assert isinstance(loaded, ec.EllipticCurvePrivateKey)


def test_lazy_build_503_when_db_not_configured(lazy):
    http, patch = lazy
    patch.setenv("TRIAL_KEY_ID", "k1")
    patch.setenv("TRIAL_SIGNING_KEY_PEM", _escaped_pem())
    response = http.post("/api/trial/eligibility", json=BODY)
    assert response.status_code == 503
    assert response.json()["detail"] == "trial_unconfigured"


def test_lazy_build_503_when_key_id_missing(lazy):
    http, patch = lazy
    trial_routes.configure(_FakeDb())
    patch.setenv("TRIAL_SIGNING_KEY_PEM", _escaped_pem())
    response = http.post("/api/trial/eligibility", json=BODY)
    assert response.status_code == 503
    assert response.json()["detail"] == "trial_unconfigured"


def test_lazy_build_503_when_no_signing_key(lazy):
    http, patch = lazy
    trial_routes.configure(_FakeDb())
    patch.setenv("TRIAL_KEY_ID", "k1")
    response = http.post("/api/trial/eligibility", json=BODY)
    assert response.status_code == 503
    assert response.json()["detail"] == "trial_unconfigured"


def test_lazy_build_503_when_signing_key_is_garbage(lazy):
    http, patch = lazy
    trial_routes.configure(_FakeDb())
    patch.setenv("TRIAL_KEY_ID", "k1")
    patch.setenv("TRIAL_SIGNING_KEY_PEM", "not a pem")
    response = http.post("/api/trial/eligibility", json=BODY)
    assert response.status_code == 503
    assert response.json()["detail"] == "trial_unconfigured"


def test_lazy_build_creates_service_once_and_reuses_it(lazy):
    http, patch = lazy
    db = _FakeDb()
    trial_routes.configure(db)
    patch.setenv("TRIAL_KEY_ID", "k1")
    patch.setenv("PLAY_INTEGRITY_CHALLENGE_SECRET", "s" * 32)
    patch.setenv("TRIAL_SIGNING_KEY_PEM", _escaped_pem())
    built = []
    real = trial_routes.TrialService
    patch.setattr(trial_routes, "TrialService", lambda **kw: built.append(kw) or real(**kw))
    import asyncio

    first = asyncio.run(trial_routes._service())
    second = asyncio.run(trial_routes._service())
    assert first is second
    assert isinstance(first, real)
    assert len(built) == 1
    assert len(db.collection.indexes) == 2  # ensure_indexes ran once (two indexes)
