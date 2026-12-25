type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : {};
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized ? normalized.slice(0, 240) : undefined;
}

function number(value: unknown): number | undefined {
  if (
    (typeof value !== "number" && typeof value !== "string") ||
    (typeof value === "string" && !value.trim())
  ) {
    return undefined;
  }
  const normalized = Number(value);
  return Number.isFinite(normalized) && normalized >= 0
    ? normalized
    : undefined;
}

function stringList(value: unknown, limit = 30): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = Array.from(new Set(
    value
      .filter((item): item is string => typeof item === "string")
      .map(item => item.trim().slice(0, 120))
      .filter(Boolean)
  )).slice(0, limit);
  return values.length ? values : undefined;
}

/**
 * Projects creative attribution from the persisted Auto Review run. Values are
 * observational metadata; absent fields remain absent and are never inferred.
 */
export function buildMarketplaceAutoReviewCreativeAttribution(
  runMetadata: unknown,
): JsonRecord {
  const metadata = record(runMetadata);
  const pipeline = record(metadata.stagedPipeline);
  const plan = record(pipeline.planView);
  const selectedConceptId = text(plan.selectedConceptId);
  const selectedConcept = Array.isArray(plan.conceptOptions)
    ? plan.conceptOptions.map(record).find(option => text(option.conceptId) === selectedConceptId && selectedConceptId)
    : undefined;
  const openingHook = record(selectedConcept?.openingHook ?? (!selectedConceptId ? plan.openingHook : undefined));
  const legacyStoryboard = record(metadata.stagedSequentialStoryboard);
  const legacyPlan = record(legacyStoryboard.storyPlan);
  const creative = record(plan.creativeMetadata ?? legacyPlan.creativeMetadata);
  const legacyDirection = record(metadata.creativeDirection);
  const anchors = record(metadata.referenceAnchors);
  const socialGrowthContext = record(anchors.socialGrowthContext);
  const socialCreativePlan = record(socialGrowthContext.creativePlan);
  const socialExperiment = record(socialCreativePlan.experiment);
  const renderProbe = record(metadata.renderArtifactProbe);
  const cast = Array.isArray(plan.cast) ? plan.cast : Array.isArray(legacyPlan.cast) ? legacyPlan.cast : [];
  const castIds = cast
    .map(value => text(record(value).castId))
    .filter((value): value is string => Boolean(value));
  const format =
    text(creative.creativeFormat) ??
    text(creative.visualEntertainmentFormat) ??
    text(legacyDirection.format);
  const hook = text(creative.hookType) ?? text(legacyDirection.hook);
  const visualEvents = stringList(creative.visualEvents ?? creative.visualEventTypes, 40);
  const durationSeconds =
    number(renderProbe.durationSeconds) ?? number(creative.durationSeconds);
  const productionCost =
    number(metadata.actualProductionCost) ?? number(metadata.productionCost);
  const experimentId =
    text(anchors.experimentId) ??
    text(socialExperiment.id) ??
    text(creative.experimentId);
  const pageDnaSnapshotId =
    text(anchors.pageDnaSnapshotId) ??
    text(socialGrowthContext.pageDnaSnapshotId) ??
    text(creative.pageDnaSnapshotId);

  return {
    ...(selectedConceptId && selectedConcept ? { conceptId: selectedConceptId } : {}),
    ...((selectedConcept || (!selectedConceptId && Object.keys(openingHook).length > 0)) && number(plan.planRevision) !== undefined ? { planRevision: number(plan.planRevision) } : {}),
    ...(text(openingHook.mechanism) ? { openingHookMechanism: text(openingHook.mechanism) } : {}),
    ...(text(openingHook.resolvedIntensity) ? { openingHookIntensity: text(openingHook.resolvedIntensity) } : {}),
    ...(format ? { format, creativeFormat: format } : {}),
    ...(hook ? { hook, hookType: hook } : {}),
    ...(text(legacyDirection.mode) ? { mode: text(legacyDirection.mode) } : {}),
    ...(text(plan.contentMode ?? legacyPlan.contentMode)
      ? { contentMode: text(plan.contentMode ?? legacyPlan.contentMode) }
      : {}),
    ...(text(creative.narrativePattern)
      ? { narrativePattern: text(creative.narrativePattern) }
      : {}),
    ...(text(creative.comedyStyle) ? { comedyStyle: text(creative.comedyStyle) } : {}),
    ...(text(creative.narrationMode) ? { narrationMode: text(creative.narrationMode) } : {}),
    ...(text(creative.plotStructure) ? { plotStructure: text(creative.plotStructure) } : {}),
    ...(visualEvents ? { visualEvents } : {}),
    ...(stringList(creative.characterIds) ?? (castIds.length ? castIds : undefined)
      ? { characterIds: stringList(creative.characterIds) ?? castIds }
      : {}),
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    ...(productionCost !== undefined ? { productionCost } : {}),
    ...(experimentId ? { experimentId } : {}),
    ...(pageDnaSnapshotId ? { pageDnaSnapshotId } : {}),
    basis: "persisted_run_creative_metadata",
  };
}
