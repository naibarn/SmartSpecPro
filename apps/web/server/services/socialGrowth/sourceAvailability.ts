export type OptionalSocialGrowthSourceStatus =
  "available" | "missing_optional_source";

export async function readOptionalSocialGrowthSource<T>(
  sourceName: string,
  readRows: () => Promise<T[]>
): Promise<{
  rows: T[];
  sourceName: string;
  sourceStatus: OptionalSocialGrowthSourceStatus;
}> {
  try {
    return {
      rows: await readRows(),
      sourceName,
      sourceStatus: "available",
    };
  } catch (error) {
    const code = postgresErrorCode(error);
    if (code !== "42P01" && code !== "42703") throw error;
    return {
      rows: [],
      sourceName,
      sourceStatus: "missing_optional_source",
    };
  }
}

function postgresErrorCode(error: unknown): string | null {
  const visited = new Set<object>();
  let current: unknown = error;
  for (let depth = 0; depth < 5; depth += 1) {
    if (!current || typeof current !== "object" || visited.has(current)) {
      return null;
    }
    visited.add(current);
    const candidate = current as { code?: unknown; cause?: unknown };
    if (typeof candidate.code === "string") return candidate.code;
    current = candidate.cause;
  }
  return null;
}
