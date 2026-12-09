# Research Notes

- Canonical preflight: `BASELINE_READY`, local `main` และ canonical SHA ตรงกันที่ `55e91ee870aed75bce5a1d9abb847402aed7c460`; checkout มีงานค้างหลายเรื่อง จึงต้องคงไว้และ stage เฉพาะ delta ของงานนี้
- Content modes อยู่ใน `apps/web/shared/marketplaceAutoReview/emotionalDirection.ts`; ปัจจุบันมี `product_review` และ `product_inspired`
- Product detail ส่ง `contentMode` และ creative settings ใน `referenceAnchors`; staged pipeline อ่านค่าจาก metadata แล้วเรียก `generateStagedStoryArcPlanWithLLM`
- Planner ใช้ `conceptsOnly` เพื่อเสนอ 3 options ก่อน storyboard; UI `StagedStoryConceptPicker` เลือก 1 option และเรียก flow สร้าง storyboard เดิม
- Planner ปัจจุบันบังคับ options 3 รายการและมี uniqueness handling เดิม; เปลี่ยนจำนวนตาม config เฉพาะโหมดใหม่ โดยไม่มี check คะแนนหรือ approval เพิ่ม
- Product ID ถูกคงใน staged plan; affiliate URL ถูก lookup จาก run/product ใน publish router/service เดิม ไม่ต้องสร้าง mapping ใหม่
- ไม่พบ Page DNA หรือ target audience ใน `MarketplaceCaptureProductDetail`/staged planner context ปัจจุบัน; จึงส่งต่อเมื่อมีอยู่ใน `referenceAnchors` แบบ optional และไม่สร้าง data source ใหม่
- ไม่มี migration หรือ dependency ใหม่ที่จำเป็น
- UI ใช้ Astryx `Selector`, `VStack`, `Collapsible` อยู่แล้ว; เพิ่ม controls ใน component เดิมและทดสอบด้วย Vitest/Testing Library
