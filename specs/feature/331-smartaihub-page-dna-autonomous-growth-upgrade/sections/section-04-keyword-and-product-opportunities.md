# Section 04 — Keyword and Product Opportunities

## Objective and requirements

Implement REQ-26537CE846D9 and REQ-2BA3FD1A0EC3 plus acceptance checks for frequency/performance separation, keyword types, and saturated categories.

## Owned scope

Extend `socialGrowth/pageContentKeywords.ts`, `productContentKeywords.ts`, `productIntelligence.ts`, existing keyword evidence and tracked-term storage, routers, and tests. Reuse Marketplace, Companion, and provider trend evidence.

## Work

- Separate Product Search Keyword, Content Topic, Knowledge Topic, Publishing Hashtag, Audience Interest, Commerce Opportunity, and External Trend Keyword in contracts and UI labels.
- Relate hashtag frequency to compatible content performance, sample size, content type, and Page Strategy. Treat frequency as production behavior, not demand.
- Combine strategy fit, audience evidence, product/category performance, knowledge opportunities, drama fit, availability, commerce data, saturation, recent production, and experiment allocation.
- Offer recommendations to continue strong categories, rotate creative approaches, reduce saturated/weak output, test new categories, or create product-free content.
- Use external trend status only with provider and capture evidence. Do not label LLM suggestions as popular or trending.
- Keep product recommendation independent from production-job success or active work state; surface active work separately.

## Completion predicate

Tests demonstrate that frequent low-performing tags do not outrank well-performing supported topics by count alone, new Page identity terms remain distinct from product query terms, saturation can yield a reduce/test/no-product recommendation, and external popularity is never inferred without external evidence.

## Focused proof

Run page/product keyword service tests, opportunity policy/service tests, and API contract tests.

## Gaps / fallback

Without audience-interest or external-trend data, show Unknown or a clearly labeled hypothesis. Maintain useful deterministic recommendations from available verified evidence.
