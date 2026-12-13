---
spec_id: 328
semantic_id: smartaihub.auto-review-creative-production
title: Auto Review Creative Production and Non-Blocking Quality Review
revision: R0.1
date: 2026-12-03
status: IN_PROGRESS
scope: Legacy SmartAIHub Marketplace Auto Review
---

# SPEC-328 — ยกระดับ Auto Review โดยให้ระบบผลิตวิดีโอต่อได้

## 1. เป้าหมายและขอบเขต

Auto Review ใช้ข้อมูลสินค้าและภาพอ้างอิงชุดเดียวกันตลอดงาน เพื่อสร้างคลิปที่หลากหลายและยังนำเสนอสินค้าตรงรุ่น ตรงข้อเท็จจริง และตรงสินค้าที่ลิงก์ไปหา เมื่อเครื่องมือตรวจคุณภาพมีปัญหาหรือผลตรวจยังไม่ครบ ระบบเลือกวิธีผลิตที่ทำได้ในงบเดิมและเก็บผลลัพธ์ให้เจ้าของงานเปิดดูได้ การส่งไปยังแพลตฟอร์มเชิงพาณิชย์ยังผ่านการตรวจตาม SPEC-327 ณ จุดส่งจริง

ข้อเสนอนี้ต่อยอด [SPEC-117](../117-production-director-agents-sdk-auto-storyboard-video/spec.md) ซึ่งเป็นเจ้าของขั้นตอนของ Auto Review และใช้ [SPEC-327](../327-smartaihub-product-advertising-compliance-engine/spec.md) สำหรับทะเบียนนโยบาย หลักฐาน คำวินิจฉัย และการส่งเผยแพร่ ใช้ [SPEC-300](../../quick/300-marketplace-auto-review-worker-jobs/request.md) สำหรับ Worker Jobs และ [SPEC-302](../../quick/302-split-screen-marketplace-reels/request.md) สำหรับ split-screen composition ขอบเขตเริ่มที่ Marketplace Auto Review บน Legacy SmartAIHub ส่วน Vertical Drama, Modular Core และ Mini App อื่นอยู่ในงานของเจ้าของเดิม

ต้นทางคือเอกสารแนบ *Auto Review — Compliance-Aware Creative Production Engine* หัวข้อ 1–31 สำรวจ checkout หลักด้วยการค้นแบบเจาะจงและอ่านฟังก์ชันกับผลทดสอบที่มีอยู่ ตรวจเทียบข้อค้นพบสำคัญกับ Git ฐาน `fe88a756b7389fb4a23bc447933271153a46295e` เพราะมีการแก้ Auto Review ค้างใน workspace การประเมินรอบนี้ใช้หลักฐานระดับ source ส่วนความพร้อมของระบบที่รันจริงอ้างตาม [หลักฐาน DEV ของ SPEC-327](../327-smartaihub-product-advertising-compliance-engine/implementation-result-2026-12-01.md)

## 2. ช่องว่างในระบบปัจจุบัน

| ลำดับ | สิ่งที่พบในโค้ด | สิ่งที่ต้องปรับ |
| --- | --- | --- |
| P0 | `reconcileStagedRemotionFinalRender` เก็บ URL เมื่อเรนเดอร์เสร็จแต่หลักฐาน finalization ไม่ครบ แล้วเขียน `blocked_needs_user` ก่อนส่งเข้าคลัง มีเงื่อนไขเข้าคลังที่ผูกกับหลักฐานชุด publishable | บันทึกผลเรนเดอร์ที่ตรวจว่าเปิดเล่นได้เป็น private draft แยกจากการยกระดับเป็น publishable package และใช้ไฟล์เดิมเมื่อตรวจซ้ำ |
| P0 | Staged pipeline มี Vision ตรวจภาพรายช็อตและลองสร้างใหม่ได้ ขณะจะใช้ video prompt ส่งงานไป provider ฟังก์ชัน `consumeCheckpoint` ตรวจ product fidelity ของเฟรมปัจจุบัน | รักษาการป้องกันการใช้เฟรมผิดจริง แล้วต่อทางเลือกจากภาพต้นฉบับหรือช็อตทดแทนเข้าโหมดอัตโนมัติ ให้ช็อตอื่นและ assembly เดินต่อได้ |
| P0 | Native Social Publishing และ Upload-Post เรียก `validateLegacyCommercialPublish` ส่วน worker ที่ส่ง Reel/Photo ไป Facebook โดยตรงมี media preflight และเช็กเวลาตาม `LOCAL_COMPLIANCE_GATE` แต่ยังไม่พบการเรียกตัวตรวจร่วมก่อนส่งจริงในสองเส้นทางนี้ | ปิดช่องว่างผ่าน SPEC-327 และพิสูจน์ทุกเส้นทางส่งจริง รวม split Reel, Photo, งานตามเวลา และการ resume |
| P1 | มี `ProductTruth`, product evidence manifest, claim mapping, preflight UI และ Vision ที่ตรวจรูปทรง สี ชิ้นส่วน และจำนวนในภาพ ตัวตรวจปัจจุบันยอมรับโลโก้หรือข้อความที่อ่านไม่ได้ และให้ `review` เมื่อหลักฐานอ่อน | ผูก SKU/variant และแหล่งข้อมูลรายฟิลด์กับผลลัพธ์ ตรวจขนาดสัมพันธ์ ฉลาก การใช้งาน และความต่อเนื่อง พร้อมกำกับขอบเขตที่ตรวจได้ |
| P1 | Sequential gate ตรวจรูปแบบและร่องรอย claim บางส่วน Draft QC ตรวจและเสนอแก้ร่างได้ SPEC-327 มี scan ผูก consent และ asset revision พร้อม OCR/ASR/frame sampling แต่ยังเปิดงานเชื่อม Auto Review หลายจุด | ต่อผลจากบทและสตอรีบอร์ดถึงภาพ คลิป ไฟล์รวม และข้อความโพสต์ ตรวจความเกี่ยวข้องและ claim ของสิ่งที่สร้างจริง แล้วซ่อมตามช่วงที่พบ |
| P2 | มี concept alternatives, Story Arc Planner, การจำ concept ซ้ำ, skill แต่ง motion prompt, staged audio และ overlays ใน Remotion รวมถึง HyperFrames, Motion Studio และ split composition ในขอบเขตเดิม | เพิ่ม format/hook ที่ผูกกับข้อมูลสินค้าและ capability ใช้ creative score เพื่อเลือกแนวทาง ตรวจความซ้ำข้ามคลิป และเพิ่มเสียง/โมชั่นตามความสามารถที่พิสูจน์ได้ |
| P3 | `socialAnalyticsService` อ่าน Meta Insights ตามสิทธิ์และมีข้อมูลระดับโพสต์ | ผูกโพสต์กลับไปยัง run/variant/format/hook เก็บผลทดลองและเหตุการณ์ละเมิด พร้อมแสดงขอบเขตข้อมูลของแต่ละแหล่ง |

