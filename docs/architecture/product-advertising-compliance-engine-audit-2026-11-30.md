# Product Advertising Compliance Engine — Architecture Audit

**สำรวจเมื่อ:** 2026-11-30
**สถานะ:** Discovery report และข้อเสนอสำหรับ SPEC; ยังไม่อนุมัติการ implement
**ขอบเขต:** source-code/registry review และเอกสารแหล่งข้อมูลทางการที่เข้าถึงได้สาธารณะ ไม่ได้เชื่อมต่อ production database, provider API หรือทดสอบสิทธิ์บัญชีจริง

## 1. สรุปผล

SmartAIHub มีชิ้นส่วนที่นำกลับมาใช้ได้แล้ว ได้แก่ marketplace capture และ product records, Auto Review stages, product tie-in สำหรับ Vertical Drama, worker jobs/outbox, typed media artifacts, social publishing และโครง rule-pack/compliance profile บางส่วนใน Auto Review แต่ยังไม่พบ **บริการกลางที่มี policy registry แบบ versioned, evidence verification, การประเมินกฎหมาย/แพลตฟอร์ม/นโยบายภายในแยกขอบเขต และ final publish gate ที่ทุกเส้นทางเรียกใช้ร่วมกัน**.

ข้อเสนอคือวาง evaluator และ versioned policy registry ไว้ใน Modular Core Hono Worker ตามขอบเขต SPEC-314/318/323 แล้วเปิด contract ผ่าน module SDK ให้ Mini Apps เรียกใช้ ส่วน Legacy `apps/web` ใช้ adapter เพิ่มเติมเพื่อรักษา pipeline เดิม การสแกนหนักใช้ `worker_jobs` + outbox/Queue และอ้างอิงไฟล์ใน artifact store เดิม ไม่สร้าง job engine หรือ artifact registry ซ้ำ

หลักการตัดสิน:

- รวมผลจากกฎหมาย แพลตฟอร์ม และ internal risk แยกกัน แล้วใช้ข้อจำกัดที่เข้มที่สุดที่ใช้กับกรณีนั้น
- LLM และการตรวจคำเป็นเพียงตัวช่วยค้นหาประเด็น ไม่ใช่ผู้ตัดสินว่าถูกกฎหมาย
- เก็บผลการจัดประเภทและสถานะหลักฐานแยกจาก severity: `CLASSIFICATION_REQUIRED` / `UNVERIFIED` / `VERIFIED`
- หากไม่ผ่าน ให้จำกัดเฉพาะ product/commercial path ที่มีปัญหา แล้วเปิดทางให้ rewrite, เปลี่ยนสินค้า, ตัด tie-in, ทำเนื้อเรื่องต่อ หรือบันทึก draft
- ห้ามปล่อยเชิงพาณิชย์เมื่อมี legal blocker, ใบอนุญาตที่จำเป็นขาด/ตรวจไม่ผ่าน หรือ final validation ใช้ไม่ได้/หมดอายุ
- ห้ามลบ artifact เดิมเมื่อ Compliance Service ล้มเหลว

## 2. วิธีสำรวจและข้อจำกัด

ตรวจ source ด้วย targeted `rg`, schema/router/service reads และ review SPEC ปัจจุบัน การเรียก architecture mapper ในเครื่องให้ผล monorepo ที่ไม่สอดคล้องกับ source จริง (เช่น entrypoint และ route inventory ผิด) จึงใช้ manual source tracing แทน ไม่ได้ใช้ mapper เป็นหลักฐาน

Repo ปัจจุบันมี working-tree changes ที่ผู้ใช้ทำไว้จำนวนมาก รวมถึงไฟล์ marketplace/Vertical Drama และ SPEC index ที่เปลี่ยนอยู่แล้ว รายงานนี้ไม่แก้หรือเขียนทับไฟล์เหล่านั้น และการตรวจ registry ทำแบบอ่านอย่างเดียว

ข้อจำกัดของหลักฐาน:

- source audit ยืนยันตำแหน่งโค้ดและ data contracts เท่าที่ตรวจพบ ไม่ยืนยันว่า provider credentials หรือ external integrations เปิดใช้งานจริงใน production
- รอบตรวจ initial ไม่พบ API ที่มีเอกสารยืนยันว่าครอบคลุมการตรวจสินค้าหรือ license รายชิ้นแบบอัตโนมัติ หมายเหตุเพิ่มเติมวันที่ 2026-11-30: ตรวจยืนยัน CKAN API ของ FDA สำหรับ catalog/DataStore metadata ได้ แต่ข้อมูลจริงบางชุดเป็นสถิติรวม ไม่ใช่การตรวจ authorization ราย SKU; ดูตาราง regulatory source ที่อัปเดตด้านล่าง
- ข้อเสนอนี้ไม่ใช่คำวินิจฉัยทางกฎหมาย และ rule set ต้องผ่านผู้รับผิดชอบกฎหมาย/นโยบายก่อนเปิดใช้งาน

## 3. Current Architecture และ source mapping

### 3.1 Runtime boundaries

| พื้นที่ | สถานะจาก source | Compliance implication |
|---|---|---|
| Legacy `apps/web` | Node/Express + tRPC + Drizzle/PostgreSQL (`smartspec`), Python backend สำหรับ moderation/social publish และ worker/media executors | เชื่อมผ่าน adapter ใน server services; ห้ามเปลี่ยน pipeline/schema เดิมแบบ breaking |
| `apps/cloudflare` | Worker ingress/queue/legacy bridge; `apps/cloudflare/src/apiRouteManifest.ts` จัด `/trpc`, `/api`, `/v1` หลายเส้นทางเป็น origin proxy | ยังไม่ใช่ Modular Core compliance implementation |
| Modular Core | source code ยังไม่อยู่ใน checkout ที่ตรวจ; SPEC-314 เสนอ Hono Core, module SDK/contracts และ independent module Workers | ให้ถือ design เป็นเป้าหมาย ไม่กล่าวอ้างว่า service มีอยู่แล้ว |
| Mini App data plane | SPEC-323 กำหนดข้อมูลธุรกิจของ Mini App แยกฐานข้อมูล/plane; Core เก็บ control-plane facts ที่จำเป็น | ไม่อ่าน DB ข้าม Mini App; ส่งเฉพาะ references/hash/decision receipt |
| Long-running work | SPEC-318 และ Auto Review ใช้ canonical `worker_jobs` + outbox/Queue | media scan งานหนักต้องใช้กลไกนี้ ไม่สร้าง queue ใหม่ |

