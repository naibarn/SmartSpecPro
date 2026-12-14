import type { MarketplaceAutoReviewReferenceAnchorsInput } from "../marketplaceAutoReviewService";
import type { SocialGrowthAutoReviewContext } from "../../../shared/socialGrowth";

export function mergeSocialGrowthAutoReviewReferenceAnchors(input: {
  productDefaults: MarketplaceAutoReviewReferenceAnchorsInput | null;
  provided: MarketplaceAutoReviewReferenceAnchorsInput | null | undefined;
  context?: SocialGrowthAutoReviewContext;
}): MarketplaceAutoReviewReferenceAnchorsInput | null {
  if (!input.context) return input.provided ?? input.productDefaults;

  const productDefaults = input.productDefaults ?? {};
  const provided = input.provided ?? {};
  const direction = input.context.creativeDirection;
  return {
    ...productDefaults,
    ...provided,
    reviewFormat:
      provided.reviewFormat !== undefined
        ? provided.reviewFormat
        : (direction.reviewFormat ?? productDefaults.reviewFormat),
    reviewTone:
      provided.reviewTone !== undefined
        ? provided.reviewTone
        : (direction.autoReviewTone ?? productDefaults.reviewTone),
    contentMode:
      provided.contentMode !== undefined
        ? provided.contentMode
        : (direction.autoReviewContentMode ?? productDefaults.contentMode),
    storytellingStructure:
      provided.storytellingStructure !== undefined
        ? provided.storytellingStructure
        : (direction.storyStructure ?? productDefaults.storytellingStructure),
    auditMetadata: {
      ...(productDefaults.auditMetadata ?? {}),
      ...(provided.auditMetadata ?? {}),
      socialGrowth: input.context,
    },
  };
}
