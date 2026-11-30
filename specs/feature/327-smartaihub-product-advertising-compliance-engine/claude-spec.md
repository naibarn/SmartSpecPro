# Planning Specification — SPEC-327

This planning brief summarizes the approved normative SPEC at `spec.md`. It does not replace it.

Implement a shared policy/evidence/decision service in Modular Core Hono, with a server-authenticated typed Module SDK and an additive SmartAIHub Legacy adapter. Keep detailed product, media, and evidence data in each owning app data plane. Reuse existing product, generation, artifact, `worker_jobs`/outbox, and social publish paths.

The service must distinguish legal, platform, and internal risk rules; store immutable source-attributed versions; return scoped decisions/status/reasons/remedies; and issue short-lived publish receipts bound to exact content and destination. Unverified or unknown applicable requirements cannot authorize commercial publish. Automated models, OCR/ASR, or keyword analysis are advisory evidence only.

Keep story-only work, artifact saves, and unaffected jobs available. Safe rewrite/replacement creates a new artifact and triggers reevaluation. Enforce at every immediate and scheduled backend dispatch. Build a Thai-language user panel and admin governance surface without any legal bypass.

Target SmartAIHub Legacy DEV and Modular Debian DEV only, following deployment-target mapping. Preserve the currently dirty unrelated worktree edits, and never activate the future Production Worker.
