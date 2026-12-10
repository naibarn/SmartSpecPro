# SmartAIHub Social Growth Intelligence
## Phase 0 — Existing System Discovery & Solution Architecture

- วันที่สำรวจ: 10 ธันวาคม 2026 (Asia/Bangkok)
- Source baseline: main HEAD `36a71ad255d6b655ddbb41980ede42ad1eaea79c`
- ขอบเขต: อ่าน Source, Drizzle schema, SQL migrations, tRPC/REST contracts, UI, Companion extension, Skills และ job/scheduler code เพื่อทำ discovery และ design เท่านั้น
- ไม่มีการสร้าง migration, เปลี่ยน production pipeline, เรียก provider, หรือ query ข้อมูลจริงจากฐานข้อมูลใน Phase นี้

> **ข้อจำกัดของ snapshot:** ก่อนเริ่มตรวจพบ worktree มีการแก้ไขและไฟล์ใหม่จำนวนมาก รวมถึง Auto Review, worker executor, tests และ SPEC 303/328/329 ที่เกี่ยวข้อง โดยไม่ได้แก้ไฟล์เหล่านั้น รายงานแยกสิ่งที่ยืนยันจาก source/schema ที่ commit แล้วออกจาก overlay ที่ยังไม่ commit; อย่าถือ overlay หรือ HANDOFF เก่าเป็นหลักฐานว่า runtime ปัจจุบันผ่าน acceptance แล้ว การตรวจ DB ในรายงานนี้ยึด Drizzle schema และ migration source; ไม่ได้ยืนยันว่าฐานข้อมูล runtime มี migration ครบหรือมีข้อมูลของ tenant ใด

## 1. สรุปผล

ระบบมีฐานที่นำกลับมาใช้ได้เกือบครบฝั่ง “รวบรวมสัญญาณ → สร้างรีวิว/วิดีโอ → เผยแพร่ → อ่าน performance”:

- Social Pages, publishing, scheduled UploadPost, daily analytics sync และ post-level analytics snapshots มี schema, API, UI และ worker/scheduler เดิม
- Marketplace มี product catalog, capture session/assets, AI insights, marketplace search snapshots, keyword discovery, connector handoff และ Companion extension
- Auto Review มี job/run, staged production, story/creative controls, character/reference support, artifacts, publishing และ worker integration
- Skills มี central DB registry และ file-backed skills พร้อม LLM execution/routing
- Canonical worker jobs/outbox และ durable scheduler รองรับงานตามเวลาและงานยาว

แต่ยังไม่มี Intelligence Layer ที่ผูก Page กับ Product และผลผลิตทั้งหมดเป็น graph เดียวที่ query ได้แน่นอน จุดเชื่อมสำคัญหลายจุดอยู่ใน JSON metadata หรือ business convention แทน foreign key:

1. ไม่มี Product × Page recommendation/exclusion state ทั่วไป
2. Page DNA, content coverage 1–3 วัน และ Daily Action Center ยังไม่มี service/read model
3. Keyword discovery ปัจจุบันเป็นข้อมูล marketplace จาก connector/snapshot; ยังไม่มี provenance contract ระหว่าง observed popularity กับ LLM hypotheses และยังไม่มี keyword handoff จาก Growth UI ไป Companion
4. Auto Review มี Content Mode, Emotional Tone, Review Format, Story Structure, Creative Direction, character/reference และ Tips & Knowledge settings แล้วบางส่วน แต่ไม่มี content objective/keyword context ที่มาจาก Page plan อย่างเป็นระบบ
5. Social publishing มีหลายเส้นทาง: native Social Posts, UploadPost และ Auto Review Reel/Photo jobs ต้อง reconcile ก่อนนับ coverage หรือสร้างงานซ้ำ
6. marketplace_auto_review_outbox_jobs ยังเป็น domain-level queue ที่อยู่ร่วมกับ canonical worker_jobs/worker_job_outbox; งานใหม่ต้องไม่สร้าง execution queue ชุดที่สาม และต้องกำหนดให้ชัดว่าจุดใดเป็น business state กับจุดใดเป็น execution authority

**ข้อเสนอ:** เพิ่ม Intelligence Layer แบบ advisory/read-model/orchestration ที่ใช้ Social Analytics, Marketplace Intelligence, Companion, Auto Review, Social Publishing และ canonical worker control plane เดิม ห้ามทำ production pipeline ใหม่ และห้ามใช้ Page DNA หรือคะแนน recommendation เป็น gate บังคับทางเดิม

## 2. Current Architecture Map

### 2.1 ระบบปัจจุบัน

```mermaid
flowchart LR
  SocialUI[Social Channels / Publishing / Analytics UI] --> SocialAPI[tRPC Social Routers]
  Companion[SmartAIHub Companion Extension] --> CaptureAPI[Marketplace Capture REST API]
  MarketUI[Marketplace / Capture / Intelligence UI] --> MarketAPI[tRPC Marketplace Routers]
  AutoReviewUI[Auto Review Setup / Jobs / Workflow UI] --> CaptureAPI2[marketplaceCapture Router]

  SocialAPI --> SocialSvc[Social Publishing / Analytics / Automation Services]
  CaptureAPI --> CaptureSvc[Capture / Extraction / Insight Services]
  MarketAPI --> MarketSvc[Marketplace Intelligence / Connector Services]
  CaptureAPI2 --> AutoReviewSvc[Auto Review / Staged Pipeline Services]

  SocialSvc --> DB[(PostgreSQL via Drizzle)]
  CaptureSvc --> DB
  MarketSvc --> DB
  AutoReviewSvc --> DB

  SocialSvc --> Meta[Meta Graph / Python publishing backend]
  MarketSvc --> MarketConnector[Shopee MCP / recorded connector data]
  CaptureSvc --> ProductSites[Shopee / TikTok Shop pages]
  AutoReviewSvc --> Skills[Skill Registry + LLM routing]
  AutoReviewSvc --> DomainQueue[Auto Review run/stage/domain outbox state]
  SocialSvc --> WorkerJobs[worker_jobs + worker_job_outbox]
  AutoReviewSvc --> WorkerJobs
  WorkerJobs --> Workers[Node worker / approved media worker runtimes]
  AutoReviewSvc --> Artifacts[(Media / Auto Review artifacts)]
  SocialAnalytics[Meta analytics sync] --> DB
  Meta --> SocialAnalytics
```

