import app from "./app";
import { logger } from "./lib/logger";
import { bootScheduler } from "./lib/scheduler";
import { initEncryption } from "./lib/crypto";

// Fail-fast: in production, refuse to boot if AGENTFORGE_ENCRYPTION_KEY is
// missing or malformed. In dev this also primes the on-disk key file so the
// first credential write doesn't pay the latency.
try {
  initEncryption();
} catch (err) {
  logger.error({ err }, "Encryption init failed — refusing to start");
  process.exit(1);
}

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Register all enabled cron triggers. Failures are logged but don't kill
  // the server — manual + webhook triggers remain functional regardless.
  bootScheduler().catch((schedErr) => {
    logger.error({ err: schedErr }, "Failed to boot cron scheduler");
  });
});
