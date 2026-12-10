/**
 * Fill missing descriptive voice profiles for every Vertical Drama character.
 *
 * Usage:
 *   pnpm --filter @smartspec/web exec tsx server/scripts/backfill-vertical-drama-character-voice-profiles.ts
 *   pnpm --filter @smartspec/web exec tsx server/scripts/backfill-vertical-drama-character-voice-profiles.ts --apply
 *
 * Dry-run is the default. Apply only adds `data.voiceProfile` to rows that
 * still have no profile; it preserves every other character field and does
 * not require a catalog voice selection.
 */

import "dotenv/config";

import { and, asc, eq, sql } from "drizzle-orm";

import { getDb } from "../db";
import { verticalDramaCharacters } from "../../drizzle/schema";
import {
  buildCharacterVoiceProfile,
  readCharacterVoiceProfile,
} from "../../shared/verticalDramaSeries/characterVoiceProfile";

type JsonObject = Record<string, unknown>;

function objectValue(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

function legacyStyleHints(value: unknown): string | undefined {
  const hints = objectValue(value).styleHints;
  if (!Array.isArray(hints)) return undefined;
  const normalized = hints
    .filter((hint): hint is string => typeof hint === "string")
    .map(hint => hint.trim())
    .filter(Boolean)
    .join("; ");
  return normalized || undefined;
}

export async function backfillVerticalDramaCharacterVoiceProfiles(input?: {
  apply?: boolean;
  seriesId?: number;
  limit?: number;
}) {
  const database = await getDb();
  if (!database) throw new Error("Database unavailable");

  const rows = await database
    .select({
      id: verticalDramaCharacters.id,
      tenantId: verticalDramaCharacters.tenantId,
      userId: verticalDramaCharacters.userId,
      seriesId: verticalDramaCharacters.seriesId,
      name: verticalDramaCharacters.name,
      role: verticalDramaCharacters.role,
      roleTier: verticalDramaCharacters.roleTier,
      data: verticalDramaCharacters.data,
      voiceConfig: verticalDramaCharacters.voiceConfig,
    })
    .from(verticalDramaCharacters)
    .where(
      input?.seriesId
        ? eq(verticalDramaCharacters.seriesId, input.seriesId)
        : undefined
    )
    .orderBy(asc(verticalDramaCharacters.id))
    .limit(input?.limit);

  const candidates = rows.flatMap(row => {
    if (readCharacterVoiceProfile(row.data)) return [];
    const data = objectValue(row.data);
    const profile = legacyStyleHints(row.voiceConfig) ?? buildCharacterVoiceProfile({
      name: row.name,
      role: row.role,
      roleTier: row.roleTier,
      data,
    });
    return [{ ...row, profile }];
  });

  let updated = 0;
  if (input?.apply && candidates.length > 0) {
    await database.transaction(async tx => {
      for (const row of candidates) {
        const [result] = await tx
          .update(verticalDramaCharacters)
          .set({
            data: sql`jsonb_set(coalesce(${verticalDramaCharacters.data}, '{}'::jsonb), '{voiceProfile}', to_jsonb(${row.profile}::text), true)`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(verticalDramaCharacters.id, row.id),
              eq(verticalDramaCharacters.tenantId, row.tenantId),
              eq(verticalDramaCharacters.userId, row.userId),
              eq(verticalDramaCharacters.seriesId, row.seriesId),
              sql`nullif(btrim(coalesce(${verticalDramaCharacters.data}->>'voiceProfile', '')), '') is null`
            )
          )
          .returning({ id: verticalDramaCharacters.id });
        if (result) updated += 1;
      }
    });
  }

  return {
    mode: input?.apply ? "apply" : "dry-run",
    scanned: rows.length,
    missingProfiles: candidates.length,
    updated,
    seriesId: input?.seriesId ?? null,
  };
}

function numberArgument(name: string): number | undefined {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = Number(process.argv[index + 1]);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} requires a positive integer`);
  }
  return value;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  backfillVerticalDramaCharacterVoiceProfiles({
    apply: process.argv.includes("--apply"),
    seriesId: numberArgument("--series-id"),
    limit: numberArgument("--limit"),
  })
    .then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => {
      console.error(error);
      process.exitCode = 1;
    });
}
