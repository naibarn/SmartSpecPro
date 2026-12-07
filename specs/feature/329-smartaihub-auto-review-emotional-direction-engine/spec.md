---
spec_id: 329
semantic_id: smartaihub.auto-review-emotional-direction-engine
title: Auto Review Emotional Direction Engine
revision: R0.4
date: 2026-12-07
status: IN_PROGRESS
scope: Legacy SmartAIHub Marketplace Auto Review
relationships:
  - extends: SPEC-117 (Auto Review runtime owner)
  - complements: SPEC-328 (creative production and non-blocking quality review)
  - preserves: SPEC-327 (advertising compliance)
---

# SPEC-329 — Auto Review Emotional Direction Engine

Revision R0.4 clarifies video-prompt instruction priority alongside R0.3 cross-run idea variety and concept detail. These remain prompt instructions in the existing calls, not output validators or workflow gates.

> This additive SPEC is registered as 329 after repository inventory confirmed 328 is the latest numbered Auto Review SPEC and no 329 entry exists. It does not rewrite SPEC-117, SPEC-327, or SPEC-328.

SPEC — Auto Review Emotional Direction Engine
Product: SmartAIHub — Auto Review
Revision: R0.1 / Proposed for implementation (source brief revision 1.0)
SPEC ID: 329 (additive; allocated from the current SPEC registry)
Scope: UI, product-review and product-inspired story planning, scene direction, prompt composition, voice/video adapters, backward compatibility, non-blocking fallback, tests
Execution model: Audit → implement incrementally → test → verify on authorized DEV environment
1. Objective
ยกระดับ Auto Review จากการเลือกโทนการพูดเพียงค่าเดียว เป็น Emotional Direction Engine ที่กำกับอารมณ์ของการรีวิวสินค้าตั้งแต่ Hook จนถึง CTA และส่งต่อเจตนาทางอารมณ์ไปยังบทพูด สีหน้า ภาษากาย เสียงพากย์ ภาพ วิดีโอ และการตัดต่อเท่าที่ระบบและ provider เดิมรองรับ โดยเน้นการรีวิวแบบป้ายยาเป็นธรรมชาติ มีความหลากหลาย ดึงดูดความสนใจ และเกี่ยวข้องกับสินค้าจริง ไม่จำเป็นต้องเน้นราคา โปรโมชั่น หรือการขายตรง

ผลที่คาดหวังเป็นสมมติฐานที่ต้องวัดจากการใช้งานจริง ไม่ใช่การรับประกันยอดวิวหรือยอดขาย: เพิ่มความหลากหลายของคลิป, ลดความรู้สึกเหมือนโฆษณา, เพิ่มโอกาสให้ผู้ชมดูต่อ และสร้างความสนใจในสินค้าอย่างเหมาะสม
2. Non-negotiable: No New Blocking Guard
ข้อกำหนดนี้มีผลเหนือข้อเสนอด้าน architecture และ quality enhancement ทุกข้อใน SPEC นี้
1. Emotional Direction Engine เป็น advisory creative enrichment เท่านั้น ไม่ใช่ quality gate, compliance gate, safety gate หรือ execution prerequisite ใหม่
2. MUST NOT เพิ่ม Guard, Gate, Mandatory Approval, Mandatory Validation, hard quality threshold, preflight blocking check, human review หรือสถานะ Waiting/Blocked ใหม่เพื่อรอผลด้านอารมณ์
3. MUST NOT reject หรือ abort การสร้าง script, storyboard, image, audio, video, render, export หรือ workflow อื่นที่ทำงานได้ตามระบบเดิม เพราะ metadata อารมณ์ขาดหาย ไม่ถูกต้อง ไม่รองรับ หรือไม่ผ่านเกณฑ์สร้างสรรค์
4. MUST NOT บังคับ regenerate, retry, re-render, re-approve หรือย้อนขั้นตอน เพราะอารมณ์ไม่ตรงกับแผนหรือคะแนนคุณภาพต่ำ
5. หากไม่มี emotional plan, plan ไม่สมบูรณ์, provider ไม่รองรับ, timeout, exception, schema mismatch หรือ feature unavailable ให้เลือก fallback ทันทีและเดิน pipeline เดิมต่อ โดยไม่เพิ่ม mandatory provider call หรือ retry loop
6. ผลลัพธ์ที่สำเร็จจากขั้นตอนเดิมต้องยังใช้งานได้ตาม lifecycle เดิม แม้การประเมินอารมณ์หรือ enrichment ล้มเหลว ห้ามลบ/ซ่อน artifact ที่สำเร็จเพียงเพราะอารมณ์ไม่ตรงแผน
7. รักษา guard/compliance/security/publishing rules เดิมทั้งหมด ไม่ผ่อนหรือ bypass กฎเดิม และไม่เพิ่มกฎบังคับใหม่ภายใต้ SPEC นี้ การล้มเหลวที่ระบบเดิมไม่สามารถสร้างผลลัพธ์ได้จริงยังคงใช้ error handling เดิม; SPEC นี้ไม่ได้รับประกันความสำเร็จเมื่อ provider หรือระบบหลักล้มเหลว
8. ความผิดพลาดของ enrichment ให้บันทึก telemetry แบบ best-effort เท่านั้น ไม่เปลี่ยนสถานะ job เป็น failed และไม่เพิ่มภาระให้ผู้ใช้
9. ไม่สร้าง dependency เพิ่มที่ต้องพร้อมใช้งานก่อน workflow เดิมจะทำงานได้ ไม่เพิ่ม external service, model call หรือ orchestration step ที่เป็นข้อบังคับ
10. หากเกิด regression ที่แก้ไขไม่ได้ในรอบนี้ ให้ปิด enrichment ในเส้นทางที่มีปัญหาโดยใช้ mechanism เดิมหรือ fallback แบบ pass-through และคง workflow เดิมให้ทำงานได้ก่อน
3. Pre-implementation Audit
Codex ต้องสำรวจ repository และสถาปัตยกรรมจริงก่อนแก้โค้ด โดยไม่สมมติ path, framework, database schema, provider หรือชื่อ service จาก SPEC นี้

