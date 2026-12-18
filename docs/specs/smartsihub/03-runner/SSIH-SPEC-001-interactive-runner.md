# SmartSIHub Interactive Runner

## Document Control

| Field | Value |
| --- | --- |
| Spec ID | `SSIH-SPEC-001` |
| Product | SmartSIHub |
| Domain | Native Runner and Computer-use Execution Layer |
| Status | Implementation Ready |
| Version | 1.7 |
| Owner | SmartSIHub Platform |
| Canonical path | `docs/specs/smartsihub/03-runner/SSIH-SPEC-001-interactive-runner.md` |
| Development test domain | `https://aimarkethubs.com` |
| Future production domain | `https://smartsihub.com` |
| Legacy system | `smartaihub.app` — compatibility only |

เอกสารนี้เป็น source of truth สำหรับ Interactive Runner ของระบบใหม่ ส่วน implementation ต้องอยู่ใน repository และ package namespace ของ SmartSIHub การระบุ test domain และ production domain ข้างต้นไม่ได้ยืนยันว่าระบบใหม่ deploy หรือรับ traffic บนโดเมนใดแล้ว

Version 1.7 บันทึกการเชื่อม Runner artifact producer แบบ opt-in, upload grant ที่ผูกกับ session/lease/fence, checksum validation, retention 7 วันและ cleanup ตามเวลา พร้อม receipt ที่อ้างถึง artifact evidence. Migration `0014` แยกอายุ upload grant ออกจาก retention. Rollback-only DB smoke ยืนยันเส้นทางดังกล่าวโดยไม่ยืนยัน live Worker/DO หรือ desktop physical acceptance. สถานะเอกสารและ code ไม่ใช่หลักฐานว่า deploy หรือรับรอง production แล้ว.

## 1. Decision Summary

SmartSIHub จะพัฒนา Interactive Runner เป็น execution layer ของระบบใหม่ โดยให้ SmartSIHub Control Plane จัดการ Mission, Job, Approval, Event, Artifact และ Billing ส่วนการควบคุมหน้าจอ เมาส์ คีย์บอร์ด และแอปบนเครื่องผู้ใช้ทำงานใน Native Runner ซึ่งเป็นแอปและ process แยกจาก Control Plane; สามารถอยู่ใน monorepo ของ SmartSIHub ได้เมื่อ package/build boundary ชัดและ release/install แยกกัน

ระบบใหม่ใช้ `https://aimarkethubs.com` สำหรับการทดสอบตาม environment ที่กำหนด และใช้ `https://smartsihub.com` เป็นโดเมน production ในอนาคต ไม่ใช้ `smartaihub.app` เป็น endpoint หลัก

ความสามารถนี้ไม่ใช่การนำระบบ Skydive มาเป็นแกนของ SmartSIHub และไม่ใช่การขยายระบบ `smartaihub.app` เดิมโดยตรง Runner จะมี contract ของ SmartSIHub เอง รับเฉพาะคำสั่งที่ผ่าน Control Plane และ local policy แล้ว ส่วน agent/model orchestration จะอยู่ที่ backend runtime หรือ external worker adapter ไม่ทำงานเป็น agent loop ภายใน Runner

## 2. เป้าหมาย

- ให้ Mission Control ส่งงานไปยังเครื่องของผู้ใช้หรือเครื่อง Worker ได้
- ให้ Runner สังเกตหน้าจอและทำ desktop action ภายใต้ policy
- ให้ผู้ใช้หยุด แทรกแซง อนุมัติ หรือเปลี่ยนทิศทางงานระหว่างทำงานได้
- บันทึก action, approval, error, frame reference และผลลัพธ์เป็น event ที่ตรวจสอบย้อนหลังได้
- เชื่อมต่อ OpenAI Agents API ผ่าน backend runtime และรองรับ external workers หรือ MCP ผ่าน adapter ที่แยกจาก Runner core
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

### Source of truth

- ระบบใหม่ใช้เอกสารและ contract ใน namespace `SSIH-*` เท่านั้น
- `https://smartsihub.com` เป็นโดเมน production เป้าหมายของระบบใหม่
- `https://aimarkethubs.com` เป็นโดเมนสำหรับทดสอบระบบใหม่
- `smartaihub.app` เป็น legacy system และรองรับได้เฉพาะผ่าน compatibility contract

### สิ่งที่ห้ามทำซ้ำ

- ห้ามสร้าง Job, Attempt, Event หรือ Runner session model ใหม่ใน legacy schema เพื่อรองรับ feature นี้
- ห้ามเพิ่ม UI Mission Control รุ่นใหม่ลงใน legacy application
- ห้ามใช้หมายเลข SPEC เดิมของ `smartaihub.app` กับงานนี้
- ห้ามผูก Runner รุ่นใหม่กับ `smartaihub.app` เป็นค่าเริ่มต้น
- ห้ามคัดลอก authentication, billing, credential vault หรือ tenant isolation จาก legacy มาใช้โดยไม่ออกแบบใหม่
- ห้ามวาง implementation ของ SmartSIHub ใน legacy codebase โดยตรง
- ห้าม import, เรียก หรือใช้ protocol, credential, route, repository หรือ schema ของ Runner `sah-runner-v1` ที่มีอยู่ใน Modular Core; implementation ใหม่ใช้ package `@smartsihub/*` และ API path ของ SSIH แยกต่างหาก
- ห้ามใช้ตาราง `modular_runner_*`, `runner_nodes` หรือ `runner_execution_sessions` เป็น storage contract ของ Interactive Runner ใหม่; หากต้องเก็บ registry/profile/session projection ให้ใช้ migration ที่มี ownership `smartsihub_*` และห้ามสร้าง job lifecycle ซ้ำ

### การรองรับระบบเดิม

หากจำเป็นต้องทดสอบ compatibility กับระบบเดิม ให้สร้าง adapter แยก:

```text
smartaihub-platform/
└── packages/adapters/smartaihub-legacy/  # future compatibility only
```

Legacy adapter ไม่อยู่ใน MVP; หากเพิ่มภายหลังต้องมี contract แยกใน `04-interfaces/`, owner และวันหมดอายุหรือเงื่อนไขถอดออก และห้ามทำให้ contract หลักของ Runner เปลี่ยนตามระบบเก่า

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
- Bounded command executor และ local event journal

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

Runner ต้องมีปุ่ม Stop ใน local overlay และ global stop shortcut ที่ไม่พึ่งพา model หรือ network ต้องหยุดรับ action ใหม่และปล่อย key/button ที่ค้างอยู่ทันที Double-Esc เป็น shortcut เสริม ไม่ใช่ช่องทางหยุดทางเดียว

### 5.5 ขอบเขตความสามารถของ Runner

- Runner เป็น native action executor และ local safety boundary ไม่เลือก model, ไม่วางแผน agent loop และไม่ติดต่อ provider โดยตรง
- OpenAI Agents API ทำงานใน backend runtime; Codex, Claude Code หรือ external worker เชื่อมผ่าน adapter ที่ platform ควบคุม
- MCP และ model สร้างได้เพียง action proposal ผ่าน Control Plane ไม่มีสิทธิส่ง input เข้าเครื่องโดยตรง
- MVP เปิดใช้เฉพาะ observe, focus window, click, type, scroll, keypress, wait, pause, resume และ stop; terminal, clipboard, drag-and-drop, file dialog, upload, voice และ continuous recording อยู่นอก MVP และต้องมี capability/grant เฉพาะก่อนเพิ่ม
- ทุก platform เป็น capability-gated: Runner ประกาศเฉพาะ OS capability ที่ติดตั้ง permission และผ่าน adapter verification จริง

### 5.6 ผลทบทวนโค้ดปัจจุบัน

