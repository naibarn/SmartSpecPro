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
  const [isCreating, setIsCreating] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const approvalTab = useRef<Window | null>(null);
  const openedRelayId = useRef<string | null>(null);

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
    try {
      const next = await fetch("/api/runners/pairing-relay", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).then(readRelayResponse);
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
        const updated = await fetch(
          `/api/runners/pairing-relay/${encodeURIComponent(relayId)}`,
          { credentials: "include", cache: "no-store" },
        ).then(readRelayResponse);
        if (cancelled) return;
        setRelay(updated);
        if (["requested", "claimed", "link_ready"].includes(updated.status)) {
          timer = window.setTimeout(poll, updated.status === "link_ready" ? 5000 : 1500);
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
  }, [relay?.relayId, relay?.status]);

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

  return (
    <VStack as="section" gap={1} padding={2} aria-label={t("sidebar.runnerPairingTitle")}>
      <Button
        label={isCreating
          ? t("sidebar.runnerPairingCreating")
          : relay?.status === "requested" || relay?.status === "claimed"
            ? t("sidebar.runnerPairingRetryLink")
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
        <Text type="supporting" role="status">{t(statusKey)}</Text>
      ) : null}
      {isActive && !safeApprovalUrl && relay?.expiresAt
        ? <Text type="supporting">{t("sidebar.runnerPairingRequestExpires", { time: new Date(relay.expiresAt).toLocaleTimeString() })}</Text>
        : null}
    </VStack>
  );
}
