# P0 การตรวจ commercial dispatch ณ จุดส่งจริง

สถานะ: implementation integrated (`55afd16fa`)

Direct Meta Reel/Photo dispatch ตรวจ compliance ตามข้อมูล destination และ artifact ที่อ่านซ้ำ ณ จุดส่ง ปฏิเสธแล้วคงเป็น draft และ recheck ก่อน finish; สถานะโพสต์ที่ส่งไปแล้วอ่าน/ reconcile ได้ตามเดิม. มี focused Reel/Photo และ shared compliance tests.

หลักฐานและข้อจำกัด: [implementation result](../implementation/implementation-result-2026-12-03.md). ชุดทดสอบเต็ม native, Upload-Post, split, scheduled, resume และ policy/artifact races ตาม AC-07 ยังเปิดอยู่.