ตรวจสอบ:
- หน้า Auto Review และหน้าตั้งค่าอารมณ์/โทนการพูด รวมถึง Auto, template และ preset ที่มีอยู่
- enum/type/schema ที่ใช้เก็บ tone, story structure, project configuration, scene/shot, script และ generation payload
- flow ตั้งแต่ข้อมูลสินค้า → script → scene/shot → image/video/voice generation → render/export และจุดที่ tone ถูกส่งต่อจริง
- prompt builder, model adapters, provider capability, preset/template, regeneration และ retry/resume behavior
- API, persistence, import/export, queue/job lifecycle, tenant isolation และ feature flag ที่มีอยู่
- compliance guard ที่มีอยู่: รักษา behavior เดิม ห้ามแก้เพิ่มภายใต้ SPEC นี้
- baseline tests และ DEV deployment target ตาม configuration ปัจจุบัน ห้ามเดา domain หรือเปลี่ยน production routing
จัดทำ audit note ระบุ file paths ที่พบจริง, extension points, compatibility risks และ test baseline แล้วดำเนินการต่อโดยไม่รอ approval เพิ่มสำหรับงานที่อยู่ใน scope และได้รับสิทธิ์แล้ว
4. Functional Requirements
FR-01 — Expand Emotion / Tone Registry
รักษาตัวเลือกเดิมและ internal IDs เดิมทั้งหมด หากชื่อจริงแตกต่างจากภาพ UI ให้ใช้ repository เป็น source of truth. เพิ่มรายการต่อไปนี้โดยใช้ stable identifiers ตาม naming convention ของระบบ (ชื่อด้านล่างเป็น logical IDs ไม่ใช่คำสั่งให้เปลี่ยน enum เดิม)
Proposed ID	Thai display label	Creative direction
curiosity	สงสัยใคร่รู้	เปิดคำถามที่เกี่ยวกับสินค้าและค่อย ๆ ให้คำตอบ
unexpected_discovery	ประหลาดใจเกินคาด	เผยรายละเอียดหรือคุณสมบัติที่น่าสนใจโดยไม่แสดงเกินจริง
discovery	ค้นพบของดี	ชวนสังเกตจุดเด่นที่อาจถูกมองข้าม
skeptical	ไม่เชื่อจนต้องพิสูจน์	ตั้งคำถามอย่างเป็นกลางและใช้ข้อมูลหรือหลักฐานที่มี
insider_recommendation	กระซิบบอกเพื่อน	น้ำเสียงเป็นกันเองเหมือนแนะนำของให้เพื่อน
fascinated	หลงใหลในรายละเอียด	เน้นวัสดุ การออกแบบ การใช้งาน หรือคุณลักษณะที่มีข้อมูลรองรับ
playful	ขี้เล่น มีเสน่ห์	สนุกแบบมีจังหวะ ไม่ใช้มุกที่กลบสาระสินค้า
thought_provoking	ชวนคิด ชวนถกเถียง	เปิดประเด็นให้คิดโดยไม่สร้างข้อกล่าวหาหรือดราม่าปลอม
relatable	รู้สึกร่วม ตรงกับชีวิต	สะท้อนสถานการณ์ประจำวันที่สัมพันธ์กับสินค้า
relief	โล่งใจเมื่อเจอทางออก	เคลื่อนจากความไม่สะดวกไปสู่ทางเลือกที่มีข้อมูลรองรับ
sophisticated	สุขุม ดูแพง	ใช้น้ำเสียงเรียบ มีรสนิยม เน้นรายละเอียด
delight	น่ารัก ชวนเอ็นดู	สื่อความประทับใจอย่างพอดี
intriguing	น่าค้นหา มีปริศนา	เผยข้อมูลเป็นลำดับ ไม่ใช้ clickbait ที่ไม่เกี่ยวข้อง
challenge	ท้าทายให้พิสูจน์	ชวนดูการสาธิตหรือเทียบคุณสมบัติที่ตรวจสอบได้
admiration	ชื่นชมอย่างมีรสนิยม	ชื่นชมรายละเอียดที่ปรากฏจริง ไม่กล่าวอ้างเกินข้อมูล


ตัวเลือกเดิมที่ต้องรักษา: Auto, จริงใจเป็นกันเอง, ตลกขำเบา ๆ, หงุดหงิดกับปัญหา, ตื่นเต้นพลังสูง, อบอุ่นเห็นใจ, ผู้เชี่ยวชาญมั่นใจ, ตรงไปตรงมา จริงจัง (ตรวจสอบ IDs และข้อความจริงก่อนเปลี่ยน)

Registry ควรเป็น source of truth ร่วมของ UI และ prompt composer เท่าที่สถาปัตยกรรมเดิมเอื้อ ให้แยก display label ออกจาก stable ID รองรับ localization เดิม ห้ามสร้างรายการซ้ำในหลายจุดโดยไม่จำเป็น
FR-02 — Primary / Secondary Emotion
- Primary emotion: Auto หรือเลือกอารมณ์หลักจาก registry
- Secondary emotion: ไม่มี, Auto หรือเลือกอารมณ์รอง
- Manual primary/secondary เป็น creative intent ที่ควรให้ความสำคัญเหนือ category recommendation แต่ไม่เป็น gate
- หากเลือกอารมณ์ซ้ำหรือ configuration ไม่สมเหตุสมผล ให้ normalize/ใช้ค่าที่เหมาะสมแบบ best-effort ไม่ block
- เมื่อไม่มี field ใหม่ ให้ใช้ tone เดิมโดยไม่เปลี่ยน behavior ของโปรเจกต์เดิม
FR-03 — Emotional Intensity
ให้ผู้ใช้เลือก Auto หรือระดับ 0–100 (หรือ UI control ที่เทียบเท่าตาม design system เดิม) โดยค่าที่เสนอเป็น creative hint ไม่ใช่คะแนนวัดคุณภาพ
Range	Interpretation
0–25	สุขุม นิ่ง เป็นธรรมชาติ
26–50	อารมณ์ปานกลาง สนทนาได้ง่าย
51–75	มีพลังและจังหวะชัด
76–100	เข้มข้น มีพลังสูง แต่ไม่จำเป็นต้องตะโกนหรือแสดงเกินจริง


หาก Auto ให้ระบบตีความจาก tone, product, story structure, duration และ delivery style; ไม่จำเป็นต้องคำนวณค่าตัวเลขจริง หากข้อมูลไม่ครบให้ใช้ default เดิมหรือระดับปานกลางเป็น hint สำหรับ flow ใหม่เท่านั้น
FR-04 — Delivery Style
แยกอารมณ์ออกจากลักษณะการสื่อสาร โดยเสนอ Auto, เป็นธรรมชาติ, เหมือนเพื่อนคุยกัน, นักเล่าเรื่อง, พิธีกรมืออาชีพ, มีพลังแบบครีเอเตอร์ และสุขุมแบบพรีเมียม

