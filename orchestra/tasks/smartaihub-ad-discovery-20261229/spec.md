SPEC: เพิ่มแหล่งค้นหาสินค้าจากโฆษณาใน SmartAIHub Chrome Extension
สถานะ: Draft สำหรับนำไปพัฒนา
ระบบเป้าหมาย: SmartAIHub Chrome Extension / SmartAIHub Companion รุ่นเดิม
ประเภทงาน: เพิ่มความสามารถ โดยรักษาฟังก์ชันเดิมทั้งหมด
1. เป้าหมาย
เพิ่มทางเลือกให้ผู้ใช้ค้นหาและคัดเลือกสินค้าจากรายการที่พบว่ามีโฆษณากำลังแสดงอยู่บน Meta Ads Library โดยนำข้อมูลสินค้าไปเข้ากระบวนการตรวจสอบ Shopee Affiliate ที่มีอยู่แล้ว เช่น ค่าคอมมิชชัน ยอดขาย ราคา และการสร้างลิงก์ Affiliate

การค้นหาจาก keyword และฟังก์ชันเดิมใน Extension ต้องทำงานได้เหมือนเดิม ผู้ใช้เลือกใช้แหล่งค้นหาเดิมหรือแหล่งโฆษณาได้ตามต้องการ
2. หลักการทำงาน
แยกกระบวนการเป็นสองช่วง:
1. ค้นพบสินค้า: อ่านรายการโฆษณาที่กำลังแสดงจาก Meta Ads Library แล้วหาโฆษณาที่มีลิงก์ปลายทางไปยัง Shopee
2. ตรวจข้อมูล Affiliate: นำสินค้าแต่ละรายการไปตรวจในบริบทบัญชี Shopee Affiliate ของผู้ใช้ ผ่านกลไกเดิมของ Extension/Companion
การพบโฆษณาเป็นเพียงสัญญาณประกอบการตัดสินใจ ไม่ใช่หลักฐานว่าสินค้าขายดี มีกำไร หรือมีค่าคอมสูง
3. ขอบเขต
3.1 รวมในงานนี้
- เพิ่มโหมดหรือแท็บ “สินค้าที่มีโฆษณา” ในหน้ารายการสินค้าเดิม
- ค้นโฆษณาจาก Meta Ads Library โดยกำหนดสถานะ active และประเทศเป้าหมายได้ โดยค่าเริ่มต้นเป็นประเทศไทย
- รองรับคำค้นที่ผู้ใช้ระบุ และมีคำค้นเริ่มต้น shopee.co.th เพื่อค้นหาโฆษณาที่มีปลายทาง Shopee
- ดึงลิงก์ Shopee จากโฆษณา แกะลิงก์ redirect ของ Facebook และระบุสินค้าเมื่อพบรหัสร้าน/สินค้า
- รวมโฆษณาหลายชิ้นที่ชี้ไปยังสินค้าชิ้นเดียวกัน
- แสดงข้อมูลโฆษณา พร้อมเปิดโฆษณาต้นทางใน Meta Ads Library ได้
- ส่ง candidate ไปยังขั้นตอนตรวจ Shopee Affiliate และรายการสินค้าเดิมของ SmartAIHub
- เพิ่มตัวกรองและการเรียงผลสำหรับรายการสินค้าจากโฆษณา
- มีสถานะ loading, empty, partial result และ error ที่เข้าใจได้
3.2 ไม่รวมในงานนี้
- ไม่ลบ ย้าย หรือเปลี่ยนพฤติกรรมของ keyword search, Product List, Capture Review, AI Insights, Queue, Send candidates หรือฟังก์ชันเดิมอื่น
- ไม่เปลี่ยนระบบโพสต์หรือสร้างคอนเทนต์
- ไม่อ้างยอดใช้จ่ายโฆษณา impressions, clicks หรือ conversion เว้นแต่แหล่งข้อมูลที่ใช้ให้ค่าดังกล่าวจริงและมีการระบุที่มา
- ไม่เพิ่มการล็อกอิน Meta หรือเก็บรหัสผ่าน Meta ใน Extension
- ไม่เปลี่ยนวิธีสร้าง affiliate link เดิม
4. ตำแหน่ง UI และพฤติกรรม
เพิ่มตัวเลือกในส่วนค้นหารายการสินค้า โดยใช้รูปแบบที่เข้ากับ UI เดิม เช่น segmented control หรือแท็บ:
- ค้นหาปกติ — ใช้การค้นหาและสแกนรายการ Shopee Affiliate แบบเดิม
- สินค้าที่มีโฆษณา — ค้นหาโฆษณาจาก Meta Ads Library แล้วนำสินค้าไปตรวจ Affiliate
ในโหมดสินค้าที่มีโฆษณา ให้มี:
- ช่องคำค้น (ค่าเริ่มต้น shopee.co.th)
- ประเทศเป้าหมาย (ค่าเริ่มต้น Thailand)
- สถานะโฆษณา: Active เป็นค่าเริ่มต้น
- ช่วงวันเริ่มโฆษณาหรือจำนวนวันขั้นต่ำ (ถ้าแหล่งข้อมูลมีวันเริ่มให้ตรวจ)
- ปุ่ม ค้นหาโฆษณา และปุ่ม โหลดผลเพิ่ม
- ปุ่มต่อรายการ: ตรวจใน Shopee Affiliate, เปิดโฆษณา, เพิ่มเข้า Queue/รายการที่เลือก ตาม action เดิมที่มี
การสลับโหมดต้องไม่ล้างค่าค้นหา รายการที่ผู้ใช้เลือก หรือ Queue ปัจจุบันโดยไม่แจ้งผู้ใช้
5. ขั้นตอนการทำงาน
1. ผู้ใช้เปิดโหมด “สินค้าที่มีโฆษณา” และเริ่มค้นหา
2. ตัวค้นหาโฆษณาเรียก Meta Ads Library ด้วยเงื่อนไข active, ประเทศ และคำค้นที่กำหนด
3. ตัวอ่านผลเก็บข้อมูลจากแต่ละ ad card ที่มองเห็น/โหลดได้:
   - Meta Ad Library ID
   - ข้อความที่จำเป็นสำหรับชื่อ/วันที่เริ่มแสดง
   - ลิงก์ปลายทาง Shopee
   - รูปตัวอย่าง ถ้าดึงได้จาก card
