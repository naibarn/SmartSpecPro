import { and, asc, desc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { smartaihubRunnerPairingRelays } from "../../drizzle/schema";
import { hashJti } from "../_core/revocation";
import { getDb } from "../db";

export type RunnerPairingRelayStatus =
  | "requested"
  | "claimed"
  | "link_ready"
  | "approved"
  | "failed"
  | "expired"
  | "idle"
  | "denied";

export interface RunnerPairingRelayResult {
  status: RunnerPairingRelayStatus;
  relayId?: string;
  expiresAt?: string;
  verificationUriComplete?: string;
  pairingExpiresAt?: string;
}

const ACTIVE_RELAY_STATUSES = ["requested", "claimed", "link_ready"] as const;
const RELAY_TTL_MS = 60 * 60 * 1000;
const CLAIM_RECOVERY_MS = 5 * 60 * 1000;
const MAX_PAIRING_TTL_MS = 31 * 60 * 1000;

function resultForRow(
  row: typeof smartaihubRunnerPairingRelays.$inferSelect,
  revealApprovalUrl = row.status === "link_ready",
): RunnerPairingRelayResult {
  return {
    status: row.status as RunnerPairingRelayStatus,
    relayId: row.id,
    expiresAt: row.expiresAt.toISOString(),
    ...(revealApprovalUrl && row.verificationUriComplete
      ? { verificationUriComplete: row.verificationUriComplete }
      : {}),
    ...(row.pairingExpiresAt
      ? { pairingExpiresAt: row.pairingExpiresAt.toISOString() }
      : {}),
  };
}

export async function createRunnerPairingRelay(input: {
  tenantId: string;
  userId: number;
  runnerId: string;
  retryRelayId?: string;
  now?: Date;
}): Promise<RunnerPairingRelayResult> {
  const db = getDb();
  const now = input.now ?? new Date();
  const staleClaimBefore = new Date(now.getTime() - CLAIM_RECOVERY_MS);

  return db.transaction(async tx => {
    // Serialize creates per tenant and Runner. The partial unique index below
    // remains the database-level guard if another writer uses a different path.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.tenantId}:${input.runnerId}`}, 0))`,
    );
    await tx
      .update(smartaihubRunnerPairingRelays)
      .set({ status: "expired", updatedAt: now })
      .where(
        and(
          eq(smartaihubRunnerPairingRelays.tenantId, input.tenantId),
          eq(smartaihubRunnerPairingRelays.runnerId, input.runnerId),
          inArray(smartaihubRunnerPairingRelays.status, ACTIVE_RELAY_STATUSES),
          lte(smartaihubRunnerPairingRelays.expiresAt, now),
        ),
      );
    await tx
      .update(smartaihubRunnerPairingRelays)
      .set({ status: "failed", updatedAt: now })
      .where(
        and(
          eq(smartaihubRunnerPairingRelays.tenantId, input.tenantId),
          eq(smartaihubRunnerPairingRelays.runnerId, input.runnerId),
          eq(smartaihubRunnerPairingRelays.status, "claimed"),
          lte(smartaihubRunnerPairingRelays.updatedAt, staleClaimBefore),
          gt(smartaihubRunnerPairingRelays.expiresAt, now),
        ),
      );

    // A user retry replaces only their own pending request. Without this,
    // create below returns the same unresponsive relay until its TTL expires.
    if (input.retryRelayId) {
      await tx
        .update(smartaihubRunnerPairingRelays)
        .set({ status: "failed", updatedAt: now })
        .where(
          and(
            eq(smartaihubRunnerPairingRelays.id, input.retryRelayId),
            eq(smartaihubRunnerPairingRelays.tenantId, input.tenantId),
            eq(smartaihubRunnerPairingRelays.requestedBy, input.userId),
            eq(smartaihubRunnerPairingRelays.runnerId, input.runnerId),
            inArray(smartaihubRunnerPairingRelays.status, ACTIVE_RELAY_STATUSES),
          ),
        );
    }

    const [existing] = await tx
      .select()
      .from(smartaihubRunnerPairingRelays)
      .where(
        and(
          eq(smartaihubRunnerPairingRelays.tenantId, input.tenantId),
          eq(smartaihubRunnerPairingRelays.runnerId, input.runnerId),
          inArray(smartaihubRunnerPairingRelays.status, ACTIVE_RELAY_STATUSES),
          gt(smartaihubRunnerPairingRelays.expiresAt, now),
        ),
      )
      .orderBy(desc(smartaihubRunnerPairingRelays.createdAt))
      .limit(1)
      .for("update");
    if (existing) return resultForRow(existing);

    const [created] = await tx
      .insert(smartaihubRunnerPairingRelays)
      .values({
        tenantId: input.tenantId,
        requestedBy: input.userId,
        runnerId: input.runnerId,
        status: "requested",
        createdAt: now,
        expiresAt: new Date(now.getTime() + RELAY_TTL_MS),
        updatedAt: now,
      })
      .returning();
    return resultForRow(created);
  });
}

