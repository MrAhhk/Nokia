"""Grant signing and nonce hashing for the no-card trial."""

import base64
import hashlib
import json
from pathlib import Path

import pytest
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

import trial

NONCE = "AAAAAAAAAAAAAAAAAAAAAA"


def _key_pem(key):
    return key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )


def _b64url_decode(value):
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def test_nonce_hash_is_unpadded_base64url_sha256_of_ascii_nonce():
    expected = base64.urlsafe_b64encode(
        hashlib.sha256(NONCE.encode("ascii")).digest()
    ).decode("ascii").rstrip("=")
    assert trial.nonce_hash(NONCE) == expected


@pytest.mark.parametrize("bad", ["", "short", "A" * 44, "has space 12345678901234", None, 7])
def test_nonce_hash_rejects_invalid_nonces(bad):
    with pytest.raises(trial.TrialError) as error:
        trial.nonce_hash(bad)
    assert error.value.code == "trial_invalid_nonce"
    assert error.value.status == 400


def test_signed_grant_verifies_and_binds_every_field():
    key = ec.generate_private_key(ec.SECP256R1())
    grant = trial.sign_grant(
        _key_pem(key),
        package_name="com.nokialauncher",
        nonce_hash_value=trial.nonce_hash(NONCE),
        issued_at_ms=1_787_310_000_000,
        key_id="test-key-1",
    )
    assert grant["durationMs"] == 72 * 60 * 60 * 1000
    assert grant["v"] == 1
    message = trial.grant_message(
        grant["packageName"], grant["nonceHash"], grant["issuedAtMs"], grant["durationMs"], grant["keyId"]
    )
    public = key.public_key()
    public.verify(_b64url_decode(grant["signature"]), message, ec.ECDSA(hashes.SHA256()))
    tampered = trial.grant_message(
        grant["packageName"], grant["nonceHash"], grant["issuedAtMs"] + 1, grant["durationMs"], grant["keyId"]
    )
    with pytest.raises(InvalidSignature):
        public.verify(_b64url_decode(grant["signature"]), tampered, ec.ECDSA(hashes.SHA256()))


def test_sign_grant_rejects_a_non_p256_key():
    key = ec.generate_private_key(ec.SECP384R1())
    with pytest.raises(trial.TrialError) as error:
        trial.sign_grant(
            _key_pem(key),
            package_name="com.nokialauncher",
            nonce_hash_value=trial.nonce_hash(NONCE),
            issued_at_ms=1,
            key_id="k",
        )
    assert error.value.code == "trial_unconfigured"


def test_stored_cross_language_vector_verifies():
    path = Path(__file__).parent / "fixtures" / "trial_vector.json"
    vector = json.loads(path.read_text(encoding="utf-8"))
    public = serialization.load_der_public_key(_b64url_decode(vector["publicKeyDerBase64Url"]))
    assert trial.nonce_hash(vector["nonce"]) == vector["nonceHash"]
    message = trial.grant_message(
        vector["packageName"], vector["nonceHash"], vector["issuedAtMs"], vector["durationMs"], vector["keyId"]
    )
    public.verify(_b64url_decode(vector["signature"]), message, ec.ECDSA(hashes.SHA256()))


def test_nonce_hash_rejects_a_trailing_newline():
    with pytest.raises(trial.TrialError) as error:
        trial.nonce_hash("A" * 22 + "\n")
    assert error.value.code == "trial_invalid_nonce"
