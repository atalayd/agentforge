import type { Request, Response, NextFunction } from "express";
import { getAuth } from "@clerk/express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { seedSampleWorkflow } from "../lib/seed";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
      userEmail?: string | null;
      userName?: string | null;
      userRole?: "user" | "admin";
      isAdmin?: boolean;
    }
  }
}

function isRealKey(v: string | undefined): boolean {
  return Boolean(v && v.trim() && !v.includes("REPLACE_ME"));
}

/**
 * "clerk" when both Clerk keys are set. Otherwise "local": one built-in user,
 * no sign-in, which is what you get from a fresh clone.
 */
export const authMode: "clerk" | "local" =
  isRealKey(process.env.CLERK_PUBLISHABLE_KEY) && isRealKey(process.env.CLERK_SECRET_KEY) ? "clerk" : "local";

export const LOCAL_USER_ID = "local-user";

// Bootstrap admin allowlist. Anyone whose verified email matches gets the
// admin role on first request (and persisted to users.role). Set through the
// comma-separated ADMIN_EMAILS env var; when unset, nobody is auto-promoted.
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? "")
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);
function isBootstrapAdminEmail(email: string | null): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.includes(email.toLowerCase());
}

export async function ensureUserRecord(
  userId: string,
  email: string | null,
  name: string | null,
  forceAdmin = false,
): Promise<{ role: "user" | "admin"; bannedAt: Date | null }> {
  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId));
  if (!existing) {
    const role = forceAdmin || isBootstrapAdminEmail(email) ? "admin" : "user";
    const inserted = await db
      .insert(usersTable)
      .values({
        id: userId,
        email: email ?? undefined,
        name: name ?? undefined,
        role,
      })
      .onConflictDoNothing()
      .returning({ id: usersTable.id });
    // Only the request that actually created the user seeds, so two parallel
    // first requests cannot create two sample workflows.
    if (inserted.length > 0) await seedSampleWorkflow(userId);
    return { role, bannedAt: null };
  }
  // Auto-promote bootstrap admins on every login. Cheap idempotent UPDATE
  // that runs only when role would change — guarantees the owner can log
  // in even if their row was created before the admin allowlist existed.
  if (existing.role !== "admin" && isBootstrapAdminEmail(email)) {
    await db
      .update(usersTable)
      .set({ role: "admin" })
      .where(eq(usersTable.id, userId));
    return { role: "admin", bannedAt: existing.bannedAt };
  }
  return {
    role: (existing.role as "user" | "admin") ?? "user",
    bannedAt: existing.bannedAt,
  };
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (authMode === "local") {
    req.userId = LOCAL_USER_ID;
    req.userEmail = null;
    req.userName = "Local user";
    try {
      // The only user of a local install owns it, so it gets the admin pages too.
      await ensureUserRecord(LOCAL_USER_ID, null, "Local user", true);
    } catch (err) {
      req.log.error({ err }, "Failed to ensure local user record");
      res.status(503).json({ error: "Database unavailable, retry shortly" });
      return;
    }
    req.userRole = "admin";
    req.isAdmin = true;
    next();
    return;
  }
  const auth = getAuth(req);
  const userId = auth?.sessionClaims?.userId ?? auth?.userId;
  if (!userId || typeof userId !== "string") {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const claims = (auth?.sessionClaims ?? {}) as Record<string, unknown>;
  const email =
    (typeof claims["email"] === "string" ? (claims["email"] as string) : null) ??
    (typeof claims["primaryEmailAddress"] === "string"
      ? (claims["primaryEmailAddress"] as string)
      : null);
  const name =
    (typeof claims["name"] === "string" ? (claims["name"] as string) : null) ??
    (typeof claims["firstName"] === "string"
      ? (claims["firstName"] as string)
      : null);
  req.userId = userId;
  req.userEmail = email;
  req.userName = name;
  try {
    const { role, bannedAt } = await ensureUserRecord(userId, email, name);
    if (bannedAt) {
      res.status(403).json({ error: "Account suspended" });
      return;
    }
    req.userRole = role;
    req.isAdmin = role === "admin";
  } catch (err) {
    // Fail-closed: if we can't read the user row we cannot enforce bans
    // or resolve role, so refuse the request rather than treat them as a
    // non-admin (which would also let banned users keep working during
    // a DB blip). 503 signals "try again", which clients handle gracefully.
    req.log.error({ err }, "Failed to ensure user record");
    res.status(503).json({ error: "Auth unavailable, retry shortly" });
    return;
  }
  next();
}

export function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!req.isAdmin) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  next();
}
