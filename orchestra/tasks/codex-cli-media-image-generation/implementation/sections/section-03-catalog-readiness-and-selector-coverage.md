# Section 03: Catalog readiness and selector coverage

## Requirement IDs

R4, R5.

## Objective

Add the built-in Codex CLI image model and show it only to tenants that can use their own ready Codex Runner, with no API-key fiction or model substitution.

## Owned paths

- `apps/web/shared/mediaModelTransport.ts` only if the new provider needs a typed provider mapping
- `apps/web/server/services/enabledMediaModelSelection.ts`
- `apps/web/server/routers/mediaModels.ts`
- new idempotent `apps/web/drizzle/04xx_codex_cli_image_media_model.sql`
- focused model readiness/selection tests and selector tests if current consumers have assumptions

## Prerequisites

Section 02 is integrated and provides the canonical tenant Runner readiness projection.

## Work

1. Seed a platform-owned `codex_runner` provider and one image-only model with a stable model ID and model-owned config; do not overwrite unrelated provider/model admin configuration on rerun.
2. Special-case provider configuration so no API key is required, while normal providers retain current readiness rules.
3. Filter the public media model catalog by authenticated tenant Runner readiness and Codex image-capable model catalog. Recheck readiness at dispatch; capability loss fails closed.
4. Keep the image model in the same `mediaModels.list` contract consumed by Media Studio, Character creation and Auto Review shot selection. Preserve the caller-selected model through task submission and billing/usage attribution.
5. Ensure disabled provider/model and an unavailable Runner cannot silently resolve to Kie/fal.

## Completion predicate

Migration is idempotent; an eligible tenant sees the model; an ineligible tenant does not; strict selection preserves the model and does not substitute; Character/Auto Review shared consumers accept the same `modelId` without provider-specific UI forks.

## Verification

Do not add or run tests for this task. Validate the migration journal and TypeScript syntax, then apply the pending migration through the existing development migration runner and record actual schema/ledger evidence.

## Fallback and blockers

Keep the catalog entry disabled/unavailable when readiness cannot be proved. Do not expose a false API key state to users and do not place this work in SPEC-330.