### 3.2 Product intake, import และ metadata

| ความสามารถ | จุดใช้งานจริงที่พบ | สิ่งที่ทำอยู่ |
|---|---|---|
| Product capture extension | `apps/extension/src/content/capture/productPageScanner.ts`, `categoryScanner.ts` และ marketplace adapters | อ่าน DOM ของหน้า Shopee/TikTok Shop เพื่อ capture ข้อมูล; ไม่พบหลักฐานในเส้นทางนี้ว่าเป็น official catalog API |
| URL parsing | `apps/web/shared/marketplaceCapture.ts` | `parseShopeeProductUrl`, `parseTikTokShopUrl` และ canonicalization |
| Capture persistence | `apps/web/server/services/marketplaceCaptureService.ts` | สร้าง capture drafts, ตรวจ host/canonical product IDs และบันทึก capture evidence |
| Capture API | `apps/web/server/routes/marketplaceCapture.ts` (`/api/marketplace-captures`) | สร้าง/อ่าน capture, insights, analyze/confirm; validate host และเก็บ evidence ของ capture |
| Extraction | `apps/web/server/services/marketplaceExtractionService.ts` | heuristic + LLM gateway สกัดชื่อ ราคา หมวดหมู่ รูป รายละเอียด/claims จาก DOM และภาพ |
| Product persistence | `apps/web/server/services/marketplaceProductService.ts`; schema ใน `apps/web/drizzle/schema.ts` | สร้าง/แก้ product record หลังผู้ใช้ตรวจ/ยืนยัน |
| Capture tRPC | `marketplaceCapture` router ใน `apps/web/server/routers/marketplaceCapture.ts` | analyze/confirm/list/create/update, affiliate links, Auto Review และผลลัพธ์ staged pipeline |

ตารางหลักใน `apps/web/drizzle/schema.ts` ได้แก่ `marketplace_capture_sessions`, `marketplace_candidate_batches`, `marketplace_candidate_items`, `marketplace_products`, `marketplace_product_images`, price snapshots และ `marketplace_capture_insights`. Product row มี tenant/user, platform, source/affiliate URL, external IDs, ชื่อ/brand/shop, ราคา, commission, category, rating/sales, description/specs, raw platform payload และ cover asset. ยังไม่พบตาราง product authorization หรือ advertising-license evidence ที่มี verification lifecycle กลาง

### 3.3 Affiliate และ provider connectors

- Affiliate links อยู่ใน `marketplace_product_affiliate_links` (รวม migration 0455) และ `marketplaceCapture.updateProductAffiliateLinks`; product model ยังมี affiliate URL fields
- พบ Shopee live/product intelligence connector (`marketplaceShopeeLiveConnector.ts`) และ auth routes แต่ไม่พบ implementation ที่ยืนยันว่าเป็น Shopee Affiliate Open API client
- Extension รับ affiliate URL จาก capture/page/user payload; TikTok Shop capture มีอยู่ แต่ไม่พบ verified TikTok Shop seller/partner API client ในเส้นทางที่ตรวจ
- ดังนั้น affiliate URL ที่ถูกบันทึกต้องถือเป็น user-provided/unverified evidence จนกว่าจะตรวจ source และ authorization ได้ ไม่อนุมานความเป็นทางการจาก domain หรือ URL format

### 3.4 Auto Review และ media generation

บริการหลัก: `apps/web/server/services/marketplaceAutoReviewService.ts`, `marketplaceAutoReviewStagedPipelineService.ts`, `marketplaceAutoReviewStagedCheckpointRouterService.ts`, `marketplaceAutoReviewWorkerJob.ts` และ `apps/web/server/jobs/marketplaceAutoReviewJob.ts`. tRPC entrypoints ประกอบด้วย `marketplaceCapture`, `marketplaceAutoReviewReels` และ `marketplaceAutoReviewPhotoPosts`.

Auto Review ใช้ stages สำหรับ concept/script/storyboard, image/video/audio, captions, thumbnails/final render และ package/publish. Reusable contracts อยู่ใน `apps/web/shared/marketplaceAutoReview/contracts.ts`: `AdvertisingPolicyRulePackSchema`, `AdvertisingComplianceProfileSchema`, visual warning plans, media acceptance envelopes และ QA schema. Runtime มี preconditions เรื่อง source anchors, rule IDs, policy refs/fixtures และ replay status; profile มี pass/pass-with-warnings; claim blockers คุม paid media/render/finalize บางจุด

จุด mapping เพิ่มเติมสำหรับ generation: `apps/web/server/_core/imageGeneration.ts` เป็น image-generation seam กลาง; Auto Review orchestration และ publishable media อยู่ใน `marketplaceAutoReviewService.ts`, `marketplaceAutoReviewReelsService.ts`, `marketplaceAutoReviewPhotoPostService.ts`, `marketplaceAutoReviewSocialCaptionSkillRunner.ts` และ `apps/web/shared/marketplaceAutoReview/publishingHashtags.ts`. ให้ compliance ตรวจผลลัพธ์/metadata ณ stage เดิม ไม่แทรกตัวเองเป็น generator หรือดึง prompt/media ออกไปสร้างซ้ำ

อย่างไรก็ตาม rule pack/profile ที่พบยังผูกกับ run metadata และมี source labels ที่ระบุไว้ในโค้ด ไม่ใช่ registry กลางที่มี source verification, effective dates, lifecycle, scope, governance, evidence verification และ regression cases ที่ดูแลร่วมกันได้ จึงควรย้าย **เจ้าของ policy/evaluation contract** ไม่ใช่สร้าง Auto Review pipeline ใหม่

