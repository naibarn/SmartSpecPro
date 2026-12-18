# Section 04 — Desktop shell and OS adapter

- **Requirement IDs:** SSIH-RUN-001, SSIH-RUN-006, SSIH-RUN-009, partial SSIH-RUN-011
- **Objective:** Build Tauri v2 local UI, privacy-first active-window capture, verified capabilities, bounded input actions, local approval, global/local stop and held-input release.
- **Owned paths:** `apps/smartsihub-runner/**`, platform-specific modules in `crates/smartsihub-runner-platform/**`, owned Tauri/pnpm config.
- **Prerequisites:** Section 03; current host/toolchain and desktop display APIs verified. Do not advertise unsupported OS/display capability.
- **Acceptance:** on-demand active-window observe only; private/blocklist refusal; current observation revalidation; capability-gated input; offline stop releases held input; approvals reflect cloud risk class and exact grant.
- **Verification/evidence:** OS-specific compile and adapter tests; kill-switch tests; desktop manual evidence per supported target. Linux test evidence does not establish Windows/macOS support.
- **Integration readiness:** The shell can integrate with unsupported capabilities disabled. Runtime preview is optional and must not deploy a Worker.
- **Fallback:** If a platform cannot safely isolate/focus/capture/input/stop, mark it unavailable and keep action controls disabled.
- **Known gap:** OS privacy semantics require target hardware/session acceptance.

## UI/UX Contract

### Target User / JTBD
- Role: workspace member using the native Runner on their own computer.
- Goal: enroll a trusted device, understand its permissions, approve an exact action, and stop execution immediately.
- Entry point: Tauri Runner app after install or from a server-generated pairing link.
- Success outcome: user sees profile/connection/capabilities and can stop or confirm locally without relying on model/network availability.

### Existing Pattern Reference
- Searched: `rg -n -i 'runner|pairing|approval|enrollment' apps/saas-shell/src apps/saas-core/src/runner`.
- Found: `apps/saas-shell/src/pages/StatusScreen.tsx`, `MissionControlLivePage.tsx`, and existing authentication/settings status patterns; no SmartSIHub interactive desktop Runner surface.
- Decision: reuse status/error/empty-state hierarchy and language patterns; diverge on navigation/layout because the Runner is a compact native safety console with local stop and OS permissions.

### Surface Inventory
| Surface | File/route | Change |
| --- | --- | --- |
| Runner home | `apps/smartsihub-runner/src/App.tsx` | connection, profile and verified capabilities |
| Enrollment | same app | pairing code and explicit tenant/device confirmation |
| Action confirmation | local Tauri window | exact action preview, approve/reject, destructive confirmation |
| Active session | same app/local overlay | current status, pause/resume/stop and on-demand observe |

### Component Map
| Component | File | Owns | Consumes |
| --- | --- | --- | --- |
| RunnerStatus | `src/components/RunnerStatus.tsx` | online/offline, profile and capability summary | native status command |
| EnrollmentPanel | `src/components/EnrollmentPanel.tsx` | pairing and profile selection | enrollment API |
| ActionApproval | `src/components/ActionApproval.tsx` | exact action preview and local decision | verified command/grant DTO |
| StopControl | `src/components/StopControl.tsx` | local immediate stop/pause | native kill-switch command |

### State Matrix
| State | Expected UI | Verification |
| --- | --- | --- |
| loading | explicit connection/enrollment progress; no enabled action controls | component test |
| empty | no profile/session with a clear enroll action | component test |
| error | sanitized reason and safe retry/re-enroll path | component test |
| success | active profile, verified capability list and session status | component test |
| partial success | enrollment complete but permissions/capabilities unavailable; input disabled | component test |
| disabled | unsupported OS/display, revoked profile or stale command disables action | component test |
| selected | current profile and pending approval are explicit | component test |
| hover/focus | visible token-based focus and hover treatment | UI review/manual |

### Responsive Matrix
| Viewport | Expected behavior | Evidence |
| --- | --- | --- |
| mobile 390x844 | N/A — native Runner minimum window is desktop; controls remain single-column when resized | manual resize |
| tablet 768x1024 | N/A — native desktop target; no breakpoint-specific layout | manual resize |
| desktop 1440x900 | status, approval and stop visible without scrolling | screenshot/manual |
| small-mobile 360x800 | N/A — unsupported native window size; compact mode still preserves Stop | manual resize |
| laptop 1024x768 | stop and pending approval remain visible; overflow scrolls in details | screenshot/manual |
| wide-desktop 1280x800 | N/A — no data-dense canvas or multi-panel view | N/A |

### Accessibility Acceptance
- Keyboard path: all actions reachable by keyboard; global Stop does not require focus.
- Focus visibility: visible focus ring and deterministic focus on approval dialog open/close.
- Labels/semantics: native controls have accessible names; destructive confirmation states the action and target.
- Contrast: semantic status colors also include text/icon labels.
- Reduced motion: no required motion; respect reduced-motion preference.

### Visual Direction
Use existing Shell status typography, neutral theme and semantic tokens/components. Keep the layout compact and safety-first; Stop remains persistent and visually distinct. No raw colors, pixel values or custom reset.

### Copy Contract
- Tone: concise, calm and explicit about consequences.
- Primary language(s): Thai first with English fallback, matching SmartSIHub Shell.
- Required labels: เชื่อมต่อ Runner / Connection, อนุมัติ / Approve, ปฏิเสธ / Reject, หยุดทันที / Stop now, หยุดชั่วคราว / Pause.
- Validation/error copy: explain unavailable permission, expired pairing or stale action without exposing secrets or paths.
- Empty/loading/success copy: no profile, connecting, connected, approval pending, stopped.
- Localization/fallback notes: use the existing locale mechanism where available; never derive authorization from UI language or mode.

### Browser Evidence Required
Tauri WebView is not a hosted browser route. Follow the browser verification procedure where a preview is available; otherwise record `NOT_RUN` and provide desktop screenshot/manual evidence per supported OS. Do not claim UAT from unit tests.

## Legacy Boundary

This supporting plan covers only the new SmartSIHub Runner. Do not reuse legacy Runner routes, credentials, schemas, identity behavior, or runtime code. New implementation belongs under `@smartsihub/*` in `smartaihub-platform`; compatibility requires a separate interface contract and owner.
