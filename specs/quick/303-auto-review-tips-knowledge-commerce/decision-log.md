# Decision Log

- Planning depth: **micro**. The work is one existing feature flow with one mode selector, optional metadata, one planner branch, and the existing concept-picker pipeline; there is no new service, DB schema, or cross-module architecture.
- Keep content strategy distinct from emotional delivery tone and preserve both legacy modes.
- Use typed, best-effort normalization for optional user settings. Defaults apply only when Tips & Knowledge mode is selected.
- Use the current concept selection checkpoint to let users select one idea; do not auto-create every idea as a video.
- Keep model output constraints only for the existing structured contract and selected idea count. Do not add scoring, quality review, mandatory fields, or a new approval gate.
- A strategy fallback should be prompt-level/simple product-category knowledge fallback; it must not block the existing generation pipeline for content-quality reasons.
- Include Page DNA/audience prompt context only if already present in the run metadata; do not fetch a new page or introduce new configuration.
- Deployment target is fixed by the user-pasted AGENTS policy: `legacy-debian-dev` / `smartaihub.app` / Debian `smartspec-web.service` port 3000. No Cloudflare/Workers target.