### 3.5 Product tie-in และ Vertical Drama

- `apps/web/server/services/verticalDramaProductTieIn.ts` ทำแผน tie-in, ตรวจ claims แบบ static, ประเมิน naturalness/audience fit, disclosure และ product references
- ใช้ `apps/web/shared/verticalDramaSeries/thaiAdCompliance.ts` ซึ่งมี category lists, disclosure strings และ Thai/English prohibited phrase patterns; `screenThaiAdCompliance()` เป็น case-insensitive substring scan
- Script/storyboard/media generation อยู่ใน `verticalDramaScriptGeneration.ts`, `verticalDramaStoryboardGeneration.ts`, `verticalDramaShotImageAction.ts`, `verticalDramaEpisodeVideoAssembly.ts`; routers อยู่ใน `verticalDramaSeries.ts`, `verticalDramaEpisodes.ts`, `verticalDramaProvider.ts`
- Image/video generation detail: `verticalDramaCharacterImageGeneration.ts` สร้างภาพตัวละคร, `verticalDramaShotImageAction.ts` จัดการภาพ shot, `verticalDramaEpisodes.ts` และ `verticalDramaProvider.ts` เป็น provider/generation route seams, `verticalDramaEpisodeVideoAssembly.ts` ประกอบวิดีโอตอน; `verticalDramaShotVideoPromptJobs.ts` และ `verticalDramaVideoMotionPromptGeneration.ts` สร้าง prompt/job input ไม่ใช่ policy checker
- Data อยู่ใน `vertical_drama_series`, `vertical_drama_episodes`, product tie-in episode tables, `vertical_drama_artifact_versions`, `vertical_drama_run_artifacts`, `vertical_drama_media_assets`
- `verticalDramaStorySafety` ตรวจความปลอดภัยเนื้อเรื่อง และ `verticalDramaVideoSafetyGate` เน้น face/character/video safety; ทั้งสองไม่ใช่ advertising-law engine

ตัว phrase scanner ควรอยู่ต่อในฐานะ signal/heuristic และ regression surface แต่ผล legal decision ต้องอาศัย policy ที่มีแหล่งอ้างอิง, ขอบเขต, evidence และผู้อนุมัติ rule

### 3.6 Artifact, moderation และ policy ที่นำกลับมาใช้ได้

ไม่มีตารางชื่อ `artifact_registry` เดียว แต่มี typed artifact stores: `library_items`, `media_assets`, `media_task_artifacts`, `auto_team_artifact_refs`, `marketplace_auto_review_artifacts`, `vertical_drama_artifact_versions` และ `vertical_drama_run_artifacts`. Compliance ควรอ้างอิง artifact ID/version/digest ของระบบเจ้าของ ไม่สร้าง artifact registry ซ้ำ

| Existing component | ใช้ทำอะไร | ไม่ควรเข้าใจว่า |
|---|---|---|
| Python `apps`/`python-backend/app/services/moderation_service.py` + `moderation_logs` | OpenAI moderation ของ request/response และ harmful-content flags | ตรวจใบอนุญาตสินค้า/คำโฆษณาไทย |
| `inference/policyAdministration.ts`, `policyResolver.ts`, `policySourceLoader.ts` | policy ของ inference provider/model และ tenant/provider eligibility | policy registry สำหรับโฆษณา |
| `socialModerationService.ts` | moderation ความเห็น/คอมเมนต์สังคมออนไลน์ | pre-publication ad-law review |
| `apps/worker-app/content-protection` | VideoSeal watermark/detection และ provenance/copyright signals | ตรวจสิทธิ์สินค้า/โฆษณา |
| `verticalDramaStorySafety`, `verticalDramaVideoSafetyGate` | safety ของเรื่อง ตัวละคร และวิดีโอ | product-advertising compliance |
| SPEC-117 | ระบุ ad profiles, product truth/evidence, claim mapping, disclosures, versioned source-attributed rules และการตรวจตั้งแต่ concept ถึง final | หลักฐานว่า shared engine ครบแล้วใน runtime |

SPEC-117 เป็นเจ้าของ requirement และ stage semantics ของ Auto Review โดยตรง ส่วน candidate นี้เสนอ shared policy/evidence service ข้าม surface และ Mini App เท่านั้น ต้อง reconcile ownership กับ SPEC-117 ก่อน implementation และห้ามย้ายหรือแทนที่ Auto Review stage owner

### 3.7 Social publish / scheduled publish

- `apps/web/server/routers/socialPublishing.ts` เปิด `.createDraft`, `.publishNow`, `.schedulePost`, `.listPosts`, `.cancelScheduledPost`
- `apps/web/server/routers/uploadPost.ts` มี `publishNow` และ `schedulePost` อีกชุด เป็น publish surface ที่ต้องผ่าน shared gate เช่นกัน
- `apps/web/server/services/socialPublishingService.ts` tenant-scopes post data; `socialPosts` schema แถวบริเวณ 24000 มี tenant/page/content/media refs/scheduled time/status
- `socialPublishGateway.ts` ส่งไป Python `/api/internal/social/publish`; Python route `python-backend/app/api/social_publish.py` รองรับ provider literals `meta`, `tiktok`, `youtube`
- Auto Review Reel/Photo Post มี service paths ที่เขียน `socialPosts` และ schedule ได้โดยตรง (`marketplaceAutoReviewReelsService.ts`, `marketplaceAutoReviewPhotoPostService.ts`)
- Caption/hashtag generation มี `marketplaceAutoReviewSocialCaptionSkillRunner.ts` และ `apps/web/shared/marketplaceAutoReview/publishingHashtags.ts`; ตรวจ caption, hashtags และ final rendered media ร่วมกับ artifact ที่จะเผยแพร่

