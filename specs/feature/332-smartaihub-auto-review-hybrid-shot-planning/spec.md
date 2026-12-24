---
spec_id: 332
semantic_id: smartaihub.auto-review-hybrid-shot-planning
title: Auto Review Hybrid Shot Planning
revision: R0.1
date: 2026-12-24
status: DRAFT
scope: SmartAIHub Auto Review
---

# SPEC-332 — Auto Review Hybrid Shot Planning

สถานะ: Draft สำหรับทบทวนก่อนนำไปพัฒนา

ขอบเขตผลิตภัณฑ์: Auto Review ใน SmartAIHub

ข้อเสนอที่เกี่ยวข้อง: ใช้ Remotion renderer เดิม และเรียกใช้ความสามารถสร้าง Animated Documentary / Explainer ที่มีอยู่แล้วเป็นรายช็อต

## 1. เป้าหมาย

เพิ่มตัวเลือกเสริมใน Auto Review ให้ผู้ใช้เลือก “เพิ่มแอนิเมชันช่วยเล่าเรื่อง” หลังจากผู้ใช้อนุมัติ idea แล้ว ระบบต้องวางแผนและสร้างวิดีโอให้เสร็จอัตโนมัติ โดยผสมสิ่งต่อไปนี้ในวิดีโอเดียว:
1. ช็อตรีวิวสมจริงที่มีคน ตัวละคร สินค้า และการสาธิต เป็นแกนหลัก
2. ช็อต Animated Documentary / Explainer จากความสามารถที่มีอยู่แล้ว เมื่อแนวคิดหรือกระบวนการอธิบายด้วยภาพสมจริงได้ยาก
3. Animation layer ที่ Remotion สร้างและซ้อนบนช็อตสมจริง เมื่อควรคงคน สินค้า หรือฉากเดิมให้ผู้ชมเห็น

ระบบเป็นผู้เลือกวิธีและจังหวะของแต่ละช็อต ผู้ใช้ไม่ต้องกำหนดเองว่าช็อตใดควรเป็น Explainer หรือมี layer เพิ่ม

## 2. หลักการออกแบบ

- ตัวเลือกนี้เป็น opt-in; เมื่อปิด ต้องได้ workflow และผลลัพธ์แบบ Auto Review เดิม
- การเปิดใช้ไม่ได้เปลี่ยนคลิปทั้งเรื่องให้เป็น Animated Documentary
- Documentary / Explainer ที่มีอยู่เป็นความสามารถต้นทางสำหรับสร้างบางช็อต ไม่ใช่ชนิดวิดีโอใหม่ในขอบเขตสเปกนี้
- ภาพรีวิวสมจริงและสินค้ายังคงเป็นแกนหลัก
- ใช้ Explainer insert เมื่อภาพนั้นต้องการพื้นที่เต็มเฟรมหรือรายละเอียดมากจน layer ทับช็อตอ่านไม่ชัด
- ใช้ animation layer เมื่อควรให้ภาพคน/สินค้า/ฉากสมจริงคงอยู่และให้ภาพเคลื่อนไหวอธิบายอยู่ร่วมกัน
- สร้างข้อความที่ต้องอ่านได้แน่นอนด้วย Remotion ห้ามพึ่งข้อความที่ฝังอยู่ในภาพจาก video generation model
- ผู้ใช้อนุมัติเฉพาะ idea; หลังจากนั้นการวางแผนช็อต สร้าง asset ประกอบภาพ ตรวจคุณภาพ และ render ทำงานอัตโนมัติ

## 3. ขอบเขต


### รวมในสเปก

- ตัวเลือกใน Auto Review สำหรับเปิด/ปิดการเสริมด้วย animation
- ตัววางแผนภาพรายช็อต (Hybrid Shot Planner)
- การเลือกใช้ realistic shot, Explainer insert หรือ animation overlay ใน timeline เดียว
- การสร้างแผน layer ที่ Remotion ใช้ประกอบวิดีโอ
- การเรียก pipeline Documentary / Explainer ที่มีอยู่สำหรับสร้างช็อตย่อย
- การตรวจผล render และแก้แผน/สร้างใหม่อัตโนมัติตามเงื่อนไขที่กำหนด

### ไม่รวมในสเปก

- การสร้างชนิดวิดีโอ Documentary / Explainer ใหม่
- การยกเลิกหรือแทนที่ workflow Auto Review เดิม
- การให้ mascot พูดหรือขยับปากตามเสียง
- การให้ video generation model สร้างข้อความ โลโก้ ตัวเลข หรือคำอธิบายที่ต้องสะกดถูก
- การสร้างคำกล่าวอ้างสินค้าโดยไม่มีแหล่งข้อมูลใน product data หรือบทที่ผ่านการอนุมัติ
- การปรับปรุง Motion Studio เดิมทั้งระบบ