- `apps/runner-app` เป็น headless SmartAIHub Runner ที่มี `computer_use.browser` ผ่าน `browser.v1`/Chromium CDP และ external-agent adapter; ยังไม่มี native desktop screen/input adapter ตามสเปกนี้
- `apps/runner-desktop` เป็น Tauri UI สำหรับ enrollment, connection, readiness และ workspace; ไม่ใช่ Interactive Runner UI และไม่มี mouse/keyboard executor
- `apps/web/server/services/runnerJobCommandContracts.ts` มีแนวคิด tenant/runner/session binding, capability snapshot, authorization grant, deadline, lease/fencing, idempotency และ durable receipt ซึ่งเป็น reference สำหรับ invariants เท่านั้น ห้ามยก code หรือ legacy contract มาเป็น SmartSIHub contract โดยตรง
- `apps/runner-app/src/transport.rs` มี outbound WSS พร้อม HTTPS durable fallback และ device proof; ใช้เป็น pattern เปรียบเทียบได้ แต่ SmartSIHub กำหนด route, schema และ credential แยกของตนเอง
- Control Plane ปัจจุบันใช้ `worker_jobs` พร้อม attempt, event และ outbox เป็น job authority; SmartSIHub ต้องคง invariant นี้ใน platform contract และห้ามสร้าง runner job queue หรือ job status authority ชุดที่สอง
- `smartaihub-platform/apps/saas-core/src/runner/` มี Runner stack สัญญา `sah-runner-v1` และถูก register จาก auth routes; มันเป็นระบบแยกที่มีอยู่ ไม่ใช่ dependency หรือ implementation starter ของ SSIH Runner
- repository `smartaihub-platform` มี contract, Tauri Runner, SSIH enrollment/API, authenticated WSS, canonical observe-only dispatch, Linux X11 active-window capture และ opt-in artifact upload; input actions ยังปิด และยังไม่มีหลักฐาน desktop physical acceptance
- Native Runner มี local Stop และ `Ctrl+Alt+Shift+F12` global shortcut; Stop ถอน observation consent และส่ง cancellation signal ปิด WSS. หากลงทะเบียน shortcut ไม่ได้ input capability ยังคง unavailable. ต้องทดสอบบน desktop X11 จริงก่อนรับรองการทำงานขณะหน้าต่าง Runner ไม่มี focus
- Core ใช้ DB role ที่จำกัดสิทธิ์และไม่มีสิทธิ์เขียน `worker_jobs` โดยตรง; migrations `0001`–`0014` ถูก apply และ ledger-verified บน `modular-debian-dev`. Rollback-only Core-role smoke ผ่าน canonical lease issuance, job admission/approval, outbox ACK, job-event append, artifact grant/finalization, receipt evidence, duplicate/conflict/stale-fence rejection และ tenant isolation. ยังไม่มี live HTTP/Worker/DO runtime evidence จึงเปิดเฉพาะ observe-only dispatch
- `worker_job_events.eventSequence` ไม่ได้มาจาก insert trigger; canonical writer ใช้ transaction lock, ตรวจ idempotency แล้วจัดลำดับก่อน insert ดังนั้น SSIH event ACK ต้องรอผลจาก transaction adapter เดียวกัน ห้ามสมมติว่า DB จัด sequence ให้อัตโนมัติ
- การ implement SmartSIHub ต้องอยู่ใน `smartsihub-runner`/`smartsihub-platform` ตามขอบเขตใหม่ โค้ดปัจจุบันใช้เป็นหลักฐานเปรียบเทียบ ไม่ใช่ dependency หรือฐานสำหรับคัดลอก module

## 6. สถาปัตยกรรมระดับสูง

```mermaid
flowchart TD
    A[Mission Control] --> B[Job and Approval API]
    B --> C[Runner Gateway]
    C --> D[Native Interactive Runner]
    D --> E[Screen and Window Adapter]
    D --> F[Input Adapter]
    D --> G[Local Policy and Approval]
    D --> I[Local Event Journal]
    C --> J[Event and Artifact Store]
    B --> H[Backend Agent Runtime]
    H --> B
```

### 6.1 Control Plane components

- `runner_registry`: ลงทะเบียน installation/device และ profile ที่ผูกกับ tenant, environment, platform, version และ capability snapshot
- `runner_gateway`: รับ heartbeat, dispatch, acknowledge, event และ session control ผ่าน authenticated outbound connection
- `mission_service`: จัดกลุ่มงานและผูก Mission กับ canonical `worker_jobs.id`; Mission ไม่เป็น job lifecycle authority
- `job_service`: API/facade สำหรับ admit, claim, cancel, retry และ reconcile ผ่าน canonical `worker_jobs`, attempts, events และ outbox เท่านั้น
- `approval_service`: สร้าง approval request และเก็บผลการอนุมัติ
- `policy_service`: ประเมิน action ตาม tenant, role, risk class และ environment
- `event_service`: ตรวจ event identity/sequence แล้วเขียน canonical `worker_job_events`; ACK หลัง durable write เท่านั้น
- `artifact_service`: เก็บ metadata และ object ใน tenant-scoped object storage; upload ใช้ grant ที่จำกัด artifact และอายุ
- `receipt_service`: สร้าง read model จาก job, attempt, events, approvals และ artifact refs
- งานระยะยาวของ skill, LLM, media, agent และ external worker ต้องผ่าน `worker_jobs` และ `worker_job_outbox` ก่อน dispatch; ไม่มีตารางหรือ broker ชุดที่สองที่เป็นผู้ถือสถานะงาน

### 6.2 Native Runner components

- `enrollment`: ลงทะเบียนเครื่องและรับ short-lived runner credential
- `session_manager`: เปิด ปิด pause resume และ reconnect session
- `screen_adapter`: capture ภาพหรือ active window ตาม policy
- `window_adapter`: อ่าน window bounds, focus และ application identity
- `input_adapter`: click, type, scroll และ keypress ตาม capability/grant ใน MVP
- `overlay`: แสดง target, action preview และ confirmation
- `local_policy`: ตรวจซ้ำก่อน action ที่มี side effect
- `event_journal`: บันทึก action claim และ redacted event แบบ durable ก่อนทำ side effect แล้วส่งกลับ Control Plane เมื่อเชื่อมต่อได้
- Local journal ใช้ SQLite WAL และ `synchronous=FULL`, มี schema version ผ่าน `PRAGMA user_version`; upgrade ใช้ forward migrations เท่านั้น และต้อง fail closed เมื่อเจอ schema version ที่ใหม่กว่าหรือ migrate ไม่สำเร็จ ห้ามลบ/recreate journal เพื่อแก้ error
- `kill_switch`: หยุดงานโดยไม่ต้องรอ cloud หรือ model

### 6.3 Job, attempt, session และ transport binding

- `worker_jobs.id` คือ `jobId` เดียวที่ใช้ใน Mission, Runner command, event, receipt และ artifact metadata
- `worker_job_attempts.attemptId` คือ `attemptId`; หมายเลข `attempt` เป็น business retry ordinal และ Control Plane เป็นผู้เพิ่มเพียงจุดเดียว
- Mission หนึ่งมีหลาย Job ได้; Mission เป็น grouping/read model ไม่เก็บ status, retry, lease หรือ result ซ้ำจาก Job
- Authenticated profile-scoped control route `/api/v1/runner/profiles/:profileId/control` ใช้ `runnerSessionId` และ `connectionGeneration`; reconnect เพิ่ม generation และ invalidate command จาก connection generation เก่า
- Execution session เป็น projection ที่ต้องผูก `tenantId`, `jobId`, `attemptId`, `runnerId`, `profileId`, `sessionId`, `generation`, `leaseId`, `fencingVersion` และ `controlRevision`
- หนึ่ง Job attempt มี active execution session ได้ไม่เกินหนึ่ง session; reconnect ใช้ `sessionId` เดิมและเพิ่ม execution `generation`; business retry สร้าง attempt และ execution session ใหม่
- `job.execute`/`job.cancel` ต้องผูก `tenantId`, `runnerId`, `profileId`, `runnerSessionId`, `connectionGeneration`, `capabilitySnapshotId/revision`, `jobId`, `attemptId`, `sessionId`, `leaseId`, `fencingVersion`, non-empty `authorizationGrantRef`, `deadline` และ `idempotencyKey`; Runner ปฏิเสธ command ที่ binding, origin หรือ fence ไม่ตรง
- `authorizationGrantRef` เป็น opaque reference ของ Control Plane ที่ต้อง resolve เป็น grant ซึ่งผูก tenant, profile, Runner, job, attempt, session generation, lease, fencing version, scope และ expiry ก่อน dispatch/รับ event; ห้ามรับ grant นี้จาก model หรือ Runner proposal และห้ามถือว่า ID ที่ไม่ว่างแปลว่าอนุมัติแล้ว Runner bind reference กับ command ที่รับผ่าน authenticated control channel แต่การตัดสินสิทธิ์และ revoke เป็นของ Control Plane
- `session.pause`/`session.resume` ใช้ `authorizationGrantRef: null` และต้องมี `jobId`, `attemptId`, `attempt`, `leaseId` และ `fencingVersion` เป็น `null`; คำสั่ง session control ผูก session/generation/control revision แต่ไม่อ้าง job authorization grant
- `runner-command.v1` ต้องส่ง `authorizationGrantRef` ทุก command เพื่อให้ schema คงรูปเดียวกัน; parser ตรวจตาม `commandType` ว่า execute/cancel ต้องมีค่า ส่วน pause/resume ต้องเป็น `null`
- `controlPlaneOrigin` ต้องเท่ากับ canonical origin แบบ exact string (`https://aimarkethubs.com` หรือ `https://smartsihub.com`) ไม่มี trailing slash, path, port, userinfo, query หรือ fragment; ห้าม normalize ไปยัง environment อื่น
- ใช้ outbound authenticated WebSocket Secure (WSS) สำหรับ heartbeat, command, control และ realtime progress; ใช้ HTTPS สำหรับ enrollment, capability refresh, durable event sync และ artifact upload
- WSS เป็น transport เท่านั้น เมื่อขาดการเชื่อมต่อให้ใช้ HTTPS reconciliation กับ event ID เดิม; ห้ามสร้าง job/attempt ใหม่หรือ replay side effect ที่มีผลลัพธ์ไม่ทราบ
- Artifact upload ใช้ URL/grant อายุสั้นที่ผูก tenant, artifact ID, content type, size limit และ checksum; ห้ามส่ง bearer credential ใน URL หรือ event payload