จุด integration จึงต้องครอบคลุม `socialPublishing`, `uploadPost`, Auto Review direct writes และ scheduled dispatcher ตอน dispatch จริง มิฉะนั้นการตรวจเพียง router เดียวหรือก่อน schedule อย่างเดียวจะถูกข้ามหรือ stale ได้

## 4. Existing Reusable Components

1. Capture sessions, product records, affiliate-link rows และ extraction service
2. Auto Review stage/checkpoint architecture, rule-pack/profile/media envelope contracts และ `worker_jobs`/outbox integration
3. Vertical Drama product reference/tie-in planner, disclosure placement และ phrase-scan heuristics
4. Typed artifact IDs/versioning/digests และ media asset storage ที่มีอยู่
5. Social post model, gateway, scheduled dispatch และ tenant-scoped tRPC services
6. `moderation_service` สำหรับ content-safety signal แยกจาก legal determination
7. SPEC-117 สำหรับ normative advertising requirements; SPEC-314/318/323 สำหรับ runtime, job และ data-isolation boundaries

Reuse หมายถึงเรียก component เดิมผ่าน seam/adapter หรือเพิ่ม typed fields/contracts แบบ additive ไม่ได้หมายถึงขยายความรับผิดชอบของ moderation/inference policy ให้ตัดสินกฎหมาย

## 5. Gap Analysis

| ความต้องการ | สภาพที่พบ | ช่องว่าง |
|---|---|---|
| Product classification | มี category จาก capture/extraction | ไม่มี classification status, provenance, confidence/review contract ที่ใช้ publish gate ร่วมกัน |
| Product authorization | product metadata/raw payload | ไม่มี verified authority/registration evidence และ expiry/revocation workflow |
| Advertising license | static category/claim logic บางส่วน | ไม่มี evidence ผูกกับ category, medium, exact approved content/claim, validity period |
| Legal policy registry | source labels และ hardcoded rules | ไม่มี immutable policy version, effective period, source status, jurisdiction, governance |
| Platform policies | provider dispatch/publishing | ไม่มี versioned rule packages ที่ผูกกับ platform, format, disclosure และ scope |
| Claim detection | static phrase checks + LLM extraction/generation | semantic/contextual and multimodal coverage; keyword alone insufficient |
| Multimodal review | media QA/safety checks | ไม่มี unified OCR/frame/ASR/caption/hashtag/ad-claim result ที่ publish gate ใช้ร่วมกัน |
| AI commercial disclosure | มี disclosure concepts in Vertical Drama | ไม่พบ cross-platform AI-content disclosure policy mapping ที่ versioned |
| Safe rewrite/replacement | generation pipeline repair steps | ไม่มีข้อเสนอที่ระบุ reason/source และบังคับ rerun evaluator ก่อนใช้ |
| Final validation | บาง Auto Review checkpoint blockers | ทุก publish/schedule/direct dispatcher path ยังไม่มี shared last-mile gate ที่ยืนยันได้ |
| Audit trail | typed run artifacts/post records | ไม่มี append-only compliance assessment/findings/policy snapshot links กลาง |

## 6. Proposed Architecture

### 6.1 Responsibility boundary

```mermaid
flowchart LR
  Legacy[Legacy apps/web adapter] --> SDK[Versioned Compliance Contract]
  Modules[Mini App modules] --> SDK
  SDK --> Core[Modular Core Hono Compliance API]
  Core --> Registry[Versioned policy registry]
  Core --> Eval[Deterministic policy evaluator]
  Core --> Jobs[Canonical worker_jobs + outbox]
  Jobs --> Scan[OCR / ASR / frame / metadata scans]
  Scan --> Eval
  Legacy --> Artifacts[Existing legacy artifacts]
  Modules --> AppData[Per Mini App data plane + R2]
  Eval --> Receipt[Core minimal decision receipt]
  Eval --> Local[App-local detailed assessment and findings]
  Receipt --> Publish[Final publish gate + dispatch revalidation]
```

Core owns policy content/version/governance, the decision contract and a minimal cross-app `compliance_decision_receipts` record (tenant/app/action, artifact digest, policy version refs, decision/status, expiry and canonical `workerJobId` correlation). Each app owns detailed assessments, findings, raw evidence, media and app-level audit events. Core does not query another Mini App database. Synchronous evaluations return findings for the caller to persist locally; Core status reads expose only the minimal receipt, while detailed findings are read through the owning app. Legacy keeps its current records and uses an adapter. Modular implementation is a future target and is not present in this checkout.

### 6.2 Decision and verification model

```ts
type ComplianceDecision =
  | 'ALLOW' | 'WARN' | 'RESTRICT' | 'LICENSE_REQUIRED' | 'BLOCK';

type VerificationStatus =
  | 'CLASSIFICATION_REQUIRED' | 'UNVERIFIED' | 'VERIFIED';

type RequirementApplicability = 'APPLICABLE' | 'NOT_APPLICABLE' | 'UNKNOWN';

type PolicyScope = 'LEGAL' | 'PLATFORM' | 'INTERNAL_RISK';
```

Decision is evaluated per scope and action (for example `generate`, `publish_organic`, `publish_commercial`), not as a global project state. Aggregation chooses the strictest applicable requirement; internal risk may narrow an allowed action, never waive law/platform requirements. Missing, stale, mismatched or unavailable evidence is not `VERIFIED`. `LICENSE_REQUIRED` holds commercial publishing until required license evidence is verified against the product category, jurisdiction, medium and covered creative/content. `BLOCK` is non-overridable by rewrite or a user toggle. `RESTRICT` carries concrete conditions such as omit a claim, CTA, channel or product reference.

Applicability is a separate per-rule dimension: `NOT_APPLICABLE` is valid only when an active versioned policy determines that requirement does not apply; it does not mean evidence was verified. `UNKNOWN` (including unresolved classification) cannot authorize commercial publishing because the engine cannot establish which requirements apply. Evidence verification is required only for applicable evidence requirements; an applicable requirement with missing/stale evidence remains `UNVERIFIED` and holds commercial publish.

