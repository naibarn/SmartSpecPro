# SmartSIHub Interactive Runner

## Document Control

| Field | Value |
| --- | --- |
| Spec ID | `SSIH-SPEC-001` |
| Product | SmartSIHub |
| Domain | Native Runner and Computer-use Execution Layer |
| Status | Proposed |
| Version | 1.0 |
| Owner | SmartSIHub Platform |
| Canonical path | `docs/specs/smartsihub/03-runner/SSIH-SPEC-001-interactive-runner.md` |
| Development test domain | `https://aimarkethubs.com` |
| Future production domain | `https://smartsihub.com` |
| Legacy system | `smartaihub.app` — compatibility only |

เอกสารนี้เป็น source of truth สำหรับ Interactive Runner ของระบบใหม่ ส่วน implementation ต้องอยู่ใน repository และ package namespace ของ SmartSIHub การระบุ test domain และ production domain ข้างต้นไม่ได้ยืนยันว่าระบบใหม่ deploy หรือรับ traffic บนโดเมนใดแล้ว

## 1. Decision Summary

SmartSIHub จะพัฒนา Interactive Runner เป็น execution layer ของระบบใหม่ โดยให้ SmartSIHub Control Plane จัดการ Mission, Job, Approval, Event, Artifact และ Billing ส่วนการควบคุมหน้าจอ เมาส์ คีย์บอร์ด และแอปบนเครื่องผู้ใช้ทำงานใน Native Runner ซึ่งแยก repository และ process จาก Control Plane

ระบบใหม่ใช้ `https://aimarkethubs.com` สำหรับการทดสอบตาม environment ที่กำหนด และใช้ `https://smartsihub.com` เป็นโดเมน production ในอนาคต ไม่ใช้ `smartaihub.app` เป็น endpoint หลัก

ความสามารถนี้ไม่ใช่การนำระบบ Skydive มาเป็นแกนของ SmartSIHub และไม่ใช่การขยายระบบ `smartaihub.app` เดิมโดยตรง Runner จะมี contract ของ SmartSIHub เอง และเชื่อมต่อกับ model หรือ harness หลายชนิดผ่าน adapter ได้

## 2. เป้าหมาย

- ให้ Mission Control ส่งงานไปยังเครื่องของผู้ใช้หรือเครื่อง Worker ได้
- ให้ Runner สังเกตหน้าจอและทำ desktop action ภายใต้ policy
- ให้ผู้ใช้หยุด แทรกแซง อนุมัติ หรือเปลี่ยนทิศทางงานระหว่างทำงานได้
- บันทึก action, approval, error, frame reference และผลลัพธ์เป็น event ที่ตรวจสอบย้อนหลังได้
- รองรับ Codex, Claude Code, Gemini CLI, MCP, OpenAI-compatible model, local model และ adapter ในอนาคต
- แยก API-first automation ออกจาก computer-use automation เพื่อเลือกวิธีที่ปลอดภัยและประหยัดกว่า
- ให้ Runner เดียวเชื่อมต่อหลาย tenant ได้โดยไม่เปิดเผย credential ข้าม tenant

## 3. ไม่อยู่ในขอบเขต

- ไม่สร้าง clone ของ OpenAI Skydive
- ไม่ reverse engineer หรือพึ่งพา private protocol, private OAuth token หรือบริการปิดของผู้ให้บริการ
- ไม่ให้ Workers ควบคุม mouse และ keyboard โดยตรง
- ไม่ใช้ computer-use แทน Graph API หรือ API ที่เชื่อถือได้อยู่แล้ว
- ไม่อนุญาต unattended high-risk action เป็นค่าเริ่มต้น
- ไม่รวมการจัดการ billing ของผู้ให้บริการโมเดลไว้ใน Runner
- ไม่ย้าย code ของ legacy runner เข้ามาโดยตรงโดยไม่มี adapter และ contract review
- ไม่สร้างระบบ desktop automation เพื่อหลบเลี่ยง quota, CAPTCHA หรือมาตรการความปลอดภัยของเว็บไซต์

