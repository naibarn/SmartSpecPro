function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}
function copy(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

/** Legacy assembly uses the order of concept.shots, even after a prompt edit. */
export function legacyLayerShots(raw: unknown) {
  const metadata = record(raw);
  if (metadata.planningArchitecture === "staged_two_skill_v2") return [];
  const concept = record(metadata.concept).shots;
  const storyboard = record(metadata.sequentialStoryboard);
  const sequence = Array.isArray(storyboard.shots)
    ? storyboard.shots.map(record)
    : [];
  const frames = Array.isArray(metadata.storyboardFrameUrls)
    ? metadata.storyboardFrameUrls
    : [];
  const videos = Array.isArray(metadata.videoClipUrls)
    ? metadata.videoClipUrls
    : [];
  const shots = Array.isArray(concept) && concept.length ? concept : sequence;
  return shots.map((item, index) => {
    const shotId = index + 1;
    const shot = record(item);
    const source = sequence.find(s => Number(s.shot_id) === shotId);
    const edit = record(record(storyboard.shotOverrides)[String(shotId)]);
    const visualSummary = copy(
      edit.visual_summary ??
        source?.visual_summary ??
        shot.storyboardGuide ??
        shot.visual
    );
    const dialogue =
      "dialogue" in edit
        ? copy(edit.dialogue)
        : copy(source?.dialogue) ||
          copy(source?.voiceover) ||
          copy(shot.dialogue) ||
          copy(shot.voiceover);
    return {
      shotId,
      dialogue,
      visualSummary,
      title: copy(shot.title),
      storySummary: copy(shot.storySummary) || visualSummary,
      durationSeconds: Number(shot.durationSeconds) || 0,
      imageArtifactUrl: copy(frames[index]),
      videoArtifactUrl: copy(videos[index]),
    };
  });
}
