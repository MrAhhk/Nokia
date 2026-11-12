"""Generate the production trial signing key.

Writes the private PEM to --out (choose a path OUTSIDE the repository) and prints only the
public values to paste into android/billing.properties and the backend environment.
"""

import argparse
import base64
import os
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True, help="private key PEM path (must not exist)")
    parser.add_argument("--key-id", default="trial-2026-11")
    args = parser.parse_args()
    out = Path(args.out)
    if out.exists():
        print("refusing to overwrite an existing key", file=sys.stderr)
        return 1
    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    try:
        # O_EXCL: atomic create-or-fail, mode 0600 from the first byte (no permission window).
        fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        print("refusing to overwrite an existing key", file=sys.stderr)
        return 1
    with os.fdopen(fd, "wb") as handle:
        handle.write(pem)
    public = key.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    print("trialKeyId=" + args.key_id)
    print("trialPublicKey=" + base64.urlsafe_b64encode(public).decode("ascii").rstrip("="))
    print("TRIAL_KEY_ID=" + args.key_id)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
