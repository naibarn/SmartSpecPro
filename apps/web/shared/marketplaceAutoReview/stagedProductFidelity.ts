import { z } from "zod";

export const stagedProductReferenceStatuses = [
  "ready",
  "multiple_products",
  "conflicting_angles",
  "unavailable",
] as const;
export type StagedProductReferenceStatus =
  (typeof stagedProductReferenceStatuses)[number];

export const stagedProductCropSchema = z
  .object({
    label: z.string().trim().min(1).max(65),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(0.06).max(1),
    height: z.number().min(0.1).max(1),
  })
  .refine(
    crop => crop.x + crop.width <= 1.000001 && crop.y + crop.height <= 1.000001
  );
export type StagedProductCrop = z.infer<typeof stagedProductCropSchema>;

export const stagedProductFidelityVerdictSchema = z.discriminatedUnion(
  "verdict",
  [
    z.object({ verdict: z.literal("matched"), reason: z.null() }),
    z.object({
      verdict: z.literal("mismatch"),
      reason: z.enum(["shape", "color", "components", "count", "missing"]),
    }),
    z.object({
      verdict: z.literal("review"),
      reason: z.enum(["occluded", "uncertain", "unavailable"]),
    }),
  ]
);

export type StagedProductFidelity = z.infer<
  typeof stagedProductFidelityVerdictSchema
> & {
  imageArtifactHash: string;
};

type ProductReference = {
  url: string;
  role: string;
  active?: boolean;
  productBundle?: boolean;
};

export function isStagedProductReference(item: ProductReference): boolean {
  return (
    item.role !== "character" &&
    item.active !== false &&
    Boolean(item.url?.trim())
  );
}

export function selectStagedPrimaryProductReference<T extends ProductReference>(
  manifest: T[],
  url: string,
  productBundle = false
): T[] {
  const selected = manifest.find(
    item => item.role !== "character" && item.url === url
  );
  if (!selected) return manifest;
  return [
    { ...selected, role: "product", active: true, productBundle },
    ...manifest
      .filter(item => item !== selected)
      .map(item =>
        item.role === "character"
          ? item
          : {
              ...item,
              role: "product_angle",
              active: false,
              productBundle: false,
            }
      ),
  ];
}

export function stagedProductReferenceNeedsSelection(
  status: StagedProductReferenceStatus | undefined,
  productBundle: boolean
): boolean {
  return (
    status === "conflicting_angles" ||
    (status === "multiple_products" && !productBundle)
  );
}

export function getStagedProductFidelity(shot?: {
  imageArtifactHash?: string | null;
  productFidelity?: unknown;
}): StagedProductFidelity | null {
  const stored = shot?.productFidelity;
  if (!stored || typeof stored !== "object" || !("imageArtifactHash" in stored))
    return null;
  const hash = shot?.imageArtifactHash;
  if (!hash || stored.imageArtifactHash !== hash) return null;
  const parsed = stagedProductFidelityVerdictSchema.safeParse(stored);
  return parsed.success ? { ...parsed.data, imageArtifactHash: hash } : null;
}

export function canAutoApproveStagedProductFrame(
  shot: Parameters<typeof getStagedProductFidelity>[0]
): boolean {
  const fidelity = getStagedProductFidelity(shot);
  // Inconclusive vision QA is advisory. Keep automatic storyboard work
  // moving; only a clear mismatch needs a review decision.
  return !fidelity || fidelity.verdict !== "mismatch";
}

export function isStagedProductFrameBlocked(
  shot: Parameters<typeof getStagedProductFidelity>[0],
  imageAccepted: boolean
): boolean {
  const fidelity = getStagedProductFidelity(shot);
  return fidelity?.verdict === "mismatch" && !imageAccepted;
}