`runner-command.v1` เป็น envelope กลางของ command โดย `commandType` ใช้ `execute|cancel|pause|resume`:

```json
{
  "schemaVersion": "runner-command.v1",
  "commandId": "cmd_01...",
  "commandType": "execute",
  "tenantId": "tenant_01...",
  "runnerId": "run_01...",
  "profileId": "rprof_01...",
  "environment": "development",
  "runnerSessionId": "rses_01...",
  "connectionGeneration": 2,
  "jobId": "wj_01...",
  "attemptId": "wja_01...",
  "attempt": 1,
  "sessionId": "ses_01...",
  "generation": 1,
  "leaseId": "lease_01...",
  "fencingVersion": 4,
  "capabilitySnapshotId": "caps_01...",
  "capabilitySnapshotRevision": 3,
  "controlPlaneOrigin": "https://aimarkethubs.com",
  "authorizationGrantRef": "grant_01...",
  "deadline": "2026-12-17T00:00:05Z",
  "idempotencyKey": "cmd-idem-01",
  "action": {
    "schemaVersion": "runner-action.v1",
    "actionId": "act_01...",
    "tenantId": "tenant_01...",
    "runnerId": "run_01...",
    "jobId": "wj_01...",
    "attemptId": "wja_01...",
    "sessionId": "ses_01...",
    "generation": 1,
    "actionSequence": 1,
    "idempotencyKey": "act-idem-01",
    "type": "observe",
    "target": null,
    "payload": { "surface": "active_window" },
    "expiresAt": "2026-12-17T00:00:05Z"
  },
  "actionGrant": null
}
```

`execute` ต้องมี `action` และต้องมี key `actionGrant` ซึ่งรับค่า object หรือ `null`; grant object ต้องผ่าน exact-action hash verification ก่อน execute `cancel` ต้องมี `targetCommandId` และห้ามมี action payload `pause`/`resume` ผูกกับ session เดิมและ control revision ปัจจุบัน Command ที่หมดอายุ, ใช้ capability snapshot เก่า, origin ไม่ตรง หรือ fence ต่ำกว่า current lease ต้อง fail closed

`authorizationGrantRef` และ `actionGrant` เป็นคนละสิ่ง: ค่าแรกอ้างถึง server-side authorization ระดับ Job สำหรับ execute/cancel และตรวจโดย Control Plane; ค่า `actionGrant` เป็น grant ที่ส่งมากับ execute command เพื่อ bind approval/policy ของ action เดียวแบบใช้ครั้งเดียวและตรวจซ้ำใน Runner

### 6.4 Protocol operations สำหรับ MVP

| Operation | Contract |
| --- | --- |
| Enrollment challenge | `POST /api/v1/runner/enrollment-challenges`; Runner ส่ง public device key และ environment origin, รับ `challengeId`, `userCode`, `verificationUrl`, `expiresAt` และ `pollIntervalSeconds` |
| User approval | ผู้ใช้เปิด `verificationUrl`, authenticate, ตรวจ tenant/origin/device name และอนุมัติ; `userCode` ใช้ครั้งเดียวและหมดอายุภายใน 10 นาที |
| Enrollment exchange | Runner poll challenge ด้วย device proof ผ่าน HTTPS; หลังอนุมัติรับ profile-bound short-lived access credential และ credential rotation metadata |
| Control channel | Outbound `GET /api/v1/runner/profiles/:profileId/control` ผ่าน WSS; auth อยู่ใน header + device proof, ห้ามใส่ token ใน query string; endpoint นี้เป็น SSIH route แยกจาก route `sah-runner-v1` ที่มีอยู่ |
| Control messages | `runner.heartbeat`, `runner.capabilities.update`, `job.execute`, `job.cancel`, `session.pause`, `session.resume`, `command.ack` และ `event.append` ใช้ versioned JSON envelope; `job.execute` มี action payload และ ActionGrant ที่ผูกกับ payload hash |
| Durable event sync | `POST /api/v1/runner/profiles/:profileId/events/batch`; รับได้ไม่เกิน 100 events และ 256 KiB/request, ทุก event idempotent ด้วย `eventId`; events ใน batch commit transaction เดียวและ ACK ราย event หลัง durable write |
| Artifact upload | HTTPS PUT ไปยัง signed URL จาก Artifact Service; URL ใช้ได้ครั้งเดียว/อายุสั้นและตรวจ content length, type, checksum, tenant และ artifact binding |
| Frame preview | `screen.observe` ตอบ compressed still frame ผ่าน WSS binary frame ขนาดไม่เกิน 2 MiB; Control Plane forward ให้ authorized Mission Control viewer ใน memory, TTL ไม่เกิน 60 วินาที, ไม่ persist/log |

Frame preview เป็น still image ที่ผู้ใช้ร้องขอ ไม่ใช่ screen recording หรือ continuous stream; raw frame ห้ามแนบใน event JSON

## 7. State Model

### 7.1 Runner profile

```text
pending_enrollment -> enrolled_offline -> online -> draining -> offline
                                      └──────────────> revoked
```

### 7.2 Execution session

```text
provisioning -> starting -> running <-> paused
                              │            │
                              ├── disconnected -> recovering -> running | unknown
                              ├── stopping -> stopped | failed
                              └── completed
```

### 7.3 กฎสถานะ

- Job status, attempt, lease และ retry มี `worker_jobs` control plane เป็น authority; session state เป็น projection ที่ผูกกับ Job attempt เท่านั้น
- `offline`, `draining` หรือ `revoked` ห้ามรับ command ใหม่; `online` ต้องมี heartbeat, credential และ capability snapshot ที่ยังไม่หมดอายุ
- `paused` ห้ามส่ง input ใหม่; action ที่รออนุมัติเป็น action state ไม่ใช่ session state
- เมื่อ connection ขาด Runner ต้องหยุด action ใหม่และ release input ที่ค้างทันที จากนั้น sync journal ก่อน reattach
- Reconnect ใช้ session เดิมและตรวจ attempt, lease, fencing version, generation และ control revision ก่อนกลับ `running`
- ถ้าไม่ทราบว่า side effect เกิดแล้วหรือไม่ ให้บันทึก `unknown` และห้าม replay อัตโนมัติ; ต้อง observe ใหม่หรือให้ผู้ใช้ตัดสินใจ
- `stopping` ต้องหยุดรับ action, ยกเลิก action ที่ยังไม่เริ่ม และ release key/button ก่อนส่ง `session.stopped`
- ทุก state transition มี event ที่ idempotent; Runner sequence กับ canonical job event sequence เป็นคนละค่า
- การ retry ทาง transport ไม่เพิ่ม business attempt; มีเพียง guarded Control Plane transition ที่สร้าง attempt ใหม่ได้

## 8. Capability Model

ก่อนรับงาน Runner ส่ง versioned capability snapshot ที่ผูกกับ `runnerId`, tenant profile, environment และ `connectionGeneration` ปัจจุบัน (ไม่ใช่ execution session) Job ระบุ required capability IDs; Control Plane และ Runner ตรวจ snapshot ID, revision, expiry และ permission ก่อน dispatch และก่อน action จริง

```json
{
  "schemaVersion": "runner-capability.v1",
  "runnerId": "run_01...",
  "profileId": "rprof_01...",
  "tenantId": "tenant_01...",
  "environment": "development",
  "controlPlaneOrigin": "https://aimarkethubs.com",
  "connectionGeneration": 1,
  "runnerVersion": "1.0.0",
  "platform": { "os": "linux", "osVersion": "...", "displayServer": "x11" },
  "capabilitySnapshotId": "caps_01...",
  "revision": 1,
  "observedAt": "2026-12-17T00:00:00Z",
  "expiresAt": "2026-12-17T00:05:00Z",
  "capabilities": [
    { "id": "screen.observe", "version": "1", "state": "available", "permission": "granted", "scope": "active_window" },
    { "id": "window.inspect", "version": "1", "state": "available", "permission": "granted", "scope": "active_window" },
    { "id": "input.pointer", "version": "1", "state": "available", "permission": "granted", "scope": "active_window" },
    { "id": "input.keyboard", "version": "1", "state": "available", "permission": "granted", "scope": "active_window" },
    { "id": "overlay.confirm", "version": "1", "state": "available", "permission": "granted", "scope": "local" }
  ]
}
```

