import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
} from "./middlewares/clerkProxyMiddleware";
import router from "./routes";
import { logger } from "./lib/logger";
import { auditMiddleware } from "./middlewares/audit";
import { authMode } from "./middlewares/auth";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        // Redact webhook secrets in URL paths. The hook path uses the secret
        // as the entire auth credential; logging it verbatim would let any
        // log reader replay-fire workflows. Strip secret before logging.
        const rawPath = req.url?.split("?")[0] ?? "";
        const url = rawPath
          .replace(/^(\/api\/hooks\/)[^/]+/, "$1[REDACTED]")
          .replace(/^(\/api\/public\/runs\/)[^/]+/, "$1[REDACTED]");
        return {
          id: req.id,
          method: req.method,
          url,
        };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);

app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());

// The web app reaches the API through the Vite proxy in development and the
// same origin in production, so cross-origin callers need an explicit
// allowlist. Outside development we fail closed when ALLOWED_ORIGINS is unset (since `credentials: true`
// makes a permissive default unsafe).
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const isDev = process.env.NODE_ENV !== "production";
if (!isDev && allowedOrigins.length === 0) {
  logger.warn(
    "ALLOWED_ORIGINS is unset in production; CORS will reject all cross-origin requests.",
  );
}
app.use(
  cors({
    credentials: true,
    origin: (origin, cb) => {
      // Same-origin/server-to-server requests have no Origin header.
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
      // In development, allow any origin so a web app on another local port
      // works without configuration.
      if (isDev && allowedOrigins.length === 0) return cb(null, true);
      return cb(null, false);
    },
  }),
);
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true }));

if (authMode === "clerk") {
  app.use(
    clerkMiddleware({
      publishableKey: process.env.CLERK_PUBLISHABLE_KEY,
      secretKey: process.env.CLERK_SECRET_KEY,
    }),
  );
}

app.use(auditMiddleware);

app.use("/api", router);

app.use("/api", (_req: Request, res: Response) => {
  res.status(404).json({ error: "Not found" });
});

// Postgres raises 22P02 when an id in the URL is not a valid uuid. To the
// caller that is the same as an id that does not exist.
function pgErrorCode(err: unknown): string | undefined {
  for (let e: unknown = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return undefined;
}

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);
  if (pgErrorCode(err) === "22P02") {
    res.status(404).json({ error: "Not found" });
    return;
  }
  req.log.error({ err }, "Unhandled error");
  res.status(500).json({ error: "Something went wrong on the server" });
});

export default app;
