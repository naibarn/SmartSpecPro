import { useEffect, useRef, useState } from "react";
import { Link2 } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";

type RunnerPairingRelayStatus =
  | "requested"
  | "claimed"
  | "link_ready"
  | "approved"
  | "failed"
  | "expired"
  | "idle"
  | "denied";

type RunnerPairingRelay = {
  status: RunnerPairingRelayStatus;
  relayId?: string;
  expiresAt?: string;
  verificationUriComplete?: string;
  pairingExpiresAt?: string;
};

type RunnerConnectionState = {
  state: "connected" | "reconnecting" | "offline" | "approval_required" | "not_registered";
  runnerVersion: string | null;
  lastSeenAt: string | null;
};

function isSafeApprovalUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.origin === window.location.origin &&
      url.pathname === "/runners/connect" &&
      /^[A-F0-9]{8,32}$/i.test(url.searchParams.get("code") ?? "")
    );
  } catch {
    return false;
  }
}

async function readRelayResponse(response: Response): Promise<RunnerPairingRelay> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = typeof payload?.error === "string" ? payload.error : "request_failed";
    throw new Error(code);
  }
  return payload as RunnerPairingRelay;
}

async function fetchRelayResponse(
  url: string,
  init: RequestInit,
  timeoutMs = 10_000,
): Promise<RunnerPairingRelay> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal }).then(readRelayResponse);
  } finally {
    window.clearTimeout(timeout);
  }
}

function errorMessageKey(code: string): string {
  switch (code) {
    case "runner_pairing_relay_unavailable":
      return "sidebar.runnerPairingUnavailable";
    case "runner_pairing_admin_required":
      return "sidebar.runnerPairingForbidden";
    case "runner_pairing_tenant_required":
    case "runner_pairing_tenant_not_found":
      return "sidebar.runnerPairingTenantRequired";
    default:
      return "sidebar.runnerPairingError";
  }
}