## 4. Workflow


```text
ผู้ใช้เลือกสินค้า/ตัวละคร/แนวทาง และอนุมัติ idea
                    ↓
Auto Review สร้างบทพูดและแผนช็อตตาม workflow เดิม
                    ↓
Hybrid Shot Planner วิเคราะห์บท ช็อต ภาพ และข้อมูลสินค้า
                    ↓
กำหนดแต่ละช็อตเป็น Realistic / Explainer Insert / Animation Overlay
                    ↓
สร้างภาพและ layer ผ่าน pipeline ที่เหมาะสม
                    ↓
Remotion ประกอบทุกช็อต เสียง และ layer เป็นวิดีโอเดียว
                    ↓
ตรวจคุณภาพอัตโนมัติ → ปรับแก้/สร้างใหม่ตามจำเป็น → ส่งผลลัพธ์
```

เมื่อปิดตัวเลือก ให้ข้าม Hybrid Shot Planner และคงเส้นทางเดิม

## 5. วิธีตัดสินใจรายช็อต

Planner วิเคราะห์ความหมายของบทพูดและหน้าที่ของช็อต ไม่เลือก layer เพียงเพื่อเพิ่มความสวยงาม

| สถานการณ์ | การตัดสินใจที่ควรพิจารณา |
| --- | --- |
| คนกำลังแสดงสินค้า ทดลองใช้ หรือพูดประเด็นทั่วไป | คงเป็น Realistic shot; ไม่ต้องเพิ่ม layer หากไม่ช่วยให้เข้าใจ |
| อธิบายคุณสมบัติที่มีข้อมูลยืนยัน และควรเห็นสินค้าควบคู่ | ใช้ Animation Overlay เช่น callout, เส้นชี้, diagram หรือภาพตัดขวาง |
| อธิบายกระบวนการภายในหรือแนวคิดที่ต้องเห็นภาพเต็มและซับซ้อน | สร้าง Explainer Insert แยกช็อตจาก pipeline Documentary ที่มีอยู่ แล้วกลับสู่ Realistic shot |
| ประเด็นมีความรู้สึกหรือบทสนทนาที่ต้องเห็นสีหน้า | ให้ภาพสมจริงนำ และงด/ลด layer ที่เบี่ยงความสนใจ |
| มีข้อความ ตัวเลข หรือชื่อส่วนประกอบที่ต้องอ่านถูกต้อง | สร้างข้อความด้วย Remotion จากข้อความที่ผ่านการอนุมัติ/ข้อมูลอ้างอิง |
| ไม่มีข้อมูลรองรับ หรือภาพเสริมไม่เพิ่มความเข้าใจ | ไม่สร้างคำอธิบายหรือ layer เพิ่ม |

### ตัวอย่างน้ำมันเครื่อง

- ช็อตหลัก: คน/ตัวละครถือสินค้าและพูดถึงการดูแลเครื่องยนต์แบบสมจริง
- ถ้าคำพูดอธิบายการหล่อลื่น: คงภาพคนหรือสินค้าไว้ แล้วซ้อนภาพ diagram/เครื่องยนต์ตัดขวางพร้อมเส้นการไหลของน้ำมันเป็น Animation Overlay หากแสดงร่วมกันได้ชัด
- ถ้ากลไกซับซ้อนเกินพื้นที่ overlay: แทรก Explainer Insert สั้น ๆ ที่สร้างด้วย prompt โดยไม่มีข้อความสำคัญฝังในภาพ จากนั้น Remotion วาง label ที่ถูกต้อง
- กลับสู่ช็อตสมจริงเพื่อให้สินค้าและผู้พูดกลับมาเป็นจุดสนใจ

## 6. Shot Plan Contract

Planner ต้องส่งผลลัพธ์แบบ structured data ที่ validate ได้ ไม่ส่งโค้ด render อิสระจาก LLM ใน production