หลักฐานตรวจย้อนจาก [Auto Review service](../../../apps/web/server/services/marketplaceAutoReviewService.ts), [staged pipeline](../../../apps/web/server/services/marketplaceAutoReviewStagedPipelineService.ts), [product fidelity](../../../apps/web/server/services/marketplaceAutoReviewStagedProductFidelity.ts), [draft QC](../../../apps/web/server/services/marketplaceAutoReviewDraftQualityQc.ts), [sequential gate](../../../apps/web/server/services/marketplaceAutoReviewSequentialGate.ts), [Reel dispatch](../../../apps/web/server/services/marketplaceAutoReviewReelsService.ts), [Photo dispatch](../../../apps/web/server/services/marketplaceAutoReviewPhotoPostService.ts), [shared publish validator](../../../apps/web/server/services/legacyComplianceService.ts), [media scan](../../../apps/web/server/services/legacyComplianceMediaScanService.ts), [concept history](../../../apps/web/server/services/marketplaceAutoReviewUsedConcepts.ts) และ [social analytics](../../../apps/web/server/services/socialAnalyticsService.ts)

## 3. พฤติกรรมเมื่อการผลิตหรือการตรวจสะดุด

สถานะการผลิต ผลตรวจ และสิทธิ์เผยแพร่เป็นข้อมูลอิสระ เพิ่มฟิลด์ในสัญญาเดิมและแสดงผ่าน UI เดิม ร่างเก่าอ่านได้และมีผลตรวจเป็น unknown จนมีหลักฐานของ revision นั้น

| เหตุการณ์ | สิ่งที่ระบบทำกับการผลิต | สิ่งที่ระบบทำกับการเผยแพร่ |
| --- | --- | --- |
| คะแนน creative/cinematic ต่ำ พบความซ้ำ หรือการปรับแผนหมดเวลา | ใช้ plan เดิมหรือรูปแบบพื้นฐานที่ทำได้ บันทึกคำเตือน โหมดอัตโนมัติเดินต่อเอง | ประเมินตามผลของ SPEC-327 สำหรับปลายทางนั้น |
| ข้อมูลสินค้าไม่พอ หรือ OCR/ASR/Vision ตรวจได้บางส่วน | ใช้ข้อเท็จจริงและมุมภาพที่มีหลักฐาน ตัดข้อความหรือการสาธิตที่ต้องคาดเดา เก็บผลตรวจเป็น unknown/needs review | เมื่อหลักฐานที่นโยบายต้องใช้ยังขาด ให้พักเฉพาะการส่งเชิงพาณิชย์ที่ได้รับผล |
| สินค้าผิดรุ่น สีหรือขนาดผิดชัดเจน หรือข้อความเกินหลักฐาน | ตัดเฟรม/ข้อความนั้นออกจากตัวเลือกของช็อต ซ่อมเฉพาะจุด ใช้ภาพจริงทดแทนหรือข้ามช็อตโดยจัด timeline ให้สมบูรณ์ | ประเมินไฟล์ใหม่ ผลเดิมใช้ได้กับ revision เดิม |
| ได้ MP4 ที่ probe ผ่านและเจ้าของเข้าถึงได้ แต่ QA หรือหลักฐานเผยแพร่ยังไม่ครบ | เก็บไฟล์และเปิด private preview/download ตามสิทธิ์เดิม แสดงผลิตเสร็จแบบร่างและสาเหตุที่ตรวจค้าง | publishable package รอหลักฐานตามข้อกำหนด |
| เรนเดอร์/จัดเก็บล้มเหลว หรือไม่มี asset ที่ใช้ได้จริง | เก็บ storyboard, script, audio และช็อตที่มี ใช้ partial หรือ failed พร้อมสาเหตุและจุดเริ่มซ้ำ | ส่งได้เมื่อมีผลเรนเดอร์ที่ตรวจยืนยันได้และผ่านการประเมิน |
| ยกเลิก สิทธิ์ข้าม tenant หาย safety เดิมปฏิเสธ หรือไม่มีงบที่อนุมัติ | เคารพการยกเลิกและ hard guard เดิม ใช้ artifact/fallback ตามสิทธิ์และงบ | ใช้สิทธิ์และ guard เดิม ณ จุดส่งจริง |

ผลตรวจแสดง `PASS`, `WARNING`, `NEEDS_REVIEW` และ `REPAIR_REQUIRED` ตามรายการที่ตรวจและ coverage ส่วน `PUBLISH_BLOCKED` เป็นสถานะรายปลายทางจาก SPEC-327 เมื่อ rule หรือหลักฐานที่จำเป็นเรียกร้อง เก็บเวลา เหตุผล และ artifact/revision ปัจจุบัน คะแนนสูง การเปลี่ยน creative mode และการยืนยันของผู้ใช้ในหน้าผลิตไม่มีผลต่อคำวินิจฉัยของ SPEC-327

เส้นทางอัตโนมัติเลือก concept, fallback และเดินขั้นถัดไปเองตาม dispatch intent และเครดิตที่มี รักษา checkpoint ที่ผู้ใช้เลือกอนุมัติเองและการกดส่ง final render ใน staged mode เดิม ใช้การอนุญาตเดิมตาม revision, hash, model/provider, แหล่งอ้างอิง และวงเงิน งานที่ผู้ใช้ตั้งให้ทำด้วยมือหรือมีเครดิตเพิ่มต้องใช้การอนุญาตที่ครอบคลุมงานนั้น

## 4. Product Truth และการซ่อมตามหลักฐาน