Delivery style กำกับวิธีพูด จังหวะ ประโยค และการแสดงออก ไม่บังคับเปลี่ยน persona, voice identity, gender, language, product facts หรือ visual style เดิม
FR-05 — Emotional Arc
รองรับ Auto, อารมณ์เดียวตลอดคลิป, เปลี่ยนอารมณ์ตามฉาก, ค่อย ๆ เพิ่มความเข้มข้น, เปิดแรงแล้วค่อยผ่อนลง

Auto เลือก arc ตามโครงสร้างการเล่าเรื่องที่ผู้ใช้ตั้งไว้ ไม่ override โครงสร้างเดิม เช่น Hook → Problem → Emotion → Insight → Solution → Result → CTA, Hook → Problem → Insight → Proof → CTA, Situation → Problem → Try → Result → Fit, Before → After → Bridge, PAS และ structure อื่นที่พบจาก audit

ตัวอย่าง arc ที่ใช้ได้ตามบริบท:
- Curiosity → Discovery → Admiration → Soft CTA
- Frustration → Relatable → Relief → Soft CTA
- Skeptical → Demonstration → Unexpected Discovery → Informed CTA
- Sophisticated → Fascinated → Admiration → Soft CTA
- Playful → Curiosity → Delight → Soft CTA
ตัวอย่างเป็นคำแนะนำ ไม่ใช่ preset ที่ต้องมีทุกขั้นหรือทุกคลิป ไม่บังคับจำนวน scene หรือระยะเวลาคลิปตายตัว
FR-06 — Auto Emotion Selection
ใช้ข้อมูลที่มีอยู่แล้ว: ประเภทสินค้า, ข้อเท็จจริงสินค้า, use case, pain point, target audience (เมื่อผู้ใช้ระบุ), story structure, tone เดิม, duration, platform, template และ asset ที่มี
Category	Suggested emotion combinations
เครื่องสำอาง	Discovery + Insider recommendation / Delight
สกินแคร์	Curiosity + Skeptical / Sincerity
น้ำหอม	Sophisticated + Intriguing
เครื่องใช้ไฟฟ้า	Skeptical + Unexpected discovery
Gadget	Curiosity + Fascinated / Excitement
ของใช้ในบ้าน	Frustration + Relief / Relatable
เสื้อผ้าแฟชั่น	Confidence + Admiration / Playful
เครื่องประดับ	Sophisticated + Fascinated
สินค้าคุ้มค่า	Discovery + Unexpected discovery
ของใช้แปลกใหม่	Playful + Curiosity / Challenge
สินค้าพรีเมียม	Sophisticated + Admiration
ไม่ทราบประเภท	ใช้ tone เดิม หรือ Curiosity + Sincerity เมื่อเป็น flow ใหม่


Category mapping เป็น suggestion เท่านั้น ไม่ใช่ข้อจำกัด; ใช้ taxonomy จริงของระบบเมื่อมี ไม่เพิ่มการ classify สินค้าด้วย model call แบบบังคับ

Selection precedence สำหรับ flow ใหม่: explicit manual intent → compatible template/preset → available product/story context → deterministic default. สำหรับ legacy project ที่ไม่เปิดใช้ field ใหม่ ให้รักษา existing tone/Auto behavior ตามเดิม. ไม่เปลี่ยน tone ที่ user lock ไว้
FR-07 — Scene-level Emotional Direction
สร้าง metadata ระดับ scene/shot แบบ optional ภายในขั้นตอน script/storyboard generation เดิม ไม่เพิ่ม stage หรือ job ใหม่ที่ pipeline ต้องรอ

ตัวอย่าง scene direction:
Scene role	Emotion	Direction
Hook	Curiosity	สายตาสนใจ จังหวะเปิดประโยคสั้น ชวนดูจุดเด่นจริง
Problem	Relatable	น้ำเสียงเข้าใจปัญหา ใช้สถานการณ์ที่เกี่ยวข้องกับสินค้า
Insight	Discovery	เปลี่ยนจังหวะเล่า เผยรายละเอียดที่ตรวจสอบได้
Demo/Proof	Skeptical / Fascinated	เน้นการสาธิตจริงหรือภาพประกอบที่ระบุขอบเขตได้
Result/Fit	Relief / Admiration	สรุปความเหมาะสมจากข้อมูล ไม่สมมติผลลัพธ์
CTA	Sincerity	น้ำเสียงชวนพิจารณา ไม่กดดัน ไม่บังคับการซื้อ


Metadata ต้องผูกกับ scene ID จริง หากไม่มี ID ให้ใช้รูปแบบ mapping เดิมที่เสถียร ห้ามสร้าง scene เพิ่มหรือ reorder เพียงเพื่อให้ตรง arc. scene ที่ไม่มี metadata ใช้ prompt เดิม

