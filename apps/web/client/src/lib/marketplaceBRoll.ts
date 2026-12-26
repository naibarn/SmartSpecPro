import {
  bRollLimit,
  bRollMediaType,
} from "@shared/marketplaceAutoReview/bRoll";

export async function prepareBRoll(file: File) {
  if (!file.size || file.size > bRollLimit(file.type)) throw new Error("size");
  if (file.type !== "image/svg+xml") {
    bRollMediaType.parse(file.type);
    return file;
  }
  // SVG image mode disables scripts, navigation and external resources.
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    const ratio = 1800 / Math.max(image.naturalWidth, image.naturalHeight);
    if (!Number.isFinite(ratio)) throw new Error("size");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("image");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(done =>
      canvas.toBlob(done, "image/png")
    );
    if (!blob || blob.size > bRollLimit(blob.type)) throw new Error("size");
    return new File([blob], "b-roll.png", { type: "image/png" });
  } finally {
    URL.revokeObjectURL(url);
  }
}
