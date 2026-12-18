import type { Request, Response, NextFunction } from "express";
import { db, auditLogTable } from "@workspace/db";
import { logger } from "../lib/logger";

/**
 * A pending audit entry. Route handlers describe what they're about to do
 * (or just did) and the middleware persists the entry once the response
 * actually succeeds. We never persist on error responses — half-applied
 * mutations don't get audit rows.
 */
export interface AuditDraft {
  action: string;
  resourceType: string;
  resourceId?: string | null;
  before?: unknown;
  after?: unknown;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Push an audit entry for this request. Persisted iff response is 2xx/3xx. */
      audit?: (entry: AuditDraft) => void;
    }
  }
}

/**
 * Strip obvious secret-bearing keys from a snapshot before persisting. We
 * never want a credential body or an API key to end up in the audit table —
 * even if a route forgets, this catches it.
 */
const SECRET_KEYS = new Set([
  "secret",
  "encryptedSecret",
  "encrypted_secret",
  "password",
  "apiKey",
  "api_key",
  "token",
  "accessToken",
  "access_token",
  "refreshToken",
  "refresh_token",
  "authorization",
]);

function redact(value: unknown, depth = 0): unknown {
  if (value == null) return value;
  if (depth > 6) return "[…]";
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEYS.has(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redact(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function auditMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const drafts: AuditDraft[] = [];
  req.audit = (entry) => {
    drafts.push(entry);
  };

  res.on("finish", () => {
    if (drafts.length === 0) return;
    // Only audit successful mutations. 4xx/5xx may have rolled back partway.
    if (res.statusCode >= 400) return;
    const userId = req.userId;
    if (!userId) return;

    const ip =
      (typeof req.headers["x-forwarded-for"] === "string"
        ? req.headers["x-forwarded-for"].split(",")[0]?.trim()
        : null) || req.ip || null;
    const userAgent = req.get("user-agent") ?? null;

    const rows = drafts.map((d) => ({
      userId,
      action: d.action,
      resourceType: d.resourceType,
      resourceId: d.resourceId ?? null,
      before: redact(d.before) ?? null,
      after: redact(d.after) ?? null,
      ip,
      userAgent,
    }));

    // Best-effort. The user's mutation already succeeded — losing an audit
    // row is logged but never bubbles back to the client.
    db.insert(auditLogTable)
      .values(rows)
      .catch((err: unknown) => {
        logger.error({ err, userId, count: rows.length }, "Audit persist failed");
      });
  });

  next();
}