`state` ใช้ `available|unavailable`; `permission` ใช้ `granted|denied|not_requested|unsupported` ค่า capability ที่ไม่ probe จริงหรือ permission ไม่ครบต้องไม่ประกาศเป็น `available` การเปลี่ยน tenant, origin, OS permission หรือ runner binary ต้องสร้าง snapshot revision ใหม่

MVP implementation เริ่มเปิด capability บน Linux X11 ที่ผ่าน adapter test เท่านั้น; Linux Wayland, Windows และ macOS ส่ง `unavailable` จนกว่าจะผ่าน permission, capture/input, local stop และ privacy regression บน OS จริง

## 9. Canonical Action Contract

ทุก ActionProposal ใช้ schema versioned เดียวกัน; Control Plane เป็นผู้ประเมิน risk, จัดการ approval และแนบ ActionGrant ให้ command หลังอนุมัติเท่านั้น Field `riskClass` และ `requiresApproval` ห้ามมาจาก model, Runner หรือ client

```json
{
  "schemaVersion": "runner-action.v1",
  "actionId": "act_01...",
  "tenantId": "tenant_01...",
  "runnerId": "run_01...",
  "jobId": "wj_01...",
  "attemptId": "wja_01...",
  "sessionId": "ses_01...",
  "generation": 1,
  "actionSequence": 1,
  "idempotencyKey": "act-idem-01",
  "type": "click",
  "target": {
    "windowId": "win_01...",
    "observationId": "obs_01...",
    "screenRevision": 3,
    "elementRef": "element_01..."
  },
  "payload": { "button": "left" },
  "expiresAt": "2026-12-17T00:00:05Z"
}
```

`type` เป็น enum ไม่ใช่ union string; payload ต้องผ่าน strict schema แยกตาม action:

| Action | Payload สำหรับ MVP |
| --- | --- |
| `observe` | `surface: active_window`; full display ต้องมี user selection และ grant |
| `focus_window` | `target.windowId` ที่อยู่ใน observation ปัจจุบัน |
| `click` | `button: left|right`; target เป็น `elementRef` หรือ observation-bound point |
| `type` | `text` ไม่ว่าง ขนาด UTF-8 ไม่เกิน 8 KiB; ส่งใน memory เท่านั้นและห้ามเขียนลง journal/log |
| `scroll` | `deltaX`, `deltaY` เป็น finite number แต่ละค่าอยู่ในช่วง -2,000 ถึง 2,000; target ต้องผูกกับ observation |
| `keypress` | key/chord 1–4 ค่า ใช้ `A`–`Z`, `0`–`9`, `ENTER`, `TAB`, `ESCAPE`, `BACKSPACE`, `DELETE`, `ARROWUP`, `ARROWDOWN`, `ARROWLEFT`, `ARROWRIGHT`, `SPACE`, `CTRL`, `ALT`, `SHIFT`, `META`, `F1`–`F12`; ปฏิเสธ META ทุก chord, CTRL+C/V/X/ESCAPE, ALT+F4 และ CTRL+ALT+DELETE; ห้ามส่ง modifier อย่างเดียว |
| `wait` | `durationMs` เป็น integer ตั้งแต่ 0 ถึง 5,000 |
| `pause`, `resume`, `stop` | ไม่มี payload เพิ่มเติม |

ทุก object ปฏิเสธ unknown field; string identifier/reference ทั่วไปต้องไม่ว่าง เป็น Unicode scalar sequence, ไม่มี NUL และมีขนาดไม่เกิน 256 UTF-8 bytes (`elementRef` ไม่เกิน 128, `platform.osVersion` ไม่เกิน 128, event payload string ไม่เกิน 1,024); `receipt.evidenceRefs` มีได้ไม่เกิน 32 ค่าและแต่ละค่าไม่เกิน 256 bytes ค่า `errorCode` ใช้ `[A-Z][A-Z0-9_]{1,79}` ทุก integer ใน JSON ต้องเป็น safe integer ตั้งแต่ 0 ถึง `9,007,199,254,740,991` และต้องเป็นบวกใน field ที่กำหนดเป็น revision/sequence/generation/attempt ส่วน `sizeBytes` อนุญาต 0 ได้ Timestamp ใช้ UTC รูป `YYYY-MM-DDTHH:mm:ss[.1-9 digits]Z` ที่เป็นวันที่จริง; parser TypeScript/Rust ต้องตรวจและเปรียบเทียบเวลาที่ความละเอียด nanosecond เหมือนกัน

Unknown field, enum หรือ payload ที่เกินขอบเขตต้องถูก reject ก่อน action

Target rule ต้องกำหนดตรงกันทุกภาษา: `observe`, `wait`, `pause`, `resume` และ `stop` ใช้ `target: null`; `focus_window`, `click`, `type`, `scroll` และ `keypress` ต้องมี target ที่ระบุ `elementRef` หรือ `point` อย่างใดอย่างหนึ่งเท่านั้น Action ที่มี target ต้องอ้าง observation ล่าสุดของ active window; `point` เป็นพิกัด normalized 0..1 ภายใน `coordinateSpace` ที่ระบุ ไม่รับพิกัด desktop แบบกำกวม `observationId` ระบุ capture เดียว และ `screenRevision` เป็น monotonic ต่อ execution session โดยเพิ่มเมื่อ active window, bounds, scale, permission state หรือ observed target content เปลี่ยน ค่า `text` จำกัดเป็น UTF-8 8 KiB; timestamp เป็น UTC RFC 3339 ที่มี fractional seconds ได้ 1–9 หลัก และตรวจเปรียบเทียบในความละเอียด nanosecond

Action ที่ใช้ target หมดอายุด้าน observation หลัง 2 วินาที; ก่อนส่ง input Runner ต้องตรวจ active window/bounds/scale และ target-region digest เทียบกับ observation ซ้ำ หากไม่ตรงหรือ revalidate ไม่ได้ให้ reject ด้วย `STALE_OBSERVATION` และ observe ใหม่ Action ที่ใช้ `elementRef` ต้อง resolve role/name/reference เดิมได้อีกครั้งก่อนทำ

ทุก action มี stable `actionId`, monotonic per-execution-session `actionSequence` และ unique `idempotencyKey` การใช้ key เดิมกับ payload hash คนละค่าต้องตอบ `IDEMPOTENCY_CONFLICT` ก่อน input ใด ๆ Runner บันทึก action ID, grant ID, sequence, payload hash และ claim state ลง journal ก่อน side effect; ห้ามเก็บ typed text, frame bytes หรือ credential ใน journal/log ถ้า restart แล้วมี claim ที่ไม่มี completion ให้จบเป็น `unknown_outcome` และห้าม replay อัตโนมัติ

`ActionGrant` เป็น contract แยกจาก proposal มี `grantId`, tenant/job/attempt/runner/session/generation binding, `actionId`, hash SHA-256 ของ canonical `runner-action.v1` ทั้ง envelope, `policyRevision`, `riskClass`, `localConfirmationRequired`, `expiresAt` และ nonce ใช้ได้ครั้งเดียว การ serialize เพื่อ hash ต้องใช้ JSON Canonicalization Scheme (RFC 8785) ตรงกันทั้ง TypeScript และ Rust; ห้าม hash เฉพาะ `payload` เพราะจะไม่ bind target/identity/expiry Runner ตรวจ hash, risk class, grant expiry และ local policy ก่อนทำ action; `destructive` ต้องตั้ง `localConfirmationRequired: true`; grant ไม่บรรจุ provider credential

## 10. Risk and Approval Policy

| Risk class | ตัวอย่าง | ค่าเริ่มต้น |
| --- | --- | --- |
| `read` | ดูหน้าจอ อ่านข้อมูล ตรวจสอบสถานะ | อนุญาตได้ |
| `reversible` | เปิดแอป เลื่อน เปลี่ยน tab พิมพ์ร่าง | อนุญาตตาม policy |
| `external_side_effect` | ส่งข้อความ โพสต์ อัปโหลด สั่งซื้อ | ต้องอนุมัติ |
| `destructive` | ลบไฟล์ ลบบัญชี เปลี่ยน credential | ต้องยืนยันบนเครื่องทุกครั้ง |

กฎบังคับ:

- Risk classification มาจาก Control Plane policy โดยพิจารณา action, target surface และผลกระทบ; ค่า risk ที่ส่งมาจาก model/client ถูกละทิ้ง
- Action ที่จัดชั้นไม่ได้หรือไม่มี policy revision ที่ใช้งานได้ต้องถูกปฏิเสธ
- `external_side_effect` ต้องมี authenticated human approval และ one-time ActionGrant ที่ผูกกับ exact action hash
- `destructive` ต้องมี Control Plane approval และ local confirmation แบบ physical/local ทุกครั้ง
- จนกว่า target-risk classifier จะผ่าน verification, click/type/keypress ใน MVP ถือเป็น risk ที่ยังยืนยันไม่ได้และต้องใช้ one-time ActionGrant พร้อม local confirmation; ห้ามลดข้อกำหนดนี้จากค่าที่ Runner/model/client ส่งมา
- Local policy ปฏิเสธได้เสมอและห้ามลดระดับความเสี่ยงที่ Control Plane กำหนด
- Approval ผูก tenant, Job, Attempt, Runner, session generation, action hash และ expiry; แก้ payload, target หรือ observation แล้ว grant ใช้ไม่ได้
- การกดปุ่มจริงหรือเปลี่ยน active window ระหว่าง action ทำให้ pause ได้ หาก OS adapter แยก physical input จาก synthetic input ไม่ได้ ต้องใช้ global pause shortcut และห้ามอ้าง capability สำหรับ physical takeover
- Global Stop ต้องหยุด action ที่กำลังทำงานโดยไม่รอ model/network; implementation ใช้ `Ctrl+Alt+Shift+F12`, ถอน observation consent, ปิด WSS และกำหนดให้ผู้ใช้ยินยอมใหม่ก่อน Resume; ต้องยืนยัน shortcut และ held-input release บน X11 จริงก่อนประกาศ capability. Double-Esc เป็น shortcut เสริม
- ต้องมี dry-run mode สำหรับทดสอบ policy

## 11. Event and Receipt Requirements

Event ขั้นต่ำที่ต้องรองรับ:

```text
runner.registered
runner.heartbeat
session.created
session.connected
session.disconnected
session.recovering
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
action.unknown_outcome
session.stopped
session.completed
artifact.created
receipt.issued
```

Event ใช้ `runner-event.v1` และมี envelope ดังนี้:

```json
{
  "schemaVersion": "runner-event.v1",
  "eventId": "evt_01...",
  "tenantId": "tenant_01...",
  "runnerId": "run_01...",
  "eventType": "action.completed",
  "occurredAt": "2026-12-17T00:00:00Z",
  "runnerSequence": 42,
  "correlationId": "corr_01...",
  "missionId": "mission_01...",
  "jobId": "wj_01...",
  "attemptId": "wja_01...",
  "sessionId": "ses_01...",
  "payload": {}
}
```

`tenantId`, `runnerId`, `eventId`, `eventType`, `occurredAt`, `runnerSequence` และ `correlationId` จำเป็นทุก event; Mission/Job/Attempt/Session เป็น nullable เฉพาะ enrollment/runner lifecycle event ส่วน event ที่เกี่ยวกับ session/action ต้องระบุ `jobId`, `attemptId` และ `sessionId` ให้ครบ

`runnerSequence` จัดสรรจาก local durable journal ต่อ Runner profile และคง event ID/idempotency key เดิมเมื่อ retry; Control Plane เป็นผู้จัดสรร canonical `jobEventSequence` ภายใต้ transaction ของ `worker_jobs` ห้ามใช้ timestamp, WSS cursor หรือ runner sequence แทน job event sequence WSS ACK เป็น transport ACK; event ถือว่ารับแล้วเมื่อ canonical event write สำเร็จหรือเป็น duplicate ที่ตรงกันเท่านั้น

Event ที่ผูกกับ `jobId` ต้องมี `attemptId` และ `sessionId` และต้องผ่าน canonical `worker_job_events` transaction พร้อม lease/fencing validation; ห้าม ACK event เหล่านี้จาก telemetry store. Event ที่ไม่มี Job อนุญาตเฉพาะ `runner.registered`, `runner.heartbeat` และ `runner.capabilities.update` ซึ่งไม่มี `missionId`, `attemptId` หรือ `sessionId`; เก็บเป็น Runner telemetry แยกและห้ามเปลี่ยนสถานะ Job. Event ประเภท session, screen, action, artifact และ receipt ต้องผูก Job/Attempt/Session ครบ.

Payload ต้องมี key ครบตาม event type และปฏิเสธ key เพิ่มเติม:

| Event type | Required payload keys |
| --- | --- |
| runner.registered | profileId, environment |
| runner.heartbeat | state, capabilitySnapshotId |
| runner.capabilities.update | capabilitySnapshotId, revision |
| session.created, session.connected, session.disconnected, session.recovering, session.paused, session.resumed, session.stopped, session.completed | state |
| screen.observed | observationId, screenRevision, surface, windowId, width, height |
| action.proposed | actionId |
| action.approval_requested | actionId, approvalId |
| action.approved | actionId, approvalId, grantId |
| action.rejected | actionId, errorCode |
| action.started | actionId, grantId |
| action.completed | actionId, grantId, resultRef |
| action.failed, action.unknown_outcome | actionId, errorCode |
| artifact.created | artifactId, artifactType, sizeBytes, sha256 |
| receipt.issued | receiptId |

Identifier/string field ต้องเป็นข้อความ bounded ที่ไม่ว่าง, dimension/revision เป็น integer บวก, sizeBytes เป็น integer ตั้งแต่ 0 และ digest เป็น lowercase SHA-256 hex 64 ตัว resultRef อนุญาต null เฉพาะ action.completed; grantId อนุญาต null เฉพาะ action.started และ action.completed; surface รองรับเฉพาะ active_window; event อื่นห้ามใส่ text, frame/image bytes, token, secret หรือ nested arbitrary object

Receipt ต้องสรุปว่าเกิดอะไรขึ้น, action ใดสำเร็จ/ถูกปฏิเสธ/ไม่ทราบผล, artifact อยู่ที่ใด และมี approval ใดเกี่ยวข้อง Error ใช้ typed safe code; ห้ามส่ง raw stack, screen bytes, token, prompt หรือ secret ใน event

Receipt ใช้ `runner-receipt.v1` และเป็น execution evidence จาก Runner ไม่ใช่การเปลี่ยน Job เป็นสำเร็จด้วยตัวเอง:

```json
{
  "schemaVersion": "runner-receipt.v1",
  "receiptId": "rcpt_01...",
  "eventId": "evt_01...",
  "commandId": "cmd_01...",
  "tenantId": "tenant_01...",
  "jobId": "wj_01...",
  "attemptId": "wja_01...",
  "runnerId": "run_01...",
  "sessionId": "ses_01...",
  "runnerSequence": 42,
  "eventType": "action.completed",
  "observedAt": "2026-12-17T00:00:00Z",
  "status": "succeeded",
  "resultRef": null,
  "evidenceRefs": [],
  "errorCode": null,
  "correlationId": "corr_01..."
}
```

Control Plane ตรวจ binding, sequence, idempotency และ Job-specific result/evidence policy ก่อนเปลี่ยน canonical Job status; งานที่ต้อง independent verification จะยังไม่เป็น `succeeded` จาก Runner receipt เพียงอย่างเดียว

Fields ขั้นต่ำที่ต้องมีใน event envelope:

- `eventId`
- `tenantId`
- `runnerId`
- `eventType`
- `occurredAt`
- `runnerSequence`
- `correlationId`
- `missionId`, `jobId`, `attemptId`, `sessionId` ตามเงื่อนไข scope ข้างต้น
- `payload` ที่ผ่าน schema version และ redaction

## 12. Security and Privacy