Non-commercial story work can proceed when a product fails commercial review, after tie-in is removed or isolated. `Limited Review Mode` is offered only when an active, human-approved legal rule explicitly permits that limited mode and its exact scope.

### 6.3 Four checkpoints

| Checkpoint | Inputs and checks | Non-blocking recovery |
|---|---|---|
| **1. Product Intake** | Existing capture/URL/extraction; classify product; check authorization evidence/source, category, expiry, jurisdiction and affiliate URL provenance. Mark `CLASSIFICATION_REQUIRED` / `UNVERIFIED` independently from imported product availability. | Continue capture/edit; request documents; replace product; remove commercial tie-in; retain product draft. |
| **2. Script & Storyboard** | Scan claims, product truth, disclosure placement, CTA, target jurisdiction/platform, script/storyboard text and references to verified product evidence. LLM proposes candidate claims only. | Safe rewrite proposal; remove specific claim/tie-in; switch to generic plot; continue story generation and save draft. Preserve prior approved versions. |
| **3. Generated Media** | OCR overlays and frames, ASR/transcript, captions/hashtags, media metadata, synthetic-content disclosure signals and final assembled media digest. Use canonical jobs for long scans. | Mark only affected asset/stage; create a new version or replacement; preserve prior artifacts; continue independent generation. |
| **4. Final Publishing** | Re-evaluate exact final artifact digests, product/license evidence, platform and policy versions, destination, ad disclosure and expiry immediately before publish and again at scheduled dispatch. | Save unpublished draft or remove commercial tie-in and revalidate. No commercial dispatch when service unavailable or receipt expired. |

### 6.4 Non-blocking failure semantics

Compliance failure must not mutate or delete the source artifact. A replacement/rewrite creates a new version with parent refs. A service outage marks the commercial assessment `UNVERIFIED`/unavailable and fails closed for commercial publish only; independent story work and noncommercial draft operations remain usable. The system should return structured blockers and allowed next actions rather than throw a generic pipeline failure.

## 7. Policy Registry and governance

Keep legal, platform and internal rules separately attributable and versioned. A policy package is immutable after publication; corrections create a new version with effective dates and supersession links.

| Registry field | Purpose |
|---|---|
| `sourceUrl`, `sourceAuthority`, `legalReference`, `sourceDigest` | Trace the primary source and exact revision reviewed |
| `policyScope` | `LEGAL`, `PLATFORM`, `INTERNAL_RISK` |
| `policyId`, `policyVersion`, `status` | Immutable package identity and draft/reviewed/active/superseded state |
| `effectiveFrom`, `effectiveUntil`, `lastVerifiedAt` | Time validity and review freshness |
| `jurisdiction`, `productCategories`, `platforms`, `mediaTypes`, `commercialContexts` | Exact applicability boundaries |
| `exceptions`, `requiredEvidence`, `decision`, `reasonCodes`, `allowedActions` | Rule result and conditions/recovery surface |
| `approver`, `reviewNote`, `supersedesPolicyVersion` | Governance, accountable human review, history |
| `regressionCaseRefs` | Deterministic fixtures and expected outcomes per policy version |

Policy publication requires source review, scope/effective-date review, regression replay, and an authorized policy maintainer. Do not use an infographic, keyword blacklist, LLM output or provider post-publish result alone to define law. Phrase matches and model classifications can open findings for review but cannot establish the legal conclusion.

## 8. Proposed logical data model

### Core control-plane policy data

- `compliance_policy_sources`: authority, canonical URL, source type, jurisdiction, legal reference, terms/access notes, digest and verification dates.
- `compliance_policy_versions`: immutable scope/version/effective period/platform/category applicability, lifecycle, approver and supersession.
- `compliance_policy_rules`: decision, reason code, trigger/evidence requirements, exceptions, permitted recovery actions, rule references.
- `compliance_regression_cases`: versioned fixture reference/hash and expected scope/decision/reason codes; avoid storing unnecessary customer PII or raw production media.

### App-owned data-plane evidence and assessments

- `product_classifications`: app-local product ref, category taxonomy/version, status, provenance, confidence/review actor.
- `product_authorization_evidence`: issuer, registration ref, product/variant/category, valid dates, source, evidence ref/hash and verification status.
- `advertising_license_evidence`: license ref/issuer, jurisdiction/category/medium, covered claims or content digest, validity, verification source/status.
- `compliance_assessments`: app-local checkpoint/action, artifact/product refs and digests, policy snapshot refs, status/decision, timestamps and Core receipt ID.
- `compliance_findings`: scope, policy/rule refs, reason code, severity, evidence refs, affected segment/asset and allowed actions.
- `compliance_rewrite_proposals`: source artifact version, proposed output ref, rationale/rule refs, user disposition and reevaluation link.
- `compliance_audit_events`: app-local append-only detailed decision/evidence/evaluator transitions. Core separately retains a minimal `compliance_decision_receipts` record and receipt-level audit; neither stores raw proof or media.

These names are a proposal, not migration declarations. Core registry and minimal receipt schemas belong to Core; evidence, detailed findings and app-level audit belong to the app's data plane under SPEC-323. Existing product/artifact/post tables remain authoritative for their current records. Compliance rows refer to existing artifacts via typed `artifactRef`, version and digest. Core receipt retention must be bounded to the approved control-plane audit requirement; detailed evidence retention/deletion follows the owning app's policy and applicable legal holds.

### Relationships

```mermaid
erDiagram
  POLICY_SOURCE ||--o{ POLICY_VERSION : supports
  POLICY_VERSION ||--o{ POLICY_RULE : contains
  POLICY_VERSION ||--o{ REGRESSION_CASE : tested_by
  PRODUCT ||--o{ PRODUCT_CLASSIFICATION : classified_as
  PRODUCT ||--o{ PRODUCT_AUTHORIZATION_EVIDENCE : supported_by
  PRODUCT ||--o{ ADVERTISING_LICENSE_EVIDENCE : licensed_by
  ARTIFACT ||--o{ COMPLIANCE_ASSESSMENT : assessed
  COMPLIANCE_ASSESSMENT ||--o{ COMPLIANCE_FINDING : yields
  COMPLIANCE_ASSESSMENT ||--o{ COMPLIANCE_AUDIT_EVENT : records
```

