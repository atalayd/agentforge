import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import { db, credentialsTable, CREDENTIAL_KINDS } from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { encryptSecret, decryptSecret } from "../lib/crypto";

const router: IRouter = Router();

interface CreateBody {
  name: string;
  kind: (typeof CREDENTIAL_KINDS)[number];
  secret: string;
  meta?: Record<string, unknown>;
}

function validateCreate(body: unknown): { ok: true; value: CreateBody } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Body must be a JSON object" };
  const b = body as Record<string, unknown>;
  if (typeof b.name !== "string" || b.name.trim().length === 0 || b.name.length > 120) {
    return { ok: false, error: "name is required (1-120 chars)" };
  }
  if (typeof b.kind !== "string" || !(CREDENTIAL_KINDS as readonly string[]).includes(b.kind)) {
    return { ok: false, error: `kind must be one of: ${CREDENTIAL_KINDS.join(", ")}` };
  }
  if (typeof b.secret !== "string" || b.secret.length === 0 || b.secret.length > 8192) {
    return { ok: false, error: "secret is required (1-8192 chars)" };
  }
  if (b.meta !== undefined && (typeof b.meta !== "object" || b.meta === null || Array.isArray(b.meta))) {
    return { ok: false, error: "meta must be an object if provided" };
  }
  return {
    ok: true,
    value: {
      name: b.name.trim(),
      kind: b.kind as (typeof CREDENTIAL_KINDS)[number],
      secret: b.secret,
      meta: (b.meta as Record<string, unknown>) ?? undefined,
    },
  };
}

/**
 * Strip the encrypted blob — the secret is write-only by design. The
 * client never needs the ciphertext, only metadata to render a picker.
 */
function publicShape(row: typeof credentialsTable.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    meta: row.meta,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

router.get("/credentials", requireAuth, async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(credentialsTable)
    .where(eq(credentialsTable.userId, req.userId!))
    .orderBy(credentialsTable.createdAt);
  res.json(rows.map(publicShape));
});

router.post("/credentials", requireAuth, async (req, res): Promise<void> => {
  const parsed = validateCreate(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { name, kind, secret, meta } = parsed.value;
  const encryptedSecret = encryptSecret(secret);
  const [row] = await db
    .insert(credentialsTable)
    .values({
      userId: req.userId!,
      name,
      kind,
      encryptedSecret,
      meta: meta ?? {},
    })
    .returning();
  // Audit records the metadata only — the redactor in the audit middleware
  // would strip the secret anyway, but we explicitly omit it from `after`.
  req.audit?.({
    action: "credential.create",
    resourceType: "credential",
    resourceId: row.id,
    after: { name: row.name, kind: row.kind },
  });
  res.status(201).json(publicShape(row));
});

router.delete("/credentials/:id", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const result = await db
    .delete(credentialsTable)
    .where(
      and(
        eq(credentialsTable.id, id),
        eq(credentialsTable.userId, req.userId!),
      ),
    )
    .returning({ id: credentialsTable.id, name: credentialsTable.name, kind: credentialsTable.kind });
  if (result.length === 0) {
    res.status(404).json({ error: "Credential not found" });
    return;
  }
  req.audit?.({
    action: "credential.delete",
    resourceType: "credential",
    resourceId: result[0].id,
    before: { name: result[0].name, kind: result[0].kind },
  });
  res.status(204).end();
});

/**
 * Internal: load + decrypt a credential by id, scoped to the owning user.
 * Used by tool executors. Never exposed via the HTTP surface.
 */
export async function loadDecryptedCredential(
  id: string,
  userId: string,
): Promise<{ kind: string; secret: string; meta: Record<string, unknown> } | null> {
  const [row] = await db
    .select()
    .from(credentialsTable)
    .where(
      and(
        eq(credentialsTable.id, id),
        eq(credentialsTable.userId, userId),
      ),
    );
  if (!row) return null;
  return {
    kind: row.kind,
    secret: decryptSecret(row.encryptedSecret),
    meta: row.meta,
  };
}

export default router;