แต่ละช็อตอย่างน้อยต้องมี:
- shot_id, sequence_index, duration, narration_ref
- story_beat และ visual_intent
- render_mode: realistic, explainer_insert, หรือ animation_overlay
- source_ref: แหล่งบทพูด ข้อมูลสินค้า ภาพอ้างอิง หรือ asset ที่ใช้
- assets: รายการ asset และ prompt ที่จำเป็น โดยแยก asset สร้างด้วย model ออกจากข้อความ/กราฟิกที่ Remotion สร้าง
- overlay_plan: ชนิด layer, เวลาเข้า/ออก, ตำแหน่ง, scale, ลำดับซ้อน, motion และ anchor ที่อ้างอิง
- continuity_notes: palette, style, ฉาก/ตัวละคร/สินค้า ที่ต้องรักษาความต่อเนื่อง
- exclusions: สิ่งที่ห้ามบัง ห้ามเปลี่ยน หรือห้ามสร้างคำกล่าวอ้าง
- reason: เหตุผลที่ใช้ Explainer/Overlay หรือเหตุผลที่คงช็อตเดิม

ตัวอย่างเชิงแนวคิด:

```json
{
  "shot_id": "shot-06",
  "render_mode": "animation_overlay",
  "narration_ref": "line-12",
  "visual_intent": "อธิบายการไหลเวียนของน้ำมันภายในเครื่องยนต์",
  "assets": [
    { "type": "engine_cutaway_animation", "generated_text": false },
    { "type": "remotion_label", "text_ref": "product_fact-oil-flow" }
  ],
  "overlay_plan": {
    "start_at": 1.2,
    "duration": 3.4,
    "anchor": "right_safe_area",
    "avoid": ["speaker_face", "product"]
  }
}
```

Schema จริงต้องใช้ timebase และ asset reference ที่เข้ากับโครงสร้าง Auto Review/Remotion ปัจจุบัน

## 7. กติกาการสร้างภาพและข้อความ


### Video generation model

- ใช้สร้างภาพเคลื่อนไหว ฉากอธิบาย หรือ texture/visual ที่ไม่ต้องมีข้อความแน่นอน
- Prompt ต้องระบุให้หลีกเลี่ยงข้อความ โลโก้ UI และตัวเลขที่อ่านได้ เว้นแต่เป็น visual background ที่ไม่ต้องพึ่งการอ่าน
- รักษาความต่อเนื่องของสินค้าและบุคคลตาม asset/reference ที่มี หากช็อตนั้นเป็นรีวิวสินค้า
- Audio ใน Explainer Insert ต้องไม่ทำให้เสียงบรรยายซ้ำหรือขัดกับเสียงหลัก; ใช้ narration track ของคลิปเป็น master และปิดเสียงที่ติดมากับ insert โดยปริยาย

### Remotion

- สร้างข้อความ ภาษาไทย ตัวเลข ป้ายกำกับ เส้นชี้ กราฟ และ animation ที่ต้องควบคุมตำแหน่ง/เวลาได้แน่นอน
- รองรับ transparent/overlay composition หรือประกอบใน composition เดียวกับ footage ตามความสามารถ renderer ปัจจุบัน
- ตรวจ safe area, การอ่านได้บนมือถือ, การตัดบรรทัด และการไม่บังสินค้า/ใบหน้า
- ใช้ component/template ที่อนุมัติไว้ ไม่ให้ LLM ส่ง executable code อิสระเพื่อ render งานผู้ใช้

## 8. ความต่อเนื่องของภาพ

- Explainer Insert ต้องเป็นส่วนหนึ่งของการเล่าเรื่องเดียวกัน ไม่ใช่คลิปแทรกที่ไม่เกี่ยวกับบทพูด
- ใช้สี รูปทรง แสง น้ำหนักเส้น และ motion language ที่สัมพันธ์กับวิดีโอหลัก
- เมื่อเหมาะสม ให้ใช้ transition เข้า/ออกหรือ visual anchor ที่เชื่อมกลับไปยังสินค้า/ฉากจริง
- Mascot เป็น visual guide แบบไม่มีบทพูดและไม่ทำ lip-sync; ใช้เฉพาะเมื่อช่วยชี้ เน้น หรือพาผู้ชมผ่านข้อมูล
- Mascot ไม่ควรปรากฏทุกช็อต และไม่ควรบดบังตัวละคร สินค้า หรือสาระหลัก
- ห้ามทำให้ภาพ animation ดูเหมือนฟุตเทจสินค้าจริง หรือทำให้ผู้ชมเข้าใจผิดว่าเป็นการทดลองจริง

## 9. Automated QA และการแก้ไข

หลัง render ระบบตรวจอย่างน้อย:
- timeline ครบ ไม่มีช่วงดำ เฟรมค้าง หรือ asset หาย
- voiceover/speech หลักยังตรงกับภาพและไม่มีเสียงซ้ำจาก insert
- ข้อความตรงกับ source text และอ่านได้ในขนาดส่งออก
- layer ไม่บังใบหน้า สินค้า หรือข้อความสำคัญ
- overlay เข้า/ออกตามช่วงบทพูดและไม่อยู่ค้างเกินหน้าที่
- ช็อตสมจริงกับ Explainer ต่อกันเข้าใจได้ และกลับสู่สินค้า/ตัวละครได้ชัด
- ไม่มีตัวเลขหรือคุณสมบัติที่ไม่ได้มาจากข้อมูลอ้างอิง

