<!-- PROJECT_CONFIG
runtime: node-pnpm
test_command: pnpm --dir apps/web test --
END_PROJECT_CONFIG -->

<!-- SECTION_MANIFEST
section-01-split-screen-render-worker
section-02-reel-artifact-binding
section-03-publish-card-ui
END_MANIFEST -->

# Sections

1. Create the owner-bound split-screen composition worker and private artifact.
2. Bind both original and derived artifacts safely into the existing Reels
   publish intent and history flow.
3. Add original/split-screen selection, source-image choice, render progress,
   preview, and publish UI while preserving Photo Post behavior.