## 4. Legacy Boundary

### 4.1 Source of truth

- ระบบใหม่ใช้เอกสารและ contract ใน namespace `SSIH-*` เท่านั้น
- `https://smartsihub.com` เป็นโดเมน production เป้าหมายของระบบใหม่
- `https://aimarkethubs.com` เป็นโดเมนสำหรับทดสอบระบบใหม่
- `smartaihub.app` เป็น legacy system และรองรับได้เฉพาะผ่าน compatibility contract

### 4.2 สิ่งที่ห้ามทำซ้ำ

- ห้ามสร้าง Job, Attempt, Event หรือ Runner session model ใหม่ใน legacy schema เพื่อรองรับ feature นี้
- ห้ามเพิ่ม UI Mission Control รุ่นใหม่ลงใน legacy application
- ห้ามใช้หมายเลข SPEC เดิมของ `smartaihub.app` กับงานนี้
- ห้ามผูก Runner รุ่นใหม่กับ `smartaihub.app` เป็นค่าเริ่มต้น
- ห้ามคัดลอก authentication, billing, credential vault หรือ tenant isolation จาก legacy มาใช้โดยไม่ออกแบบใหม่
- ห้ามวาง implementation ของ SmartSIHub ใน legacy codebase โดยตรง

### 4.3 การรองรับระบบเดิม

หากจำเป็นต้องทดสอบ compatibility กับระบบเดิม ให้สร้าง adapter แยก:

```text
smartsihub-runner/
└── platform-adapters/
    ├── smartsihub-adapter   (primary)
    └── legacy-adapter       (temporary compatibility)
```

Legacy adapter ต้องมีวันหมดอายุหรือเงื่อนไขถอดออก และต้องไม่ทำให้ contract หลักของ Runner เปลี่ยนตามระบบเก่า

## 5. หลักการออกแบบ

### 5.1 แยก Control Plane และ Execution Plane

**Control Plane: SmartSIHub**

- Tenant และ identity
- Mission และ Job
- Policy และ Approval
- Runner registry
- Event และ receipt
- Artifact metadata
- Credit และ billing

**Execution Plane: Native Runner**

- Screen capture
- Window และ process inspection
- Mouse และ keyboard input
- Local permission
- Local approval overlay
- Model หรือ harness adapter

### 5.2 API-first, computer-use-second

เลือก execution method ตามลำดับต่อไปนี้:

1. Official API หรือ connector ที่ได้รับอนุญาต
2. MCP หรือ native integration
3. Browser automation ที่ควบคุมได้
4. Computer-use บน desktop เมื่อไม่มีวิธีที่เสถียรกว่า
5. Human approval เมื่อ action มีผลกระทบภายนอก

### 5.3 Local safety เป็นด่านสุดท้าย

แม้ cloud policy อนุญาต action แล้ว Runner ต้องตรวจ local policy ซ้ำก่อนส่ง input จริง โดยเฉพาะการส่งข้อความ เผยแพร่ ลบไฟล์ ดาวน์โหลด อัปโหลด จ่ายเงิน หรือเปลี่ยนการตั้งค่า

### 5.4 ทุกงานต้องหยุดได้

Runner ต้องมี stop path ที่ไม่พึ่งพา model หรือ network และต้องปล่อย key/button ที่ค้างอยู่เมื่อหยุดงาน

## 6. สถาปัตยกรรมระดับสูง

```mermaid
flowchart TD
    A[Mission Control] --> B[Job and Approval API]
    B --> C[Runner Gateway]
    C --> D[Native Interactive Runner]
    D --> E[Screen and Window Adapter]
    D --> F[Input Adapter]
    D --> G[Local Policy and Approval]
    D --> H[Model and Harness Adapter]
    D --> I[Local Event Journal]
    C --> J[Event and Artifact Store]
```