รองรับ scene-level override หากมีระบบแก้ scene อยู่แล้ว; override เฉพาะฉากนั้น ไม่เปลี่ยน clip-level configuration ของผู้ใช้โดยอัตโนมัติ
FR-08 — Cross-modal Prompt Integration
ใช้จุดประกอบ prompt ที่มีอยู่จริง ส่งต่อ direction เท่าที่ provider รองรับ โดยไม่เพิ่ม required fields ใน request ของ provider
- Script: sentence rhythm, wording, hook angle, pauses, emotional transition และ CTA ที่สัมพันธ์กับข้อมูลสินค้า
- Voice/TTS: pace, emphasis, pause, prosody, emotional delivery ผ่าน instruction หรือพารามิเตอร์ที่ adapter รองรับจริงเท่านั้น; provider ไม่รองรับให้คงพารามิเตอร์เดิม ห้ามสร้าง SSML หรือ API parameter ที่ไม่มีใน provider
- Image: expression, gaze, posture, product interaction, composition ที่เหมาะกับ scene และรักษารูปลักษณ์สินค้า/ตัวละครตามระบบเดิม
- Video: acting beats, subtle gestures, expression transition, camera movement และ motion cues ที่เกี่ยวกับสินค้า โดยรักษาสัดส่วนสินค้า reference image และ continuity เดิม
- Editing: เสนอ rhythm, cut emphasis, pause และ music mood เมื่อ editor เดิมรองรับ ไม่เพิ่มขั้นตอน render หรือ audio track เป็นเงื่อนไขบังคับ
- Text overlay/caption: ปรับสำนวนให้สอดคล้องกับบทพูดเมื่อระบบรองรับ ไม่เปลี่ยนข้อมูล affiliate, link, product facts หรือ disclosure เดิม
Prompt enrichment ต้องแยกจาก factual product context และไม่ override user prompt, existing constraints หรือ provider-specific format. หลีกเลี่ยง instruction ซ้ำและความยาวเกินจำเป็น โดยใช้ budget เดิม; หากพื้นที่ไม่พอให้ละ enrichment ก่อน
FR-09 — Factual Creative Guidance (Non-blocking)
เพิ่มคำแนะนำใน creative prompt ไม่ใช่ validator หรือ guard ใหม่:
- ในโหมดรีวิวสินค้า เชื่อมอารมณ์กับสินค้าและสถานการณ์ใช้งานที่มีข้อมูลรองรับ
- เปิดรีวิวด้วย hook ที่ดึงความสนใจตั้งแต่ beat แรก โดยอิงปัญหา/ความต้องการที่เกี่ยวกับหมวดสินค้า ความต่างที่สาธิตได้ หรือข้อเท็จจริงที่มีข้อมูลรองรับ; ถ้าเลือกโทนหงุดหงิดหรือสงสัย ให้ใช้เป็นแรงดึงความสนใจแล้วคลี่คลายด้วยข้อมูลจริง ไม่สื่อว่าสินค้าหรือฉลากไม่น่าเชื่อถือโดยไม่มีหลักฐาน และเมื่อข้อมูลรองรับความเหมาะสมให้จบด้วยคำแนะนำเชิงบวกที่ชัดเจนว่าเหมาะกับใคร
- ไม่แต่งคำรับรอง ประสบการณ์ส่วนตัว การทดลอง ผลลัพธ์ before/after หรือความเห็นผู้เชี่ยวชาญขึ้นเอง
- หากไม่มีหลักฐานทดลองจริง ให้เล่าจากข้อมูลสินค้า ใช้ภาพสาธิตหรือสมมติสถานการณ์อย่างโปร่งใสตามระบบเดิม
- ไม่ใช้ความตื่นเต้นหรือความกังวลเกินข้อมูลจริง ไม่สร้างคำกล่าวอ้างเกี่ยวกับสินค้าที่ไม่มีหลักฐาน
- ไม่เปลี่ยนสัดส่วน รูปร่าง สี ฉลาก แบรนด์ หรือคุณสมบัติสินค้าเพื่อสร้างความแปลกตา
- CTA เป็นการชวนพิจารณาได้ ไม่จำเป็นต้องเน้นโปรโมชั่นหรือราคา; รักษาข้อกำหนด disclosure/affiliate ที่ระบบเดิมใช้
หากผลสร้างสรรค์ไม่ตรงคำแนะนำ ให้ใช้ lifecycle เดิม ไม่ reject, regenerate, block หรือเพิ่ม review step จากข้อกำหนดข้อนี้
FR-10 — Product-Inspired Non-Sales Content Mode
เพิ่มตัวเลือกเนื้อหาเสริมแยกจาก emotion/tone เดิม โดยค่าเดิมหรือ metadata ที่ไม่มี field นี้ยังหมายถึงรีวิวสินค้าแบบเดิม:
- `product_review`: คง flow และ prompt เดิม
- `product_inspired`: ใช้สินค้าและหมวดสินค้าเป็นแรงตั้งต้นของเนื้อหาที่ดึงความสนใจได้ เช่น ความรู้ วัฒนธรรม ไลฟ์สไตล์ ตลก สารคดี สมมติเหตุการณ์ หรือ micro-drama; เนื้อหาไม่จำเป็นต้องเป็นรีวิวหรือคำแนะนำให้ซื้อ
- ยึดประเภทสินค้าที่ชัดเจนที่สุดจากชื่อ/รายละเอียด/สเปกเป็นแกนหัวข้อของทุกแนวคิด ชื่อเรื่อง มุมเล่า สรุป และบทพูด/คำบรรยาย; คุณลักษณะข้างเคียง เช่น กลิ่นดอกไม้ เป็นหัวข้อย่อยได้เมื่อโยงกลับมาที่หมวดสินค้าเท่านั้น ตัวอย่างครีมอาบน้ำให้เล่าเรื่องการอาบน้ำ ตัวเลือกผลิตภัณฑ์ทำความสะอาดผิวกาย หรือการเลือกกลิ่นของครีมอาบน้ำ ไม่เปลี่ยนเป็นเรื่องกลิ่นดอกไม้ทั่วไป
- UI ต้องแสดงสองโหมดนี้ในตัวเลือกที่มีชื่อชัดเจนว่า “โหมดรีวิวสินค้า (Product Review)” และ “โหมด Content จากสินค้า (Product-Inspired)” พร้อมแยกป้าย/คำอธิบายจากตัวเลือกอารมณ์และโทนการพูด; แสดงโหมดที่เลือกอยู่ในสรุปหน้าตั้งค่าเพื่อไม่ให้สับสน
- ไม่เขียน product pitch หรือ purchase CTA ในโหมดนี้; หากโครงเรื่องเดิมเลือก CTA ให้ชวนติดตาม/คิด/แลกเปลี่ยนเรื่องแทนการซื้อสินค้า
- สินค้าอาจถูกกล่าวถึงหรือปรากฏในฉากที่เข้ากับเรื่องเท่านั้น โดยเป็นตัวเลือกในแต่ละฉาก และอนุญาตให้ไม่มีสินค้าในทั้งคลิปได้ หากปรากฏให้คงตัวตนและข้อเท็จจริงตาม reference เดิม
- สร้างคำแนะนำนี้ในคำขอ Story และ prompt ภาพ/วิดีโอที่มีอยู่แล้ว ไม่เพิ่ม model call, required output field, stage, scene, validation หรือ regeneration
- ใช้ metadata `contentMode` แบบ optional ในสัญญา emotional direction เดิม; ค่า unknown/missing ให้ละค่าและคงพฤติกรรม legacy
ตัวอย่างแนวคิดตั้งต้น: ลิปสติก→การเลือกสี/ความทรงจำ/มุกในชีวิตคู่; น้ำหอม→กลิ่นกับความทรงจำ; เครื่องชงกาแฟ→วัฒนธรรมการดื่ม; กระเป๋า→สิ่งของที่พก/การแต่งตัว; หุ่นยนต์ดูดฝุ่น→สัตว์เลี้ยง/บ้านอนาคต/วิธีจัดบ้าน. ตัวอย่างเป็นเพียงแนวทางความคิด ไม่ใช่เนื้อหาบังคับหรือเงื่อนไขตรวจผล
FR-11 — Creative Diversity
ลดการใช้ hook และ emotional arc ซ้ำในคลิปที่สร้างหลายครั้งสำหรับสินค้าเดียวกัน โดยใช้ seed, variant index, หรือ metadata ประวัติที่ระบบมีอยู่แล้วเมื่อเหมาะสม