## 9. API contract proposal

Versioned Core API; actual route names may align with existing SPEC-314 module API conventions. Tenant, actor and module identity come from authenticated context, never trusted from request body.

| Route | Purpose |
|---|---|
| `POST /v1/compliance/checks` | Synchronous bounded intake/script/final precheck; idempotency key required |
| `GET /v1/compliance/checks/{assessmentId}` | Read minimal Core receipt/status within app + tenant scope; detailed findings are read from owning app's assessment store |
| `POST /v1/compliance/media-scans` | Admit multimodal scan through existing canonical job/outbox path; return canonical `workerJobId` |
| `POST /v1/compliance/products/{productRef}/evidence` | Register evidence refs and verification request; bytes remain app-owned |
| `POST /v1/compliance/publish-validation` | Validate exact artifact, link, platform/destination and fresh evidence; issue short-lived decision receipt if allowed |
| `GET /v1/compliance/policies` | Read active, applicable policy versions/sources for authorized consumers |
| Admin-only policy mutation API | Draft/review/activate/supersede policy versions through governance, never module/user self-approval |

Request core: `checkpoint`, `action`, `commercialIntentHint`, `jurisdiction`, `platform`, `productRefs`, optional bounded `textSegments[]`, `artifactRefs[{id, version, sha256, mediaType}]`, `evidenceRefs`, `idempotencyKey`. `commercialIntentHint` is untrusted input only. Server derives or validates commerciality from server-side product/tie-in/affiliate associations, paid/branded flags, disclosure metadata, artifact lineage and route context; ambiguous intent at final publish is `UNKNOWN` and fails closed. Server derives `tenantId`, `appId`, actor and module scope from auth. Bounded text is processed in memory and not persisted by Core; media bytes remain app-owned, and a scoped worker read grant is used only for the accepted scan job. Synchronous response: `assessmentId`, per-scope `{decision, applicability, verificationStatus}`, combined allowed actions, `reasonCodes`, source/policy version refs, required evidence, affected artifact refs/digests, `evaluatedAt`, `expiresAt`, and optional short-lived `publishReceipt`. App persists detailed findings locally; Core persists only the minimal receipt and canonical job correlation.

Callers cannot submit a trusted decision, self-assert license verification, or downgrade a commercial post by setting a request flag. The final server-side publisher validates receipt signature, tenant/app/destination/artifact digest and expiry; scheduled dispatch performs a fresh check. If any digest, link, product, destination or policy changes, invalidate the receipt. API errors and outages preserve assessment/artifact records and deny only the commercial dispatch path.

## 10. Integration points without duplicate pipelines

| Existing seam | Proposed integration |
|---|---|
| Marketplace capture and `marketplaceExtractionService` | Add classification/evidence status output after capture; keep extraction/user confirmation behavior |
| `marketplaceAutoReviewService` / staged checkpoint services | Add shared compliance assessment at existing checkpoints; reuse current stage, artifact and job identities |
| `verticalDramaProductTieIn` | Keep tie-in planner and phrase scanner; ask shared service for rules/evidence; attach product refs and allowed actions |
| Script/storyboard generation | Run text checks on produced versions, not separate generation pipeline; safe rewrite produces a new version and reruns check |
| Media image/video assembly | Send final media refs/digests to asynchronous scans using current `worker_jobs`/outbox; update affected stage/asset only |
| `socialPublishingService` + `socialPublishGateway` | Enforce validation for commercial post on publish and schedule; keep draft creation available |
| Auto Review Reel/Photo direct service paths and `apps/web/server/routers/uploadPost.ts` | Route direct publish/schedule calls through same gate, remove bypasses without replacing service flow |
| Scheduled publisher / Python dispatch | Revalidate at actual dispatch time; do not rely on approval at scheduling time |
| Modular Mini App SDK | Shared typed client, auth context, idempotency and result types; app data stays app-local |

## 11. UI/UX proposal

- Product intake shows category, source, authorization state, required document and whether commercial use is ready; import and editing stay available when evidence is incomplete.
- Findings panel groups results as **Legal**, **Platform**, and **SmartAIHub internal** with source reference/version, reason and affected segment/media.
- Each issue exposes only applicable actions: `Safe Rewrite`, `Replace Product`, `Remove Commercial Tie-in`, `Continue Story Generation`, `Save Unpublished Draft`; show `Limited Review Mode` only when a live legal rule explicitly allows it.
- Rewrite flow compares source and proposed text/media, marks the proposal as unapproved, preserves original artifact and reruns checks after user acceptance.
- Publish UI names the exact blocker, evidence needed, policy source and whether the issue is legal, platform or internal. A legal block/license requirement cannot be overridden by user acknowledgement.
- Draft state remains visible and saveable. Do not imply “approved” solely from AI confidence or a green generic moderation check.

## 12. Regulatory and platform source feasibility

Surveyed 2026-11-30. Official documentation confirms public search pages and some gated partner/platform APIs, but it does not establish a universal machine-verifiable policy API. Legal applicability depends on product category, claim, medium, target and current law; counsel/policy owner must validate each active rule.

