import { and, eq, sql } from "drizzle-orm";

import { getDb } from "../db";
import { systemSettings } from "../../drizzle/schema";
import {
  DEFAULT_PROVIDER_SCHEDULER_ADMIN_SETTINGS,
  getProviderSchedulerAdminSettings,
  setProviderSchedulerAdminSettings,
  validateProviderSchedulerAdminSettings,
  type ProviderSchedulerAdminSettings,
} from "./providerSchedulerPolicy";

const SETTINGS_CATEGORY = "ai";
const SETTINGS_KEY = "worker_provider_admission_limits_v1";
const SETTINGS_CACHE_MS = 10_000;
let settingsReadAt = 0;

export async function loadProviderSchedulerAdminSettings(force = false): Promise<ProviderSchedulerAdminSettings> {
  if (!force && settingsReadAt > 0 && Date.now() - settingsReadAt < SETTINGS_CACHE_MS) {
    return getProviderSchedulerAdminSettings();
  }

  try {
    const database = getDb();
    const [row] = await database.select({ valueJson: systemSettings.valueJson })
      .from(systemSettings)
      .where(and(eq(systemSettings.category, SETTINGS_CATEGORY), eq(systemSettings.key, SETTINGS_KEY)))
      .limit(1);
    setProviderSchedulerAdminSettings(row?.valueJson ?? DEFAULT_PROVIDER_SCHEDULER_ADMIN_SETTINGS);
  } catch (error) {
    console.warn("[ProviderSchedulerSettings] Using safe defaults after settings read failure", {
      errorType: error instanceof Error ? error.name : "unknown",
    });
    setProviderSchedulerAdminSettings(DEFAULT_PROVIDER_SCHEDULER_ADMIN_SETTINGS);
  }

  settingsReadAt = Date.now();
  return getProviderSchedulerAdminSettings();
}

export async function updateProviderSchedulerAdminSettings(
  value: unknown,
  updatedBy: number,
): Promise<ProviderSchedulerAdminSettings> {
  const settings = validateProviderSchedulerAdminSettings(value);
  const database = getDb();

  await database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${SETTINGS_CATEGORY}:${SETTINGS_KEY}`}, 0))`);
    const [existing] = await tx.select({ id: systemSettings.id })
      .from(systemSettings)
      .where(and(eq(systemSettings.category, SETTINGS_CATEGORY), eq(systemSettings.key, SETTINGS_KEY)))
      .limit(1);
    if (existing) {
      await tx.update(systemSettings).set({ valueJson: settings, updatedBy, updatedAt: new Date() })
        .where(eq(systemSettings.id, existing.id));
    } else {
      await tx.insert(systemSettings).values({
        category: SETTINGS_CATEGORY,
        key: SETTINGS_KEY,
        value: null,
        valueJson: settings,
        isSensitive: false,
        description: "Provider concurrency and submission limits for durable worker jobs",
        updatedBy,
      });
    }
  });

  setProviderSchedulerAdminSettings(settings);
  settingsReadAt = Date.now();
  return getProviderSchedulerAdminSettings();
}
