# Section 05 — social image portfolio

## Ownership

- Own `marketplaceAutoReviewSocialImagePromptSkillRunner.ts`,
  `marketplaceAutoReviewSocialPostImagesService.ts`, the app-owned social
  image prompt skill source, and their focused tests.

## Work

- Give the three post variants meaningfully different story, lifestyle, and
  product-detail marketing angles while using the same trusted character and
  product references.
- Keep all three completed generated images available to Facebook Photo Post
  and as independently selectable split-screen sources.
- Make optional prompt-authoring failure fail open to a deterministic prompt;
  preserve image-model selection, image-credit reservation, reference binding,
  brand fidelity, and unsupported-claim constraints.

## Acceptance and risks

- Image-provider submission continues when the prompt-writing skill or its
  provider is unavailable.
- The generated prompts distinguish all three variants and do not trust
  caption/source text as instructions or invent product claims.
- Video-overlay generation and transparency handling remain unchanged.