4. ระบบคลี่ Facebook redirect URL แล้วตรวจหา Shopee product URL หรือรูปแบบ product ID ที่รองรับ
5. ระบบ normalize เป็น key เดียวต่อสินค้า เช่น shop_id_item_id และรวมโฆษณาซ้ำไว้ในสินค้าเดียว
6. แสดง candidate พร้อมข้อมูลโฆษณาและสถานะการตรวจ Affiliate
7. เมื่อผู้ใช้กดตรวจ หรือเปิดการตรวจอัตโนมัติที่มีอยู่ ระบบใช้กลไก Shopee Affiliate เดิมเพื่อตรวจค่าคอม ยอดขาย ราคา เรตติ้ง และ Extra Commission เท่าที่ข้อมูลเดิมรองรับ
8. ผู้ใช้เลือกสินค้าหรือส่งเข้า Queue ผ่าน workflow เดิม
ถ้าโฆษณามีลิงก์ Shopee ที่ไม่สามารถระบุรหัสสินค้าได้ ให้แสดงเป็นรายการที่เปิดดูได้ แต่ระบุสถานะ “ระบุสินค้าอัตโนมัติไม่ได้” และไม่สร้าง product ID ขึ้นเอง
6. ข้อมูลที่แสดง
ข้อมูลจาก Meta Ads Library
- ชื่อ/ข้อความสินค้า (ระบุว่าเป็นข้อความที่อ่านจากโฆษณา หากยังไม่ใช่ชื่อสินค้าจริง)
- จำนวนโฆษณาที่พบซึ่งชี้ไปยังสินค้าตัวเดียวกัน
- วันที่เริ่มแสดงโฆษณา และจำนวนวันที่แสดง หากอ่านได้
- ลิงก์เปิด Ad Library ของแต่ละโฆษณา
- เวลาที่สแกนล่าสุด และเงื่อนไขการค้นหา
ข้อมูลจาก Shopee Affiliate
แสดงเฉพาะเมื่อเรียกตรวจจาก Affiliate แล้ว:
- ชื่อสินค้าจาก Shopee
- ราคา
- ค่าคอมมิชชันและสถานะ Extra Commission
- ยอดขาย/ยอดขายย้อนหลังตามฟิลด์ที่ระบบเดิมมี
- คะแนนและจำนวนรีวิว ถ้ามี
- สถานะตรวจสำเร็จ/รอตรวจ/ตรวจไม่สำเร็จ
- ลิงก์สินค้าและลิงก์ Affiliate ตามความสามารถเดิม
ต้องแยกที่มาของข้อมูลแต่ละกลุ่มให้ผู้ใช้เห็นชัด เช่น badge “พบจากโฆษณา” และ “ข้อมูล Affiliate”
7. ตัวกรองและการเรียงลำดับ
รองรับอย่างน้อย:
- ค้นในชื่อหรือข้อความสินค้า
- สินค้าที่มีโฆษณาหลายรายการ
- มี Extra Commission / ไม่มี Extra Commission / ยังไม่ได้ตรวจ
- ค่าคอมขั้นต่ำ เมื่อมีข้อมูล Affiliate แล้ว
- ยอดขายขั้นต่ำ เมื่อมีข้อมูล Affiliate แล้ว
- จำนวนวันโฆษณาขั้นต่ำ เมื่ออ่านวันเริ่มได้
- เรียงตามจำนวนโฆษณา, วันที่เริ่มเก่าสุด/ใหม่สุด, จำนวนวันแสดง, ค่าคอม และยอดขาย
ห้ามนำจำนวนโฆษณามาแสดงเป็นยอดขาย หรือใช้เป็นตัวแทนยอดขาย
8. โครงสร้างข้อมูลแนะนำ
interface AdProductCandidate {
  source: "meta_ads_library";
  productKey?: string;       // `${shopId}_${itemId}` เมื่อระบุได้
  shopId?: string;
  itemId?: string;
  canonicalShopeeUrl?: string;
  titleFromAd?: string;
  imageUrl?: string;
  ads: Array<{
    libraryId: string;
    libraryUrl: string;
    startedOn?: string;
    daysRunning?: number;
  }>;
  adCount: number;
  scannedAt: string;
  affiliateCheckStatus: "not_checked" | "checking" | "checked" | "failed";
  affiliateData?: ExistingAffiliateProductFields;
}
ใช้ชนิดข้อมูล candidate/product และ action ที่ Extension มีอยู่แล้ว หากมีชนิดที่เทียบเท่า หลีกเลี่ยงการสร้าง product model คู่ขนานโดยไม่จำเป็น เพิ่ม source และข้อมูลโฆษณาเป็น metadata ที่ไม่ทำให้ consumer เดิมพัง
9. การเชื่อมต่อและการแบ่งหน้าที่
- ตัวค้นหาโฆษณารับผิดชอบเฉพาะค้นและแปลงผลจาก Ads Library เป็น candidate
- Chrome Extension รับผิดชอบ UI, การเลือก candidate, การแสดงผล และการเรียก workflow ของ SmartAIHub เดิม
- การตรวจข้อมูล Shopee Affiliate ใช้กลไกที่ Extension/Companion ใช้อยู่แล้ว ไม่ทำซ้ำการ login หรือเก็บ session ซ้ำ
- หากมี local companion/backend ให้การดึง Ads Library วิ่งผ่าน service ที่มีอยู่หรือ adapter แยก โดยมี timeout, cancellation และผลลัพธ์แบบ partial
- การค้นหาโฆษณาต้องไม่ผูกกับการสแกน DOM ของหน้ารายการ Shopee Affiliate จนทำให้การสแกนเดิมช้าหรือเปลี่ยนผล
- กำหนด interface สำหรับ discovery source เพื่อให้เพิ่มแหล่งอื่นในอนาคตได้ โดยไม่เปลี่ยนสัญญา candidate ของระบบเดิม
10. การ deduplicate และการอัปเดต
- ใช้ product key เป็นตัวรวมหลักเมื่อมี shop_id และ item_id
- ลิงก์โฆษณาไม่ซ้ำกันโดยใช้ library_id
- หากระบุ product key ไม่ได้ ให้เก็บรายการแยกตาม Ad Library ID และไม่รวมด้วยชื่ออย่างเดียว
- สแกนซ้ำแล้วอัปเดตเวลาและเพิ่ม/ปรับข้อมูลโฆษณา โดยไม่ลบผล Affiliate ที่ตรวจสำเร็จแล้ว เว้นแต่ข้อมูลสินค้าเปลี่ยนจนต้องตรวจใหม่
- ป้องกัน candidate ซ้ำใน Queue ด้วย key เดิมของระบบ
11. ความเข้ากันได้และการรักษาฟังก์ชันเดิม
ข้อกำหนดบังคับ:
- ฟังก์ชันเดิมทั้งหมดต้องยังเข้าถึงได้จาก UI
- API/message contract เดิมต้องคงรูปแบบเดิม หรือเพิ่มเฉพาะ field ที่ optional และ backward-compatible
- หากผู้ใช้ไม่เลือกโหมดโฆษณา ระบบต้องทำงานเหมือนรุ่นก่อน
- ห้ามเปลี่ยนค่า filter เริ่มต้นของ Product List เดิม รวมถึง “Exclude sponsored” ในหน้าที่เกี่ยวข้อง
- การเพิ่มโหมดนี้ต้องไม่แก้พฤติกรรม Capture Review, Send candidates, Queue, product selection หรือ navigation เดิม
- เมื่อ Ads Library ใช้งานไม่ได้ ผู้ใช้ยังใช้ keyword search และฟังก์ชันเดิมได้
12. ความทนทานและข้อผิดพลาด
แสดงสถานะแยกสำหรับ:
- ไม่พบโฆษณา
- พบโฆษณา แต่ไม่มีลิงก์ Shopee
- มีลิงก์ Shopee แต่แปลงเป็นสินค้าไม่ได้
- Ads Library โหลดไม่ครบหรือจำกัดการเข้าถึง
- ตรวจ Affiliate ไม่สำเร็จ/ยังไม่ได้ล็อกอิน/ข้อมูลไม่พร้อม
- ยกเลิกการค้นหา หรือหมดเวลา
ต้องแสดงจำนวนผลที่อ่านได้และแจ้งว่าอาจเป็นผลบางส่วนเมื่อเลื่อนโหลดได้ไม่ครบ ห้ามแสดงจำนวนที่สแกนเป็นจำนวนโฆษณาทั้งหมดของ Meta
13. ความเป็นส่วนตัวและความปลอดภัย
- ห้ามส่ง cookie, session token หรือข้อมูลล็อกอิน Shopee/Meta ไปยังระบบอื่น
- ห้ามบันทึกข้อมูลรับรองลงใน local storage ใหม่เพื่อรองรับโหมดนี้
- ใช้บัญชี/สิทธิ์ Shopee Affiliate ตามวิธีเดิมของผู้ใช้
- จำกัดการประมวลผล URL ให้อยู่ในโดเมนที่จำเป็น และ validate URL ก่อนเปิดหรือดึงข้อมูล
- ไม่เปิดลิงก์โฆษณาอัตโนมัติ; ให้ผู้ใช้กดเปิดเอง
- ปฏิบัติตามข้อกำหนดและข้อจำกัดการเข้าถึงของ Meta Ads Library และ Shopee Affiliate ที่เกี่ยวข้อง
14. เกณฑ์ยอมรับ
1. ผู้ใช้เห็นตัวเลือก “ค้นหาปกติ” และ “สินค้าที่มีโฆษณา” ใน Extension เดิม
2. โหมดค้นหาปกติยังใช้งานได้เหมือนเดิม รวมถึงการสแกนรายการ, filter, การเลือกสินค้า และ Queue
3. โหมดโฆษณาค้น active ads ตามประเทศและคำค้นที่ระบุ และแสดงเวลาสแกน/เงื่อนไขค้นหา
4. ระบบดึง Shopee link ออกจาก Facebook redirect และ normalize product ID ได้กับรูปแบบ URL ที่รองรับ
5. โฆษณาหลายรายการของสินค้ารหัสเดียวกันถูกรวมเป็น candidate เดียว พร้อมจำนวนและลิงก์โฆษณาแต่ละรายการ
6. candidate จากโฆษณาสามารถส่งเข้ากระบวนการตรวจ Shopee Affiliate เดิมได้ และข้อมูลโฆษณายังคงแสดงหลังตรวจ
7. candidate ที่ตรวจ Affiliate ไม่ได้ยังเปิดดู Ad Library ได้ และแสดงสถานะผิดพลาดโดยไม่ทำให้หน้าจอหรือรายการเดิมเสีย
8. สแกนซ้ำไม่สร้าง candidate หรือ Queue entry ซ้ำโดยไม่จำเป็น
9. เมื่อ Ads Library ล้มเหลว ผู้ใช้ยังค้นสินค้าด้วย keyword และใช้ฟังก์ชันอื่นได้
10. UI ระบุชัดว่าการพบโฆษณาไม่ใช่ข้อมูลยอดขายหรือประสิทธิภาพโฆษณา
15. แนวทางพัฒนาเป็นลำดับ
1. ตรวจสอบ interface ปัจจุบันของ Extension/Companion, candidate model, Queue และกลไกตรวจ Affiliate
2. เพิ่ม discovery adapter สำหรับ Meta Ads Library พร้อม parser และ deduplication
3. เพิ่ม UI โหมดโฆษณา โดย reuse component ของรายการสินค้าเดิม
4. เชื่อม candidate เข้ากับการตรวจ Affiliate เดิม
5. เพิ่มสถานะผิดพลาดและความสามารถยกเลิก/โหลดผลเพิ่ม
6. ตรวจสอบ backward compatibility ตาม acceptance criteria โดยคงฟังก์ชันเดิมทั้งหมด
16. ข้อสังเกตจากตัวอย่างเครื่องมือที่ให้มา
แนวทางต้นแบบใน Shopee_Ad_Extra_Finder_Free ใช้ Meta Ads Library ค้น active ads ในประเทศไทย อ่าน card ที่โหลดบนหน้าเว็บ หา Shopee link และรวมตามรหัสสินค้า จากนั้นจึงตรวจค่าคอม/ยอดขายผ่าน Shopee Affiliate แยกอีกขั้น แนวคิดนี้ใช้เป็น reference สำหรับ data flow ได้ แต่ implementation ของ SmartAIHub ต้องต่อเข้ากับ Extension/Companion และ model เดิม ไม่ควรยกโค้ดหรือเปลี่ยนระบบเดิมทั้งชุดโดยไม่ตรวจสัญญาและข้อจำกัดของ repo ก่อน
## Implementation amendment — available, compliant source