ถ้า QA พบปัญหา ให้ปรับ shot plan หรือ timing/component แล้ว render ซ้ำตาม retry budget ที่กำหนด งานที่แก้ไม่ได้ต้องถูกระบุในผลลัพธ์ ไม่ควรปล่อยให้ผ่านแบบเงียบ ๆ

## 10. UI และการตั้งค่า

- เพิ่ม checkbox ใน workflow Auto Review: “เพิ่มแอนิเมชันช่วยเล่าเรื่อง”
- ค่าเริ่มต้นเป็นปิด เพื่อไม่เปลี่ยนผลลัพธ์ของงานเดิมโดยไม่ตั้งใจ
- เมื่อเปิด ผู้ใช้ไม่ต้องเลือกช็อตหรือชนิด layer ระบบจัดการให้อัตโนมัติ
- ในหน้าผลลัพธ์แสดงสรุปช็อตที่ใช้ Explainer Insert และ Animation Overlay เพื่อให้ตรวจสอบย้อนหลังได้
- การแก้บท/shot plan โดยผู้ใช้เป็นทางเลือกหลังระบบสร้างเสร็จ ไม่ใช่ขั้นบังคับก่อน render

## 11. เกณฑ์การยอมรับ

1. ปิด checkbox แล้วงาน Auto Review ใช้เส้นทางและผลลัพธ์ตามพฤติกรรมเดิม
2. เปิด checkbox แล้วระบบสามารถสร้างคลิปเดียวที่มีทั้ง realistic shots และ Explainer/overlay ตาม shot plan
3. Planner ตัดสินใจรายช็อตได้เอง โดยอ้างอิงบทพูดและ visual intent
4. ระบบเลือก overlay เมื่อควรรักษาภาพคน/สินค้า และเลือก insert เมื่อการอธิบายต้องใช้พื้นที่เต็มช็อต
5. ข้อความสำคัญและตัวเลขแสดงจาก Remotion ไม่ถูกสร้างเป็นข้อความใน video model
6. เสียงบรรยายไม่ซ้ำและ timeline ของ insert ตรงกับบท
7. Planner สามารถเลือกไม่เพิ่ม animation ได้เมื่อไม่ช่วยการเล่าเรื่อง
8. Remotion ประกอบ assets ทั้งสองประเภทเป็นวิดีโอสุดท้ายไฟล์เดียว
9. งานและผล render บันทึก source refs, skill/model refs, shot plan version และ artifact refs เพื่อให้ตรวจย้อนหลังได้
10. การใช้ความสามารถ Documentary เดิมไม่เปลี่ยน workflow หรือพฤติกรรมของงาน Documentary แบบ standalone


## 12. แผนส่งมอบ


### Phase 1: Planner และ overlay เบื้องต้น

- Checkbox opt-in
- Structured shot plan
- Remotion text/callout/diagram overlay จาก component ที่มี
- ทดลองกรณีอธิบายกระบวนการ เช่น ทางเดินน้ำมันเครื่อง

### Phase 2: Explainer insert แบบผสม

- Planner เรียก Documentary/Explainer generation เป็นรายช็อต
- ประกอบ insert กับช็อตสมจริงและ audio หลักใน timeline เดียว
- เพิ่ม style continuity และ QA อัตโนมัติ

### Phase 3: Mascot และคลัง visual language

- ใช้ mascot animation แบบไม่มีเสียง/ไม่ทำ lip-sync
- สร้างท่าทางและตำแหน่งที่เลือกตามหน้าที่ของช็อต
- บันทึก performance/QA เพื่อปรับ planner ให้เลือก layer ได้เหมาะขึ้น

## 13. ขอบเขตความรับผิดชอบและระบบที่ใช้ร่วมกัน

SPEC-332 กำหนด Hybrid Shot Planning สำหรับ Auto Review โดยใช้ Documentary / Explainer เดิมเป็น dependency รายช็อต

งานระยะยาวทั้งการวางแผนด้วย LLM การเรียก skill การสร้างสื่อ และการ render ต้องผ่าน `worker_jobs` และ outbox ตาม [Auto Review Worker Jobs](../../quick/300-marketplace-auto-review-worker-jobs/request.md)