- ใช้ product record, product evidence manifest และหลักฐาน SPEC-327 สร้าง snapshot เพิ่มจากข้อมูลเดิม ผูก product ID, SKU/variant หรือสถานะยังระบุไม่ได้, listing/affiliate link, ภาพจริงรายมุม, ฉลาก, ขนาด/หน่วย, ปริมาณ, วัสดุ/ส่วนประกอบ, วิธีใช้, ข้อควรระวัง และ claim ที่มีหลักฐาน อ้าง source/evidence และสถานะ verified, observed, unverified หรือ unknown รายฟิลด์ ข้อมูล listing ใช้ยืนยันว่าสินค้าถูกระบุอย่างไร การอนุญาตให้กล่าวอ้างใช้หลักฐานตาม SPEC-327
- Concept, script, storyboard, image/video prompt และ revision ของโพสต์อ้าง snapshot และระบุหน้าที่ของสินค้าในแต่ละ beat ตรวจ Hook, บทพูด, VO, ซับไตเติล, OCR บนภาพ, CTA, caption, hashtag, disclosure และปลายทาง affiliate ช็อตเล่าบริบทใช้งานได้เมื่ออธิบายความเกี่ยวข้องได้ ตรวจ SKU/variant ที่ปรากฏเทียบสินค้าที่ลิงก์ด้วย
- ตรวจรูปร่าง สี ฉลาก โลโก้ จำนวน กลไก และสัดส่วนสินค้าเทียบมือหรือฉากเมื่อมีหลักฐาน ยอมรับ close-up ตามมุมกล้อง ถ้ามีภาพด้านเดียวให้ใช้มุมที่ยืนยันได้หรือใช้ crop, pan และ parallax จากภาพจริง ถ้ารายละเอียดอ่านไม่ได้ให้ระบุ unknown และใช้ช็อตฉลากจริงเมื่อรายละเอียดนั้นจำเป็น
- ทดสอบสินค้า Beauty ด้วย before/after, ผลลัพธ์สังเคราะห์, ผู้เชี่ยวชาญหรือคำรับรองปลอม, first-person testimonial, การปรับสี/ผิวที่สื่อผลลัพธ์ และ claim ด้านการแพทย์หรือการรับรองที่ไม่มีหลักฐาน โมเดลชี้ประเด็นจากภาพและเสียง ระดับ enforcement ใช้ rule/evidence ที่ตรวจยืนยันตาม SPEC-327
- ซ่อมตาม shot หรือ timestamp เช่น สร้างภาพใหม่ เปลี่ยนภาพสินค้า ปรับสเกล ตัด claim แล้วสร้างเสียง/ซับใหม่เฉพาะช่วง หรือเปลี่ยน overlay, เพลง, Hook และ CTA เก็บ artifact เดิมพร้อมประวัติและอัปเดตเฉพาะงานที่ใช้ชิ้นนั้น เปลี่ยน caption อย่างเดียวใช้ไฟล์เดิมได้ การแก้ timeline หรือเสียงในไฟล์รวมต้องประกอบและตรวจไฟล์รวมใหม่
- ทางสำรองตามลำดับคือ advanced → simplified → ภาพ/ฟุตเทจจริงประกอบฉาก → ภาพจริงเคลื่อนไหวสองมิติพร้อมข้อความที่มีหลักฐาน → คลิปพื้นฐานจากสินทรัพย์ที่มี ใช้ renderer และ worker เดิม ช็อตทดแทนต้องรักษา timeline, ความต่อเนื่องเสียง/ซับ และสาระสินค้าที่ตรวจได้ เมื่อไม่มี asset ที่ใช้ได้ให้เก็บ partial draft ส่วนที่ตรวจไม่สำเร็จมีสถานะ unknown แม้ไฟล์เปิดเล่นได้

## 5. จุดตรวจและการเผยแพร่

| จุดตรวจ | หลักฐานและผลที่ต้องเก็บ |
| --- | --- |
| 1. Product intake | ความครบและความน่าเชื่อถือของ snapshot, category hint, applicable profile และแหล่งหลักฐาน |
| 2. Concept/Hook | Product role และเหตุผลที่ hook สัมพันธ์กับสินค้า ส่ง concept ที่มีข้อมูลรองรับเข้าจัดอันดับ |
| 3. Script | Claim/evidence, CTA, disclosure, บทพูดแต่ละช่วงและทางแก้แบบตัดหรือเขียนใหม่ |
| 4. Storyboard และ prompts | หน้าที่ช็อต, visual anchor, สเกลที่ตั้งใจ, action, overlay/คำพูดและแผน fallback |
| 5. ภาพ/คลิปรายช็อต | ตรวจ asset จริง ผูก hash กับผลตรวจ SKU/variant, scale, label, continuity, OCR/ASR ตาม capability |
| 6. ไฟล์รวม | Probe และ checksum ก่อนเปิด private artifact ตรวจภาพ/เสียง/ข้อความจริงตามช่วง รวม subtitle/motion graphic และสิทธิ์เสียง แสดงส่วนที่ sample และส่วนที่ยังไม่ตรวจ |
| 7. Dispatch | ประเมิน SPEC-327 บน tenant, product/variant, destination, โหมดโพสต์, ประเทศที่เกี่ยวข้อง, artifact digest, caption/hashtags, affiliate destination และ disclosure ล่าสุด |

ใช้ policy registry เดิมที่ผูก rule ID, origin, jurisdiction, effective date, source, verified date, severity, enforcement และ version ข้อสังเกตจากโมเดลหรือ violation feedback รอการยืนยันตาม SPEC-327 ระบุโปรไฟล์ตามการใช้งานจริง ได้แก่ Facebook Reels/affiliate/ads, TikTok organic/Shop/ads, Instagram Reels และ YouTube Shorts ตาม capability ของ adapter และ rule pack ที่ยืนยันได้ ใช้ไฟล์ร่วมเมื่อข้อกำหนดอยู่ร่วมกันได้ และสร้าง variant เฉพาะปลายทางเมื่อข้อกำหนดต่างกัน

ตรวจที่ server สำหรับ Native, Upload-Post, direct Reel/Photo และงานตามเวลา ณ จุด worker ก่อนเริ่มหรือทำต่อในคำสั่งที่ทำให้โพสต์เผยแพร่ การ reconcile แบบอ่าน provider status ทำได้ตามสิทธิ์เดิม เมื่อแก้ artifact/caption/link/destination หรือ receipt หมดอายุหรือ policy เปลี่ยน ให้ประเมินใหม่ราย scope Commerciality มาจากหลักฐานฝั่ง server การเตรียม manual handoff และดาวน์โหลดส่วนตัวทำได้ตามสิทธิ์เดิมและแสดงสถานะตามจริง

## 6. Creative Direction, การตั้งค่า และรายงาน

