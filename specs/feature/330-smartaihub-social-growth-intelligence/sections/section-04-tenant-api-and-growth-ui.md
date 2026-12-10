# Section 04 — Tenant API and Growth UI

- Requirement IDs: `REQ-AB3B0D62BBC7`, `REQ-641CDCA37E66`, `REQ-DD9052CDC7D6`, `REQ-C67E1CA1CF21`, `REQ-9AAF0F32D23C`, `REQ-0108370D30DD`, `REQ-74159A5BEF46`, `REQ-5755D06D9BFF`, `REQ-BDC72C30C958`, `REQ-114015F4338D`, `REQ-424CBE653176`, `REQ-D5DBD55A581E`
- Objective: Expose user-authorized Page overview/detail/refresh/strategy endpoints and a real-data Growth route in the existing Social shell.
- Owned paths: new `socialGrowth` router and service registrations, `apps/web/server/routers.ts`, new `SocialGrowth` page, `apps/web/client/src/App.tsx`, Social shell/dashboard navigation, English/Thai Social locale files, focused API/UI tests.
- Prerequisites: sections 02–03.
- Completion predicate: cross-tenant and foreign Page access is rejected; writes are optimistic/audited; UI shows actual readiness, DNA, strategy, inventory, memory, coverage/freshness/unknown states and current work links in Thai/English; Social Analytics remains unchanged.
- Verification: focused router/UI tests, UI responsive inspection, existing Social Analytics regression.
- Expected evidence: authenticated route/API payload against DEV, screenshots with real Page names permitted only in protected internal evidence, no credential output.
- Fallback/substitution: keep a readable partial Page when optional data is unavailable; link existing manual screens without triggering work.
- Blocker strategy: missing language key or unsupported source degrades visibly; no LLM required for factual display.
- Waiting/reactivation: runtime evidence waits for section 05 deployment.