สำหรับตัวเลือกแนวคิดรีวิว ให้สร้างสามแนวที่ต่างกันจริงทั้งโจทย์/สถานการณ์ hook หลักฐานหรือการสาธิต และลำดับการเล่า; ใช้ประวัติแนวคิดที่มีและ variation cue ของแต่ละงานเพื่อสำรวจมุมใหม่ โดยไม่ถือ cue เป็นข้อมูลสินค้า ไม่ใช้การเปลี่ยนคำพูด ตัวละคร หรือฉากเป็นความหลากหลายเพียงอย่างเดียว. อธิบายแต่ละแนวให้ผู้ใช้เห็นรูปแบบรีวิวก่อนเลือก: title ระบุ premise ชัดเจน, angle ระบุสไตล์และ focus, storySummary 2–4 ประโยคบอก hook สิ่งที่จะเกิด/สาธิต ข้อมูลหรือ insight และ payoff/กลุ่มที่เหมาะสม, dialoguePreview แสดงการเปิดและพัฒนาเรื่องอย่างเป็นรูปธรรม

คำแนะนำด้านความหลากหลายและรายละเอียดนี้เป็น prompt guidance ในคำขอเดิมเท่านั้น ห้ามเพิ่ม schema/required field, validator, threshold, retry, regeneration หรือขั้นตอนบังคับ; หากใช้ประวัติหรือ variation cue ไม่ได้ ให้สร้างแนวคิดจากข้อมูลปัจจุบันต่อไปตาม flow เดิม

FR-12 — Video Prompt Instruction Priority
คำสั่ง “ไม่แสดง subtitle และไม่มีการขยับปากพูดพร้อมกัน” ต้องอยู่ช่วงต้นสุดของ video prompt และใช้ภาษาตาม prompt language โดยให้ขยับปากเฉพาะผู้พูดในบรรทัดปัจจุบัน ส่วนผู้ฟังปิดปาก คงโครงสร้างบทพูดและการสร้างวิดีโอเดิม

คำสั่งนี้เป็นเนื้อหาใน prompt เท่านั้น ห้ามเพิ่มการตรวจสอบผลลัพธ์ การ regenerate หรือ guard ใหม่ หากประกอบ prompt หรือระบุภาษาไม่ได้ ให้ใช้กระบวนการเดิมต่อไป

Variation dimensions: emotion combination, opening angle, emotional transition, delivery style, pacing, CTA phrasing. ห้ามสุ่ม product facts, persona ที่ถูก lock, platform settings หรือ visual identity ที่ผู้ใช้กำหนด

การ regenerate เฉพาะ scene ให้คง creative configuration หลักเดิม; regenerate ทั้งคลิปให้ใช้ behavior เดิมในการเลือกว่าจะสร้าง variant ใหม่หรือ reuse. หากไม่มีประวัติ ให้เลือกได้จากข้อมูลปัจจุบัน ไม่บังคับ query หรือสร้างฐานข้อมูลใหม่เพื่อ diversity
5. UI / UX
ปรับส่วนตั้งค่าเดิมโดยไม่เพิ่ม wizard หรือขั้นตอนที่ผู้ใช้ต้องผ่าน
- แสดง Primary Emotion ต่อจากชื่อเดิม หรือใช้ชื่อ “อารมณ์หลัก / โทนการพูด” เพื่อให้เข้าใจง่าย
- ใช้ select/searchable picker หรือ chip ตาม component system จริง เพื่อลดการ scroll จากรายการที่เพิ่มขึ้น โดยจัดกลุ่ม: ธรรมชาติ, ชวนสนใจ, สร้างความรู้สึกร่วม, พลัง/ความสนุก, สุขุม/พรีเมียม, พิสูจน์/วิเคราะห์
- เพิ่ม Advanced Emotional Direction แบบพับได้: Secondary Emotion, Intensity, Delivery Style, Emotional Arc
- ตั้งค่า Auto ได้โดยไม่ต้องแตะ advanced options; ไม่มีปุ่ม Apply หรือ Confirm เพิ่มที่จำเป็นต่อ generation
- แสดงคำอธิบายสั้น ๆ ของแต่ละ tone และตัวอย่างประโยคที่เป็นแนวทาง ไม่อ้างว่าเป็นผลทดลองจริง
- หากมี scene editor ให้แสดง emotion และ intensity แบบ optional พร้อมแก้ไขราย scene; ไม่บังคับเปิด editor
- ใช้ mobile responsive, light/dark/theme เดิม, accessibility และ keyboard interaction ตาม design system
- รักษา story structure selector และตัวเลือกเดิมแยกจาก emotion; ไม่ซ่อนหรือลบตัวเลือกเดิม
- ห้ามเพิ่ม warning modal, error banner หรือ disable generate button เนื่องจาก emotion plan ไม่พร้อม อาจแสดงข้อมูล non-interruptive เฉพาะที่เป็นประโยชน์และไม่ก่อให้เกิดภาระ
6. Logical Data Contract
ตัวอย่าง TypeScript ต่อไปนี้เป็น contract เชิงแนวคิด ต้องปรับให้เข้ากับ types, serialization และ naming convention จริง ไม่ใช่คำสั่งให้สร้าง schema ใหม่โดยไม่สำรวจ
type EmotionalDirectionConfig = {
  primaryEmotion?: string; // stable registry id or 'auto'
  secondaryEmotion?: string | null; // null = none; 'auto' = infer
  intensity?: number | 'auto';
  deliveryStyle?: string;
  emotionalArc?: string;
};

type SceneEmotionDirection = {
  sceneId: string;
  emotion?: string;
  intensity?: number;
  narrativeBeat?: string;
  expression?: string;
  gesture?: string;
  voiceDirection?: string;
  visualDirection?: string;
  editDirection?: string;
};

