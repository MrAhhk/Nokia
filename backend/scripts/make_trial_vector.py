"""One-off: write a signed cross-language test vector. The private key is discarded."""

import base64
import json
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from trial import nonce_hash, sign_grant  # noqa: E402


def b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


key = ec.generate_private_key(ec.SECP256R1())
pem = key.private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
)
public = key.public_key().public_bytes(
    serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
)
nonce = "AAAAAAAAAAAAAAAAAAAAAA"
grant = sign_grant(
    pem,
    package_name="com.nokialauncher",
    nonce_hash_value=nonce_hash(nonce),
    issued_at_ms=1_787_310_000_000,
    key_id="test-key-1",
)
vector = {"publicKeyDerBase64Url": b64url(public), "nonce": nonce, **grant}
out = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "trial_vector.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(vector, indent=2) + "\n", encoding="utf-8")
print("wrote", out)
