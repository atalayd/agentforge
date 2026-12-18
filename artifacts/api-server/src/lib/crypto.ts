import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { logger } from "./logger";

const ALGO = "aes-256-gcm";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

/**
 * Resolve the master encryption key. Order:
 *   1. AGENTFORGE_ENCRYPTION_KEY env var (32-byte hex string, 64 chars)
 *   2. Dev-only fallback: read/generate `.local/agentforge.encryption.key`
 *      (gitignored by .local convention).
 *   3. Production with no env var → throw at startup. We refuse to boot
 *      with an ephemeral key because all encrypted data would become
 *      undecryptable on the next restart.
 */
function loadMasterKey(): Buffer {
  const envKey = process.env.AGENTFORGE_ENCRYPTION_KEY;
  if (envKey) {
    const buf = Buffer.from(envKey, "hex");
    if (buf.length !== KEY_BYTES) {
      throw new Error(
        `AGENTFORGE_ENCRYPTION_KEY must be ${KEY_BYTES} bytes hex (got ${buf.length} bytes).`,
      );
    }
    return buf;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "AGENTFORGE_ENCRYPTION_KEY env var is required in production. Generate one with: openssl rand -hex 32",
    );
  }
  // Dev fallback: persist a key on disk so credentials survive restarts.
  // Resolve relative to this file (compiled to dist/), then walk up to the
  // monorepo root. cwd-relative paths are unreliable across launchers.
  const here = path.dirname(fileURLToPath(import.meta.url));
  // dist/ → artifacts/api-server/ → artifacts/ → <repo root>
  const repoRoot = path.resolve(here, "../../..");
  const cacheDir = path.join(repoRoot, ".local");
  const keyPath = path.join(cacheDir, "agentforge.encryption.key");
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    if (fs.existsSync(keyPath)) {
      const buf = Buffer.from(fs.readFileSync(keyPath, "utf8").trim(), "hex");
      if (buf.length === KEY_BYTES) return buf;
      logger.warn({ keyPath }, "Existing dev key file was malformed; regenerating");
    }
    const fresh = crypto.randomBytes(KEY_BYTES);
    fs.writeFileSync(keyPath, fresh.toString("hex"), { mode: 0o600 });
    logger.warn(
      { keyPath },
      "Generated a dev-only encryption key. Set AGENTFORGE_ENCRYPTION_KEY in production.",
    );
    return fresh;
  } catch (err) {
    logger.error({ err }, "Could not persist dev encryption key; using process-local random");
    return crypto.randomBytes(KEY_BYTES);
  }
}

let cachedKey: Buffer | null = null;
function key(): Buffer {
  if (!cachedKey) cachedKey = loadMasterKey();
  return cachedKey;
}

/**
 * Encrypt a plaintext string with AES-256-GCM.
 * Returns base64 of `nonce(12) | tag(16) | ciphertext(*)`.
 */
export function encryptSecret(plaintext: string): string {
  const nonce = crypto.randomBytes(NONCE_BYTES);
  const cipher = crypto.createCipheriv(ALGO, key(), nonce);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([nonce, tag, ct]).toString("base64");
}

/**
 * Decrypt a string produced by `encryptSecret`. Throws on tampering or
 * bad key.
 */
export function decryptSecret(encoded: string): string {
  const buf = Buffer.from(encoded, "base64");
  if (buf.length < NONCE_BYTES + TAG_BYTES + 1) {
    throw new Error("Encrypted payload too short");
  }
  const nonce = buf.subarray(0, NONCE_BYTES);
  const tag = buf.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES);
  const ct = buf.subarray(NONCE_BYTES + TAG_BYTES);
  const decipher = crypto.createDecipheriv(ALGO, key(), nonce);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return pt.toString("utf8");
}

/**
 * Initialize the master key eagerly at boot so we crash with a clear error
 * before serving any traffic if production config is missing.
 */
export function initEncryption(): void {
  key();
}