type EmotionalDirectionPlan = {
  version: 1;
  primaryEmotion?: string;
  secondaryEmotion?: string | null;
  deliveryStyle?: string;
  emotionalArc?: string;
  scenes?: SceneEmotionDirection[];
};
Persistence rules:
- ใช้ project/template/scene metadata หรือ JSON extension point เดิมก่อนพิจารณา migration
- ทุก field ใหม่ optional; absence ไม่เท่ากับการเปิดใช้ engine ย้อนหลัง
- Existing tone field และ enum values เดิมต้องอ่าน/เขียน/โหลดได้ตามเดิม
- Unknown value จาก client รุ่นใหม่หรือ preset เก่าให้ degrade gracefully ภายใน enrichment ไม่ทำให้ request ที่เดิมใช้ได้ล้มเหลว
- Normalize intensity แบบ best-effort เช่น clamp 0–100; หากผิดรูปแบบให้ละค่า ไม่ reject เพราะ field นี้
- ห้ามทำ destructive migration, reset project, re-save artifacts เก่า หรือบังคับ backfill. หากต้อง migration จริง ให้ additive/nullable และ compatible กับ client/worker รุ่นเดิม
- Persistence ต้องใช้ tenant/project authorization เดิม ไม่สร้าง cross-tenant access
- ไม่จำเป็นต้องส่ง metadata ใหม่ให้ provider โดยตรง; ใช้ adapter เพื่อแปลงเฉพาะส่วนที่รองรับ
Example configuration:
{
  "primaryEmotion": "curiosity",
  "secondaryEmotion": "unexpected_discovery",
  "intensity": 65,
  "deliveryStyle": "natural",
  "emotionalArc": "scene_based"
}
7. Architecture / Pipeline
รักษา canonical workflow, job IDs, scene IDs, status transitions, retry policy และ artifact lifecycle เดิม
```mermaid
flowchart TD
  A[Existing product context + existing settings] --> B[Existing script / storyboard generation]
  B --> C[Existing generation payload]
  C --> D[Existing image / voice / video adapters]
  D --> E[Existing render / export / publishing flow]
  X[Optional emotional intent and scene metadata] -. best-effort enrichment .-> B
  X -. supported creative hints only .-> D
```
หลักการสำคัญ: กล่อง Emotional Direction ไม่ใช่ stage ที่ pipeline ต้องรอให้เสร็จก่อน เส้นหลักทำงานได้เมื่อไม่มี enrichment

เสนอ module responsibilities (ใช้ตำแหน่ง/ชื่อจริงของ repo):
- Emotion registry: stable IDs + localized labels + creative descriptions
- Direction resolver: pure/local best-effort resolution จากข้อมูลเดิม
- Prompt enrichment adapter: merge optional creative direction กับ prompt เดิม
- Scene metadata mapping: map เฉพาะ scenes ที่มี direction
- Capability mapping: reuse existing provider capabilities
- Telemetry: optional best-effort events ผ่าน mechanism เดิม
Implementation guidance:
1. ใช้ synchronous/pure local logic สำหรับการ resolve ที่ทำได้ ไม่สร้าง blocking network dependency
2. หากต้องให้ AI วาง emotional plan ให้รวมใน request สร้าง script/storyboard เดิมโดยไม่เปลี่ยน required output contract ของ artifact เดิม
3. หาก structured output/schema ของ model ไม่สามารถเพิ่ม optional metadata โดยไม่เสี่ยงทำให้ผลหลัก parse ไม่ผ่าน ให้เก็บ direction แยกแบบ local หรือใช้ prompt-only enrichment; ห้ามเปลี่ยน schema แบบที่ทำให้ script เดิมสร้างไม่สำเร็จ
4. ไม่สร้าง emotional planning call เพิ่มเป็น prerequisite และไม่เพิ่ม quota/budget reservation บังคับ
5. Error containment ต้องครอบคลุมเฉพาะ enrichment ไม่กลืน exception ของ core generation หรือปิดบังความผิดพลาดเดิม
6. ไม่ต้องสร้าง Durable Object, Workflow, Queue, worker, database หรือ microservice ใหม่เพื่อ feature นี้ เว้นแต่ reuse โครงสร้างเดิมโดยไม่เพิ่ม dependency บังคับ; ให้ prefer extension ที่เล็กที่สุด
7. หากมี feature flag framework ให้ reuse เพื่อ rollback ได้ แต่ไม่ทำให้ flag service เป็น dependency ใหม่; หากไม่มี ให้ใช้ optional config/passthrough ตาม architecture เดิม ไม่สร้าง platform-wide framework ใหม่
Illustrative pseudocode (not a prescribed implementation):
const basePrompt = buildExistingPrompt(context);
let effectivePrompt = basePrompt;
try {
  if (hasApplicableEmotionalIntent(context)) {
    const hint = resolveEmotionLocally(context);
    const enriched = tryComposeCreativeHint(basePrompt, hint, capabilities);
    if (enriched) effectivePrompt = enriched;
  }
} catch (error) {
  // Telemetry is best-effort: it does not throw or delay generation.
  // Base prompt remains usable.
  recordBestEffortEnrichmentEvent(error);
}
return runExistingGeneration(effectivePrompt, existingOptions);
recordBestEffortEnrichmentEvent ในตัวอย่างต้องมี no-throw behavior. หากไม่มี mechanism ที่ปลอดภัยให้ละ telemetry ก่อน. Core generation errors ใช้ behavior เดิม
8. Optional Observability & Learning
หากระบบมี analytics อยู่แล้ว ให้เพิ่ม metadata แบบ optional เช่น primary/secondary tone, arc, delivery, intensity bucket, template version, variant, supported modalities, enrichment applied/fallback reason

