import { migrateDatabase, closeDatabase, describeDatabase } from "@workspace/db";
import app from "./app";
import { logger } from "./lib/logger";
import { bootScheduler } from "./lib/scheduler";
import { initEncryption } from "./lib/crypto";
import { demoMode } from "./lib/ai";
import { authMode } from "./middlewares/auth";

// In production, refuse to boot without AGENTFORGE_ENCRYPTION_KEY. In
// development this creates the local key file before the first credential.
try {
  initEncryption();
} catch (err) {
  logger.error({ err }, "Encryption init failed, refusing to start");
  process.exit(1);
}

const rawPort = process.env["PORT"] ?? "8080";
const port = Number(rawPort);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

try {
  await migrateDatabase();
} catch (err) {
  logger.error({ err, database: describeDatabase() }, "Could not prepare the database");
  process.exit(1);
}

const server = app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info(
    {
      port,
      database: describeDatabase(),
      models: demoMode ? "demo (sample replies)" : "OpenAI",
      signIn: authMode === "clerk" ? "Clerk" : "local single user",
    },
    "API ready",
  );

  // Manual and webhook runs work even if the scheduler fails to start.
  bootScheduler().catch((schedErr) => {
    logger.error({ err: schedErr }, "Failed to boot cron scheduler");
  });
});

// Close the embedded database cleanly so its files are left consistent.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close();
    closeDatabase()
      .catch((err: unknown) => logger.error({ err }, "Error while closing the database"))
      .finally(() => process.exit(0));
  });
}