### 2.2 Data and execution boundaries

- Web application uses Drizzle definitions in [apps/web/drizzle/schema.ts](../../apps/web/drizzle/schema.ts); schema changes are represented by [apps/web/drizzle migrations](../../apps/web/drizzle).
- Social API contracts are registered from [apps/web/server/routers.ts](../../apps/web/server/routers.ts). Relevant namespaces are socialAnalytics, socialPublishing, socialAutomation, marketplaceCapture, marketplaceIntelligence, marketplaceAutoReviewReels, marketplaceAutoReviewPhotoPosts, and workerJobs.
- Social analytics uses social_pages, social_posts, social_page_analytics_daily, and social_post_analytics_snapshots.
- Product capture/market research uses marketplace_capture_sessions, marketplace_capture_assets, marketplace_products, marketplace_capture_insights, connector snapshots, and keyword discovery records.
- Auto Review has durable product-run/stage/artifact state. Existing execution also has worker jobs and a distinct Auto Review outbox lineage. Treat the former as domain state and the canonical worker job/outbox as the target execution authority for new long-running work; reconcile existing transition paths before implementation.
- apps/web/server/jobs/feature186SystemScheduler.ts and worker_job_schedule_occurrences provide reusable scheduling machinery. Social analytics daily sync and UploadPost scheduled publishing already submit work through the worker control plane.
- Social automationRules are primarily inbox/message automations (new_message, keyword_match, unread_timeout) with draft/approval/auto-send policy. They are not a content calendar or growth planner.

The repository architecture mapper was run, but it reported no API routes and no database/ORM for this monorepo. That output does not represent this app. The diagrams and findings above use targeted route/schema/service tracing instead.

## 3. Existing Capability Inventory