ใช้ aggregate metrics ที่มีจริง: watch time, retention, completion, shares, affiliate CTR และ conversion เมื่อมีข้อมูลที่ได้รับอนุญาต. ห้ามถือ engagement เป็นสาเหตุจาก emotion โดยไม่มีการควบคุมปัจจัยอื่น; ใช้การทดลอง A/B หรือ comparison ที่คำนึงถึงสินค้า, audience, duration และช่วงเวลาเมื่อทำได้
- ไม่ต้องสร้าง platform integration, dashboard หรือ analytics pipeline ใหม่เป็นเงื่อนไขส่งมอบ
- Missing analytics ไม่ block generation, export, publishing หรือ feature rollout
- Auto selection อาจใช้สถิติในอนาคต แต่ต้องเป็น recommendation แบบ optional ไม่เพิ่ม minimum sample gate ให้ workflow
- ไม่บันทึก credentials, raw secrets หรือข้อมูลข้าม tenant
9. Backward Compatibility / Failure Matrix
Situation	Fallback behavior
Legacy project/preset ไม่มี field ใหม่	ใช้ tone/prompt/lifecycle เดิม
User เลือก Auto และไม่ตั้งค่า advanced ใน flow ใหม่	เลือก direction แบบ best-effort หรือใช้ Auto เดิม
Manual tone เดิม	คง intent เดิม ไม่ override ด้วย category mapping
Unknown tone / invalid optional metadata	ละค่า ใช้ existing tone/default ไม่ reject request ที่เดิมใช้ได้
Emotion resolver throws	ใช้ base prompt และดำเนินงานต่อ
AI ไม่คืน scene emotion metadata	ใช้ script/storyboard ที่สำเร็จและดำเนินงานต่อ
Optional metadata malformed	แยกละเฉพาะ metadata ไม่ invalidate ผลหลัก
Provider ไม่รองรับ expressive TTS/video direction	ใช้ provider parameters/prompt เดิม
Direction ทำได้เพียงบาง scene/modality	ใช้ส่วนที่รองรับ ส่วนอื่นทำตามเดิม
Emotion plan timeout/unavailable	ไม่รอ call เพิ่มที่เป็น prerequisite; ใช้ผลเดิมที่มี
Creativity/quality ไม่ตรงแผน	ไม่บังคับ retry/review/regenerate
Telemetry failure	ไม่เปลี่ยน job status และไม่ block
Feature rollback	ปิดเฉพาะ enrichment; project/assets เดิมใช้งานต่อ
Existing compliance rejection / core generation failure	ใช้การจัดการเดิม ไม่ bypass และไม่เพิ่มข้อบังคับใหม่
Resume/retry job เดิม	ใช้ persisted settings เดิมเท่าที่มี ไม่เพิ่ม stage บังคับ


10. Verification plan
เกณฑ์เหล่านี้เป็น software development / acceptance tests ไม่ใช่ runtime quality gate ของ Auto Review
10.1 Unit tests
- Registry: IDs ไม่ซ้ำ, labels ถูกต้อง, tone เดิมยัง resolve ได้, new tone mapping ใช้งานได้
- Resolver: Auto/manual precedence, missing values, unknown values, invalid intensity, duplicate emotions, category suggestions และ legacy mode
- Arc mapping: scene IDs จริง, partial plan, no scene, single-scene และ variable-duration content
- Prompt composition: base prompt คงเดิมเมื่อ absent/disabled/failure; preserve factual product/user context; optional instructions ไม่ซ้ำและไม่เกิน budget เดิมโดยไม่จำเป็น
- Provider capability: unsupported hints ไม่เพิ่ม unknown API fields
- Fault injection: resolver/prompt enrichment/telemetry exception ต้องไม่ทำให้ core invocation หายไปหรือเพิ่ม retry
10.2 Integration tests
- Legacy project/preset/API payload → generate ด้วย contract เดิม
- New manual primary + secondary + intensity → script/scene/provider hints ตามที่รองรับ
- Auto → end-to-end โดยไม่ต้องกรอก advanced settings
- Missing/malformed emotional metadata → script และ artifacts เดิมเดินต่อ
- Provider unsupported feature → generation ตาม adapter เดิม
- Existing compliance behavior ไม่เปลี่ยน และไม่มี guard ใหม่
- Retry/resume/regenerate/export/publish ใช้ lifecycle เดิม
- Tenant isolation และ serialization compatible ตาม baseline
- ตรวจจำนวน mandatory model/provider calls และ job stages: feature นี้ไม่เพิ่ม prerequisite call หรือ stage
10.3 UI / E2E
- Mobile และ desktop: เลือก tone ใหม่/เดิมได้, Advanced พับได้, save/load template ได้
- Existing project เปิดแล้วตั้งค่าเดิมยังอยู่
- Generate CTA ไม่ถูก disable เพียงเพราะไม่เลือก secondary/intensity/arc หรือ metadata ไม่พร้อม
- Scene editor (ถ้ามี) แก้เฉพาะ scene และ generate ต่อได้ตามเดิม
- ทดสอบตัวอย่างสินค้าจริงหรือ fixture ที่ได้รับอนุญาต อย่างน้อยกลุ่มเครื่องสำอาง, ของใช้ในบ้าน, gadget, สินค้าพรีเมียม โดยตรวจความหลากหลายเชิงสร้างสรรค์ ไม่ใช้คะแนนคุณภาพเป็น pass/fail runtime
10.4 Definition of Done
- [ ] Audit มี file paths และ architecture ที่พบจริง
- [ ] ตัวเลือกเดิมคงอยู่ และตัวเลือกใหม่ใช้งานได้ผ่าน UI/API ที่เกี่ยวข้อง
- [ ] Primary, Secondary, Intensity, Delivery, Arc ใช้งานได้แบบ optional
- [ ] โหมดขยายแนวคิดจากสินค้าใช้งานได้โดยไม่ทำให้สินค้าต้องปรากฏทุกฉากหรือเปลี่ยนเรื่องให้เป็นการขาย
- [ ] Script/storyboard และ scene metadata ส่งต่อ direction ได้ใน provider ที่รองรับ
- [ ] Missing/invalid/unsupported enrichment ไม่ block core workflow
- [ ] ไม่มี guard, gate, approval, mandatory regeneration, mandatory extra model call หรือ runtime blocking validation ใหม่
- [ ] Existing compliance/security และ workflow behavior ไม่เปลี่ยน
- [ ] Legacy projects/templates/artifacts เปิดและใช้งานได้
- [ ] Relevant baseline, unit, integration และ UI tests ผ่าน หรือรายงานข้อจำกัดจริงพร้อมหลักฐาน
- [ ] DEV verification ทำบน environment ที่ได้รับอนุญาตและยืนยันจาก config จริง หากไม่มีสิทธิ์/credential ให้รายงานว่าไม่ได้ verify ไม่อ้างว่า deploy สำเร็จ
- [ ] ส่ง implementation summary, changed files, test evidence, known limitations และ rollback steps
11. Implementation Sequence
Phase A — Audit + baseline: สำรวจ flow จริง, ระบุ source-of-truth, run relevant tests, บันทึกข้อจำกัดและ extension points

Phase B — Registry + UI + optional contract: เพิ่ม tones และ advanced options แบบ backward-compatible; reuse storage และ component เดิม

Phase C — Prompt/scene integration: local resolver, script/storyboard hint, scene-level directions และ capability-aware adapters; ไม่เพิ่ม stage/call บังคับ