export async function claimNextRunnerPairingRelay(input: {
  runnerId: string;
  now?: Date;
}): Promise<RunnerPairingRelayResult> {
  const db = getDb();
  const now = input.now ?? new Date();
  return db.transaction(async tx => {
    const [candidate] = await tx
      .select()
      .from(smartaihubRunnerPairingRelays)
      .where(
        and(
          eq(smartaihubRunnerPairingRelays.runnerId, input.runnerId),
          eq(smartaihubRunnerPairingRelays.status, "requested"),
          gt(smartaihubRunnerPairingRelays.expiresAt, now),
        ),
      )
      .orderBy(asc(smartaihubRunnerPairingRelays.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!candidate) return { status: "idle" };

    const [claimed] = await tx
      .update(smartaihubRunnerPairingRelays)
      .set({ status: "claimed", updatedAt: now })
      .where(
        and(
          eq(smartaihubRunnerPairingRelays.id, candidate.id),
          eq(smartaihubRunnerPairingRelays.status, "requested"),
          gt(smartaihubRunnerPairingRelays.expiresAt, now),
        ),
      )
      .returning();
    return claimed ? resultForRow(claimed, false) : { status: "idle" };
  });
}

export async function publishRunnerPairingRelay(input: {
  relayId: string;
  runnerId: string;
  verificationUriComplete: string;
  pairingCode: string;
  pairingExpiresAt: Date;
  now?: Date;
}): Promise<RunnerPairingRelayResult> {
  const now = input.now ?? new Date();
  const pairingLifetime = input.pairingExpiresAt.getTime() - now.getTime();
  if (
    !Number.isFinite(pairingLifetime) ||
    pairingLifetime <= 0 ||
    pairingLifetime > MAX_PAIRING_TTL_MS
  ) {
    return { status: "denied" };
  }

  const [row] = await getDb()
    .update(smartaihubRunnerPairingRelays)
    .set({
      status: "link_ready",
      verificationUriComplete: input.verificationUriComplete,
      pairingCodeHash: hashJti(input.pairingCode.toUpperCase()),
      pairingExpiresAt: input.pairingExpiresAt,
      expiresAt: input.pairingExpiresAt,
      updatedAt: now,
    })
    .where(
      and(
        eq(smartaihubRunnerPairingRelays.id, input.relayId),
        eq(smartaihubRunnerPairingRelays.runnerId, input.runnerId),
        eq(smartaihubRunnerPairingRelays.status, "claimed"),
        gt(smartaihubRunnerPairingRelays.expiresAt, now),
      ),
    )
    .returning();
  return row ? resultForRow(row) : { status: "denied" };
}

export async function getRunnerPairingRelay(input: {
  relayId: string;
  tenantId: string;
  now?: Date;
}): Promise<RunnerPairingRelayResult | null> {
  const db = getDb();
  const now = input.now ?? new Date();
  const [row] = await db
    .select()
    .from(smartaihubRunnerPairingRelays)
    .where(
      and(
        eq(smartaihubRunnerPairingRelays.id, input.relayId),
        eq(smartaihubRunnerPairingRelays.tenantId, input.tenantId),
      ),
    )
    .limit(1);
  if (!row) return null;

  if (
    ACTIVE_RELAY_STATUSES.includes(row.status as (typeof ACTIVE_RELAY_STATUSES)[number]) &&
    row.expiresAt.getTime() <= now.getTime()
  ) {
    const [expired] = await db
      .update(smartaihubRunnerPairingRelays)
      .set({ status: "expired", updatedAt: now })
      .where(
        and(
          eq(smartaihubRunnerPairingRelays.id, row.id),
          inArray(smartaihubRunnerPairingRelays.status, ACTIVE_RELAY_STATUSES),
        ),
      )
      .returning();
    return expired ? resultForRow(expired, false) : resultForRow(row, false);
  }
  return resultForRow(row);
}

export async function findRunnerPairingRelayByPairingCode(
  pairingCode: string,
): Promise<{ tenantId: string; status: RunnerPairingRelayStatus; expiresAt: Date } | null> {
  const [row] = await getDb()
    .select({
      id: smartaihubRunnerPairingRelays.id,
      tenantId: smartaihubRunnerPairingRelays.tenantId,
      status: smartaihubRunnerPairingRelays.status,
      expiresAt: smartaihubRunnerPairingRelays.expiresAt,
    })
    .from(smartaihubRunnerPairingRelays)
    .where(
      eq(
        smartaihubRunnerPairingRelays.pairingCodeHash,
        hashJti(pairingCode.toUpperCase()),
      ),
    )
    .limit(1);
  if (!row) return null;
  const status = row.status as RunnerPairingRelayStatus;
  if (
    ACTIVE_RELAY_STATUSES.includes(status as (typeof ACTIVE_RELAY_STATUSES)[number]) &&
    row.expiresAt.getTime() <= Date.now()
  ) {
    await getDb()
      .update(smartaihubRunnerPairingRelays)
      .set({ status: "expired", updatedAt: new Date() })
      .where(
        and(
          eq(smartaihubRunnerPairingRelays.id, row.id),
          inArray(smartaihubRunnerPairingRelays.status, ACTIVE_RELAY_STATUSES),
        ),
      );
    return { tenantId: row.tenantId, status: "expired", expiresAt: row.expiresAt };
  }
  return { tenantId: row.tenantId, status, expiresAt: row.expiresAt };
}

export async function finishRunnerPairingRelay(input: {
  relayId: string;
  runnerId: string;
  approved: boolean;
  now?: Date;
}): Promise<RunnerPairingRelayResult> {
  const now = input.now ?? new Date();
  const [row] = await getDb()
    .update(smartaihubRunnerPairingRelays)
    .set({
      status: input.approved ? "approved" : "failed",
      updatedAt: now,
    })
    .where(
      and(
        eq(smartaihubRunnerPairingRelays.id, input.relayId),
        eq(smartaihubRunnerPairingRelays.runnerId, input.runnerId),
        input.approved
          ? eq(smartaihubRunnerPairingRelays.status, "link_ready")
          : inArray(smartaihubRunnerPairingRelays.status, ["claimed", "link_ready"]),
        gt(smartaihubRunnerPairingRelays.expiresAt, now),
      ),
    )
    .returning();
  return row ? resultForRow(row, false) : { status: "denied" };
}
