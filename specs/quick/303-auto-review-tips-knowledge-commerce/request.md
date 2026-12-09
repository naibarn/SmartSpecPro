# Request

เพิ่ม Content Tone `tips_knowledge_commerce` ใน Auto Review เดิม เพื่อคิดหัวข้อความรู้/เคล็ดลับที่สัมพันธ์กับสินค้าที่เลือก ให้ผู้ใช้เลือกหัวข้อก่อนสร้างวิดีโอด้วย staged pipeline เดิม และรักษา Product ID, affiliate mapping, ตัวละคร, ภาพ, เสียง, caption และการเผยแพร่เดิม

ผู้ใช้ให้ทำจนเสร็จและ deploy ไปยัง development site โดยไม่ถามยืนยันเพิ่ม และกำชับไม่เพิ่ม guardrail หรือ approval gate ใหม่

## Assumptions

- `product_review` และ `product_inspired` ต้องคงพฤติกรรมเดิม
- ใช้ขั้นเลือก concept เดิม; จำนวนหัวข้อ 1/3/5/10, sub-tone และ CTA เป็นค่ากำหนดเนื้อหา ไม่ใช่ quality gate
- ค่าเริ่มต้นของ Tips & Knowledge คือ sub-tone `auto`, 3 หัวข้อ และ CTA `no_sales_cta`
- Page DNA/กลุ่มผู้ชมใช้เมื่อมีข้อมูลอยู่ใน run context; ห้ามเพิ่มระบบตั้งค่า Page DNA ใหม่ในงานนี้
- ไม่มีการเปลี่ยน schema ฐานข้อมูลหรือสร้าง pipeline ใหม่

## Scope

- เพิ่ม contract และ controls สำหรับ content mode, sub-tone, จำนวนหัวข้อ และ CTA
- ส่งค่าผ่าน `referenceAnchors` ไปยังตัววางแผน concept/story ของ staged pipeline
- ปรับ prompt และจำนวน options แบบ dynamic แล้วใช้ picker เดิมให้เลือก 1 หัวข้อ
- ตรวจ regression ของโหมดเดิม, concept selection และ Product ID/affiliate path
- focused verification, canonical integration และ deploy/restart `legacy-debian-dev`