- ใช้ Story Arc Planner, concept history และ prompt skills เดิมเพิ่ม creative format registry แผนระบุ format, intensity, audience, hook, narrative, camera, lighting, product placement, graphics, sound/edit rhythm, closing, duration และต้นทุนที่คาด ชุดเริ่มต้นใช้ Product Cinematic, Product Detail Reveal, Product FAQ และ Motion Graphics Product Breakdown กับภาพต้นฉบับ เพิ่ม Investigation, Product Only ASMR, Anti-Sell, Product Debate, Reverse Review, Multi-Perspective, Visual Choreography, Editorial, Myth & Fact และ Decision Guide ตาม capability และหลักฐานสินค้า
- รองรับ Standard, Creative, High Creative, Experimental และ Auto เลือก Hook จากภาพ/เสียง, คำถาม, รายละเอียดสินค้า, มุมตัดสินใจซื้อ, reveal, pattern interrupt หรือมุกที่เกี่ยวข้อง ทำได้ทั้งมีและไม่มี presenter เสนอ 2–3 concept ในโหมดเสริมเมื่อวงเงินพอ หากเวลาหรืองบจำกัดให้ใช้ concept ที่ทำได้ทันที รองรับผู้ใช้เลือกเองและระบบเลือกเองตามโหมด
- Creative score ให้น้ำหนักเริ่มต้นตามต้นทาง ได้แก่ Scroll-Stopping 20%, Originality 20%, Curiosity/Retention 15%, Emotional Impact 10%, Shareability 10%, Product Presentation 10%, Purchase Interest 10%, Memorability 5% ปรับตามเป้าหมาย ใช้จัดอันดับ creative แยกจาก claim/risk เก็บ format/hook/บท/เสียง/องค์ประกอบการตัดต่อในประวัติเฉพาะ tenant และ account ที่ได้รับสิทธิ์ การตรวจซ้ำเป็นสัญญาณหาแนวทางอื่นภายในงบ
- ใช้ Remotion/staged compositor เป็นทางหลักของ motion และ fallback สินค้า ใช้ Motion Studio, HyperFrames หรือ split composition ตาม renderer และ asset ที่ใช้ได้จริง เพิ่ม typography, callout, subtitle, layouts, camera/lighting/edit effects ที่รักษารูปร่างสินค้า ใช้ orbit/หลายมุม/3D เมื่อแหล่งอ้างอิงรองรับ เสียงรองรับ VO หลายคน, เสียงสินค้าเมื่อมีแหล่งอ้างอิง, SFX, beat, silence และ mixing ตาม capability พร้อมตรวจสิทธิ์เสียงสำหรับการใช้งานเชิงพาณิชย์
- ใช้หน้า Auto Review และ Compliance Panel เดิม Simple ใช้ค่าเดิมหรือค่าที่ระบบเลือกตามโหมด Advanced เปิด format/intensity, platform/content type, เวลา/กลุ่มเป้าหมาย, presenter/voice/camera, motion/audio, ระดับอารมณ์ขันและการขาย, fidelity/profile, budget, จำนวน concept และ auto repair ตามความสามารถ แสดง “วิดีโอร่างพร้อมดู” แยกจาก “รอตรวจเพื่อเผยแพร่” รายงานเปิดตามช็อตหรือตำแหน่งเวลา เห็นขอบเขตการตรวจ หลักฐาน รุ่นนโยบาย คำแนะนำ ประวัติซ่อม และสั่งซ่อมเฉพาะจุดได้ ข้อมูลใน UI, API, event, notification และ export ใช้ข้อความกับตัวอ้างอิงที่เปิดเผยได้ตามสิทธิ์
- ระยะหลังใช้ Social Analytics และ publishing receipts ผูกโพสต์กับ variant และ creative revision เก็บ reach, impressions, views/watch time, retention, engagement, CTR, conversion/revenue และ violation ตามสิทธิ์ พร้อมระบุ metric ที่ unavailable เก็บมิติ product/account, platform, model, duration, cost และ policy version การทดลอง A/B เปลี่ยนทีละปัจจัย เทียบช่วงเวลาและ reach ประกอบผล และคุมความถี่ในการโพสต์ ค่าเริ่มต้นของการสร้าง variant เก็บเป็นร่าง รับ violation ผ่าน API หรือหลักฐานผู้ใช้ แยกคำแจ้งจาก platform กับข้อสันนิษฐาน เก็บการแก้ไขและเสนอปรับ policy ผ่าน registry review

## 7. ลำดับพัฒนาและความเข้ากันได้

| ระยะ | ขอบเขตและจุดเชื่อม | หลักฐานก่อนเปิดใช้ |
| --- | --- | --- |
| P0 — การผลิตเดินต่อและส่งอย่างมีหลักฐาน | บันทึกพฤติกรรม baseline ของ legacy/sequential และ staged แก้ finalization ให้เก็บ private draft แยกจาก promotion เชื่อม fallback รายช็อตขั้นต่ำกับ renderer เดิม และปิดช่อง dispatch ผ่าน SPEC-327 | เล่น MP4 ใน private preview ได้เมื่อ QA ขาด ไม่มีค่าเรนเดอร์ซ้ำ และ direct/scheduled dispatch ที่ขาดหลักฐานบังคับส่ง provider 0 ครั้ง |
| P1 — Product Truth, จุดตรวจและรายงาน | เพิ่ม snapshot/claim refs และผลตรวจบทถึง media ณ จุดเดิม ใช้ consent/ownership/scan ของ SPEC-327 และ targeted repair เดิม | ทดสอบ variant, สเกล, ฉลาก, claim, ความเกี่ยวข้อง และ Beauty พร้อม timestamp และ revision ตรงไฟล์ |
| P2 — Creative formats, motion และเสียง | ใช้ planner/skills, renderer/audio assembly และ Settings เดิม เปิด starter formats ทีละกลุ่มหลังทดสอบ fallback | สินค้าเดียวได้อย่างน้อยสองแนว รวมแบบไม่มี presenter และแบบภาพจริง เมื่อ motion/audio ล้มเหลวยังประกอบคลิปได้ |
| P3 — เรียนรู้จากผลเผยแพร่ | ต่อ social metrics, controlled variants และ violation feedback เมื่อมีสิทธิ์ข้อมูลและ adapter รองรับ | เชื่อม receipt ถึง variant ได้ เห็น metric coverage และการผลิตเดินต่อเมื่อไม่มี API/metric |

งาน LLM, media, scan, repair และ render ที่ใช้เวลานานเข้าผ่าน `worker_jobs` + outbox เดิม พร้อม execution binding/source SHA ตาม SPEC-224 ใช้ idempotency ตาม tenant, run, revision, stage, shot/segment, operation และ source artifact เท่าที่เกี่ยวข้อง ป้องกัน late result ทับ revision ล่าสุดและป้องกันจองหรือหักเครดิตซ้ำเมื่อ retry/resume เก็บ artifact lineage และเครดิตตาม ledger เดิม

Metadata เพิ่มแบบอ่านได้กับงานเก่า เปิด capability เสริมกับงานใหม่แบบทยอยใช้ เริ่มเก็บผลแบบ advisory ก่อนเปิด targeted repair เมื่อปิดส่วนเสริมงานใหม่กลับไปตามค่าเดิมและร่างที่มีอยู่ยังเปิดดูได้ การตรวจสิทธิ์และการตรวจเผยแพร่ของ SPEC-327 ทำงานตลอด ใช้เพดาน retries, credit และเวลาของงานเดิม สำหรับ P0 เสนอซ่อมอัตโนมัติเพิ่มได้สูงสุดหนึ่งครั้งต่อหน่วยที่เสีย ภายใต้งบคงเหลือและเพดานรวมที่มีอยู่ เมื่อตัดสินใจ fallback ให้จบที่ทางเลือกที่ทำได้ในรอบนั้น พร้อมแสดง retry, credits และสาเหตุจริง

## 8. เกณฑ์ตรวจรับ

