import type { VerticalDramaWarning } from "@shared/verticalDramaSeries/contracts";

type StageWarnings = {
  warnings?: readonly Pick<VerticalDramaWarning, "code" | "message">[];
};

/** Collect the latest stage findings that affect only commercial tie-ins. */
export function collectVerticalDramaCommercialComplianceWarnings(
  stageStates: readonly (StageWarnings | undefined)[] | undefined
): Pick<VerticalDramaWarning, "code" | "message">[] {
  const byCode = new Map<
    string,
    Pick<VerticalDramaWarning, "code" | "message">
  >();

  for (const stage of stageStates ?? []) {
    for (const warning of stage?.warnings ?? []) {
      if (
        !warning.code.startsWith("VD_SHARED_") ||
        !warning.code.includes("_COMPLIANCE_")
      ) {
        continue;
      }
      byCode.set(warning.code, {
        code: warning.code,
        message: warning.message,
      });
    }
  }

  return [...byCode.values()];
}