- Enrollment สร้าง device signing key ใน OS credential store; ถ้าไม่มี secure store ให้หยุด enrollment แทนการบันทึก private key/token แบบ plaintext
- Pairing ต้องอนุมัติโดยผู้ใช้ที่ authenticate กับ tenant แล้ว; device credential อายุ 15 นาทีและ rotate ด้วย credential ปัจจุบันก่อนหมดอายุ โดยทุก request ใช้ device proof; ไม่เก็บ refresh credential อายุยาวใน Runner. ระหว่าง rotation credential เดิมใช้ได้ถึง expiry เดิมเท่านั้น (โดยทั่วไปไม่เกิน 2 นาทีหลังเริ่ม rotate) เพื่อ retry เมื่อ response สูญหาย; rotation pending ถูกบันทึกใน OS keyring ก่อนส่ง request. Credential ผูกกับ tenant, Runner profile, device key, environment/origin และ scope และ revoke ได้
- Runner ใช้ proof-of-possession สำหรับ WSS/HTTPS; ห้ามส่ง credential ใน URL, command line, event journal หรือ diagnostic log
- `environment` ใช้ `development|production` เป็นค่าแยกที่กำหนดชัดเจน ไม่อนุมานจาก `NODE_ENV`; resolve ไปยัง allowlisted origin เท่านั้น (`aimarkethubs.com` สำหรับ test, `smartsihub.com` สำหรับ production); origin ที่มากับ remote command เปลี่ยน target ไม่ได้ และ credential ข้าม environment ใช้ไม่ได้
- WSS ต้อง re-authenticate ก่อน device credential หมดอายุ; หากต่ออายุไม่ได้ให้ปิด channel, pause session และ release input. เนื่องจาก credential ปัจจุบันมีอายุ 15 นาทีและไม่มี refresh token อายุยาว เครื่องที่ offline จน credential หมดอายุต้อง enroll ใหม่
- ห้ามเก็บ provider secret แบบถาวรใน client log
- หนึ่ง Runner installation รองรับหลาย tenant ผ่าน profile แยก credential, journal และ Runner identity; MVP อนุญาต session ที่ active ได้หนึ่ง tenant profile ต่อ process เท่านั้น การทำงานพร้อมกันหลาย tenant ต้องแยก process/credential store และเพิ่ม ADR
- แยก tenant context ในทุก command, grant, event และ artifact; ตรวจ binding ซ้ำใน Control Plane และ Runner
- Active window เป็นค่าเริ่มต้น; full display ต้องให้ผู้ใช้เลือกและยินยอมใน session นั้น
- Frame ใช้ observe-on-demand และอยู่ใน memory เท่าที่จำเป็น; raw frame ไม่ persist หรือส่งเข้า event โดยค่าเริ่มต้น
- มี private mode/blocklist สำหรับหน้าต่างหรือ application ที่ห้าม capture; application ที่ไม่สามารถป้องกัน sensitive field ได้ต้องปิดการ capture หรือขอผู้ใช้ยืนยันก่อน
- Action text อาจมีข้อมูลผู้ใช้; เก็บ/ส่งเฉพาะที่จำเป็นต่อ canonical Job execution, จำกัดสิทธิ์ตาม tenant และห้ามทำซ้ำใน event, metrics, diagnostic log หรือ local journal; journal เก็บ hash กับ safe metadata เท่านั้น
- ไม่เก็บ raw audio หรือ screen recording เป็นค่าเริ่มต้น
- redact secret, token, password และ personal data ก่อนทำ event log
- Artifact ต้องมี owner/tenant, checksum, content type, retention และ access policy; Frame ที่ผู้ใช้เลือกบันทึกเป็น artifact ต้องแสดง consent และ retention ก่อนบันทึก
- ทุก privileged action ต้องมี audit trail
- Runner update ต้องตรวจลายเซ็นและ checksum ก่อนติดตั้งทุก environment; update ที่ตรวจไม่ผ่านต้องหยุดติดตั้ง

## 13. Repository Boundary

### 13.1 Package และ process boundary ของ Native Runner

Native Runner ต้อง build, sign, install และ run เป็น process แยกจาก Control Plane; การแยก Git repository ทำได้แต่ไม่บังคับ หากใช้ monorepo ให้เก็บ app/crate ใต้ `apps/smartsihub-runner`, contracts ใต้ `packages/smartsihub-runner-contracts` และไม่ import Core runtime หรือ legacy Runner implementation เข้า native process

```text
smartaihub-platform/
├── Cargo.toml                         # Rust workspace
├── apps/
│   └── smartsihub-runner/              # Tauri v2 standalone process
├── crates/
│   ├── smartsihub-runner-protocol/
│   └── smartsihub-runner-core/
├── packages/
│   └── smartsihub-runner-contracts/   # @smartsihub/runner-contracts
└── database/migrations/               # additive shared-DB adapter migrations
```

### 13.2 Repository และ Control Plane boundary

```text
smartaihub-platform/
├── apps/
│   ├── saas-core/                       # existing Workers/Hono Core
│   │   └── src/smartsihubRunner/         # new SSIH routes/repository; separate from src/runner
│   └── smartsihub-runner/                # standalone Tauri process
├── crates/
│   ├── smartsihub-runner-protocol/
│   └── smartsihub-runner-core/
├── packages/
│   └── smartsihub-runner-contracts/      # @smartsihub/runner-contracts
└── database/migrations/                  # additive SSIH-owned SQL source
```

Register new HTTP handlers from the Core app composition root. Keep them under `/api/v1/runner/*`; do not place them inside `identity/authRoutes.ts` and do not import `apps/saas-core/src/runner/*`, which owns the separate `sah-runner-v1` endpoints under `/api/runners/*`. The new Core repository may use `withPgClient` only to call explicitly granted SSIH SQL functions; it must not issue direct writes to canonical job tables.

The Modular repository provides `apps/saas-core/scripts/migrate-smartsihub-runner.mjs` for controlled, environment-pinned dev migrations. It requires explicit `--target modular-debian-dev`, verifies database `smartspec`, and accepts either a dedicated schema migrator or the explicit loopback-only local standard authority after superuser/DDL preflight; Core runtime credentials cannot apply migrations. `NODE_ENV` is not deployment authority. Do not make Workers apply schema changes at runtime. Keep migration application separate from route registration and keep Runner dispatch disabled until a canonical lease issuer, complete event ACK path and command gates pass. This path must not target `modular-cloudflare-prod` or activate `smartsihub.com`.

### 13.3 Legacy compatibility package

```text
smartaihub-platform/packages/adapters/smartaihub-legacy/
├── contracts/
├── translation/
├── tests/
└── deprecation.md
```

Legacy adapter อยู่ใน SmartSIHub repository/package namespace และเป็น integration boundary เท่านั้น; contract กับ migration/deprecation note ต้องแยกบันทึกใน `04-interfaces/` ไม่ใช่ที่เก็บ feature หลักของ Interactive Runner

## 14. Development Phases

### Phase 0 — Contract and boundary

- สร้าง Rust workspace และ Tauri v2 shell ใน repository ใหม่
- freeze `runner-capability.v1`, `runner-command.v1`, `runner-action.v1`, `runner-event.v1` และ `runner-receipt.v1` ตามสเปกนี้
- ผูก job API กับ canonical `worker_jobs`, attempts, events และ outbox; ห้ามสร้าง runner job queue ซ้ำ
- ระบุ tenant profile, grant binding, state transition และ transport contract
- เพิ่ม schema/contract tests ที่รันได้โดยไม่ต้องมี desktop จริง

### Phase 1 — Runner foundation

- Device-key enrollment และ tenant profile isolation
- Heartbeat และ capability snapshot ที่มี revision/expiry
- Session projection ที่ผูกกับ Job attempt, lease/fencing และ control revision
- WSS dispatch/cancel/pause/resume พร้อม HTTPS durable fallback
- Durable event journal, ACK หลัง canonical write, duplicate/out-of-order handling
- Reconnect และ `unknown_outcome` โดยไม่ replay action อัตโนมัติ

### Phase 2 — Safe observation

- Active-window observe แบบ on-demand และ full-display เฉพาะเมื่อผู้ใช้เลือก
- Window identity, bounds, scale, permission diagnostics และ stable observation ID
- Stale-observation guard สำหรับ element และ coordinate target
- Frame metadata/privacy mode; raw frame ไม่ persist โดยค่าเริ่มต้น

### Phase 3 — Controlled actions

- MVP action allowlist: click, type, scroll, keypress, wait, focus, pause, resume และ stop
- Server-side risk classification, exact-action grant และ local policy check ซ้ำ
- Approval overlay สำหรับ external side effect และ destructive action
- Physical takeover เมื่อ OS adapter ตรวจได้; global pause shortcut เป็น fallback ที่ต้องมี
- Local Stop และ held-input release โดยไม่พึ่ง network/model

### Phase 4 — Mission Control integration

- Live event stream
- Action timeline
- Approval panel
- Latest frame แบบ on-demand และไม่ persist โดยค่าเริ่มต้น
- Receipt และ artifact
- Renderer-only replay จาก event/artifact ที่ได้รับอนุญาต

### Phase 5 — Model and harness adapters

- OpenAI Agents API ผ่าน backend Python runtime เป็น planner แรก; ส่งได้เพียง ActionProposal
- MCP ผ่าน Control Plane adapter และไม่สามารถเรียก native input โดยตรง
- Codex/Claude Code และ external workers เชื่อมแบบ direct adapter ตาม contract เดียวกัน
- Gemini/OpenAI-compatible/local model ใช้ provider/runtime adapter หลังผ่าน model policy และ tenant credential flow
- Runner core ไม่โหลด model SDK, provider token หรือ agent loop

### Phase 6 — Voice and continuous collaboration

- Voice input และ realtime audio เป็น capability เพิ่มเติมที่ปิดไว้โดยค่าเริ่มต้น
- กำหนด consent, retention, interruption และ usage contract ก่อนเปิด capability
- บันทึก ADR ก่อนเริ่ม Phase 6

## 15. Acceptance Criteria for MVP

MVP จะถือว่าผ่านเมื่อ:

- Runner ใหม่ enroll กับ SmartSIHub Control Plane ผ่าน endpoint ของ environment ที่กำหนด โดยไม่ใช้ credential ของ legacy
- Runner installation รองรับหลาย tenant ผ่าน profile แยก; MVP ไม่เปิด active session พร้อมกันข้าม tenant
- Control Plane เห็น online/offline และ capability snapshot ที่มี revision, expiry และ permission จริง
- Mission อ้าง canonical `worker_jobs.id`; attempt/session เชื่อมกับ canonical attempt และ lease/fencing
- ทุก detached/long-running Job ถูกบันทึกพร้อม outbox intent ก่อน dispatch และไม่สร้าง job status authority ชุดที่สอง
- observe active window ทำงาน on-demand; raw frame ไม่ถูกเก็บถาวรโดย default
- click/type/scroll/keypress ผ่าน action schema, observation freshness check, server policy และ local policy
- Action ที่เป็น external side effect ต้องมี authenticated approval และ exact one-time grant; destructive action ต้องยืนยันในเครื่องด้วย
- ผู้ใช้หยุดงานด้วย local Stop/global shortcut โดยไม่พึ่ง network/model และการ stop ปล่อย input ที่ค้างทั้งหมด
- Event มี schema version, runner sequence, event ID และ correlation; canonical job event sequence จัดสรรโดย Control Plane
- Canonical event ถูก durable write ก่อน ACK; duplicate event เป็น idempotent และ out-of-order event ถูกปฏิเสธ
- Reconnect ไม่เพิ่ม business attempt และ action ที่ผลลัพธ์ไม่ทราบไม่ถูก replay อัตโนมัติ
- Receipt ระบุผลลัพธ์และ artifact ได้
- Tenant A ไม่สามารถอ่าน session หรือ artifact ของ tenant B ได้
- ปิด/revoke tenant profile แล้ว credential และ active session ของ profile นั้นใช้ต่อไม่ได้
- Runner update ตรวจ signature/checksum และไม่มี dependency ที่ต้องใช้ `smartaihub.app`
- Legacy adapter ไม่จำเป็นต่อการทำงานของระบบใหม่

## 16. Testing Requirements

- Contract tests สำหรับทุก public schema
- Unit tests สำหรับ state transition และ risk classification
- Property tests สำหรับ action idempotency, duplicate event และ command fencing
- Integration tests ระหว่าง Control Plane กับ fake Runner
- Desktop tests บน Windows, macOS และ Linux ตาม capability ที่ประกาศ
- Kill-switch tests ระหว่าง click, type, scroll และ keypress
- Approval bypass/tamper tests ผ่าน MCP, malformed payload, stale grant และเปลี่ยน action hash
- Reconnect tests ก่อน action, ระหว่าง action และหลัง network interruption; ambiguous result ต้องเป็น `unknown_outcome`
- Physical takeover tests เมื่อ OS adapter ประกาศ capability; global pause/stop shortcut tests บนทุก platform ที่รองรับ
- Privacy tests สำหรับ password field, private window และ secret redaction
- Security tests สำหรับ cross-tenant profile/session, expired/revoked credential และ control-plane origin mismatch
- Artifact grant tests สำหรับ wrong tenant, wrong content type/size, expired URL และ checksum mismatch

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

1. Code อยู่ใน repository `smartaihub-platform` ภายใต้ `apps/smartsihub-runner`, `crates/smartsihub-runner-*`, `packages/smartsihub-runner-*` และโมดูล SSIH ของ `apps/saas-core` เท่านั้น
2. มี `runner-capability.v1`, `runner-command.v1`, `runner-action.v1`, `runner-event.v1` และ `runner-receipt.v1` พร้อม contract tests
3. `worker_jobs`/attempts/events/outbox เป็น job lifecycle authority เดียว โดย Core ใช้ narrow transactional DB adapter; dispatch ปิดจนกว่าการเขียน job+outbox และ event ACK จะผ่าน integration test กับ canonical tables
4. มี audit events, idempotent receipt และ artifact metadata ที่ tenant-bound
5. ผ่าน cross-tenant profile/session/artifact security tests
6. ผ่าน stop, pause, stale observation, approval, fencing และ reconnect tests
7. มี runbook สำหรับ enroll, revoke, upgrade, rollback, install และ uninstall Runner
8. ไม่มี dependency ที่ต้องใช้ `smartaihub.app` เพื่อให้ระบบใหม่ทำงาน

## 19. Implementation Backlog

### Current code alignment (2026-12-18)

สถานะนี้บอกขอบเขตของ code ใน Modular repository ณ วันที่ทบทวน ไม่ได้เปลี่ยน acceptance criteria ของ MVP:

| Area | Current evidence | Status against MVP |
| --- | --- | --- |
| Contracts/workspace | `@smartsihub/runner-contracts`, Rust protocol/core/platform crates, cross-language fixtures and strict parsers; focused TS/Rust tests pass | Implemented foundation; command execution remains gated |
| Local execution journal | SQLite WAL/FULL journal is opened by Tauri, recovers interrupted claims as `unknown_outcome`, ACKs events only after Core ACK, and records stable terminal receipts idempotently | Observe-only command path and durable receipt recovery are implemented; input actions remain disabled |
| Core API/enrollment | SSIH-owned `/api/v1/runner/*` routes cover challenge, owner/admin approval, device proof, credential rotation, capabilities, heartbeat, events, profile revocation, quarantined job admission, and artifact transfer | Code and dev schema implemented; rollback-only Core-role smoke passes enrollment, lease, event, artifact, receipt and tenant-isolation paths; live deployed API/runtime integration remains unverified |
| Canonical job/database adapter | Additive scoped procedures use `worker_jobs`, attempts, events and outbox as the only lifecycle authority | Migrations `0001`–`0014` are applied and ledger-verified. Smoke proves canonical lease issuance, outbox publication ACK, append-before-ACK, fence rejection and rollback. Only the observe command is sent; live aimarkethubs Worker/DO runtime remains unverified |
| Transport and credentials | OS keyring only, short-lived device credentials, HTTPS proof/rotation/event sync, and authenticated WSS through Durable Object | Presence and observe-only command delivery are implemented; no input action is accepted |
| Desktop capability/UI | Tauri enrollment/approval flow, consent-gated on-demand active-window X11 preview, local WM_CLASS blocklist and private-window title guard, bounded input primitives, local/global stop, stop-triggered WSS cancellation and held-modifier release | Metadata-based privacy guards are implemented and unit-tested. They cannot inspect individual password fields or recognize private modes that the desktop does not expose; supported-app/privacy acceptance and global shortcut/release still require physical X11 verification. Input is not advertised; local action approval and physical takeover remain open |
| Artifacts, Mission Control and planner | Receipt read model, tenant-scoped timeline/profile and approval UI, lease-bound artifact grants, opt-in Runner screenshot upload, bounded R2 storage, checksum verification, seven-day retention cleanup, owner/admin download and read-only recorded-frame playback | Observe-only artifact flow and renderer-only screenshot playback are implemented and covered by tests/rollback smoke. Signed updater, OpenAI Agents API planner and worker/MCP adapters remain open |
| Deployment | No deployment or traffic handover has been performed | Not deployed; `aimarkethubs.com` remains the test target and `smartsihub.com` remains future production |

สำหรับ API tests ก่อนมี canonical DB adapter ให้ใช้ fake repository ได้เฉพาะทดสอบ validation/auth boundary; ห้ามใช้ fake เพื่อเปิด dispatch, ส่ง durable ACK หรืออ้างว่าผ่าน canonical integration.

ลำดับงานเริ่มต้นที่แนะนำ:

| รหัส | งาน |
| --- | --- |
| `SSIH-RUN-001` | Implemented: Rust workspace, Tauri v2 shell และ platform crate ใน repository ใหม่ |
| `SSIH-RUN-002` | Implemented: capability, command, action, event และ receipt v1 contracts พร้อม TS/Rust fixtures |
| `SSIH-RUN-003` | Implemented in code and dev schema: device-key enrollment, tenant profile, keyring credential, revoke; enrollment SQL create/lookup smoke passed with rollback; live API integration remains open |
| `SSIH-RUN-004` | Implemented in DB adapter: canonical admission, approval, lease/fencing, outbox publication ACK and event ACK passed rollback-only smoke; live Worker/DO integration remains open |
| `SSIH-RUN-005` | Partial: WSS presence and canonical observe-only command delivery, HTTPS credential/event sync, durable journal, event ACK and reconnect fencing; live runtime integration remains open |
| `SSIH-RUN-006` | Partial: consent-gated Linux X11 active-window observation with private-title detection, built-in password-manager blocks and a persisted local WM_CLASS blocklist; per-field privacy and physical desktop acceptance remain open |
| `SSIH-RUN-007` | Partial: observe-only dispatch is connected to the durable journal and receipt recovery; non-observe action dispatch remains disabled |
| `SSIH-RUN-008` | Partial: conservative server-side risk classification and canonical exact-action grant factory are implemented/tested; proposal/owner-approval API and local confirmation overlay remain open |
| `SSIH-RUN-009` | Partial: bounded X11 input primitives and local/global stop compile; input capability remains unavailable; local action approval and physical verification of shortcut/input release are open |
| `SSIH-RUN-010` | Implemented for explicit observation evidence: one-shot local consent expires after 10 minutes; upload is signed, lease/session/fence-bound, checksum-verified, private, retained for seven days with hourly cleanup, receipt-linked, and downloadable only by tenant owners/admins |
| `SSIH-RUN-011` | Implemented for recorded screenshot review: tenant-scoped profile/job timeline, owner/admin approval, receipts/download, latest authorized PNG/JPEG preview and timed renderer-only playback/frame browsing. No desktop action is replayed or executed |
| `SSIH-RUN-012` | Not implemented: OpenAI Agents API planner integration |
| `SSIH-RUN-013` | Not implemented: external worker/MCP adapters |