| ID | สถานการณ์ | หลักฐานที่ต้องตรวจได้ |
| --- | --- | --- |
| AC-01 | ชุด baseline โหมดเดิม, โหมดอัตโนมัติ และ staged แบบกดอนุมัติ | ขั้นตอนเริ่ม/อนุมัติ/ส่งเรนเดอร์เหมือน baseline เมื่อปิดส่วนเสริม เปิดส่วนเสริมแล้วรัน auto ถึงไฟล์เต็มโดยไม่มีขั้นอนุมัติเพิ่ม |
| AC-02 | คะแนนต่ำ, QC timeout, malformed response, scan ไม่มี consent หรือ policy service ล่ม | มีวิดีโอที่ probe ผ่านเมื่อ source, สิทธิ์ และ renderer พร้อม ผลตรวจ unknown ตาม coverage และ commercial dispatch ที่ขาดหลักฐานไม่เรียก provider |
| AC-03 | เรนเดอร์สำเร็จแต่หลักฐาน QA ค้าง เทียบกับเรนเดอร์พังหรือไฟล์เสียจริง | กรณีแรกเปิดร่างได้และตรวจซ้ำบน digest เดิมโดยไม่มีค่าเรนเดอร์ซ้ำ กรณีหลังแสดง partial/failed และเปิดเฉพาะผลที่มี |
| AC-04 | SKU/variant ผิด, สเกลผิด, ฉลากผิด, ภาพมุมเดียว, close-up ถูกต้อง และหลายช็อตต่อเนื่อง | ตรวจพบกรณีที่มีหลักฐานชัด ยอมรับ perspective ที่ถูกต้อง ระบุ unknown ที่ตรวจไม่ได้ fallback ใช้ภาพจริงของ variant ที่ตรงและไม่มีมุมที่แต่งขึ้น |
| AC-05 | ช็อตนอกเรื่อง, link ผิดสินค้า, claim ไร้หลักฐาน, synthetic testimonial/result และ Beauty หลายแบบ | เชื่อม shot/timestamp/ข้อความกับ evidence และแก้เฉพาะช่วง ตรวจซ้ำวิดีโอจริงและ metadata โพสต์ตามส่วนที่เปลี่ยน |
| AC-06 | Media/overlay/เสียงล้มเหลว, retry หมดงบ, restart, งานย้อนลำดับ หรือซ่อมพร้อมกัน | ช็อตอื่นและร่างเดิมยังใช้ได้ fallback มีไฟล์เล่นได้เมื่อมี input ที่ใช้ได้ หลักฐานและเครดิตไม่ซ้ำ active revision ไม่ถอยหลัง |
| AC-07 | Native, Upload-Post, direct Reel/Photo/split Reel, immediate, scheduled และ resume หลังเปลี่ยน policy/artifact/caption | ทดสอบ allowed และ blocked บน payload จริงของงาน ยืนยันจำนวน provider calls และการกันส่งซ้ำ ตรวจสิทธิ์ราย destination และทดสอบ client พยายาม downgrade commerciality |
| AC-08 | Creative หลาย concept/format และไม่มี presenter | UI และ auto เลือกได้ มี format ที่ใช้ original asset และ motion/audio ตาม capability คะแนนไม่ทำให้ eligibility เปลี่ยน |
| AC-09 | Legacy data, tenant อื่น, ฉบับร่างเก่า และการเปิดเผยข้อมูล | ตรวจ scope ของ artifact, evidence, insights, events และ export สิทธิ์ private preview/download แยกจากสิทธิ์ publish และข้อความผู้ใช้ตรงกับสถานะ |
| AC-10 | Metrics และ violations มีข้อมูลบางส่วนหรือไม่มีสิทธิ์ | แสดง coverage, เชื่อมข้อมูลที่มีไปยังโพสต์/variant และแยกข้อมูลยืนยันจากการวิเคราะห์ โดยเส้นทางผลิตยังทำงาน |

## Requirements

- AC-01 ระบบต้องรักษาเส้นทางเดิมเมื่อปิดส่วนเสริม และผลิต full video อัตโนมัติได้เมื่อผู้ใช้เลือกเปิด โดยไม่เพิ่มจุดอนุมัติ
- AC-02 ผล QA ที่ timeout, malformed, ไม่ได้รับ consent หรือไม่ทราบ coverage ต้องไม่ขวางการผลิตที่ปลอดภัย; ผล compliance ที่ไม่มีหรือไม่ผ่านเป็นข้อมูล advisory สำหรับ direct Auto Review Reel/Photo และต้องไม่ขวางผู้ใช้ที่สั่งเผยแพร่
- AC-03 วิดีโอที่ render และ probe ผ่านต้องเปิดเป็น private draft และตรวจซ้ำด้วย digest เดิมได้โดยไม่ render ซ้ำ; ไฟล์เสียต้องไม่แสดงว่าสำเร็จ
- AC-04 ระบบต้องแยก mismatch ออกจาก unknown และใช้ภาพสินค้าจริงของ variant ที่ผ่านการตรวจเมื่อ fallback
- AC-05 ระบบต้องผูกผลตรวจจริงกับ shot, timestamp, claim และหลักฐานสินค้า พร้อมจำกัดการซ่อมเฉพาะส่วนที่มีหลักฐาน
- AC-06 งานที่ล้มเหลวหรือล่าช้าต้องรักษา artifact และเครดิตที่มีอยู่ โดยไม่ให้ผลเก่าทับ revision ปัจจุบัน
- AC-07 ทุกเส้นทางเผยแพร่ต้องตรวจ payload, destination และ artifact ล่าสุดก่อนเรียก provider พร้อมป้องกันการส่งซ้ำ; compliance assessment ของ direct Auto Review Reel/Photo เป็น advisory และไม่เพิ่มจุดบล็อกก่อนส่ง
- AC-08 creative direction ต้องเลือกได้จากข้อมูลสินค้าและ capability โดยไม่เปลี่ยน eligibility หรือเพิ่มค่า provider โดยปริยาย
- AC-09 artifact และข้อมูลผู้ใช้ต้องคง tenant scope, private preview แยกจาก publish, และแสดงสถานะที่ตรงกับหลักฐาน
- AC-10 metrics ต้องแสดง coverage และแยกข้อมูลยืนยันจาก user evidence; การไม่มี analytics ต้องไม่หยุดการผลิต

เริ่ม proof ด้วยชุด staged finalization/Remotion, sequential full video, draft QC, Reel/Photo publish และ worker job ที่มี เพิ่ม fixture MP4 ขนาดเล็กและ provider stub สำหรับ outage/retry/race จากนั้นทดสอบ E2E ตั้งแต่ start/resume ถึง private preview และ mock dispatch ครอบคลุมสินค้าทั่วไป คนละ variant และ Beauty ที่มีทั้งกรณีปกติและกรณีผิดเงื่อนไข ทดสอบการเผยแพร่จริงเมื่อมีสิทธิ์ตามผู้ให้บริการและขอบเขตที่อนุญาต เก็บ revision, command/scope, เวลา, resource evidence และผลตาม SPEC-224 ใช้ profile `quick` สำหรับเอกสาร, `package` สำหรับชุดทดสอบเจาะจง และ `integration` สำหรับ E2E เก็บ artifact probe/digest, decision receipt, provider call count, retry/credit evidence และเวลาเทียบ baseline พร้อมปกปิดข้อมูลลับ

