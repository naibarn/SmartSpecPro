# SmartSIHub Specification Index

โฟลเดอร์นี้เป็นแหล่งอ้างอิงหลักของข้อกำหนดสำหรับระบบใหม่ของ **SmartSIHub** ได้แก่ Workers-native platform, SaaS Core, Mission Control, Job Control Plane, Runner, Mini App และโมดูลใหม่

ระบบใหม่ใช้รหัสเอกสาร `SSIH-SPEC-*` และรหัส Architecture Decision Record `SSIH-ADR-*` เท่านั้น ห้ามแก้ไข ย้าย หรือนำหมายเลข SPEC เดิมของ `smartaihub.app` มาใช้ซ้ำ

## Environment และขอบเขตการเผยแพร่

- โดเมนสำหรับทดสอบระบบใหม่: [`https://aimarkethubs.com`](https://aimarkethubs.com)
- โดเมน production ในอนาคต: [`https://smartsihub.com`](https://smartsihub.com)
- การระบุโดเมนในเอกสารไม่ใช่หลักฐานว่ามีการ deploy หรือเปลี่ยน traffic แล้ว การ deploy ต้องใช้ target และ release authority ของระบบนั้นโดยเฉพาะ
- Repository นี้เก็บข้อกำหนดเท่านั้น โค้ดของระบบใหม่ต้องอยู่ใน repository และ package namespace ของ SmartSIHub

## โครงสร้าง

| โฟลเดอร์ | เนื้อหา |
| --- | --- |
| `00-governance/` | หลักเกณฑ์ การตัดสินใจ และ ownership ของระบบใหม่ |
| `01-platform/` | สถาปัตยกรรม platform, tenant, auth, billing และ control plane |
| `02-modules/` | ข้อกำหนดโมดูลผลิตภัณฑ์ เช่น Chat และ Mini App |
| `03-runner/` | Native Runner, Interactive Runner และ computer-use |
| `04-interfaces/` | API, event, schema, protocol และ integration contract |
| `05-adr/` | Architecture Decision Record ของระบบใหม่ |

## Specification

| รหัส | เอกสาร | สถานะ | ขอบเขต |
| --- | --- | --- | --- |
| `SSIH-SPEC-001` | [Interactive Runner](03-runner/SSIH-SPEC-001-interactive-runner.md) | Implementation Ready · v1.1 | Native Runner และ computer-use execution layer |

## กฎการแยกจากระบบเดิม

1. เอกสารใต้ `docs/specs/smartsihub/` เป็นข้อกำหนดของระบบใหม่ ไม่ใช่การแก้ SPEC เดิม เว้นแต่ระบุเป็น compatibility requirement อย่างชัดเจน
2. การเชื่อมต่อกับ `smartaihub.app` ต้องกำหนดเป็น adapter หรือ migration contract แยกใน `04-interfaces/`
3. ห้ามเพิ่ม feature ของระบบใหม่ลง legacy codebase โดยตรง
4. Specification และ ADR ทุกฉบับต้องมีส่วน `Legacy Boundary` ระบุสิ่งที่ห้ามทำซ้ำหรือนำกลับมาใช้โดยไม่มีการทบทวน
5. การย้ายความสามารถจากระบบเดิมต้องมี migration note และ owner ชัดเจน ห้ามคัดลอกทั้ง module โดยไม่ทบทวน contract

## Legacy Boundary

เอกสารฉบับนี้กำหนด namespace และสารบัญของ SmartSIHub เท่านั้น ห้ามใช้หมายเลข SPEC/ADR เดิมของ `smartaihub.app`, ห้ามเพิ่ม feature ระบบใหม่ใน legacy codebase และห้ามถือว่าการระบุโดเมนทดสอบหรือ production เป็นการอนุมัติ deploy หรือเปลี่ยน traffic ระบบ legacy ใช้ได้เฉพาะผ่าน compatibility contract ที่แยกและมีขอบเขตชัดเจน
