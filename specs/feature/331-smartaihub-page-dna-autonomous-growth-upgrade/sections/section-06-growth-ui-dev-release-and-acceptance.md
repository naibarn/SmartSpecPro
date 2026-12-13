# Section 06 — Growth UI, DEV Release, and Acceptance

## Objective and requirements

Implement REQ-1D26F453393E, REQ-D438C511F617, and real-data checks REQ-69B0429A7DB4, REQ-2B9FAAFBB25A, REQ-6DEE03BBFE9C, REQ-4137C6F98201, REQ-55191DB0AA71, REQ-26BAC647632A, REQ-A02B23882AFB, REQ-FCD87B2E35CF, REQ-49329C2F06B4, REQ-5F2BEE20BBB5, REQ-EB96B07B6C01, and REQ-9C3FA2D6F526.

## Owned scope

Update existing `/social/growth` pages, tabs, shared read models, Thai/English locales, component tests, and SPEC-331 implementation/acceptance evidence. Use the mapped release controller only after code and migrations are ready.

## Work

- Organize current navigation around Growth Overview, Strategy & DNA, Content Performance, Audience Intelligence, Drama & Character, Product & Keyword Intelligence, Recommendations, Daily Plan, Experiments, Automation, and Data Health, reusing the existing tabs where possible.
- Show what works, what needs attention, why, new opportunities, evidence coverage gaps, and concrete next actions.
- Surface dimension confidence/coverage, sample size, metric definitions, freshness, missing/unsupported/permission/pending/failed states, and import/API provenance.
- Distinguish audience growth from commerce outcomes. Present observed fact, hypothesis, recommendation, and unknown distinctly.
- Extend Thai and English strings and existing responsive behavior. Do not add an Astryx reset or a parallel analytics module.
- Use authorized real Page data and matching CSV/production metadata when available; never publish social content or generate paid media for acceptance.
- Apply additive migrations to the configured DEV `smartspec` database, verify schema/evidence, deploy the exact source to `legacy-debian-dev`, and verify domain/runtime/service/port/revision/health.

## Completion predicate

Focused UI/service/Python tests pass; schema and migration receipt match the additive changes; `legacy-debian-dev` reports the exact release revision and healthy service; authenticated data acceptance is recorded as PASS or as a concrete BLOCKED/NOT TESTED result with no fixture-only claim.

## Focused proof

Run affected Social Growth Vitest files, targeted Python analytics tests, migration validation, changed-path formatting/secret checks, the prescribed canonical build/release workflow, and runtime health/version verification. Do not run `npm run typecheck`.

## Gaps / fallback

The known Linux Orca sidecar and authorized-session limitation may block authenticated UI/screenshots. Continue all source/API and service evidence independently; report the exact missing capability and keep browser acceptance pending.