## Owner decision — restore basic Auto Review publishing (2026-12-03)

The user reported that both split-screen Reels and Photo Posts were being returned to drafts by the added `validateLegacyCommercialPublish` worker preflight, and later reported that the split-screen Reel published without its Affiliate first comment. For direct Auto Review Facebook Reel/Photo publishing and Affiliate first-comment delivery, this compliance preflight is removed: missing, unavailable, or rejected compliance assessments are advisory and must not block a user-initiated publish or comment. Keep the existing tenant/page authorization, Meta permission and token checks, private artifact integrity/type/dimension checks, duplicate protection, and provider reconciliation. Meta may still reject a request under its own platform rules; the application cannot guarantee acceptance by Facebook.

ก่อนเปิด P0 ให้ยืนยันสถานะ worker dispatch ของ SPEC-327 กับ source ล่าสุด เลือก read model ของ private artifact จาก API เดิม และวัด baseline เรื่องเวลา ต้นทุน และ completion รอบนี้สิ่งส่งมอบคือเอกสาร SPEC สำหรับตรวจและใช้วางแผนการพัฒนา

## Owner amendment — Entertainment-led Commerce and final-video automation (2026-12-13)

### Intent

ขยาย Auto Review ทั้ง `product_review` และ `tips_knowledge_commerce` จากแนวคิด Traditional Product Review ไปสู่ Entertainment-led Commerce และ Story-driven Commerce: ให้ระบบเริ่มจากคำถามว่า “จากสินค้าและตัวละครที่กำหนด เราสามารถสร้างเนื้อหาอะไรที่ผู้ชมอยากดู แม้ตอนแรกจะไม่ได้สนใจซื้อสินค้า และจะทำให้สินค้ามีบทบาทในเนื้อหานั้นอย่างเป็นธรรมชาติได้อย่างไร” แล้วใช้ความสนใจนั้นสนับสนุน Product Basket Click และ Affiliate Conversion

การปรับนี้ครอบคลุม Product Review, Tips & Knowledge, Product Tie-in, Lifestyle และเนื้อหาอื่นใน pipeline เดิม Traditional Product Review ยังใช้เป็น baseline และคงเป็นตัวเลือกเชิงสร้างสรรค์ได้ แต่ไม่ใช่โครงเรื่องเริ่มต้นที่บังคับทุกคลิป ระบบต้องเปิดให้ LLM คิดเหตุการณ์และรูปแบบใหม่จากสินค้า ตัวละคร ความสัมพันธ์ สถานที่ Page DNA กลุ่มเป้าหมาย และประวัติเนื้อหาที่มี โดยไม่มี closed narrative template หรือสัดส่วนภาพ/สินค้า/บทพูดตายตัว

### Story-first planning

- วาง Story Opportunity และความสนใจของผู้ชมก่อนเรียบเรียงจุดขายสินค้า
- รองรับ Entertainment Commerce, Romantic Commerce, Comedy Commerce, Knowledge Drama, Lifestyle Story, Emotional Story, Character Debate, Problem-solving Story และรูปแบบใหม่ที่ LLM สร้างขึ้น
- ให้ Hook เริ่มจากเหตุการณ์ ความสงสัย ความขัดแย้ง อารมณ์ ความสัมพันธ์ ความตลก หรือความรู้ได้
- ให้ LLM เลือกกลยุทธ์การผสานสินค้าและระดับการปรากฏตามเรื่อง สินค้าไม่จำเป็นต้องอยู่ทุกช็อตหรือถูกถือและพูดถึงทุกครั้ง
- ไม่บังคับราคา โปรโมชั่น หรือ CTA เชิงซื้อ หากเนื้อหาและการตั้งค่าผู้ใช้ไม่ต้องการ
- รักษาข้อเท็จจริงสินค้า ภาพอ้างอิง/variant การจับคู่ Basket และ Affiliate disclosure เดิม

### Drama Universe presentation

เมื่อเลือกหรืออนุมาน `drama_universe` จาก Page DNA และตัวละคร Vertical Drama ให้ reuse ข้อมูลและ asset เดิมของ series, character, relationship, personality, voice, occupation, wardrobe, location, scene, lighting, cinematic/dialogue style และบริบทละครก่อนหน้าเท่าที่มีและมีสิทธิ์ใช้ บทสนทนาและเหตุการณ์ละครเป็นวิธีเล่าได้โดยตรง; ไม่บังคับ infographic, presenter, B-roll, จำนวนผู้พูด หรือให้ตัวละครทุกคนพูด/ปรากฏในทุกช็อต สาระของ Tips & Knowledge ต้องยังชัด ส่วน Product Review ให้เล่าเรื่องได้โดยไม่ถูกบังคับให้จบด้วยคำแนะนำซื้อ

เก็บ Content Mode, Knowledge Format, Narrative Pattern, Emotional Tone และ Presentation Style แยกจากกันเฉพาะเมื่อจำเป็นกับการไหลของข้อมูลเดิม ห้ามสร้างฐานข้อมูลตัวละครหรือ production pipeline ใหม่ และห้ามเพิ่ม mandatory creative template/field ที่ทำให้เริ่มหรือทำงานต่อไม่ได้เมื่อไม่มีข้อมูลเสริม

### Auto production and final review

เมื่อผู้ใช้เลือก Auto Review/auto-continuation เพื่อผลิต full video ให้ใช้แนวคิดหรือโครงเรื่องที่ระบบแนะนำตามข้อมูลที่มี แล้วทำงานผ่าน pipeline เดิมต่อไปจนได้ไฟล์วิดีโอเต็มที่ตรวจสอบได้ โดยไม่มีการยืนยันเชิงสร้างสรรค์รายขั้นระหว่าง concept, script, storyboard, ภาพ, video prompt, คลิปย่อย, audio หรือ final assembly จุดตรวจของผู้ใช้สำหรับคุณภาพงานอยู่ที่ final rendered video/private draft เท่านั้น การประเมิน creative quality, knowledge clarity, story variety, product exposure, character continuity และ Page DNA fit เป็น advisory และข้อมูลเรียนรู้ ห้ามนำคะแนนหรือรูปแบบที่แนะนำมาเป็นเหตุ block/retry จนหยุดงาน

รักษาขอบเขตทางเทคนิคและสิทธิ์จริง: tenant/auth scope, credit reservation/idempotency, selected provider/model availability, product/source reference integrity, asset ownership, hash/revision consistency, minor-safety, safety policy, file existence/playability, runtime capacity และ platform-specific controls ใช้ fallback ที่มีข้อมูลครบและอยู่ในขอบเขตสิทธิ์เดิมเมื่อ skill/QA/creative output ผิดรูปแบบหรือไม่พร้อม ถ้าข้อจำกัดทางเทคนิคจริงทำให้สร้างไฟล์ไม่ได้ ให้บันทึก artifact/สถานะที่มีและแจ้ง failure เฉพาะจุดโดยไม่แต่งว่าเสร็จแล้ว การตั้ง Auto Review ไม่อนุญาตให้เผยแพร่สู่ social media อัตโนมัติโดยปริยาย