### 6.1 Control Plane components

- `runner_registry`: ลงทะเบียน node, device, platform, version และ capabilities
- `runner_gateway`: รับ heartbeat, dispatch, acknowledge, event และ session control
- `mission_service`: ผูกงานกับ Mission และ tenant context
- `job_service`: จัดการ Job, Attempt, lifecycle และ retry
- `approval_service`: สร้าง approval request และเก็บผลการอนุมัติ
- `policy_service`: ประเมิน action ตาม tenant, role, risk class และ environment
- `event_service`: เก็บ canonical event และ cursor
- `artifact_service`: เก็บ metadata และ object ใน R2
- `receipt_service`: สร้างผลสรุปที่ตรวจสอบย้อนหลังได้
- งานระยะยาวของ skill, LLM, media, agent และ external worker ต้องผ่าน canonical `worker_jobs` และ outbox ก่อน dispatch ไปยัง Runner หรือ worker อื่น

### 6.2 Native Runner components

- `enrollment`: ลงทะเบียนเครื่องและรับ short-lived runner credential
- `session_manager`: เปิด ปิด pause resume และ reconnect session
- `screen_adapter`: capture ภาพหรือ active window ตาม policy
- `window_adapter`: อ่าน window bounds, focus และ application identity
- `input_adapter`: mouse, keyboard, scroll, clipboard และ file dialog ตาม capability
- `overlay`: แสดง target, action preview และ confirmation
- `local_policy`: ตรวจซ้ำก่อน action ที่มี side effect
- `model_adapter`: เชื่อม vision model, realtime model, MCP หรือ external harness
- `event_journal`: บันทึก local event และส่งกลับ cloud เมื่อเชื่อมต่อได้
- `kill_switch`: หยุดงานโดยไม่ต้องรอ cloud หรือ model

## 7. State Model

### 7.1 Runner node

```text
registered -> enrolled -> online -> draining -> offline
```

### 7.2 Execution session

```text
created -> connecting -> active -> paused -> reviewing -> completed
                                      └──────────────> failed
active or reviewing -> stopping -> stopped
```

### 7.3 กฎสถานะ

- `offline` ห้ามรับ Job ใหม่
- `paused` ห้ามส่ง input ใหม่จนกว่าจะ resume
- `reviewing` ต้องรอ local หรือ cloud approval ตาม risk class
- `stopping` ต้องหยุดรับ action ใหม่และ release input
- ทุก state transition ต้องมี event
- การ reconnect ต้องไม่สร้าง session ซ้ำโดยไม่มี idempotency key

## 8. Capability Model

ก่อนรับงาน Runner ต้องประกาศ capability และ permission ที่มี Job ต้องระบุ required capabilities และ Runner ต้องปฏิเสธงานเมื่อ capability หรือ permission ไม่ครบ

```json
{
  "platform": "windows|macos|linux",
  "runner_version": "semver",
  "capabilities": [
    "screen.observe",
    "window.inspect",
    "input.pointer",
    "input.keyboard",
    "browser.control",
    "terminal.control",
    "mcp.client",
    "voice.input",
    "overlay.confirm"
  ],
  "permissions": {
    "screen_recording": true,
    "accessibility": true,
    "microphone": false
  }
}
```

## 9. Canonical Action Contract

ทุก action ต้องใช้ schema กลางเดียวกัน:

```json
{
  "action_id": "act_01...",
  "session_id": "ses_01...",
  "type": "observe|click|type|scroll|keypress|wait|focus_window|upload|confirm|stop",
  "risk_class": "read|reversible|external_side_effect|destructive",
  "target": {
    "window_id": "optional",
    "x": 0,
    "y": 0,
    "semantic_hint": "optional"
  },
  "screen_revision": "rev_123",
  "requires_approval": true,
  "idempotency_key": "..."
}
```