| Source | Evidence found | API/auth/limits conclusion from reviewed public material |
|---|---|---|
| Thai FDA authorization | [FDA E-services](https://www.fda.moph.go.th/e-services) links category-specific product authorization searches. A follow-up read-only request on 2026-11-30 confirmed public CKAN `package_search`/`package_show` and valid-resource `datastore_search` endpoints respond HTTP 200 without auth. The official DataStore row fields for one product-authorization dataset are aggregate category/type/count fields. | CKAN API availability is confirmed; product-level authorization coverage is not. The [summary-pre2 dataset](https://catalog.fda.moph.go.th/th/dataset/summary-pre2) is aggregate authorization counts and says `License not specified`; it cannot verify an individual product. No complete product-level public API with coverage, matching semantics and documented rate limits was established. One sample response exposed no rate-limit headers, which is not proof of unlimited usage. Inspect each dataset terms/schema before ingestion. |
| Thai FDA advertising approval | FDA e-services list ad-license searches by category. The food division currently publishes the [2026 food advertising criteria](https://food.fda.moph.go.th/food-law/announ-fda-ads69) and its [Royal Gazette PDF](https://food.fda.moph.go.th/media.php?id=923831933513900032&name=69_Advertising.pdf), issued 27 July 2026 and posted 31 July 2026. FDA e-services list category ad-license search paths. | No public, versioned license-verification API with documented auth, record coverage or limits was found. The 2026 notice requires category/claim review before encoding. Exact license scope and validity must be manually/officially checked; a license number or product registration alone is not VERIFIED. |
| Shopee Affiliate | The official [prohibited Affiliate promotion page](https://help.shopee.co.th/portal/10/article/132895) lists jewelry with narrower appendix items, weapons, tobacco, living/dead animals, services, and powdered milk. Official [Affiliate Open API application guidance](https://help.shopee.co.th/portal/4/article/198622-%E0%B8%82%E0%B8%B1%E0%B9%89%E0%B8%99%E0%B8%95%E0%B8%AD%E0%B8%99%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B8%82%E0%B8%AD%E0%B8%9B%E0%B8%B4%E0%B8%94-Affiliate-Open-API) describes application/eligibility; [affiliate terms](https://help.shopee.co.th/portal/4/article/77257) apply. | Narrow product-category rules can be encoded for Affiliate promotion only. API access is gated by application/approval; this account's credentials and endpoint-specific rate limits remain unverified. No current client was found. Do not scrape. |
| TikTok Shop Partner API (Thailand applicability to verify) | [Partner API video precheck docs](https://partner.tiktokshop.com/docv2/page/ng0l9170) describe a video+product-anchor check, Partner app credentials/signature, creator authorization token and a per-creator daily quota. [Rate-limit docs](https://partner.tiktokshop.com/docv2/page/678e3a362dccb8030ea6f98c) describe endpoint limits/429 behavior. It checks Shop governance, not all TikTok Community Guidelines and not guaranteed final moderation. [Commercial disclosure guidance](https://support.tiktok.com/en/business-and-creator/creator-and-business-accounts/promoting-a-brand-product-or-service) requires disclosure settings for commercial promotion. | API mechanics are documented for authorized Partner applications/creators; market, endpoint and account eligibility for Thailand must be confirmed in the actual Partner account. Exact endpoint quota is authorization-dependent. It is an additional signal, never legal clearance. |
| Meta Community / branded / ads | Official [Community Standards](https://transparency.meta.com/policies/community-standards/), [Advertising Standards](https://transparency.meta.com/policies/ad-standards/) and [branded-content/partnership guidance](https://en-gb.facebook.com/business/instagram/collaborate-with-creators) describe policy and disclosure rules. [Graph API rate-limit documentation](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/) explains usage-based limits. | Public policy docs exist; no public API that returns a complete pre-publication legal/platform verdict was established. Graph API publishing access/rate limits are token/app/endpoint dependent. Branded-content labels do not substitute for legal compliance. |

Integration decision: use official sources as versioned human-reviewed policy/evidence inputs. Add connectors only when the relevant API, access terms, authentication, endpoint, rate limit, coverage and permitted retention are verified for the target account. Manual evidence entry/review remains necessary for categories without a verified API.

## 13. Security and tenant isolation

- Resolve user, tenant, module/app and action from authenticated Core context; reject caller-supplied scope mismatches.
- Policy administration is a separate role from module execution. A Mini App cannot approve its own legal rule or evidence.
- Keep raw proofs/media inside the owning app's authorized storage; Core stores minimum refs, digests, decision and policy snapshots. Avoid public/presigned URLs in durable audit.
- Namespace all assessment and evidence reads by tenant + app. Test cross-tenant and cross-app references as denied.
- Treat provider responses and extracted metadata as untrusted inputs. Escape/render safely and bound sizes, OCR/ASR cost, timeouts and retries.
- Use idempotency and stable job/evaluation IDs. Do not log tokens, full signed URLs or unnecessary personal information.
- A changed artifact/product/license/policy/destination invalidates publish authorization. Revoke/expire cached receipt on evidence expiry or policy supersession as applicable.
- Audit events are append-only; corrections create new events/assessment versions. Respect tenant retention/deletion rules while retaining legally required audit minimums under an approved policy.

## 14. Regression test plan

Implementation must add deterministic policy fixtures and integration coverage; this discovery task did not add or run tests.

1. Policy scope composition: legal/platform/internal stay separately visible; strictest applies; internal policy never waives a legal block.
2. Applicability and evidence: versioned `APPLICABLE`/`NOT_APPLICABLE`/`UNKNOWN`; only policy-supported `NOT_APPLICABLE` avoids that specific evidence requirement. Missing/ambiguous classification, mismatched product/variant/category, expired, revoked and unverifiable evidence cannot pass commercial publish.
3. License applicability: category × jurisdiction × medium × covered claim/content; license number alone is insufficient.
4. Claim findings: context, negation, paraphrase, Thai/English variants and evidence-backed claims; substring hits remain signals only.
5. Multimodal: OCR overlays and frames, ASR/transcript, captions/hashtags, metadata and assembled-media digest; changed media invalidates previous result.
6. AI commercial disclosure: per-platform content type and disclosure setting; do not infer compliance from generated-by metadata alone.
7. LLM boundary: generated/model confidence cannot authoritatively produce `VERIFIED`, legal decision or license validity.
8. Recovery: safe rewrite requires new artifact version + recheck; replace/remove tie-in opens independent story path; originals remain retrievable.
9. Service failure: commercial publish fails closed; draft save and noncommercial generation continue; no artifact deletion or broad job cancellation.
10. Publish race: immediate publish and scheduled dispatch recheck exact current hashes, policy versions, evidence expiry, destination and affiliate link.
11. Route coverage: generic `socialPublishing`, `uploadPost`, Auto Review Reel, Photo Post, retry and Python dispatch cannot bypass the shared gate.
12. Isolation/security: cross-tenant/app IDOR, unauthorized policy mutation, idempotent retries, bounded media jobs and secret-safe audit logs.
13. Regression governance: each policy version replays its fixture set before activation; source change/effective date produces a new immutable version.

## 15. Implementation roadmap (proposal)

| Phase | Work | Exit evidence |
|---|---|---|
| 0. Ownership and rule inventory | Reconcile with SPEC-117 and SPEC-314/318/323; agree on legal/platform/internal owners, initial Thai category scope and terminology | Owner map, policy source register, reviewed decision semantics; no production policy inferred |
| 1. Core contract and registry | Hono API, module SDK contract, immutable registry tables, policy lifecycle and deterministic evaluator; legacy adapter skeleton | Contract fixtures, auth/data-boundary proof, additive deployment plan |
| 2. Product evidence | App-local classification and evidence tables/projections; human verification workflow; integrate only official APIs with verified terms/access | Product/auth/license evidence state with provenance and expiry |
| 3. Generation checkpoints | Add intake, script/storyboard and media checks to existing stages; async scans via canonical jobs; targeted rewrite/replacement actions | Existing jobs/artifacts continue; unaffected story generation remains available |
| 4. Publish enforcement | Gate every generic/Auto Review publish path and actual scheduled dispatch; short-lived receipt and draft fallback | No commercial bypass; stale/failed checks block dispatch only |
| 5. Gradual rollout | Legacy adapter first; then each Modular Mini App via SDK; monitor false positives, policy freshness, latency and outage handling | Per-app enablement/rollback, audit evidence and reviewed operating metrics |

## 16. Backward compatibility and rollout

- Add tables/contracts/optional refs; do not rename/delete existing product, tie-in, artifact, job or social post schemas.
- Keep current capture confirmation, Auto Review stage IDs, Vertical Drama output paths, artifact versions and affiliate link persistence.
- Existing artifacts remain usable as drafts. At the moment a commercial publish is requested, require a fresh compliance receipt for the final exact artifact. This is a deliberate narrow gate, not a regeneration requirement.
- Existing noncommercial post publishing and story-only generation continue through their normal paths, subject to existing content safety/provider rules.
- Roll out by feature flag per surface/app only after deterministic shadow comparison and policy owner review. A flag cannot disable mandatory legal protection for commercial publishing once that scope is enabled.
- Provide reversible adapter rollout: if the service is unavailable, retain draft/generation and block only commercial dispatch; do not fall back to an unverified legacy pass result.

## 17. SPEC registry check and proposal status

Read-only check on 2026-11-30:

- `specs/_status/spec-id-registry.json` lists occupied numeric IDs through `326`, `next_safe_spec_ids` beginning with `327`, and an empty `reserved_spec_ids` list.
- `specs/_status/spec-index.json` reports 337 canonical records but is already modified in the user's working tree, so it was not edited or used to override the allocator registry.
- Existing feature directories include SPEC-325 and SPEC-326. Search did not find a canonical SPEC-327 directory; incidental matches such as source line numbers were excluded.

**This proposal intentionally has no SPEC number and reserves none.** It is stored as an unnumbered candidate; allocate from the canonical registry only after the owner accepts the proposal and the registry is rechecked at implementation handoff.

## 18. Open decisions before implementation

1. Which initial product categories and claims are in the first enforceable legal scope, and who is the qualified policy approver?
2. Which Mini App modules are first consumers, and how will the current repo/source availability affect Core ownership and sequencing?
3. Which evidence may be manually verified vs. automatically queried, with permitted source, retention, freshness and fallback rules?
4. Should platform policy revisions be refreshed manually, through provider feeds or both? Public docs alone do not establish a verdict API.
5. What constitutes commercial intent for mixed organic/product-reference content, creator affiliate links and platform-specific disclosure?
6. Which exact `socialPosts`, `uploadPost`, Auto Review and scheduled dispatcher paths own final dispatch, including retry and provider callback semantics?
7. What retention/deletion periods apply to submitted licenses, customer product data, media scan evidence and audit receipts?

These decisions are scoped to rule ownership and product semantics. They do not require replacing the current pipeline or blocking noncommercial story work.


## Regulatory-source verification update — 2026-11-30

The follow-up implementation check tested only public read endpoints and did not use credentials. The official FDA catalog's `package_search` and `package_show` returned HTTP 200 unauthenticated, and a valid `datastore_search` resource returned HTTP 200 with 54 aggregate rows. The resource metadata reports XLSX, `datastore_active=true`, and fields including product type and authorization-facility counts. `summary-pre2` is a dataset of aggregate product authorization counts with `License not specified`; it is not a product-by-SKU register. This is a useful dataset-discovery adapter candidate but not authorization verification. No rate-limit headers appeared in the sampled response; published rate-limit guarantees were not found.

The current FDA Food Division page links the 2026 criteria PDF, which records Royal Gazette issue date 27 July 2026; the web announcement is dated 31 July 2026. The PDF was retrieved read-only, but no legal rule is activated from the document alone. Product category, claim, ad medium, scope, and evidence rules require a separate reviewed policy version.

Shopee's official prohibited-affiliate article was opened and lists six prohibited promotion groups with subcategories. TikTok's current Partner Center docs state that its precheck is an authorized, quota-consuming signal for Shop governance and does not cover all Community Guidelines or guarantee a final posting result. TikTok Support explicitly requires enabling content disclosure for commercial product/brand/service promotion. These facts support narrow platform rules only. Meta's official rate-limit docs confirm token/app/use-case-dependent throttling and app-review/access tiers; no complete pre-publication policy-verdict API was found.