### Acceptance evidence for this amendment

ใช้ product, selected cast, Drama Universe และชุดอ้างอิงเดียวกันสร้างและตรวจวิดีโอจริง 6 แบบ: Traditional Product Review baseline, Romantic Commerce, Comedy Commerce, Drama Tips & Knowledge, Lifestyle Commerce และ Emotional Story ตรวจคุณค่าความบันเทิง/ความรู้ ความเป็นธรรมชาติของบทสนทนา ความต่อเนื่องของ series/character/scene/wardrobe/voice ความถูกต้องของสินค้า ความเหมาะสมของ product exposure และความพร้อมของ Basket/Affiliate metadata ผลประเมินเป็น advisory และใช้พัฒนารอบถัดไป ไม่ใช่ release gate สำหรับการผลิตแต่ละคลิป

| ID | สถานการณ์ | หลักฐานที่ต้องตรวจได้ |
| --- | --- | --- |
| AC-11 | Product Review, Tips & Knowledge และ Visual Entertainment ใช้สินค้า, cast, Page DNA และประวัติเดียวกัน โดยให้ LLM หา story opportunity | เห็นความต่างระหว่าง story-led formats กับ Traditional Product Review; hook, เหตุการณ์, บทสนทนา, visual direction และ product exposure สอดคล้องกับเรื่อง โดยไม่มี creative score/template มาหยุดการสร้าง |
| AC-12 | ใช้ Drama Universe เดิมกับ Romantic/Comedy/Knowledge/Lifestyle/Emotional story และ Visual Entertainment | มีหลักฐานว่า context และ reference เดิมไหลจาก planner ไปยัง image/video prompts และ rendered video; ตัวละครไม่ถูกบังคับให้พูดหรืออยู่ทุกช็อต เพลงใช้ได้เมื่อมีสิทธิ์ และไม่มีกราฟิก/ฉากใหม่ที่หลุดจากเรื่องโดยไม่มีเหตุผล |
| AC-13 | Auto Review full-video run จากการเริ่มงานจน final render | เดินผ่าน planning, image/video generation, audio/assembly และ final render โดยไม่มี creative approval ระหว่างขั้น; ได้ private playable video ให้ตรวจเป็นจุดสุดท้าย; ป้องกันค่าใช้จ่ายซ้ำและไม่ auto-publish |
| AC-14 | สร้างวิดีโอจริงทั้ง 6 แบบเดิม และ Visual Entertainment อีก 1 แบบด้วย product/cast/universe ชุดเดียวกัน | เก็บ run ID, prompt/plan revision, render artifact reference และผลประเมินเรื่อง, knowledge, drama continuity, product truth/integration, audio/rights, Basket/Affiliate พร้อมแยก PASS/PARTIAL/FAIL/BLOCKED/NOT TESTED ตามหลักฐานจริง; ผลประเมินไม่ block pipeline |

ข้อกำหนดใน amendment นี้เป็นส่วนหนึ่งของ SPEC-328 และมีลำดับเหนือ creative advice หรือ guard เชิงรูปแบบที่ขัดกันในเอกสารก่อนหน้า การเปลี่ยนต้อง reuse pipeline/worker jobs/media/render/storage เดิม และดำเนินต่อจาก implementation ที่ค้างอยู่โดยเก็บรักษา worktree changes อื่น

## Owner amendment — Surreal Comedy & Character-driven Attraction Content (2026-12-13)

### Objective

เพิ่มความหลากหลายของวิดีโอใน Auto Review และทางผลิต Attraction Content ที่เชื่อมกับ Page DNA/Drama Universe เพื่อดึงผู้ชมด้วยความสนุก ความประหลาดใจ ตัวละคร และเรื่องราว โดยให้ Audience Growth, Watch Time, Shareability และ Character Recognition เป็นเป้าหมายของเนื้อหากลุ่มนี้ ไม่จำเป็นต้องขายสินค้าทุกคลิป

### Open creative formats and narrative dynamics

ให้ LLM คิดรูปแบบและเหตุการณ์ได้อย่างอิสระ Creative Format ต่อไปนี้เป็นแนวทาง ไม่ใช่ closed enum, รายการที่ต้องเลือกครบ หรือ mandatory template:

- Surreal Comedy, Absurd Storytelling, Sci-fi Comedy, Fantasy Adventure, Everyday Fantasy, Culture Clash, Character Contrast Comedy, Unexpected Ending, Wholesome Comedy, Recurring Character Series, Narrator-driven Comedy และ Custom AI-generated Format
- Narrative dynamics ที่เลือกใช้ได้ ได้แก่ Unexpected Hook, Curiosity Gap, Character Contrast, Incongruity Comedy, Escalating Events, Running Gag, Unexpected Reveal, Plot Reversal, Emotional Shift, Narrative Surprise, Visual/Comic Payoff, Optional Cliffhanger และ Series Continuation
- ให้เรื่องเปลี่ยนทิศทางหรือมีหลายเหตุการณ์ได้ตามประโยชน์ของเรื่อง ห้าม hard-code จำนวนเหตุการณ์, จำนวน plot twist, cadence หรือการเปลี่ยนภาพทุกช่วงเวลา

LLM เลือกได้ว่าจะจบในตอนหรือสร้างตอนต่อเนื่อง, ใช้ตัวละครเดิมหรือตัวละครใหม่ และปรับ comedy/emotional style ตาม Page DNA, ผู้ชม, ความสัมพันธ์, สถานที่, ประวัติ content และ creative experiments ที่มีข้อมูลจริง

### Character, narration and visual storytelling

Reuse Character Management และ Drama Universe เดิม รองรับ lead/supporting/fantasy characters, robots, aliens, talking animals และตัวละครที่ LLM คิดขึ้นใหม่ โดยเก็บ character identity, personality, relationships, visual identity และ voice ข้ามตอนเมื่อมีข้อมูลอ้างอิง ให้เนื้อหาจบในตอนและซีรีส์ต่อเนื่องได้โดยไม่สร้าง character registry หรือ production pipeline ใหม่

รองรับ Character Dialogue, Third-person Narrator, Comic Narrator, Deadpan Narration, First-person Narration, Hybrid Narration และ Visual-only Storytelling ให้ planner เลือกให้เข้ากับเรื่อง Reuse voice, TTS, audio composition, subtitle และ video assembly ที่มี รองรับบทพูดน้อยหรือไม่มีบทพูดและไม่บังคับ lip-sync