## 20. Resolved Implementation Decisions

| ประเด็น | ข้อสรุปสำหรับ implementation |
| --- | --- |
| Native runtime | Rust workspace แยก core/policy/protocol/transport/platform adapters และใช้ Tauri v2 เป็น desktop process; อยู่ใน monorepo ได้เมื่อ package/build boundary แยก; MVP เปิด capability บน Linux X11 เท่านั้น |
| Platform runtime | SmartSIHub Control Plane ใช้ Hono บน Workers; `aimarkethubs.com` เป็น test environment และ `smartsihub.com` เป็น production target แยก authority; WSS/Durable Object เก็บเฉพาะ live connection state, `worker_jobs`/outbox ยังเป็น durable authority |
| Agent/model runtime | OpenAI Agents API บน Python backend เป็น planner แรก; Runner ไม่รัน agent loop หรือ provider SDK/token; external workers เชื่อมตรงผ่าน platform adapter |
| Job authority | `worker_jobs` พร้อม attempt, event และ `worker_job_outbox` เป็น lifecycle authority เดียว; Mission/session เป็น projection/binding ไม่สร้าง queue หรือ retry state ซ้ำ |
| Database integration | Core role ห้ามเขียน canonical tables โดยตรง; ใช้ additive, narrowly scoped transactional functions ที่ตรวจ environment/tenant และ atomically เขียน `worker_jobs`+outbox หรือ append `worker_job_events`; ไม่สร้าง job table, queue, retry หรือ status authority ใหม่; ปิด dispatch จนทดสอบ transaction, fencing, sequence, duplicate และ ACK boundary ผ่าน |
| Transport | Outbound WSS สำหรับ realtime control และ HTTPS สำหรับ enrollment, recovery, durable event sync และ artifact grant; ไม่มี inbound listener หรือ WebRTC ใน MVP |
| Enrollment/auth | Device-key proof + authenticated tenant approval; credential อายุ 15 นาที rotate ก่อนหมดอายุด้วย device proof, ไม่มี long-lived refresh token, แยก profile/environment และเก็บใน OS credential store; fail closed เมื่อ secure storage ใช้ไม่ได้ |
| Tenant concurrency | หนึ่ง installation ใช้หลาย tenant profile ได้ แต่ MVP เปิด active session ได้ทีละ profile ต่อ process; simultaneous tenants ต้องแยก process และบันทึก ADR |
| Screen privacy | Active window เป็น default; full display ต้อง opt-in ต่อ session; capture on-demand; raw frame ไม่ persist โดย default |
| Approval | Control Plane จัด risk และออก one-time exact-action grant; local policy เช็คซ้ำ; destructive action ต้อง cloud approval และ local confirmation |
| Policy ownership | Tenant policy เป็น baseline; local policy ทำให้เข้มขึ้นได้แต่ผ่อนลงไม่ได้; ผู้ใช้ต้องให้ OS permission ก่อน capability จะพร้อม |
| Update | Signed release พร้อม checksum, staged verify และ user-approved install/restart; auto-update ปิดเป็นค่าเริ่มต้น |
| Platform | โครงสร้าง Rust portable ได้ แต่ MVP implementation เปิดเฉพาะ Linux X11 หลัง native permission probe และ platform tests ผ่าน; Wayland/Windows/macOS ประกาศ unavailable จนมี adapter และหลักฐานทดสอบจริง |

## 21. Initial Implementation Status (2026-12-18)

The code now includes the SmartSIHub-owned Core routes and additive migrations, browser owner/admin approval page, device proof and short-lived credential rotation, authenticated WSS presence channel, OS-keyring enrollment client, durable local event journal and batched event sync, on-demand Linux X11 active-window preview with metadata-based private-window blocking and a local WM_CLASS denylist, and bounded X11 input primitives. The Runner reports screen observation only after explicit local consent; a separate one-shot opt-in can retain one screenshot artifact. Pointer and keyboard capabilities stay unavailable.

Job admission writes the canonical `worker_jobs`, attempt, initial canonical events and quarantined outbox entry in one narrow database function. An owner/admin can approve and dispatch an observe-only command through the canonical lease issuer and Runner Control Durable Object. The Runner rejects every non-observe action and requires fresh local consent plus X11 availability before capture. Job-bound Runner events use canonical `worker_job_events` and per-job advisory sequencing; profile-only heartbeat/capability telemetry has no job lifecycle to mutate and is written to `smartsihub_runner_events`, then ACKed only after the transaction commits. See `SSIH-ADR-001`.

### Acceptance evidence and remaining gates

- Focused route/contract tests, Rust protocol/core/platform tests, Tauri compile and Wrangler dry-run build are required before integration; exact results are recorded in the implementation handoff.
- Privacy guard checkpoint `smartaihub-platform` commit `3d5c6f3062846426add72e97fb1a3828ea680d84` passed `cargo fmt --all -- --check`, `cargo test -p smartsihub-runner-platform -p smartsihub-runner` (11 tests), `node --check apps/smartsihub-runner/ui/runner.js`, and `git diff --check`. The unit tests do not establish behavior on a physical X11 desktop.
- Development migrations `0001`–`0014` are applied and ledger-verified on `modular-debian-dev` / `smartspec`. The local migration runner accepted the standard authority only through explicit dev-target, loopback and superuser/DDL preflight; the Worker Core role still has no DDL authority.
- `apps/saas-core/scripts/smoke-smartsihub-runner-db.mjs --target modular-debian-dev --rollback-only` passed canonical lease issuance, outbox publication ACK, append-before-ACK, artifact-linked receipt projection, artifact grant/upload finalization, stale-fence upload rejection, cross-tenant download rejection and reconnect reconciliation. It verified the entire fixture rolled back. This does not prove a deployed aimarkethubs runtime or physical desktop behavior.
- WSS accepts only `screen.observe`; input action commands, grant issuance through an authenticated proposal/approval endpoint, and local action confirmation remain disabled. A conservative risk classifier guards dispatch and its exact-action grant factory has focused tests. Observation still requires fresh local consent and a working X11 session.
- Mission Control now presents tenant-scoped Runner profiles/job timeline, owner/admin approval, receipts, authorized artifact download links and a latest authorized PNG/JPEG preview with timed read-only screenshot playback/frame browsing. The preview route verifies tenant authorization and stored checksum, returns private no-store image bytes with a sandbox CSP, and rejects non-image artifact types. Playback never sends actions to the Runner. Signed updates, planner and adapters remain open.
- Runner can upload the next active-window observation only after a separate local opt-in. Consent is single-use, expires after 10 minutes, clears on Stop, and the UI states that the private artifact is retained for seven days and available to workspace owners/admins. Receipts link uploaded evidence by artifact ID. Default observation remains memory-only; scheduled cleanup removes expired R2 objects.
- Linux X11 image capture is on-demand and memory-only. Local/global stop closes WSS, clears observation consent, and requires explicit re-consent plus Resume; keypress releases held modifiers after stop/errors. The local action adapter is not connected to job dispatch, and physical hotkey/input release behavior remains unverified. Wayland, Windows and macOS capabilities remain unavailable.
- Before reading X11 pixels, the local adapter requires window identity/title metadata, rejects common Incognito/InPrivate/private-title markers and blocks known password-manager WM_CLASS values. Users can add local WM_CLASS entries from the Runner UI; the list is stored in app data and never sent to the Control Plane. Updating the list clears observation and artifact-upload consent. This does not detect protected fields inside ordinary windows or private modes whose title is not exposed, so users must keep sensitive apps blocklisted and physical X11 privacy acceptance remains open.
- The code is not deployed to `aimarkethubs.com` or `smartsihub.com`; the production domain and release authority remain untouched.

### Implementation Legacy Boundary

This implementation status applies only to `smartaihub-platform` and `@smartsihub/*`. Do not import the legacy Runner, use `smartaihub.app` credentials/routes/schemas, or copy its modules. Legacy compatibility requires a separately owned interface contract.

ข้อสรุปเหล่านี้ปิดทางเลือกสำหรับ MVP เพื่อเริ่ม implementation ได้ หากต้องเปลี่ยนขอบเขตหรือ invariant ให้เพิ่ม `SSIH-ADR-*` ใน `docs/specs/smartsihub/05-adr/` และเพิ่ม version/decision note ใน SPEC ก่อนแก้ contract
