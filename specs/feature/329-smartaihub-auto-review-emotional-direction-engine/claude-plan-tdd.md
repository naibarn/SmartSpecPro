# Focused Verification Plan — SPEC-329

- Shared registry: unique stable IDs, legacy IDs retained, invalid config ignored, intensity clamped, duplicate primary/secondary normalized.
- Scene resolver: only maps existing ascending shot IDs; absent context returns no metadata; deterministic output.
- API and persisted anchors: optional/malformed EDE values do not reject otherwise valid legacy start request; valid values survive resolved anchors and hash snapshot.
- Planner/prompt: existing output schema and call count unchanged; plan metadata ties to actual shot IDs; image/video prompts include compact hint only when available.
- Fault injection: throw from direction resolver/composer; assert base prompt reaches core invocation, core invoked once, no retry or job state change caused by EDE.
- UI: primary selector includes Auto, all legacy tones and new registry values; advanced fields optional/collapsible; no EDE-dependent generate disable.
- Regression: focused baseline suites, including story planner, staged pipeline, prompt compiler, service and setup UI.
- Deployment: verify configured `legacy-debian-dev` mapping before build/release; health check actual smartaihub.app runtime.