Runner ต้องตรวจ `screen_revision` ก่อน click/type ที่อาศัยพิกัด หาก revision ไม่ตรงเพราะหน้าจอเปลี่ยน ต้องหยุดและ observe ใหม่แทนการใช้พิกัดเดิม

## 10. Risk and Approval Policy

| Risk class | ตัวอย่าง | ค่าเริ่มต้น |
| --- | --- | --- |
| `read` | ดูหน้าจอ อ่านข้อมูล ตรวจสอบสถานะ | อนุญาตได้ |
| `reversible` | เปิดแอป เลื่อน เปลี่ยน tab พิมพ์ร่าง | อนุญาตตาม policy |
| `external_side_effect` | ส่งข้อความ โพสต์ อัปโหลด สั่งซื้อ | ต้องอนุมัติ |
| `destructive` | ลบไฟล์ ลบบัญชี เปลี่ยน credential | ต้องยืนยันบนเครื่องทุกครั้ง |

กฎบังคับ:

- Cloud approval ไม่แทน local confirmation สำหรับ destructive action
- ผู้ใช้ขยับ mouse หรือกด keyboard จริงต้องทำให้ Runner pause ได้
- Double-Esc หรือปุ่ม Stop ต้องหยุด action ที่กำลังทำงาน
- MCP หรือ model ห้าม bypass local confirmation
- ต้องมี dry-run mode สำหรับทดสอบ policy

## 11. Event and Receipt Requirements

Event ขั้นต่ำที่ต้องรองรับ:

```text
runner.registered
runner.heartbeat
session.created
session.connected
session.paused
session.resumed
screen.observed
action.proposed
action.approval_requested
action.approved
action.rejected
action.started
action.completed
action.failed
session.stopped
session.completed
artifact.created
receipt.issued
```

ทุก event ต้องมี:

- `event_id`
- `tenant_id`
- `runner_id`
- `mission_id`
- `job_id`
- `attempt_id`
- `session_id`
- `event_type`
- `occurred_at`
- `sequence`
- `payload_version`
- `correlation_id`

Receipt ต้องสรุปว่าเกิดอะไรขึ้น, action ใดสำเร็จ, action ใดถูกปฏิเสธ, artifact อยู่ที่ใด และมี approval ใดเกี่ยวข้อง

## 12. Security and Privacy

- Runner credential ต้อง short-lived และ rotate ได้
- ห้ามเก็บ provider secret แบบถาวรใน client log
- แยก tenant context ในทุก request
- ส่ง screen frame เท่าที่จำเป็นและตาม policy
- มี private mode สำหรับไม่ส่ง frame ของหน้าต่างที่กำหนด
- ไม่เก็บ raw audio หรือ screen recording เป็นค่าเริ่มต้น
- redact secret, token, password และ personal data ก่อนทำ event log
- Artifact ต้องมี owner, retention และ access policy
- ทุก privileged action ต้องมี audit trail
- Runner update ต้องตรวจลายเซ็นหรือ checksum ก่อนติดตั้งใน production

## 13. Repository Boundary

### 13.1 Repository ของ Native Runner ที่แนะนำ

```text
smartsihub-runner/
├── apps/
│   ├── desktop-runner/
│   └── runner-cli/
├── crates-or-packages/
│   ├── runner-core/
│   ├── screen-adapter/
│   ├── input-adapter/
│   ├── local-policy/
│   ├── approval-overlay/
│   ├── model-adapters/
│   └── protocol/
├── platform-adapters/
│   ├── smartsihub/
│   └── legacy/
├── schemas/
├── tests/
└── docs/
```

### 13.2 Repository ของ Platform ระบบใหม่

```text
smartsihub-platform/
├── apps/
├── services/
│   ├── runner-registry/
│   ├── runner-gateway/
│   ├── job-service/
│   ├── mission-service/
│   ├── approval-service/
│   └── artifact-service/
├── packages/
│   ├── contracts/
│   ├── events/
│   └── policy/
└── docs/specs/smartsihub/
```

