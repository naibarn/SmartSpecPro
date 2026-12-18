# SSIH-ADR-002: Runner local stop boundary

| Field | Value |
| --- | --- |
| ADR ID | `SSIH-ADR-002` |
| Status | Accepted for MVP implementation |
| Date | 2026-12-18 |
| Related spec | `SSIH-SPEC-001` |
| Owner | SmartSIHub Platform |

## Context

The Runner must stop without waiting for the Control Plane, model, or focused UI. A UI-only Stop button is insufficient when another application owns focus. The current Tauri shell does not accept remote action commands, but the local boundary must be ready before input capability can be advertised.

## Decision

- Register `Ctrl+Alt+Shift+F12` as the global Stop shortcut and keep the in-app Stop control.
- Both stop paths latch local stop, revoke observation consent, publish cancellation to the WSS task, and clear the preview in the UI. Resume requires fresh local observation consent and an explicit user action.
- Modifier keys are released after keypress completion, stop, or an input error. If release fails, return an input-unavailable result and do not continue the action.
- If the OS cannot register the global shortcut, report it as unavailable. Keep pointer and keyboard capabilities unavailable until the shortcut and release behavior pass physical desktop tests for that target.
- Global shortcut registration and compile checks are not evidence of physical takeover or action interruption on an OS session. Record manual evidence per supported display server.

## Consequences

- Stop is a local safety boundary and does not depend on an active network connection.
- A stopped Runner closes its control channel and does not publish online heartbeat/capability updates until the user resumes.
- Linux X11 remains the only candidate desktop target; no input capability is enabled by this decision.

## Legacy Boundary

This decision applies only to the new SmartSIHub Runner in `smartaihub-platform`. Do not reuse legacy Runner shortcuts, global input hooks, process control, routes, or credentials without a new compatibility contract.