Scene/shot planning ส่งต่อทิศทาง Cinematic Realism, Photorealistic Fantasy, Visual Effects, Surreal Environments, Character Reaction, Object Interaction, Cinematic Action, Visual Comedy, Environmental Transformation, Emotional Close-up และ Cinematic Montage ได้ตามความเหมาะสม ให้ภาพและการกระทำเล่าเหตุการณ์เองได้ ไม่เป็นเพียงภาพประกอบ dialogue และรักษา identity/wardrobe/voice/location continuity เมื่อใช้ Drama Universe

### Optional product context and adaptive duration

สินค้าเป็น context ทางเลือก ระบบผลิต Pure Entertainment ได้โดยไม่มีสินค้า โดยห้ามสร้างหรือผูก dummy marketplace product เพื่ออ้อมข้อกำหนด schema หากไม่มีสินค้าให้ใช้ story/character/Page DNA ตาม pipeline ที่เหมาะสม; หากมีสินค้าให้ LLM เลือก Natural Product Integration, Lifestyle Integration, Story Integration, Cinematic Product Placement หรือไม่ใส่สินค้าในเรื่องเลยตามบริบท รักษา product truth, reference identity, affiliate disclosure และ platform policy เมื่อมี commerce context ใช้ Evergreen Commerce เป็นค่าเริ่มต้นของ organic content; ห้ามอ้างผลเหนือจริงหรือผลลัพธ์สินค้าเกินหลักฐาน

รองรับ duration ที่ผู้ใช้ตั้งและความยาวที่เหมาะกับเรื่อง เช่น Visual Comedy 10–30 วินาที, Micro Story 30–60 วินาที, Adventure Comedy 60–180 วินาที และ longer-form episode เมื่อ pipeline/provider ปัจจุบันรองรับ ให้ planner เลือกความยาวและ shot structure แบบยืดหยุ่นตาม user intent/capability จริง ไม่เพิ่มเพดานเชิงความคิดสร้างสรรค์หรือ hard-coded duration gate ที่ไม่จำเป็น ข้อจำกัดสูงสุดที่ provider, renderer หรือปลายทางบังคับเป็นข้อเทคนิคจริงและต้องแสดงตรงตาม capability

### Creative format extension and Page DNA learning

ตรวจ Skill Registry, Content Mode, Review Tone และ Creative Planning ก่อนต่อยอด โดยลงทะเบียนแนวทางใหม่ผ่าน Skill/Extension mechanism หรือ planner ที่ใช้อยู่ และให้ LLM สร้าง custom format ที่ไม่ได้อยู่ในตัวอย่างได้ ไม่สร้าง production pipeline แยกต่อ format และไม่เปลี่ยน architecture หลักเมื่อเพิ่ม creative style ใหม่ Metadata ของแผน/งานควรรองรับ creativeFormat, narrativePattern, hookType, comedyStyle, characterIds, narrationMode, visualEvents, plotStructure, duration, productionCost และ experimentId แบบ optional/อ่านย้อนหลังได้ ผ่าน metadata contract ที่มีอยู่เมื่อทำได้

เชื่อม Page DNA เพื่อแนะนำ attraction content ที่เข้ากับ channel identity และเชื่อมผลเผยแพร่จริงกับ metadata/experiment เท่าที่ provider ส่งให้ วิเคราะห์ Views, Watch Time, Shares, Replays, Followers และ Commerce Metrics เมื่อมีข้อมูลและ coverage จริงเท่านั้น แยก missing/unavailable metrics จากค่าศูนย์ และห้ามประกาศว่า format สำเร็จจาก prompt, draft หรือข้อมูลที่ไม่มีหลักฐานหลังเผยแพร่

### Production and review behavior

ใช้ production pipeline, worker jobs, credits, voices, assets, audio และ renderer เดิมให้มากที่สุด Creative QA, format preference, score, Page DNA suggestion, missing optional character/context, unavailable metrics หรือรูปแบบ LLM ที่ไม่ตรง metadata schema เป็น advisory/fallback และต้องไม่เพิ่ม approval step หรือหยุด auto production ก่อน private final video ผู้ใช้ตรวจงานที่ final private rendered video ตามพฤติกรรม Auto Review เดิม รักษา hard constraints เฉพาะ auth/tenant, สิทธิ์ provider, การจองเครดิต/idempotency, source/asset integrity, safety, file existence/playability และ platform/publishing requirements ที่ใช้จริง

### Acceptance evidence for this amendment

สร้างวิดีโอตัวอย่างจริงอย่างน้อย 3 แบบ: (1) Surreal Comedy ด้วยตัวละคร/Drama Universe เดิม (2) Fantasy หรือ Sci-fi Adventure ใช้ Narrator และ (3) Absurd Comedy ที่เชื่อมสินค้าอย่างเป็นธรรมชาติ พร้อมทดสอบ pure entertainment ที่ไม่มีสินค้าเป็น context ด้วย ตรวจความต่างของ narrative structure, character identity, visual events, comedy timing, audio/narration, duration และความน่าสนใจของเรื่อง โดยเก็บ run/revision/artifact และผลจริง หาก provider, account, asset หรือเครดิตทำให้ render ไม่ได้ ให้บันทึก NOT TESTED พร้อมเหตุผลและทำส่วนอื่นต่อ ห้ามบันทึก PASS หากยังไม่มีไฟล์เล่นได้และหลักฐานตรวจชิ้นงาน

| ID | สถานการณ์ | หลักฐานที่ต้องตรวจได้ |
| --- | --- | --- |
| AC-15 | Surreal Comedy ใช้ตัวละครและ Drama Universe ที่เลือก | เรื่องและเหตุการณ์ต่างจากรีวิวสินค้าอย่างเห็นได้ชัด พร้อม continuity ของ identity/personality/voice/visual references |
| AC-16 | Fantasy/Sci-fi Adventure ใช้ narrator หรือ visual-only storytelling | ได้ narration/audio/subtitles ตามแผน หรือเล่าได้ด้วยภาพโดยไม่มี lip-sync บังคับ |
| AC-17 | Absurd Comedy ผสานสินค้าตามบริบทและมี Pure Entertainment แบบไม่มีสินค้า | มีและไม่มี product context ได้โดยไม่สร้าง dummy SKU; การแสดงสินค้าเป็นธรรมชาติและ claim ตรงหลักฐาน |
| AC-18 | Duration, format และ metadata แตกต่างกัน | สร้าง short/micro-story และความยาวอื่นเมื่อ provider รองรับ บันทึก metadata โดยไม่มี closed creative-format enum หรือ checklist gate |
| AC-19 | Page DNA/metrics แนะนำและเรียนรู้ creative experiments | metadata เชื่อม run กับ post/experiment ได้เมื่อมี integration; analytics ใช้เฉพาะ metrics ที่ได้รับจริงและแสดง coverage/missing state |

ข้อกำหนดนี้ขยายแนวทาง Attraction Content ของ SPEC-328 โดยไม่ลดทอน requirement เดิมด้านการผลิตวิดีโอเต็มอัตโนมัติ, private preview และ final review และไม่เปลี่ยน creative suggestion ให้เป็น blocking guard.