### 13.3 Legacy compatibility repository

```text
smartaihub-legacy-adapter/
├── README.md
├── contracts/
├── translation/
├── tests/
└── deprecation.md
```

Legacy adapter เป็น integration boundary ไม่ใช่ที่เก็บ feature หลักของ Interactive Runner

## 14. Development Phases

### Phase 0 — Contract and boundary

- สร้าง repository และ package namespace ของระบบใหม่
- ทบทวนและอนุมัติ `SSIH-SPEC-001`
- กำหนด Job, Attempt, Event, Runner และ Action contract
- ระบุ legacy adapter boundary
- เพิ่ม contract test ที่รันได้โดยไม่ต้องมี desktop จริง

### Phase 1 — Runner foundation

- Enrollment
- Heartbeat
- Capability discovery
- Session lifecycle
- Dispatch, acknowledge, cancel และ stop
- Reconnect และ idempotency

### Phase 2 — Safe observation

- Screen observe แบบ on-demand
- Active window inspection
- Permission diagnostics
- Screen revision
- Frame metadata และ privacy mode

### Phase 3 — Controlled actions

- Pointer และ keyboard action
- Stale-screen guard
- Local policy
- Approval overlay
- Physical takeover
- Kill switch

### Phase 4 — Mission Control integration

- Live event stream
- Action timeline
- Approval panel
- Latest frame
- Receipt และ artifact
- Renderer-only replay

### Phase 5 — Model and harness adapters

- MCP adapter
- Codex adapter
- OpenAI-compatible adapter
- Gemini หรือ realtime adapter อื่น
- Local model adapter

### Phase 6 — Voice and continuous collaboration

- Voice input
- Interruptible realtime session
- Spoken response
- Overlay annotation
- Cost และ usage accounting

## 15. Acceptance Criteria for MVP

MVP จะถือว่าผ่านเมื่อ:

- Runner ใหม่ enroll กับ SmartSIHub Control Plane ผ่าน endpoint ของ environment ที่กำหนด โดยไม่ใช้ credential ของ legacy
- Control Plane เห็น online/offline และ capability ของ Runner
- Mission หนึ่งผูกกับ Job, Attempt และ Session ได้ครบ
- ส่ง observe job ไปยัง Runner และรับ frame metadata กลับได้
- ส่ง click หรือ type action ที่เป็น reversible ได้
- Action ที่เป็น external side effect ถูก pause เพื่อ approval
- ผู้ใช้หยุดงานจาก local Stop หรือ double-Esc ได้
- การ stop ปล่อย input ที่ค้างทั้งหมด
- Event มี cursor, sequence และ correlation ครบ
- Reconnect ไม่สร้าง action ซ้ำ
- Receipt ระบุผลลัพธ์และ artifact ได้
- Tenant A ไม่สามารถอ่าน session หรือ artifact ของ tenant B ได้
- Legacy adapter ไม่จำเป็นต่อการทำงานของระบบใหม่

## 16. Testing Requirements

- Contract tests สำหรับทุก public schema
- Unit tests สำหรับ state transition และ risk classification
- Property tests สำหรับ idempotency และ duplicate event
- Integration tests ระหว่าง Control Plane กับ fake Runner
- Desktop tests บน Windows, macOS และ Linux ตาม capability ที่ประกาศ
- Kill-switch tests ระหว่าง click, type, drag และ upload
- Approval bypass tests ผ่าน MCP และ malformed payload
- Reconnect tests ระหว่าง action และหลัง network interruption
- Privacy tests สำหรับ password field, private window และ secret redaction
- Security tests สำหรับ cross-tenant access และ expired credential

## 17. Observability

ต้องวัดอย่างน้อย:

- Runner online ratio
- Heartbeat latency
- Dispatch latency
- Observe latency
- Action success/failure rate
- Approval wait time
- Stop acknowledgement latency
- Reconnect count
- Stale-screen rejection count
- Model cost ต่อ session
- Artifact upload failure rate

ห้ามใช้ภาพหน้าจอหรือ raw audio เป็น metric payload โดยไม่ผ่าน privacy policy

## 18. Definition of Done

งานใน scope นี้จะเสร็จเมื่อ:

1. Code อยู่ใน repository ของระบบใหม่หรือ `smartsihub-runner` เท่านั้น
2. มี test และ contract version ครบ
3. มี migration หรือ adapter note หากเกี่ยวข้องกับ legacy
4. มี audit event และ receipt
5. ผ่าน cross-tenant security test
6. ผ่าน stop, pause, approval และ reconnect test
7. มี runbook สำหรับติดตั้งและถอน Runner
8. ไม่มี dependency ที่ต้องใช้ `smartaihub.app` เพื่อให้ระบบใหม่ทำงาน

## 19. Implementation Backlog

ลำดับงานเริ่มต้นที่แนะนำ:

| รหัส | งาน |
| --- | --- |
| `SSIH-RUN-001` | สร้าง repository ของ Runner และ protocol package |
| `SSIH-RUN-002` | กำหนด runner node และ capability contract |
| `SSIH-RUN-003` | Implement enrollment และ heartbeat |
| `SSIH-RUN-004` | Implement mission-bound execution session |
| `SSIH-RUN-005` | Implement dispatch, acknowledge, cancel และ stop |
| `SSIH-RUN-006` | Implement on-demand screen observation |
| `SSIH-RUN-007` | Implement action schema และ stale-screen guard |
| `SSIH-RUN-008` | Implement local policy และ approval overlay |
| `SSIH-RUN-009` | Stream canonical events ไปยัง SmartSIHub |
| `SSIH-RUN-010` | จัดเก็บ artifacts และออก receipt |
| `SSIH-RUN-011` | เพิ่ม Interactive Runner view ใน Mission Control |
| `SSIH-RUN-012` | เพิ่ม legacy adapter เมื่อจำเป็นต่อ compatibility test เท่านั้น |

## 20. Open Decisions

ก่อนเริ่ม Phase 3 ต้องตัดสินใจ:

- Native implementation จะใช้ Rust + Tauri หรือ Electron + native sidecar
- Transport หลักจะใช้ WebSocket, WebRTC หรือ hybrid
- Frame policy จะ capture full desktop หรือ active window เป็นค่าเริ่มต้น
- Model adapter ใดจะเป็น provider แรก
- Runner update จะใช้ signed release, auto-update หรือ manual approval
- Tenant จะกำหนด local policy เองได้ระดับใด

การตัดสินใจเหล่านี้ต้องบันทึกเป็น `SSIH-ADR-*` ใน `docs/specs/smartsihub/05-adr/` และห้ามแก้ย้อนหลังใน SPEC โดยไม่เพิ่ม version หรือ decision note

## 21. Legacy Boundary

Interactive Runner เป็นความสามารถของ SmartSIHub ระบบใหม่เท่านั้น ห้ามเพิ่ม Job, Attempt, Event, Runner session หรือ Mission Control feature ลงใน legacy schema/application และห้ามใช้ legacy credential, identity, billing หรือ tenant-isolation implementation เป็น dependency โดยไม่ผ่าน contract review หากต้องเชื่อมกับ `smartaihub.app` ให้ทำผ่าน adapter ในขอบเขตที่กำหนด พร้อม migration/deprecation note และ owner ที่ชัดเจน การทดสอบระบบใหม่ใช้ `aimarkethubs.com`; `smartsihub.com` เป็น production target ในอนาคต ไม่ให้เอกสารนี้เป็นหลักฐานการ deploy หรือเปิด traffic
