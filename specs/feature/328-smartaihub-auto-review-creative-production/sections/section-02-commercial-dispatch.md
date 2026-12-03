# P0 การตรวจ commercial dispatch ณ จุดส่งจริง

สถานะ: implementation integrated (`55afd16fa`)

Direct Auto Review Meta Reel/Photo dispatch และ Affiliate first-comment ใช้เส้นทางพื้นฐานเดิม ไม่เรียก compliance preflight มาบล็อกโพสต์หรือคอมเมนต์; ผล compliance ใช้เป็น advisory. คง tenant/page permission, artifact integrity, duplicate protection และสถานะ/reconciliation จาก provider. มี regression test ยืนยัน Photo Post ยังส่งออก และ Affiliate comment ยังทำงานเมื่อ legacy compliance ปฏิเสธ.

หลักฐานและข้อจำกัด: [implementation result](../implementation/implementation-result-2026-12-03.md). ชุดทดสอบเต็ม native, Upload-Post, split, scheduled และ resume ตาม AC-07 ยังเปิดอยู่; Meta ยังมีสิทธิ์ปฏิเสธคำขอเอง.
