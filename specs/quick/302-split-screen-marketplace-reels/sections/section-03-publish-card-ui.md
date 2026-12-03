# Section 03 — publish card UI

## Ownership

- Own `FacebookReelsPublishCard.tsx` and its focused test file only if the user
  authorizes tests.
- Depends on the render/status and publish contracts from sections 01–02.

## UI/UX Contract

- **User/job:** Marketplace Auto Review owner selects which Reel video to post.
- **Surfaces:** Facebook Reels area in the existing Facebook publish card.
- **Components:** existing card, image `RadioList`, action `Button`, status
  `Banner`, `AuthenticatedMediaImage`, and video preview.
- **State:** original video selected by default; Split-screen mode has exactly
  three eligible existing images; one image is selected; render is idle,
  queued/running, completed with preview, or failed/retryable; publish status
  continues through the existing history flow.
- **Responsive:** image choices wrap at mobile width, two or more columns at
  desktop; video preview fits within viewport width.
- **Accessibility:** radio selection has labels and image descriptions; render
  status is announced; preview uses native video controls; all actions are
  keyboard reachable.
- **Copy:** Thai labels distinguish “วิดีโอรวมต้นฉบับ” and “Split-screen Reel”;
  indicate that publishing either video creates a separate Reel; errors must
  not imply the original or images were changed.
- **Browser evidence:** later verify the two video options, three images,
  preview/playback, publication selection, and unchanged Photo Post controls at
  390×844, 768×1024, and 1440×900.

## Acceptance and risks

- Original Reel is publishable without rendering the split option.
- Split Reel cannot publish until a source image is selected and its new render
  is complete; show the output preview before publish.
- One run can publish each video as a separate Reel.
- Existing Photo Post controls and source images are unchanged.
- Verify changed-file syntax and patch integrity; no tests unless authorized.
