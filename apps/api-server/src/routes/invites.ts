import { Router, type IRouter } from "express";
import { randomBytes } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, inviteCodesTable, usersTable } from "@workspace/db";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

// Human-friendly invite codes: 10 chars, uppercase alphanumeric minus
// look-alikes (0/O, 1/I/L). Random base32-ish — 10 chars over 32 symbols
// gives ~2^50 entropy, more than enough for opt-in friend codes.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function generateCode(): string {
  const buf = randomBytes(10);
  let out = "";
  for (let i = 0; i < 10; i += 1) {
    out += ALPHABET[buf[i]! % ALPHABET.length];
  }
  return out;
}

const MAX_PER_USER = 50;

router.post("/me/invites", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;

  const [{ value: existing }] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(inviteCodesTable)
    .where(eq(inviteCodesTable.createdByUserId, userId));
  if (existing >= MAX_PER_USER) {
    res
      .status(429)
      .json({ error: `Limit of ${MAX_PER_USER} active invites per user reached.` });
    return;
  }

  const body = (req.body ?? {}) as {
    note?: unknown;
    maxUses?: unknown;
    expiresAt?: unknown;
  };
  const note =
    typeof body.note === "string" && body.note.trim()
      ? body.note.trim().slice(0, 200)
      : null;
  const maxUses =
    typeof body.maxUses === "number" && body.maxUses >= 1 && body.maxUses <= 100
      ? Math.floor(body.maxUses)
      : 1;
  let expiresAt: Date | null = null;
  if (typeof body.expiresAt === "string") {
    const d = new Date(body.expiresAt);
    if (!isNaN(d.getTime()) && d.getTime() > Date.now()) expiresAt = d;
  }

  // Loop in case of (vanishingly rare) collision on the random code.
  let code = generateCode();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [exists] = await db
      .select({ code: inviteCodesTable.code })
      .from(inviteCodesTable)
      .where(eq(inviteCodesTable.code, code));
    if (!exists) break;
    code = generateCode();
  }

  const [row] = await db
    .insert(inviteCodesTable)
    .values({
      code,
      createdByUserId: userId,
      note,
      maxUses,
      expiresAt,
    })
    .returning();
  res.status(201).json(row);
});

router.get("/me/invites", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const rows = await db
    .select()
    .from(inviteCodesTable)
    .where(eq(inviteCodesTable.createdByUserId, userId))
    .orderBy(desc(inviteCodesTable.createdAt));
  res.json(rows);
});

router.delete(
  "/me/invites/:code",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const code = String(req.params.code);
    const result = await db
      .delete(inviteCodesTable)
      .where(
        and(
          eq(inviteCodesTable.code, code),
          eq(inviteCodesTable.createdByUserId, userId),
        ),
      )
      .returning({ code: inviteCodesTable.code });
    if (result.length === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.status(204).end();
  },
);

router.post(
  "/invites/:code/redeem",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const code = String(req.params.code).toUpperCase();
    const [invite] = await db
      .select()
      .from(inviteCodesTable)
      .where(eq(inviteCodesTable.code, code));
    if (!invite) {
      res.status(404).json({ error: "Invite code not found" });
      return;
    }
    if (invite.expiresAt && invite.expiresAt.getTime() < Date.now()) {
      res.status(410).json({ error: "Invite code expired" });
      return;
    }
    if (invite.createdByUserId === userId) {
      // Inviter doesn't redeem their own code, but auto-upgrade them anyway
      // so the demo flow doesn't leave the inviter stuck on free. Don't bump
      // useCount — the invite is still available for actual friends.
      await db
        .update(usersTable)
        .set({ tier: "pro" })
        .where(eq(usersTable.id, userId));
      res.json({ tier: "pro", note: "Self-redeem ignored; tier already pro." });
      return;
    }

    // Atomic claim: increment use_count only if it's still under max_uses.
    // The pre-check above is informational; this UPDATE is the source of
    // truth so two concurrent redeems can never exceed maxUses.
    const claim = await db
      .update(inviteCodesTable)
      .set({ useCount: sql`${inviteCodesTable.useCount} + 1` })
      .where(
        and(
          eq(inviteCodesTable.code, code),
          sql`${inviteCodesTable.useCount} < ${inviteCodesTable.maxUses}`,
        ),
      )
      .returning({ code: inviteCodesTable.code });
    if (claim.length === 0) {
      res.status(410).json({ error: "Invite code already fully redeemed" });
      return;
    }
    await db
      .update(usersTable)
      .set({ tier: "pro" })
      .where(eq(usersTable.id, userId));
    res.json({ tier: "pro" });
  },
);

export default router;
