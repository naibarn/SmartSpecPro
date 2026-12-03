# Research notes

## Current flow

- `StagedCheckpointReviewPanel` hosts the existing `FacebookReelsPublishCard`
  after the final render and social-caption section.
- `FacebookReelsPublishCard` already switches between Facebook Reel and Photo
  Post; its Photo Post branch selects one of `caption_source`,
  `character_reference`, or `product_reference`.
- `marketplaceAutoReviewReelsService.loadAuthoritativePackage` verifies the
  owner-scoped run, final render job, private artifact, SHA-256, size, MP4
  content type, H.264, 9:16 dimensions, duration, frame rate and AAC audio.
- Reels publish intents are unique per tenant, page and metadata `intentHash`,
  so binding that hash to the chosen video artifact lets the source and
  split-screen outputs publish as separate Reels.
- Reels publishing already creates a long `worker_jobs` entry through
  `createControlPlaneJob`; the registry has the matching executor. A separate
  render job can follow the same outbox pattern.
- Photo readiness returns owner-resolved image variants and private storage
  keys. The composition request should accept only a variant ID, never a client
  storage path or URL.
- `storageStreamFile` and `storagePutFromPath` support private artifact staging
  and durable upload. `workerArtifacts` can retain the derived file without a
  migration.

## Boundaries and risks

- Composition must use only the authenticated run's completed final artifact
  and one of its three completed photo variants. Revalidate both at queue and
  publish time.
- A source video or selected image change invalidates an older composition;
  use an input fingerprint and stable idempotency key.
- The image panel is intentionally fit/contain over a blurred fill to preserve
  embedded product text; the video panel is center-cropped to fill. Preserve
  source audio and match source duration.
- Existing rendering artifacts and Photo Post snapshots remain read-only.
- Facebook may receive the original and split-screen Reel separately. Retain
  each publication's artifact ID in its own snapshot so reconciliation,
  retries, history and dedupe remain per video.

## Existing verification surfaces

- `apps/web/server/services/__tests__/marketplaceAutoReviewReelsService.test.ts`
- `apps/web/client/src/components/marketplaceCapture/__tests__/FacebookReelsPublishCard.test.tsx`
- `apps/web/server/services/jobExecutorRegistry.ts`
- `apps/web/server/routers/marketplaceAutoReviewReels.ts`
- Repository-wide `npm run typecheck` is prohibited in this shared local
  session by `AGENTS.md`; use focused checks and do not claim browser UAT.