export function RunnerPairingLink({ canCreate }: { canCreate: boolean }) {
  const { t } = useScopedTranslation("chat");
  const [relay, setRelay] = useState<RunnerPairingRelay | null>(null);
  const [runnerConnection, setRunnerConnection] = useState<RunnerConnectionState | null>(null);
  const [runnerStatusUnavailable, setRunnerStatusUnavailable] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [runnerSlow, setRunnerSlow] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const approvalTab = useRef<Window | null>(null);
  const openedRelayId = useRef<string | null>(null);
  const relayRequestedAt = useRef<number | null>(null);

  useEffect(() => {
    if (!canCreate) return;
    let cancelled = false;
    let timer: ReturnType<typeof window.setTimeout> | undefined;
    let requestController: AbortController | null = null;

    const refreshRunnerConnection = async () => {
      requestController = new AbortController();
      const timeout = window.setTimeout(() => requestController?.abort(), 8_000);
      try {
        const response = await fetch("/api/runners/pairing-relay/status", {
          credentials: "include",
          cache: "no-store",
          signal: requestController.signal,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error("runner_status_unavailable");
        const states = ["connected", "reconnecting", "offline", "approval_required", "not_registered"];
        if (!states.includes(payload?.state)) throw new Error("runner_status_invalid");
        if (!cancelled) {
          setRunnerConnection(payload as RunnerConnectionState);
          setRunnerStatusUnavailable(false);
        }
      } catch {
        if (!cancelled) {
          setRunnerConnection(null);
          setRunnerStatusUnavailable(true);
        }
      } finally {
        window.clearTimeout(timeout);
        if (!cancelled) timer = window.setTimeout(refreshRunnerConnection, 15_000);
      }
    };

    void refreshRunnerConnection();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      requestController?.abort();
    };
  }, [canCreate]);

  const updateWaitingTab = (message: string) => {
    const tab = approvalTab.current;
    if (!tab || tab.closed) return;
    try {
      tab.document.body.textContent = message;
    } catch {
      // The in-app status remains available if the tab cannot be updated.
    }
  };

  const openApprovalTab = () => {
    const existing = approvalTab.current;
    if (existing && !existing.closed) {
      existing.focus();
      return;
    }
    const tab = window.open("about:blank", "_blank");
    if (!tab) return;
    approvalTab.current = tab;
    try {
      tab.opener = null;
      tab.document.title = t("sidebar.runnerPairingTabTitle");
      tab.document.body.textContent = t("sidebar.runnerPairingWaiting");
    } catch {
      // Keep the returned link available in Chat if the blank tab cannot be updated.
    }
  };

  const createRelay = async () => {
    if (isCreating || !canCreate) return;
    openApprovalTab();
    setIsCreating(true);
    setErrorKey(null);
    setRunnerSlow(false);
    relayRequestedAt.current = Date.now();
    try {
      const next = await fetchRelayResponse("/api/runners/pairing-relay", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      setRelay(next);
    } catch (error) {
      const tab = approvalTab.current;
      if (tab && !tab.closed) tab.close();
      approvalTab.current = null;
      setErrorKey(errorMessageKey(error instanceof Error ? error.message : "request_failed"));
    } finally {
      setIsCreating(false);
    }
  };

  useEffect(() => {
    const relayId = relay?.relayId;
    if (!relayId || !["requested", "claimed", "link_ready"].includes(relay.status)) return;
    let cancelled = false;
    let timer: ReturnType<typeof window.setTimeout> | undefined;

    const poll = async () => {
      try {
        const updated = await fetchRelayResponse(
          `/api/runners/pairing-relay/${encodeURIComponent(relayId)}`,
          { credentials: "include", cache: "no-store" },
        );
        if (cancelled) return;
        setRelay(updated);
        if (["requested", "claimed", "link_ready"].includes(updated.status)) {
          if (!updated.verificationUriComplete) {
            relayRequestedAt.current ??= Date.now();
            if (Date.now() - relayRequestedAt.current >= 20_000) {
              setRunnerSlow(true);
              updateWaitingTab(t("sidebar.runnerPairingRunnerSlow"));
            }
          } else {
            setRunnerSlow(false);
          }
          timer = window.setTimeout(poll, updated.status === "link_ready" ? 5000 : 1500);
        } else {
          setRunnerSlow(false);
          relayRequestedAt.current = null;
        }
      } catch {
        if (!cancelled) timer = window.setTimeout(poll, 5000);
      }
    };

    timer = window.setTimeout(poll, relay.status === "link_ready" ? 5000 : 1200);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [relay?.relayId, relay?.status, t]);

  useEffect(() => {
    const url = relay?.verificationUriComplete;
    if (!url || !isSafeApprovalUrl(url) || openedRelayId.current === relay?.relayId) return;
    openedRelayId.current = relay?.relayId ?? null;
    const tab = approvalTab.current;
    if (!tab || tab.closed) return;
    try {
      tab.location.replace(url);
      approvalTab.current = null;
    } catch {
      // The visible link below remains available when navigation is blocked.
    }
  }, [relay?.relayId, relay?.verificationUriComplete]);

  useEffect(() => () => {
    const tab = approvalTab.current;
    if (tab && !tab.closed && !openedRelayId.current) tab.close();
  }, []);

  if (!canCreate) return null;

  const safeApprovalUrl = relay?.verificationUriComplete && isSafeApprovalUrl(relay.verificationUriComplete)
    ? relay.verificationUriComplete
    : null;
  const isActive = relay && ["requested", "claimed", "link_ready"].includes(relay.status);
  const statusKey = relay?.status === "requested" || relay?.status === "claimed"
    ? "sidebar.runnerPairingWaiting"
    : relay?.status === "approved"
      ? "sidebar.runnerPairingApproved"
      : relay?.status === "expired" || relay?.status === "failed"
        ? "sidebar.runnerPairingExpired"
        : null;
  const connectionStatusKey = runnerStatusUnavailable
    ? "sidebar.runnerConnectionStatusUnavailable"
    : !runnerConnection
      ? "sidebar.runnerConnectionStatusChecking"
      : `sidebar.runnerConnectionStatus.${runnerConnection.state}`;
  const runnerSlowKey = runnerConnection?.state === "connected" || runnerConnection?.state === "reconnecting"
    ? "sidebar.runnerPairingRunnerSlowConnected"
    : runnerConnection?.state === "offline"
      ? "sidebar.runnerPairingRunnerSlowOffline"
      : "sidebar.runnerPairingRunnerSlow";

  return (
    <VStack as="section" gap={1} padding={2} aria-label={t("sidebar.runnerPairingTitle")}>
      <Text type="supporting" role="status">{t(connectionStatusKey)}</Text>
      {runnerConnection?.runnerVersion ? (
        <Text type="supporting">{t("sidebar.runnerConnectionVersion", { version: runnerConnection.runnerVersion })}</Text>
      ) : null}
      {runnerConnection?.lastSeenAt ? (
        <Text type="supporting">
          {t("sidebar.runnerConnectionLastSeen", { time: new Date(runnerConnection.lastSeenAt).toLocaleTimeString() })}
        </Text>
      ) : null}
      <Button
        label={isCreating
          ? t("sidebar.runnerPairingCreating")
          : relay?.status === "requested" || relay?.status === "claimed"
            ? t("sidebar.runnerPairingRetryLink")
            : runnerConnection?.state === "connected"
              ? t("sidebar.runnerPairingCreateLinkConnected")
            : t("sidebar.runnerPairingCreateLink")}
        icon={<Icon icon={Link2} />}
        variant="secondary"
        size="sm"
        width="100%"
        isLoading={isCreating}
        isDisabled={isCreating || relay?.status === "link_ready"}
        onClick={() => void createRelay()}
      />
      {errorKey ? <Text type="supporting" role="alert">{t(errorKey)}</Text> : null}
      {safeApprovalUrl ? (
        <VStack gap={0.5}>
          <Link href={safeApprovalUrl} target="_blank" isExternalLink>
            {t("sidebar.runnerPairingOpenLink")}
          </Link>
          <Text type="code" wordBreak="break-all">{safeApprovalUrl}</Text>
          {(relay?.pairingExpiresAt ?? relay?.expiresAt)
            ? <Text type="supporting">{t("sidebar.runnerPairingExpires", { time: new Date((relay.pairingExpiresAt ?? relay.expiresAt)!).toLocaleTimeString() })}</Text>
            : null}
        </VStack>
      ) : statusKey ? (
        <Text type="supporting" role="status">
          {t(runnerSlow ? runnerSlowKey : statusKey)}
        </Text>
      ) : null}
      {isActive && !safeApprovalUrl && relay?.expiresAt
        ? <Text type="supporting">{t("sidebar.runnerPairingRequestExpires", { time: new Date(relay.expiresAt).toLocaleTimeString() })}</Text>
        : null}
    </VStack>
  );
}
