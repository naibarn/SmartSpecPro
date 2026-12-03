# P0 การเก็บวิดีโอร่างและการผลิตต่อ

สถานะ: implementation checkpoint integrated (`8e7f22370`, `dcbe2ade3a`)

ส่งมอบ private render draft ที่แยกจาก publishable package, digest-based recheck, opt-in basic-video continuation และ shot fallback จาก video/still ที่อนุมัติหรือภาพสินค้าเดิมที่ตรวจแหล่งแล้ว ใช้ renderer และ budget เดิม; ไม่ dispatch video generation provider เพิ่ม ค่าเริ่มต้นปิดทำให้เส้นทางเดิมคงเดิม

หลักฐานและข้อจำกัด: [implementation result](../implementation/implementation-result-2026-12-03.md). Runtime promotion ยังรอ release ของ target ที่กำลัง drain worker; AC-01/02/03/06/09 ยังต้องพิสูจน์ตาม matrix ใน Spec.
