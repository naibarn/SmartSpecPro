export type VerticalDramaProductFrameMedia = {
  shotNumber: number;
  approvedMediaAssetId?: string | number | null;
};

export type VerticalDramaProductFrameMediaRef = {
  mediaRef: string;
  shotNumber: number;
};

/** Select only owned-registry numeric asset refs from shots carrying a tie-in. */
export function collectVerticalDramaProductFrameMediaRefs(input: {
  tieInEnabled: boolean;
  tiedShotNumbers: readonly number[];
  frames: readonly VerticalDramaProductFrameMedia[];
}): VerticalDramaProductFrameMediaRef[] {
  if (!input.tieInEnabled || input.tiedShotNumbers.length === 0) return [];

  const tiedShots = new Set(input.tiedShotNumbers);
  const selected = new Map<string, number>();
  for (const frame of input.frames) {
    if (!tiedShots.has(frame.shotNumber)) continue;
    const ref = String(frame.approvedMediaAssetId ?? "").trim();
    if (!/^[1-9]\d{0,14}$/.test(ref)) continue;
    if (selected.has(ref)) continue;
    selected.set(ref, frame.shotNumber);
    if (selected.size === 10) break;
  }
  return [...selected].map(([mediaRef, shotNumber]) => ({
    mediaRef,
    shotNumber,
  }));
}