| Area | สิ่งที่มีจริง | ข้อจำกัดต่อ Social Growth |
|---|---|---|
| Social Analytics | socialAnalytics API: list pages, dashboard, creative performance, sync/status, violation feedback. socialAnalyticsJob.ts schedules daily 90-day sync; socialAnalyticsService.ts upserts daily page metrics and per-post snapshots. UI: /social/analytics. | ไม่มี Page DNA, content coverage horizon, recommendation explainability หรือ performance cohort ตามอายุโพสต์ที่คำนวณสำเร็จรูป |
| Facebook Page Profiles | social_provider_connections, social_pages, provider page ID/name/category, scopes, token status, publish/inbox/moderation toggles; Social Channels UI ใช้ connect/manage Page | Page identity เป็น tenant-scoped แต่ไม่มี relation ทั่วไปกับ marketplace product |
| Social Publishing | socialPublishing draft/publish/schedule/history APIs ใช้ social_posts; หน้า /social/publishing รองรับ native และ UploadPost path | มีหลาย publishing models; native schedulePublishingPost ใน source ที่ตรวจตั้งเพียง social_posts.status=scheduled และ scheduledAt ไม่พบ executor ที่ consume row นี้ ส่วน UploadPost มี due-job sweeper + canonical worker; ต้องยืนยัน native path ก่อนนำมานับเป็น guaranteed publish coverage |
| Scheduled Posts | upload_post_jobs มี status, scheduled/published timestamps, provider job result และ unique queue key; uploadPostScheduledPublish.ts ทำ scheduler sweep แล้ว worker สร้าง social.upload_post.publish | UploadPost เป็น gateway/provider job ไม่ใช่ source of truth เดียวกับ social_posts; ต้องรวมสองชุดโดยใช้ status semantics ที่ชัดเจน |
| Marketplace Catalog | marketplace_products มี source/capture, platform, IDs, title/brand/category, price, rating/review/sold counts, description/spec JSON, status; images และ price/metric snapshots แยก | ไม่มี page-level curation/rotation/exclusion; หลาย metric nullable หรือเป็นข้อความดิบและต้องรักษา freshness/provenance |
| Product Capture | REST /api/marketplace-captures/*; capture sessions/assets, normalized result, warnings, insight payloads, claim resolutions; UI capture/product detail | Capture เป็นแหล่ง evidence/product facts ไม่ใช่ข้อเสนอว่าควรโพสต์สินค้านี้บน Page ใด |
| Companion | Extension สแกน product/category หน้า Shopee/TikTok Shop, เปิด search ด้วย starter keyword, เก็บ evidence, สร้าง/ซิงก์ AI Insight และ storytelling handoff ไป backend | มีช่องรับ keyword ที่ผู้ใช้กรอกเอง แต่ยังไม่พบ handoff contract ให้ Growth ส่ง keyword hypotheses เข้า Companion โดยตรง |
| Marketplace Intelligence | connector grant/config, live Shopee MCP หรือ recorded sample, search snapshots, product metrics, keyword discoveries/clusters, watchlists, reports, capture handoff และ audit events | ค่าความนิยมมาจาก connector snapshots; cluster/opportunity เป็น derived analysis. ยังไม่มี provenance schema ร่วมกับ LLM-generated search hypotheses หรือ Page DNA |
| Auto Review Jobs / Production | marketplace_auto_review_runs, stages, run leases, attempts, provider events, outbox rows, artifacts; product-scoped run; worker jobs สำหรับงาน execution บางส่วน; jobs/workflow/review UIs | มี state หลายชั้นและบาง relation ผ่าน JSON; Growth ต้องอ่านและ reconcile ก่อนสร้าง run ใหม่ |
| Product Review | Auto Review เป็น content production สำหรับสินค้า: Product Review และ Product-Inspired modes, storyboard/full video, creative/story plans, social caption และ publishing handoff | เป็น production system ที่ควร reuse; ยังไม่มี Growth-level objective/keyword/page-context contract ครบ |
| Tips & Knowledge Commerce | shared Auto Review content modes และ Tips & Knowledge config; caption runner รองรับ topic/tone/CTA policy; handoff 303 บันทึก implementation ที่ merged แต่ยังระบุ authenticated full-video acceptance ค้าง | เป็น capability ของ Auto Review ไม่ใช่ planner; ต้องเติม context จาก Page plan โดยไม่เปลี่ยน default เดิม |
| Review Format / Drama Tie-in | Auto Review anchors รองรับ reviewFormat: drama_tie_in, review tone, storytelling structure, creative presets; Vertical Drama series มี productTieIn JSON และ optional autoReviewFacebookPageId FK | Page link อยู่ระดับ Series และ product tie-in เป็น JSON ไม่ใช่ mapping ทั่วไปแบบ Page × Product |
| Emotional Tone / Story Structure | emotion catalog, delivery/arc config, content mode แยกจาก emotion, story structure enum, UI controls และ story/scene planning | ใช้ของเดิมเป็น creative vocabulary; ห้ามสร้าง tone/story catalog ซ้ำใน Growth Layer |
| Character / Reference | vertical_drama_characters, assets/aliases/variants, series/episode association; Auto Review reference anchors/manifests และ checkpoint approval/hash | Character อยู่ภายใต้ series; product/page ที่ใช้ character ต้องมี source refs ที่ชัดก่อนเสนอ rotation |
| Skill Registry / LLM | DB skills + skill_repositories, file-backed skills, execution modes/policies, skillRegistry, skillCatalog, chat.executeSkill, fallback/router และ worker execution | ใช้ skill เฉพาะงานที่ต้องตีความ/เขียน; การนับ metric, exclusion, idempotency และ policy ต้อง deterministic |
| Scheduler / Worker / Automation | worker_jobs, attempts/events/dispatches/outbox, idempotency/active dedupe, schedule occurrences, job executor registry, audit; SocialAutomation approval queue | นำ scheduler/job APIs เดิมมาใช้; อย่าสร้าง queue/cron/automation engine ใหม่ |

แหล่งอ้างอิงหลัก: [socialAnalytics.ts](../../apps/web/server/routers/socialAnalytics.ts), [socialAnalyticsService.ts](../../apps/web/server/services/socialAnalyticsService.ts), [socialPublishing.ts](../../apps/web/server/routers/socialPublishing.ts), [socialPublishingService.ts](../../apps/web/server/services/socialPublishingService.ts), [socialAnalyticsJob.ts](../../apps/web/server/jobs/socialAnalyticsJob.ts), [uploadPostScheduledPublish.ts](../../apps/web/server/jobs/uploadPostScheduledPublish.ts), [marketplaceIntelligence.ts](../../apps/web/server/routers/marketplaceIntelligence.ts), [marketplaceIntelligenceService.ts](../../apps/web/server/services/marketplaceIntelligenceService.ts), [marketplaceCapture.ts](../../apps/web/server/routers/marketplaceCapture.ts), [Companion panel](../../apps/extension/src/panel/App.tsx), [emotionalDirection.ts](../../apps/web/shared/marketplaceAutoReview/emotionalDirection.ts), [marketplaceAutoReviewSocialCaptionSkillRunner.ts](../../apps/web/server/services/marketplaceAutoReviewSocialCaptionSkillRunner.ts).

## 4. Data Availability & Data Quality Matrix

| Data | Source / relation | Availability and quality | ใช้ได้ / ข้อจำกัด |
|---|---|---|---|
| Page identity and permissions | social_pages → social_provider_connections; tenant, provider, providerPageId, pageName, status, scopes, Page tasks | Structured, tenant-scoped; scopes/task may be absent or expired | ใช้ Page selection/readiness; อย่าถือ Page ที่เชื่อมแล้วว่า publish/insights ได้ |
| Product facts | marketplace_products, capture session/assets, image and metric snapshots | Product/owner IDs structured; price/rating/sold/review fields partly nullable, some captured as text, source confidence/freshness varies | ใช้ facts พร้อม provenance; missing metric ต้องเป็น unknown |
| Market keyword signals | connector snapshots → marketplace_keyword_discoveries and clusters | Connector/provider, query keyword, capture time, ranking/metrics/evidence | เป็น observed marketplace signal ณ เวลาที่เก็บ ไม่เท่ากับ social audience demand |
| LLM keyword ideas | Skill/LLM outputs may exist in payload/context but no unified evidence table | ไม่ควรอ้าง popular/search volume หากไม่ได้วัดจาก connector | เสนอเป็น hypothesis แยกชนิด พร้อม confidence/model/time/evidence; popularity ต้อง null |
| Product ↔ Page preference | no general product-page preference table found | ขาด | เพิ่ม control state แบบ Product global และ Product × Page |
| Page performance | social_page_analytics_daily | views/likes/engagements/follows nullable; unique page+metricDate; capturedAt | trend ได้; missing date/metric ไม่ใช่ 0 |
| Post performance | social_post_analytics_snapshots | pageId + providerPostId + snapshotDate unique; publishedAt, capturedAt, views/likes/comments/shares nullable, rawMetrics | คำนวณอายุโพสต์จาก snapshotDate−publishedAt ได้; ยังไม่มี age buckets/reporting contract |
| Social content provenance | social_posts fields + metadata; Auto Review run ID and creative metadata may be present | providerPostId, pageId, times structured; product/mode/angle often through metadata/run join | ต้องสร้าง normalized attribution read model; ห้ามเดา mode/tone/product เมื่อไม่มี ref |
| Audience feedback | social_comments body/author/createdAt; social_comment_actions action, performedByUserId, performedBySystem | แยก audience comment กับ action ของผู้ใช้/ระบบได้บางส่วน | ยังไม่มี common feedback taxonomy สำหรับ audience reaction, system inference, user correction |
| Policy / violation feedback | social analytics feedback requires source=user_evidence; creative attribution counts platform and user-evidence sources | แยก source บางกรณี | รักษา source/type; ห้ามรวม LLM classification กับ platform/user evidence เป็นข้อเท็จจริงเดียว |
| Auto Review status | run/stage/lease/attempt rows + worker jobs + social post publication state | มี status และ IDs หลายชนิด; ownership/status reconciliation ต้องทำแบบ tenant scoped | ใช้ตัดสินว่ามีงานเดิมแล้วหรือยัง; ห้ามดูเฉพาะ run status หรือเฉพาะ post row |
| Artifacts / publish identity | Auto Review artifact storage/hash, render job, social_posts.providerPostId, publishing job ID in metadata | Artifact identity มี run linkage; post/provider IDs เชื่อมผ่าน metadata/natural key ไม่ใช่ FK ครบทุกช่วง | ใช้ตรวจ staged/readiness และ join performance; ต้องบันทึก refs เพิ่มแบบ additive |
| Product sales/price life cycle | product table + price/connector snapshots | มีบาง time series และ current capture values | ใช้ freshness/rotation signal ได้เมื่อ source timestamp ชัด; ยังไม่มี lifecycle policy/rotation state |

### Null, zero, comments และ post-age

- **Unknown ≠ zero:** core analytics columns เป็น nullable และ dashboard DTO ใช้ null เมื่อไม่มีค่า; UI แสดงขีดแทนเลข การเปลี่ยนเป็น COALESCE(..., 0) ใน Growth Layer จะทำให้ความหมายเสีย
- **Metric unavailable ≠ no activity:** เก็บได้ทั้ง null metric และวันที่/โพสต์ที่ไม่มี snapshot; API ต้องส่ง availability/asOf เพิ่มถ้าต้องแยก “ไม่รองรับ”, “ยังไม่ sync” และ “ผู้ให้บริการส่งค่า 0”
- **Audience vs system:** audience body อยู่ใน social_comments; moderation/action audit อยู่ใน social_comment_actions ซึ่งมี performedBySystem; policy/user evidence มี source แยกบางเส้นทาง ไม่ควรรวมเป็น sentiment fact เดียว
- **Performance ตามอายุ:** snapshot มี publishedAt, snapshotDate, capturedAt จึงคำนวณอายุและสร้าง cohort ได้ในอนาคต แต่ปัจจุบัน sync/dashboard ไม่ได้ส่ง ready-made post-age curve และ freshness ต้องแสดงจาก capturedAt.

## 5. Data Relationship Audit

| Link ที่ต้องการ | สถานะจาก schema/code | ข้อสรุป |
|---|---|---|
| Page → Product | ไม่มี FK ทั่วไป; Series อาจชี้ autoReviewFacebookPageId, productTieIn JSON อาจมี productId | ทำได้เฉพาะบาง flow/Series; ยังใช้เป็น Page-product catalog ไม่ได้ |
| Product → Character | Product ผูกกับ Auto Review run; Character ผูกกับ Series; reference manifest/anchors เป็น JSON | ไม่มี relation แบบ product-to-character ที่เชื่อถือได้ทั่วไป |
| Character → Content Mode/Tone/Story | เก็บใน character/series context และ plan/reference JSON แยกกัน | เป็น production context; ต้องเก็บ selected IDs/versions/evidence refs ใน run |
| Content Mode → Tone → Story Structure | API anchors มี contentMode, reviewTone, emotionalDirection, reviewFormat, storytellingStructure, creativePresets | มี enum/contract reuse ได้; ไม่มี dimension ครบทุกค่าเป็น normalized tables |
| Story → Auto Review Job | Product → marketplace_auto_review_runs; run มี stage/job/project pointers; worker execution อยู่ใน worker jobs บางส่วนและ domain outbox path | link หลักมี แต่ต้อง reconcile run ID, plan revision, idempotency และ worker-job status |
| Auto Review Job → Video Artifact | artifact.runId FK → run; run มี renderJob/project/result fields | เชื่อมได้ค่อนข้างชัด; URLs/storage keys ไม่ควรเป็น identity |
| Video Artifact → Publishing Job | post metadata มี autoReviewRunId/intent and publishingWorkerJobId ใน Reel/Photo flows | เชื่อมได้ผ่าน metadata; ต้องเพิ่ม typed read model/reference contract |
| Publishing Job → Facebook Post ID | social_posts.providerPostId, UploadPost providerJobId/platformResults, Auto Review reconcile | มีได้หลาย provider identity; normalize platform + remote object ID โดยไม่เปลี่ยน raw receipt |
| Facebook Post ID → Metrics | snapshot มี pageId + providerPostId + snapshotDate; social_posts มี pageId + providerPostId | join ได้ด้วย (pageId, providerPostId) เมื่อ provider IDs ตรงกัน; ไม่มี FK และอาจไม่มี ID ถ้าต้อง reconcile |

**ข้อสรุปของ chain:** ทำ end-to-end trace ได้ในบาง Auto Review/Series paths แต่ไม่ครบทุก Page/Product และยังไม่ใช่ relational chain ที่รับประกันการวิเคราะห์ attribution ได้ จุดที่หายคือ Product × Page selection, character/product binding, structured creative context, typed publishing execution reference และ reconciliation สำหรับ post/provider IDs

## 6. Gap Analysis

1. **Page DNA:** ไม่มี versioned snapshot ที่แยก observed signals, inferred hypotheses, overrides, data window และ confidence; มี analytics และ Page metadata เป็นแหล่งให้คำนวณ
2. **Product gap/opportunity:** Marketplace Intelligence ค้นหาคำและแยก product families ได้ แต่ยังไม่เอา Page audience/performance และ product catalog มาจัดอันดับร่วมกัน
3. **Keyword research/handoff:** ใช้ connector search snapshots ได้; Companion รับ starter keyword ได้ แต่ไม่มี Growth action/handoff ID, source provenance หรือ one-time return state
4. **Lifecycle/rotation/exclusion:** Product status เป็นสถานะ catalog; ยังไม่มี pause/rotate/exclude ระดับ product และ product × page พร้อม expiry/reason/audit
5. **Recommendation policy:** ไม่มีข้อเสนอ/override state สำหรับผู้ใช้; ต้องเพิ่มเป็น advisory ห้ามทำให้ Auto Review เดิมต้องผ่าน score ใหม่
6. **Content opportunity:** Auto Review มี creative/tone/story generation แต่ไม่มีเครื่องประเมิน content gap เทียบกับ post history และเพดานความถี่ต่อ Page
7. **Auto Review context:** มี contentMode, reviewTone, emotionalDirection, reviewFormat, storytellingStructure, Creative Direction, pageDna text slot ใน staged context และ character/reference controls; ยังไม่มี versioned content objective/keyword brief ที่ผูกกับ Social Growth action
8. **Coverage:** ไม่มี read model ที่รวม scheduled rows, Auto Review run/stages, artifacts, approval, provider readiness และ active worker jobs ใน horizon 1–3 วัน
9. **Daily action center:** ไม่มี unified queue ที่แสดง “ทำอะไรต่อ”, evidence, readiness, estimated cost, CTA และ action completion
10. **Automated preparation:** existing Auto Review UI/API สามารถต่อยอดได้ แต่การ start จริงอาจทำให้เกิด LLM/media spend; ต้องแยก prepare/draft intent จาก execution ตาม policy
11. **Feedback learning:** มี analytics snapshots, comments, user evidence และ violation feedback แยกกันบางส่วน; ไม่มี outcome event ที่ผูก recommendation → override/production → publish → age-window metrics
12. **Execution reconciliation:** Social posting มีหลาย scheduler/path และ Auto Review มี domain outbox alongside worker jobs; ต้องทำ single status read model และใช้ canonical worker control plane สำหรับงานใหม่

## 7. Architecture Decision: Reuse / Extend / New

### ทางเลือก

- **แยก Content Planning/Production system ใหม่:** ปฏิเสธ เพราะจะทำซ้ำ scheduler, job state, creative pipeline, publishing และ reconciliation ที่มีอยู่
- **ทำให้ Skill/LLM เดียวตัดสินทั้งหมด:** ปฏิเสธ เพราะข้อมูลวัดจริง, unknown, policy exclusion, job idempotency และค่าใช้จ่ายต้อง deterministic/auditable
- **สร้าง Social Growth Intelligence Layer แบบ read-model + recommendation orchestration:** แนะนำ เพราะตรงกับ requirement และข้อบังคับ reuse; deterministic core อ่าน analytics/catalog/jobs แล้วใช้ Skill เฉพาะงาน hypothesis/creative explanation และส่งต่อไปของเดิม

### Reuse / Extend / New matrix

| การจัดการ | Component |
|---|---|
| Reuse | social_pages, social analytics snapshots/API, social_posts, UploadPost jobs, marketplace products/captures/insights/search snapshots, connector keyword discoveries, Companion capture/search UI, Auto Review run/staged/story/character/reference/artifact pipeline, Skill Registry/LLM execution, worker_jobs + worker_job_outbox, scheduler, audit infrastructure |
| Extend | Auto Review request/plan/anchors ด้วย optional growth context; Auto Review/read-model IDs สำหรับ plan/action; analytics attribution projection; Companion keyword receive/send surface; Social UI route/nav/locales; existing job executors เฉพาะเมื่อจำเป็น |
| New | Social Growth service/API, Page DNA snapshot contract, Product × Page policy/exclusion, evidence-tagged keyword hypotheses, daily plan/action state, coverage read model และ feedback events |
| หลีกเลี่ยง | Social Growth production pipeline, job queue/scheduler ใหม่, duplicate marketplace connector, duplicate creative/tone/story registry, hard DNA gate, analytics ที่แทน null ด้วย 0 |

## 8. Proposed Logical Data Model (ไม่ใช่ migration)

| Logical entity | คีย์/ฟิลด์สำคัญ | หน้าที่ |
|---|---|---|
| Page DNA Snapshot | tenantId, pageId, version, evidenceWindow, generatedAt, sourceWatermarks, observedJson, hypothesesJson, confidenceJson, userOverridesJson, generatorVersion | บันทึกภาพรวม Page แบบ versioned; observed และ inferred แยกโครงสร้าง |
| Product/Page Control | tenantId, productId, optional pageId, state(active/paused/excluded), snoozedUntil, reason, changedBy, updatedAt | รองรับ pause/stop ระดับ Product และ Product × Page; แยก null page เป็น product-wide scope ด้วย partial uniqueness |
| Keyword Evidence | tenantId, pageId?, productId?, keyword, sourceKind(connector/capture/LLM hypothesis/user), evidenceRef, provider, locale, capturedAt, confidence, observedPopularity nullable, status | แยก connector-measured popularity จาก LLM hypotheses; LLM row ต้องไม่มี popularity ที่แต่งขึ้น |
| Daily Plan | tenantId, pageId, localDate, timezone, revision, status, pageDnaSnapshotId, sourceWatermarks, generatedByWorkerJobId, costSummary | snapshot ของแผนราย Page/วัน; idempotent update/revision |
| Growth Action | planId, actionType, target refs, priority, rationale/evidenceRefs, expectedImpact, estimatedCost, status, idempotencyKey, expiresAt, linkedAutoReviewRunId/workerJobId/socialPostId | รายการที่ Daily Action Center ทำต่อได้ และ reconcile existing work |
| Growth Action Event | actionId, eventType, actor/source, before/after, reason, occurredAt, relatedMetricWindow | append-only feedback/override/completion evidence |

**Read model แทนตารางซ้ำ:** Planned Coverage และ Ready-to-Publish Coverage ควรคำนวณจาก source of truth ที่มีอยู่และเก็บ source watermark/summary ใน Daily Plan; อย่าสร้าง copy ของ social_posts, Auto Review jobs หรือ artifacts มาเป็นอีก ledger หนึ่ง

## 9. Proposed API Contracts

ใช้ tRPC protectedProcedure + tenant resolution + ownership checks เหมือน social routers; ทุก query ต้องยืนยัน tenant/page/product scope เดียวกัน

| Procedure | Input หลัก | Output/ผล |
|---|---|---|
| socialGrowth.listPages | none | Pages ที่ user มีสิทธิ์ + analytics/publishing readiness |
| socialGrowth.getPageDna | pageId, window, asOf? | DNA version, observed facts, hypotheses, sample size, missing/stale fields, evidence refs |
| socialGrowth.refreshPageDna | pageId, window, force? | workerJobId/status; dedupe ตาม tenant/page/window/version |
| socialGrowth.listProductOpportunities | pageId, horizon, filters? | products/keyword opportunities พร้อม provenance, confidence, product/page control state |
| socialGrowth.setProductControl | productId, pageId?, state, snoozedUntil?, reason | control record; audit event |
| socialGrowth.getDailyPlan | date, pageIds? | action list + planned/ready coverage แยกตามวัน/format/status |
| socialGrowth.recordAction | actionId, accept/skip/snooze/override/complete, reason? | action event และ current state |
| socialGrowth.createCompanionHandoff | actionId, selected keyword IDs | short-lived, tenant/user-bound handoff ref และ query list; Companion fallback เป็น copy/open search หาก extension unavailable |
| socialGrowth.prepareAutoReview | actionId, overrides? | existing run/job refs, idempotent result; หาก policy ไม่อนุญาต spend ให้คืน draft context ที่ส่งต่อหน้า Auto Review ได้ |
| marketplaceCapture.startAutoReview (existing, additive) | เพิ่ม optional versioned growthContext เช่น keywords, objective, creative direction, page DNA ref, opportunity/action ref | เก็บเป็น additive context; absent = legacy behavior เดิม |

ข้อจำกัด API: creativeDirection และ reference anchors มีอยู่แล้ว จึงไม่ควรสร้าง field ซ้ำชื่อใหม่โดยไม่ map; contentKeywords และ contentObjective เป็น optional extension ที่ต้องมี bound/validation และ default ที่ไม่เปลี่ยน behavior เดิม

## 10. Skill Architecture

1. **Deterministic service first:** Page metrics, post-age, active-job reconciliation, frequency/coverage, exclusions, dedupe และ cost caps เป็น code/service ไม่ส่งให้ LLM ตัดสินเอง
2. **Reuse existing domain skills:** Auto Review มี skill-first planning/story/caption/video prompt/reference runners; Growth ควรส่ง validated context ให้ runner เดิม
3. **เพิ่ม Skills เฉพาะที่ต้องใช้ LLM จริง:** เช่น Page DNA hypothesis summarizer หรือ content-angle generator ผ่าน registry ปัจจุบัน มี strict input/output schema, language, evidence refs, budget class และ model policy
4. **แยก evidence class:** connector/captured metrics = observed; user override = user-authored; LLM result = hypothesis. ห้ามคืน LLM keyword พร้อม search volume/popularity เว้นแต่มี connector measurement
5. **ไม่ทำ model gate:** ถ้า Skill/LLM ล้มเหลว ใช้ deterministic metrics และแสดง “ยังวิเคราะห์ไม่ได้”; Auto Review เดิมต้องเรียกได้ด้วย request เก่าและ default เดิม

## 11. UI / UX Information Architecture

เพิ่ม Social Growth เป็นหน้าใหม่ใต้ Social shell โดยไม่ซ่อน/แทนหน้าเดิม:

1. **Daily Action Center:** วันนี้/พรุ่งนี้/3 วัน, Page switcher, due/blocked/ready/ongoing actions, ปุ่ม continue ที่ชี้ไปยัง existing screen
2. **Coverage:** planned count/slots แยกจาก ready-to-publish; แสดง stale data, scheduled row, active job, final artifact และ approval/provider readiness เป็นเหตุผลที่อ่านได้
3. **Product Opportunities:** ใหม่/มีอยู่แล้ว/ควรหมุนมุมใหม่; pause/stop ระดับ product หรือ page; แสดงหลักฐานและ “ทำไมแนะนำ”
4. **Keyword Research & Companion:** verified connector signals กับ hypotheses คนละ section; เลือกคำแล้วส่ง Companion หรือคัดลอก/เปิด search
5. **Page DNA:** observed metrics, sample window, confidence/unknowns, content preferences ที่ผู้ใช้ override ได้
6. **Auto Review handoff:** content objective, keywords, creative direction; แสดง Product, Content Mode, Tone, Review Format, Story Structure, character/reference ที่ส่งต่อก่อนเริ่ม
7. **Feedback:** accept/skip/snooze/edit/mark successful พร้อมเหตุผล; แยก user feedback จาก audience comments และ system interpretation

เส้นทางปัจจุบันที่นำมา reuse: /social/channels, /social/publishing, /social/analytics, /social/automation, /marketplace-capture, /marketplace/auto-review, /marketplace/auto-review/:runId และ Marketplace Intelligence page

## 12. Daily Planning Workflow

1. Scheduler สร้าง daily plan job ต่อ tenant/page/date ผ่าน scheduler และ worker_jobs เดิม
2. อ่าน Page permissions/flags และ analytics freshness; ถ้าไม่มีข้อมูลให้เก็บเป็น unknown พร้อม reason ไม่สร้าง baseline เป็นศูนย์
3. อ่าน Product catalog, capture/connector evidence, user Product/Page controls, published posts และ post-age snapshots
4. Reconcile scheduled posts, UploadPost jobs, Auto Review runs/stages/artifacts, publication worker jobs และ provider IDs ก่อนคำนวณ slots
5. คำนวณ Page DNA แบบ deterministic; Skill สรุป hypothesis เฉพาะเมื่อข้อมูลเพียงพอและงบอนุญาต
6. คำนวณ coverage 1–3 วัน:
   - **Planned:** draft ที่ผู้ใช้ตั้งใจ, scheduled delivery, active production, scheduled Auto Review, หรือ action ที่ยอมรับแล้ว
   - **Ready-to-publish:** มี final artifact/content, approval ที่ต้องมีครบ, page/provider พร้อม, ไม่มี ambiguous publish job และอยู่ในกฎเวลา
   - ไม่รวมงานที่สถานะไม่ชัดเข้า Ready; แสดง “กำลัง reconcile/unknown”
7. สร้าง actions: import/capture product, research keyword, rotate angle, prepare Auto Review, schedule existing output, resolve readiness หรือรอ job เดิม
8. User เลือก accept/override/snooze; exclusion จะหยุด automation ตาม scope; recommendation score ไม่ block การทำเอง
9. Handoff ไป Companion หรือ Auto Review ด้วย idempotency key และ references
10. หลัง publish เก็บ provider post ID แล้ว sync analytics ตามอายุ (เช่น 1d/3d/7d/28d เมื่อ provider รองรับ) และผูก outcome กลับ action/Page DNA

## 13. Automation Boundary, Idempotency, Tenant Isolation & Cost

- **Scheduling:** เพิ่ม schedule/job types ใน scheduler เดิม; ไม่มี cron loop หรือ queue ใหม่
- **Plan idempotency:** key จาก tenant + page + local date + plan version; active dedupe key ต่อ page/window; revision ใช้แทน duplicate plan
- **Auto Review idempotency:** ก่อนสร้าง run ตรวจ action link, marketplace_auto_review_runs.idempotencyKey, matching active worker job และ existing stage/artifact; key ผูก action + page + product + creative intent/version
- **Publish reconciliation:** ก่อนส่ง provider ตรวจ social post, intent hash, publishingWorkerJobId, worker status และ provider receipt; ambiguous outcome ห้าม retry send อัตโนมัติ
- **Product exclusions:** product-wide และ page-specific controls มี precedence ที่ชัดเจน; automation ห้ามเลือก item ที่ excluded; manual override เปลี่ยน recommendation ได้ แต่ไม่ลบ exclusion โดยเงียบ
- **No new gate:** Page DNA/confidence/opportunity score เป็นคำแนะนำ; ใช้ readiness/status ของ existing Auto Review และ provider controls เท่านั้น
- **Execution boundary:** recommendation/plan เป็น read/LLM job; การสร้างภาพ/วิดีโอหรือ publish เกิดผ่าน existing Auto Review/Social Publishing worker route และ permission เดิม
- **Cost budget:** ตั้งเพดานต่อ tenant/day และต่อ action, จำกัดจำนวน LLM hypotheses, ใช้ model policy และ worker admission; แสดง estimated/actual cost; เมื่อหมดงบให้คง plan read-only
- **Tenant isolation:** ทุก entity มี tenant scope; join Page/Product/Job ต้องตรวจ tenant และ user ownership ใน service; handoff token สั้น ใช้ครั้งเดียว ผูก tenant/user และไม่เปิดเผย Page token
- **Audit:** บันทึก actor, source, evidence refs, override, recommendation version, idempotency key และ job/provider refs ด้วย domain events และ audit/worker events เดิม
- **Fallback:** API/Skill/Intelligence ล้มเหลวไม่เปลี่ยน marketplaceCapture.startAutoReview default path; Daily Action Center แสดง unavailable state และมีลิงก์ไปหน้าปัจจุบัน

## 14. Phased Development Roadmap & Acceptance Criteria

| Phase | Scope | Acceptance Criteria |
|---|---|---|
| 0 — Discovery & Architecture (เอกสารนี้) | inventory, schema/link audit, proposed contracts/model/UI/roadmap | ทุก capability อ้าง source/schema จริง; chain links ถูกทำเครื่องหมาย direct/JSON/missing; unknown ไม่ถูกเรียก zero; ไม่มี migration/pipeline mutation |
| 1 — Read Model Foundation | tenant-safe Social Growth API, analytics freshness/availability, Page DNA v1, coverage read model แบบ read-only | Page ที่ไม่มีสิทธิ์ถูกปฏิเสธ; null/0/unavailable แยกกัน; data window/asOf/confidence ชัด; แสดง active/scheduled existing work โดยไม่สร้าง job ซ้ำ; Auto Review เดิมทำงานเหมือนเดิม |
| 2 — Product/Keyword Intelligence | Page × Product opportunities, connector provenance, hypotheses, product/page controls, Companion handoff | สัญญาณ connector อ้าง snapshot/provider/capturedAt; LLM hypothesis ไม่มี popularity ปลอม; pause/exclude ทำงานทั้ง global/page; handoff bound tenant และเปิด search ที่ Companion ใช้ได้ |
| 3 — Daily Plan & Action Center | plan jobs, action lifecycle, coverage horizon 1–3 วัน, existing job reconciliation | ซ้ำวันเดียวกันไม่สร้าง plan/action/job ซ้ำ; Planned/Ready แยกและมีเหตุผล; ทุก CTA พาไป action ที่ทำต่อได้; override และ snooze มี audit |
| 4 — Auto Review Context & Preparation | optional objective/keywords/creative direction/page DNA ref; prepare-to-video-ready ผ่าน pipeline เดิม | request เก่าทำงาน; fields ใหม่ absent/null ไม่เปลี่ยน legacy result; existing run ถูก reconcile; no duplicate production; readiness ชี้ stage/gap; ไม่มี provider/video spend ก่อน policy/intent อนุญาต |
| 5 — Feedback & Controlled Automation | post-age outcomes, action feedback, DNA refresh, user-configured opt-in automation | audience/system/user feedback แยก source; cohort มี snapshot age/asOf; model update อธิบาย evidence; automation เคารพ exclusion, budget, schedule, idempotency; ปิด automation ได้ทันทีโดยไม่กระทบ manual flow |

## 15. Expected Source / Module Changes (ระยะพัฒนาถัดไป)

| Concern | Modules ที่คาดว่าจะขยาย |
|---|---|
| Schema / migration (Phase 1+) | apps/web/drizzle/schema.ts; additive apps/web/drizzle/04xx_social_growth_*.sql; tenant/index/unique constraints; ไม่แตะ production pipeline ใน Phase 0 |
| API/service | apps/web/server/routers/socialGrowth.ts; apps/web/server/services/socialGrowth/{pageDna,opportunity,coverage,planning,policy,feedback}.ts; register type ใน apps/web/server/routers.ts |
| Analytics joins | socialAnalyticsService.ts, socialPublishingService.ts, read projections สำหรับ metadata และ post-age; ไม่ copy source data |
| Marketplace/keyword | marketplaceIntelligenceService.ts, marketplaceCapture.ts router/service, shared marketplace intelligence contracts |
| Companion | apps/extension/src/panel/App.tsx, background/serviceWorker.ts, extension shared types และ Marketplace Capture REST auth; เพิ่ม handoff ที่ tenant-bound |
| Auto Review | marketplaceCapture.ts Auto Review input schemas, existing Auto Review context normalization/service, shared Auto Review contracts, caption/story planner และ Auto Review setup/workflow components |
| Skills/LLM | existing skill registry/file-backed skill, skill execution policy and worker job registration; เพิ่มเฉพาะ skill ที่ต้องสร้าง hypothesis ไม่ใช้แทน deterministic planner |
| Scheduler/jobs | feature186JobTypes.ts, jobExecutorRegistry.ts, existing scheduler/service; เพิ่ม social-growth job types ผ่าน worker_jobs + outbox |
| UI/i18n | apps/web/client/src/App.tsx, Social navigation/shell, new Social Growth page/components, apps/web/client/src/locales/{th,en}/social.json |
| Proof | route/service/schema tests, idempotency/tenant-isolation tests, UI interaction, companion contract tests, fixtures สำหรับ null/0/unknown และ post-age; authenticated UAT หลัง implementation แยกจาก Phase 0 |

## 16. Evidence Files

- Schema: [schema.ts](../../apps/web/drizzle/schema.ts), [0117 social channels migration](../../apps/web/drizzle/0117_modern_patriot.sql), [0468 analytics snapshots migration](../../apps/web/drizzle/0468_social_analytics_snapshots.sql), [0459 Series → Facebook Page](../../apps/web/drizzle/0459_vertical_drama_series_facebook_page.sql), marketplace capture/intelligence migrations in apps/web/drizzle.
- Social: [socialAnalytics router](../../apps/web/server/routers/socialAnalytics.ts), [analytics service](../../apps/web/server/services/socialAnalyticsService.ts), [publishing router](../../apps/web/server/routers/socialPublishing.ts), [publishing service](../../apps/web/server/services/socialPublishingService.ts), [social automation](../../apps/web/server/routers/socialAutomation.ts).
- Marketplace and Companion: [Marketplace Intelligence router](../../apps/web/server/routers/marketplaceIntelligence.ts), [Marketplace Intelligence service](../../apps/web/server/services/marketplaceIntelligenceService.ts), [Marketplace Capture REST routes](../../apps/web/server/routes/marketplaceCapture.ts), [capture router](../../apps/web/server/routers/marketplaceCapture.ts), [Companion app](../../apps/extension/src/panel/App.tsx).
- Auto Review/creative: [Auto Review Reels router](../../apps/web/server/routers/marketplaceAutoReviewReels.ts), [photo post router](../../apps/web/server/routers/marketplaceAutoReviewPhotoPosts.ts), [emotionalDirection.ts](../../apps/web/shared/marketplaceAutoReview/emotionalDirection.ts), [creative direction API schema](../../apps/web/shared/hyperframes/runtimeApiSchemas.ts), [staged checkpoint router service](../../apps/web/server/services/marketplaceAutoReviewStagedCheckpointRouterService.ts), [vertical drama tie-in](../../apps/web/server/services/verticalDramaProductTieIn.ts).
- Skills and workers: [skill schema](../../apps/web/drizzle/schema.ts), [skill registry](../../apps/web/server/services/skillRegistry.ts), [skill router](../../apps/web/server/routers/skills.ts), [worker scheduler](../../apps/web/server/jobs/feature186SystemScheduler.ts), [job executor registry](../../apps/web/server/services/jobExecutorRegistry.ts), [job control plane gateway](../../apps/web/server/services/jobControlPlaneGateway.ts).
- Existing related implementation records: specs/quick/303-auto-review-tips-knowledge-commerce/implementation/HANDOFF.md, specs/feature/328-smartaihub-auto-review-creative-production/implementation/HANDOFF.md, specs/feature/329-smartaihub-auto-review-emotional-direction-engine/implementation/HANDOFF.md. These are supporting context only; recheck live Git/source/evidence before using their status as acceptance proof.

## 17. Phase 0 Closure

รายงานนี้เป็น architecture/design artifact จาก source และ schema ที่ commit แล้ว พร้อมระบุ worktree overlay และข้อจำกัดที่ยังต้อง reconcile ก่อนพัฒนา Phase 1 ไม่มีการสร้างหรือแก้ migration, schema, social/Auto Review runtime, scheduler, worker pipeline หรือ production behavior

ข้อยืนยันก่อนเริ่ม implementation: ให้เริ่มจาก Phase 1 read-only foundation; สร้าง Social Growth recommendation/read model และ coverage โดย reuse source/job systems ก่อน แล้วค่อยเปิด product/keyword handoff และ Auto Review preparation ทีละ phase