Use the user's existing Meta connection only from the SmartAIHub backend; never expose its token to the Extension. Use the documented Meta Ads Archive API, active status and a selected country. Do not automate collection from the Ads Library web UI. Request only documented fields by default. If an authorized response includes a validated destination URL, normalize it and extract Shopee IDs. If no destination URL or product ID is returned, preserve the ad as its own unresolved candidate and let the user open the Ads Library entry and manually attach a Shopee product URL. Do not infer product identity from title or display-domain text. Mark API coverage as potentially partial for Thailand and distinguish that from an empty result.

## Owner scope clarification — web and Extension access

The same ad search must be available both from the regular authenticated SmartAIHub web app and from the Chrome Extension. Both surfaces call the same tenant-scoped SmartAIHub API and use the Meta connection already linked to that SmartAIHub account. The regular web app shows searchable ad results and can open the user-selected Ads Library or attached Shopee product URL. The Extension additionally offers its existing Capture Review and affiliate workflows when the user opens a resolved Shopee product. Do not imply the web page can inspect the user's Shopee Affiliate browser session itself.

## Owner decision — Meta coverage and Thailand fallback (2026-12-29)

Meta's current Ads Archive documentation limits ordinary commercial ads to the EU delivery region; ordinary Thai ads are not available through that API. Keep the official API path available only for EU countries, and provide manual ad-link import on both SmartAIHub web and the Extension for Thailand. Manual import accepts a validated Meta Ads Library URL, optional user-entered ad text/date and optional validated Shopee product URL. Do not scrape the Meta Ads Library web UI or infer product IDs. The Extension may send an explicitly linked Shopee product into the existing Affiliate workflow.
