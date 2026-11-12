// Generates test/fixtures/worker_vector.json: a grant signed by the Worker's OWN signGrant with a throwaway
// P-256 key. Only the public key (X.509 DER, base64url) is written; the private key is discarded.
// Usage (from app/worker): node scripts/make-worker-vector.mjs [extra output path ...]
import { build } from "esbuild";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const bundled = await build({
  entryPoints: [resolve(root, "src/grant.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const code = bundled.outputFiles[0].text;
const grantModule = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
const { signGrant, importSigningKey, nonceHash, TRIAL_DURATION_MS } = grantModule;

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const key = await importSigningKey(privateKey.export({ type: "pkcs8", format: "pem" }));
const nonce = "WorkerVectorNonce_0123456789".slice(0, 27);
const issuedAtMs = 1_787_310_000_000;
const grant = await signGrant(key, {
  packageName: "com.nokialauncher",
  nonceHash: await nonceHash(nonce),
  issuedAtMs,
  durationMs: TRIAL_DURATION_MS,
  keyId: "worker-key-1",
});
const vector = {
  publicKeyDerBase64Url: publicKey.export({ type: "spki", format: "der" }).toString("base64url"),
  nonce,
  ...grant,
};
const text = JSON.stringify(vector, null, 2) + "\n";
const outputs = [resolve(root, "test/fixtures/worker_vector.json"), ...process.argv.slice(2).map((p) => resolve(p))];
for (const out of outputs) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  console.log("wrote", out);
}