Phase D — Resilience + diversity: fallback paths, deterministic variations ตามข้อมูลที่มี, optional telemetry, fault injection

Phase E — Verification: regression tests, mobile/desktop, DEV smoke และ generation evidence ที่ทำได้ด้วยสิทธิ์/งบเดิม; ไม่สร้างค่าใช้จ่ายหรือ production rollout ที่ไม่ได้รับอนุญาต

ทุก phase เป็นลำดับงานพัฒนา ไม่ใช่ gate ใหม่ใน runtime. ไม่ต้องขอ approval เพิ่มระหว่าง phase สำหรับการแก้ไขใน scope ที่ได้รับอนุญาตแล้ว
12. Out of Scope
- สร้าง compliance system, content moderation, approval service หรือ safety rules ใหม่
- เปลี่ยน Affiliate API, catalog, link, publishing policy หรือระบบโพสต์เดิม
- เปลี่ยน video generation provider หรือบังคับใช้โมเดลใหม่
- สร้าง emotion scoring model, mandatory evaluator, automatic rejection หรือ regeneration loop
- สร้าง orchestration platform ใหม่, เปลี่ยน tenant model, database split หรือย้าย production environment
- รับประกัน CTR, watch time, conversion หรือ viral performance
13. Codex Execution Instruction
อ่าน AGENTS.md และ repository instructions ที่เกี่ยวข้องก่อนเริ่มงาน จากนั้นใช้ SPEC นี้เป็น requirement สำหรับการพัฒนา Auto Review จริง ไม่ใช่แค่สร้างเอกสารหรือ mockup. สำรวจ codebase เพื่อค้นหาจุด implement ที่เหมาะสมและเก็บ baseline ก่อนเปลี่ยนโค้ด. จัดสรร SPEC ID ตาม governance จริง และรักษา frozen specs.

ดำเนินการ Phase A–E ต่อเนื่องภายในสิทธิ์ที่ได้รับอนุญาต โดยเน้นแก้ไขให้ครบทั้ง UI, persistence/API, prompt generation, scene direction และ provider adapters ที่มีจริง. Reuse ระบบเดิมให้มากที่สุด. หาก provider หรือส่วนใดไม่รองรับ ให้ใช้ fallback เดิมและดำเนินการส่วนที่เหลือต่อ. ห้ามสร้าง mock success หรือรายงาน test/deploy ที่ไม่ได้ทำจริง.

Absolute implementation constraint: Do not introduce any new runtime blocking guard, gate, approval, mandatory validation, quality threshold, required regeneration, required model call, or prerequisite pipeline stage for emotional direction. Emotional direction is optional, best-effort creative enrichment. Preserve all existing compliance, security and core error handling. A failure in enrichment must not prevent any operation that the existing workflow could otherwise complete.

## 14. Numbered acceptance requirements

- **AC-329-01** — Keep every existing Auto Review tone ID and choice, add the requested stable emotion IDs from one shared registry, and expose the optional content mode separately from Primary Emotion, Secondary Emotion, Intensity, Delivery Style, and Emotional Arc in the existing setup screen.
- **AC-329-02** — Accept and persist the new configuration as optional run metadata using the existing `referenceAnchors`/JSON metadata contract; do not require a schema migration or rewrite legacy runs.
- **AC-329-03** — Resolve Auto and scene directions with local deterministic logic from available product/story context. Bind optional scene metadata to real shot IDs and do not add or reorder scenes.
- **AC-329-04** — Add concise direction to the existing script/storyboard and image/video prompt composition. Product-inspired mode must allow scenes with or without the product and must not become a product sales pitch. Reuse the existing script request and prompt budgets; use voice/video adapter controls only when already supported.
- **AC-329-05** — On missing, malformed, unknown, unsupported, timed-out, or throwing emotional enrichment, use the current prompt and current workflow behavior. Fault-injection evidence must show that core generation continues and no EDE retry or provider call is added.
- **AC-329-06** — Preserve old clients, presets, projects, retries, resumes, and artifacts when optional fields are absent or unknown; preserve all existing compliance, security, publishing, tenant, and provider failure behavior.
- **AC-329-07** — Regression, integration, UI, and fault-injection checks must prove that EDE adds no runtime guard, gate, approval, mandatory validation, quality threshold, prerequisite stage, mandatory model/provider call, or emotion-triggered regeneration.
- **AC-329-08** — Verify the implementation on the registered `legacy-debian-dev` target (`smartaihub.app`, Debian `smartspec-web.service`, port 3000) using the existing Linux release controller; do not route this change through Cloudflare or the future production target.
- **AC-329-09** — Add `product_inspired` as an optional content mode separate from emotion/tone. The UI visibly distinguishes and summarizes Product Review vs. Content from Product. It treats the product/category as a creative seed for engaging non-sales stories or useful topics; product mention/appearance is optional per scene (including no appearance across the whole clip), legacy default remains `product_review`, and all behavior is best-effort with no new gate, model call, stage, or regeneration.
- **AC-329-10** — `product_inspired` ideas and scripts stay anchored to the broad category inferred from the clearest product type in existing product facts; an adjacent attribute cannot replace the category as the central topic. In `product_review`, existing prompts request a strong, truthful first-beat hook and a clear positive audience-fit recommendation when supported by supplied facts, without default distrust framing, invented claims, or workflow gates.
- **AC-329-11** — Concept selection presents three materially distinct options; uses an existing per-run variation cue and any available concept history to reduce repeats across runs; gives each option a concrete premise, specific angle, a 2–4 sentence story summary, and a dialogue preview that shows the idea's development. This remains prompt-only guidance in the existing call with no schema addition, validation, threshold, retry, regeneration, or blocking behavior.
- **AC-329-12** — Auto Review video prompts begin with a language-matched equivalent of “ไม่แสดง subtitle และไม่มีการขยับปากพูดพร้อมกัน”; only the active speaker moves their mouth. This changes only prompt text/order in the existing generation flow and adds no output validator, retry, regeneration, or blocking guard.

รายงานผลสุดท้ายด้วย: (1) audit findings และ file paths, (2) architecture/implementation decisions, (3) changed files และ schema impact, (4) test commands/results, (5) fault-injection evidence, (6) DEV verification/artifact evidence เท่าที่ทำได้จริง, (7) remaining limitations, (8) rollback procedure และ (9) ยืนยันว่าไม่มี runtime blocking guard ใหม่ พร้อมระบุ code paths ที่พิสูจน์ได้
