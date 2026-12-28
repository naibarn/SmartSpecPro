import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  Loader2,
  RefreshCw,
  Rocket,
  ShieldCheck,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HelpButton } from "@/components/help/HelpButton";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import {
  DashboardSectionHeader,
  dashboardCardDescriptionClass,
  dashboardCardTitleClass,
} from "@/components/dashboard/dashboardPrimitives";
import {
  detectRunnerTarget,
  useRunnerReleaseCatalog,
  type RunnerSummary,
  type RunnerUpdateCommand,
} from "./useRunnerReleaseCatalog";
import type { RunnerReleaseAsset, RunnerReleaseTarget } from "@shared/runnerReleases";

export type RunnerReleaseMode = "detected" | "linux" | "windows" | "macos";

function formatBytes(value: number): string {
  if (value >= 1_048_576) return `${(value / 1_048_576).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${value} B`;
}

function formatTarget(target: RunnerReleaseTarget, t: (key: string) => string): string {
  if (target.profile === "shared_container") return t("dashboard:runnerReleases.target.container");
  if (target.platform === "macos" && target.architecture === "arm64") return t("dashboard:runnerReleases.target.macosArm64");
  if (target.platform === "macos" && target.architecture === "x64") return t("dashboard:runnerReleases.target.macosIntel");
  return `${target.platform} · ${target.architecture}`;
}

function latestVersion(target: RunnerReleaseTarget): string {
  return target.version || target.package?.version || target.updateBinary?.version || "—";
}

function isNewerVersion(latest: string, current: string | null): boolean {
  if (!current || latest === "—") return false;
  const parse = (value: string) => value.replace(/^v/i, "").split(/[.+-]/).map(Number);
  const a = parse(latest);
  const b = parse(current);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const left = Number.isFinite(a[index]) ? a[index] : 0;
    const right = Number.isFinite(b[index]) ? b[index] : 0;
    if (left !== right) return left > right;
  }
  return false;
}

function targetMatches(target: RunnerReleaseTarget, platform: string, architecture: string): boolean {
  return target.profile === "local_device" && target.platform === platform && target.architecture === architecture;
}

function runnerPlatformMatches(
  runner: { platform: { os?: string; architecture?: string } | null },
  preferred: { platform: RunnerReleaseTarget["platform"]; architecture: RunnerReleaseTarget["architecture"] },
): boolean {
  if (!runner.platform?.os || !runner.platform.architecture) return true;
  const platform = runner.platform.os.toLowerCase() === "darwin" ? "macos" : runner.platform.os.toLowerCase();
  const rawArchitecture = runner.platform.architecture.toLowerCase();
  const architecture = ["x86_64", "amd64"].includes(rawArchitecture)
    ? "x64"
    : rawArchitecture === "aarch64"
      ? "arm64"
      : rawArchitecture;
  return platform === preferred.platform && architecture === preferred.architecture;
}

function targetForRunner(
  runner: RunnerSummary | null,
  fallback: Pick<RunnerReleaseTarget, "platform" | "architecture">,
): Pick<RunnerReleaseTarget, "platform" | "architecture"> {
  const rawPlatform = runner?.platform?.os?.toLowerCase();
  const rawArchitecture = runner?.platform?.architecture?.toLowerCase();
  const platform = rawPlatform === "darwin" ? "macos" : rawPlatform;
  const architecture = ["x86_64", "amd64"].includes(rawArchitecture ?? "")
    ? "x64"
    : rawArchitecture === "aarch64"
      ? "arm64"
      : rawArchitecture;
  const supportedPlatform = (["windows", "macos", "linux"] as const).find(
    candidate => candidate === platform,
  );
  const supportedArchitecture = (["x64", "arm64"] as const).find(
    candidate => candidate === architecture,
  );
  return supportedPlatform && supportedArchitecture
    ? { platform: supportedPlatform, architecture: supportedArchitecture }
    : fallback;
}

function runnerStatusLabel(status: string, trustState: string, t: (key: string) => string): string {
  if (trustState === "revoked" || status === "revoked") return t("dashboard:runnerReleases.status.revoked");
  if (trustState !== "trusted") return t("dashboard:runnerReleases.status.permissionRequired");
  switch (status) {
    case "online": return t("dashboard:runnerReleases.status.online");
    case "offline": return t("dashboard:runnerReleases.status.offline");
    case "degraded": return t("dashboard:runnerReleases.status.degraded");
    case "busy": return t("dashboard:runnerReleases.status.busy");
    default: return status;
  }
}

function updatePhaseLabel(phase: string, t: (key: string) => string): string {
  const normalized = phase.toLowerCase().replace(/-/g, "_");
  const knownPhases = new Set([
    "queued",
    "downloading",
    "verifying",
    "draining",
    "replacing",
    "restarting",
    "completed",
    "failed",
    "rolled_back",
  ]);
  return knownPhases.has(normalized)
    ? t(`dashboard:runnerReleases.phase.${normalized}`)
    : phase;
}

export function RunnerReleasePanel({
  enabled = true,
  mode = "detected",
}: {
  enabled?: boolean;
  mode?: RunnerReleaseMode;
}) {
  const { t } = useScopedTranslation(["dashboard"]);
  const { catalog, runners, isLoading, error, checkedAt, desktopDownloads, desktopDownloadError, refresh, requestUpdate } = useRunnerReleaseCatalog(enabled);
  const detectedTarget = useMemo(() => detectRunnerTarget(), []);
  const targetPlatform = mode === "detected" ? detectedTarget.platform : mode;
  const defaultTarget = {
    platform: targetPlatform,
    architecture: detectedTarget.platform === targetPlatform ? detectedTarget.architecture : "x64",
  } as const;
  const runnerGroups = useMemo(() => {
    const byDevice = new Map<string, typeof runners>();
    for (const runner of runners) {
      const platform = `${runner.platform?.os ?? "unknown"}:${runner.platform?.architecture ?? "unknown"}`.toLowerCase();
      const key = runner.machineFingerprintHash
        ? `machine:${runner.machineFingerprintHash}`
        : runner.platform?.os && runner.platform.architecture
          ? `unverified:${runner.profile}:${platform}:${runner.displayName.trim().toLowerCase() || runner.runnerId}`
          : `runner:${runner.runnerId}`;
      byDevice.set(key, [...(byDevice.get(key) ?? []), runner]);
    }
    return [...byDevice.values()].map(group => group.sort(
      (left, right) => (Date.parse(right.lastSeenAt ?? "") || 0) - (Date.parse(left.lastSeenAt ?? "") || 0),
    )).filter(group => {
      if (mode === "detected") return true;
      const rawPlatform = group[0]?.platform?.os?.toLowerCase();
      const platform = rawPlatform === "darwin" ? "macos" : rawPlatform;
      return platform === targetPlatform;
    }).sort(
      (left, right) => (Date.parse(right[0]?.lastSeenAt ?? "") || 0) - (Date.parse(left[0]?.lastSeenAt ?? "") || 0),
    );
  }, [mode, runners, targetPlatform]);
  const latestRunners = useMemo(() => runnerGroups.map(group => group[0]), [runnerGroups]);
  const desktopDownloadsByVersion = useMemo(() => {
    const groups = new Map<string, typeof desktopDownloads>();
    const scopedDownloads = mode === "detected"
      ? desktopDownloads
      : desktopDownloads.filter(download => download.platform === targetPlatform);
    for (const download of scopedDownloads) {
      const group = groups.get(download.version) ?? [];
      group.push(download);
      groups.set(download.version, group);
    }
    return [...groups.entries()].slice(0, 5);
  }, [desktopDownloads, mode, targetPlatform]);
  const [latestDesktopVersion, ...olderDesktopVersions] = desktopDownloadsByVersion;
  const [activeUpdate, setActiveUpdate] = useState<RunnerUpdateCommand | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [isRequestingUpdate, setIsRequestingUpdate] = useState(false);
  const [selectedRunnerId, setSelectedRunnerId] = useState<string | null>(null);

  const localRunners = useMemo(
    () => latestRunners.filter(runner => runner.profile === "local_device"),
    [latestRunners],
  );
  const localRunner =
    localRunners.find(runner => runner.runnerId === selectedRunnerId) ??
    localRunners[0] ??
    null;
  const localRunnerGroup = runnerGroups.find(group => group[0]?.runnerId === localRunner?.runnerId) ?? [];
  const runnerTarget = targetForRunner(localRunner, defaultTarget);
  const preferredTarget = catalog?.latestByTarget.find(target =>
    targetMatches(target, runnerTarget.platform, runnerTarget.architecture),
  ) ?? null;
  const preferredLatest = preferredTarget ? latestVersion(preferredTarget) : null;
  const currentVersion = localRunner?.runnerVersion ?? null;
  const updateAvailable = Boolean(preferredLatest && isNewerVersion(preferredLatest, currentVersion));
  const updateBlockReason = !localRunner
    ? "notConnected"
    : !localRunner.machineFingerprintHash && localRunnerGroup.length > 1
      ? "identityAmbiguous"
    : localRunner.trustState === "revoked" || localRunner.status === "revoked"
      ? "revoked"
      : localRunner.trustState !== "trusted"
        ? "permissionRequired"
        : localRunner.status === "busy"
          ? "busy"
          : ["offline", "degraded"].includes(localRunner.status)
            ? "offline"
            : !runnerPlatformMatches(localRunner, runnerTarget)
              ? "incompatible"
              : null;
  const canStartUpdate = Boolean(updateAvailable && preferredTarget?.updateBinary && !updateBlockReason);
  const renderDesktopDownloadVersion = (
    [version, downloads]: (typeof desktopDownloadsByVersion)[number],
    isLatest = false,
  ) => (
    <section className="rounded-lg border border-fuchsia-200/80 bg-white/70 p-3" aria-label={t("dashboard:runnerReleases.desktopReviewVersion", { version })}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800">{t("dashboard:runnerReleases.desktopReviewVersion", { version })}</h3>
        {isLatest && <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-700">{t("dashboard:runnerReleases.latestDesktopVersion")}</Badge>}
      </div>
      <ul className="mt-2 flex flex-wrap gap-2">
        {downloads.map(download => (
          <li key={`${download.buildId}:${download.platform}`}>
            <Button asChild variant="outline" size="sm">
              <a href={download.downloadUrl} download>
                <Download className="mr-2 h-4 w-4" />
                {download.platform === "windows"
                  ? t("dashboard:runnerReleases.downloadWindowsDesktop", { version: download.version })
                  : t("dashboard:runnerReleases.downloadMacDesktop", { version: download.version })}
              </a>
            </Button>
            <p className="mt-1 text-xs text-slate-500">
              {formatBytes(download.sizeBytes)} · {t("dashboard:runnerReleases.artifactExpires", { time: new Date(download.expiresAt).toLocaleString() })}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );

  useEffect(() => {
    if (!activeUpdate) return;
    if (["completed", "failed", "rolled_back"].includes(activeUpdate.status)) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      void fetch(
        `/api/runners/${encodeURIComponent(activeUpdate.runnerId)}/update/${encodeURIComponent(activeUpdate.commandId)}`,
        {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        },
      )
        .then(response => response.json())
        .then(payload => {
          if (!controller.signal.aborted && payload?.commandId) setActiveUpdate(payload as RunnerUpdateCommand);
        })
        .catch(() => undefined);
    }, 2_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [activeUpdate]);

  async function startUpdate() {
    if (!canStartUpdate || !localRunner || !preferredTarget?.updateBinary) return;
    setIsRequestingUpdate(true);
    setUpdateError(null);
    try {
      setActiveUpdate(await requestUpdate(localRunner.runnerId, preferredTarget.updateBinary.id));
    } catch (requestError) {
      setUpdateError(requestError instanceof Error ? requestError.message : "runner_update_request_failed");
    } finally {
      setIsRequestingUpdate(false);
    }
  }

  const targets = catalog?.latestByTarget.filter(target =>
    target.profile === "local_device" && (mode === "detected" || target.platform === targetPlatform),
  ) ?? [];
  const modeTitle = mode === "detected"
    ? t("dashboard:runnerReleases.title")
    : t(`dashboard:runnerReleases.mode.${mode}.title`);
  const modeDescription = mode === "detected"
    ? t("dashboard:runnerReleases.description")
    : t(`dashboard:runnerReleases.mode.${mode}.description`);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-label={t("dashboard:runnerReleases.ariaLabel")}>
      <DashboardSectionHeader
        eyebrow={t("dashboard:runnerReleases.eyebrow")}
        title={modeTitle}
        description={modeDescription}
        trailing={(
          <div className="flex flex-wrap items-center gap-2">
            <HelpButton
              page="/dashboard"
              topic="runner-connection"
              variant="outline"
              size="sm"
              label={t("dashboard:runnerReleases.installGuide")}
            />
            <Button type="button" variant="outline" size="sm" onClick={refresh} disabled={isLoading} aria-label={t("dashboard:runnerReleases.checkVersion")}>
              {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              {t("dashboard:runnerReleases.checkVersion")}
            </Button>
          </div>
        )}
      />
      <p className="mt-3 text-sm text-slate-600" role="note">
        {t("dashboard:runnerReleases.releaseTypesNote")}
      </p>

      {(desktopDownloads.length > 0 || desktopDownloadError) && (
        <article className="mt-4 rounded-xl border border-fuchsia-200 bg-fuchsia-50/70 p-4" aria-label={t("dashboard:runnerReleases.desktopReviewDownloads")}>
          <header>
            <p className={dashboardCardTitleClass}>{t("dashboard:runnerReleases.desktopReviewDownloads")}</p>
            <p className="mt-1 text-sm text-slate-600">{t("dashboard:runnerReleases.desktopReviewNote")}</p>
            <p className="mt-1 text-xs text-slate-500">{t("dashboard:runnerReleases.desktopReviewHistory")}</p>
          </header>
          {latestDesktopVersion && (
            <ol className="mt-3">
              <li>{renderDesktopDownloadVersion(latestDesktopVersion, true)}</li>
            </ol>
          )}
          {olderDesktopVersions.length > 0 && (
            <details className="group mt-3 rounded-lg border border-fuchsia-200/80 bg-white/70">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-3 py-3 text-sm font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                <span>{t("dashboard:runnerReleases.olderVersions", { count: olderDesktopVersions.length })}</span>
                <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180" />
              </summary>
              <ol className="space-y-2 border-t border-fuchsia-100 p-3">
                {olderDesktopVersions.map(versionGroup => (
                  <li key={versionGroup[0]}>{renderDesktopDownloadVersion(versionGroup)}</li>
                ))}
              </ol>
            </details>
          )}
          {desktopDownloadError && <p className="mt-2 text-sm text-amber-800" role="status">{t("dashboard:runnerReleases.desktopReviewUnavailable")}</p>}
        </article>
      )}

      <p className="sr-only" aria-live="polite">
        {isLoading ? t("dashboard:runnerReleases.checking") : error ? `${t("dashboard:runnerReleases.checkFailed")}: ${error}` : `${t("dashboard:runnerReleases.checked")}${checkedAt ? ` ${new Date(checkedAt).toLocaleString()}` : ""}`}
      </p>

      {error && (
        <p className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {t("dashboard:runnerReleases.checkUnavailable")}
        </p>
      )}

      <article className="mt-5 rounded-xl border border-sky-100 bg-sky-50/60 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className={dashboardCardTitleClass}>{t("dashboard:runnerReleases.thisDevice")}</p>
            <p className={dashboardCardDescriptionClass}>{runnerTarget.platform} · {runnerTarget.architecture}</p>
          </div>
          <Badge variant="outline" className="w-fit border-sky-200 bg-white text-sky-700">
            {localRunner
              ? `${localRunner.displayName} · ${runnerStatusLabel(
                  localRunner.status,
                  localRunner.trustState,
                  t,
                )} · ${currentVersion ?? t("dashboard:runnerReleases.versionUnknown")}`
              : t("dashboard:runnerReleases.notConnected")}
          </Badge>
        </div>
        <Label htmlFor="runner-release-target" className="mt-4 block">
          {t("dashboard:runnerReleases.selectRunner")}
        </Label>
        <Select
          value={localRunner?.runnerId ?? ""}
          onValueChange={setSelectedRunnerId}
          disabled={localRunners.length === 0}
        >
          <SelectTrigger
            id="runner-release-target"
            className="mt-2 w-full bg-white sm:max-w-2xl"
          >
            <SelectValue placeholder={t("dashboard:runnerReleases.selectRunnerPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            {localRunners.map(runner => (
              <SelectItem key={runner.runnerId} value={runner.runnerId}>
                {runner.displayName} · {runner.platform?.os ?? t("dashboard:runnerReleases.platformUnknown")} {runner.platform?.architecture ?? ""} · {runner.runnerVersion ?? t("dashboard:runnerReleases.versionUnknown")} · {runnerStatusLabel(
                  runner.status,
                  runner.trustState,
                  t,
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="mt-3 grid gap-1 text-xs text-slate-600 2xl:grid-cols-3">
          <span className="break-words">{t("dashboard:runnerReleases.currentVersion", { version: currentVersion ?? t("dashboard:runnerReleases.versionUnknown") })}</span>
          <span className="break-words">{t("dashboard:runnerReleases.latestVersion", { version: preferredLatest ?? t("dashboard:runnerReleases.versionUnknown") })}</span>
          <span className="break-words">{checkedAt ? t("dashboard:runnerReleases.lastChecked", { time: new Date(checkedAt).toLocaleString() }) : t("dashboard:runnerReleases.notChecked")}</span>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {preferredTarget?.package ? (
            <Button asChild size="sm">
              <a href={preferredTarget.package.downloadUrl} download>
                <Download className="mr-2 h-4 w-4" />
                {t("dashboard:runnerReleases.downloadCliVersion", { version: preferredLatest ?? "" })}
              </a>
            </Button>
          ) : (
            <Badge variant="outline">{t("dashboard:runnerReleases.noNativeBuild")}</Badge>
          )}
          {updateAvailable && preferredTarget?.updateBinary && (
            <Button type="button" size="sm" variant="secondary" onClick={() => void startUpdate()} disabled={!canStartUpdate || isRequestingUpdate || Boolean(activeUpdate && !["completed", "failed", "rolled_back"].includes(activeUpdate.status))}>
              {isRequestingUpdate ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Rocket className="mr-2 h-4 w-4" />}
              {t("dashboard:runnerReleases.updateVersion", { version: preferredLatest ?? "" })}
            </Button>
          )}
          {currentVersion && !updateAvailable && preferredLatest && (
            <span className="inline-flex items-center gap-1 text-sm text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> {t("dashboard:runnerReleases.upToDate")}
            </span>
          )}
        </div>
        {activeUpdate && (
          <p className="mt-3 text-sm text-slate-600" aria-live="polite">
            {t("dashboard:runnerReleases.updateStatus")}: <span className="font-medium text-slate-900">{updatePhaseLabel(activeUpdate.phase, t)}</span>
            {activeUpdate.status === "completed" && ` · ${t("dashboard:runnerReleases.updateConfirmed")}`}
            {activeUpdate.status === "rolled_back" && ` · ${t("dashboard:runnerReleases.updateRolledBack")}`}
          </p>
        )}
        {updateAvailable && preferredTarget?.updateBinary && updateBlockReason && updateBlockReason !== "notConnected" && (
          <p className="mt-3 text-sm text-amber-700" role="status">
            {t(`dashboard:runnerReleases.updateDisabled.${updateBlockReason}`)}
          </p>
        )}
        {updateError && <p className="mt-3 text-sm text-rose-700" role="alert">{updateError}</p>}
        {!localRunner && <p className="mt-3 text-sm text-slate-600">{t("dashboard:runnerReleases.connectFirst")}</p>}
      </article>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 2xl:grid-cols-4" aria-label={t("dashboard:runnerReleases.availablePlatforms")}>
        {targets.map(target => {
          const asset: RunnerReleaseAsset | null = target.package;
          return (
            <article key={target.targetKey} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-sm font-medium text-slate-900">{formatTarget(target, t)}</p>
            <p className="mt-1 text-xs text-slate-500">{asset ? `${asset.version} · ${formatBytes(asset.fileSizeBytes)}` : t("dashboard:runnerReleases.notPublished")}</p>
              {asset && <a className="mt-3 inline-flex items-center text-xs font-medium text-sky-700 hover:underline" href={asset.downloadUrl} download><Download className="mr-1 h-3.5 w-3.5" /> {t("dashboard:runnerReleases.downloadCli")}</a>}
            </article>
          );
        })}
      </div>
      <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <p className={dashboardCardTitleClass}>{t("dashboard:runnerReleases.connectedRunners")}</p>
        {latestRunners.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">{t("dashboard:runnerReleases.noConnectedRunners")}</p>
        ) : (
          <div className="mt-3 grid gap-3 2xl:grid-cols-2">
            {runnerGroups.map(([runner, ...previousRegistrations]) => (
              <article key={runner.runnerId} className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900">{runner.displayName}</p>
                    <p className="break-words text-xs text-slate-500">{runner.profile} · {runner.runnerVersion ?? t("dashboard:runnerReleases.versionUnknown")}</p>
                  </div>
                  <Badge variant="outline" className="shrink-0">{runnerStatusLabel(runner.status, runner.trustState, t)}</Badge>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {t("dashboard:runnerReleases.toolReadiness", { ready: runner.readyToolCount, total: runner.toolCount })} · {t("dashboard:runnerReleases.capabilityReadiness", { ready: runner.readyCapabilityCount, total: runner.capabilityCount })}
                </p>
                <p className="mt-1 text-xs text-slate-400">{runner.lastSeenAt ? new Date(runner.lastSeenAt).toLocaleString() : t("dashboard:runnerReleases.neverSeen")}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Capability snapshot: {!runner.capabilitySnapshotPersisted ? "not published" : runner.capabilitySnapshotCurrent ? "current" : "stale"}
                  {runner.capabilitySnapshotRevision ? ` · ${runner.capabilitySnapshotRevision}` : ""}
                </p>
                {previousRegistrations.length > 0 && (
                  <details className="mt-3 border-t border-amber-100 pt-2">
                    <summary className="cursor-pointer text-xs font-medium text-amber-800">
                      {t(runner.machineFingerprintHash
                        ? "dashboard:runnerReleases.previousMachineRegistrations"
                        : "dashboard:runnerReleases.possibleDuplicateRegistrations", { count: previousRegistrations.length })}
                    </summary>
                    {!runner.machineFingerprintHash && <p className="mt-2 text-xs text-amber-700">{t("dashboard:runnerReleases.identityUnverified")}</p>}
                    <ul className="mt-2 space-y-1 text-xs text-slate-500">
                      {previousRegistrations.map(previous => (
                        <li key={previous.runnerId}>{previous.runnerVersion ?? t("dashboard:runnerReleases.versionUnknown")} · {runnerStatusLabel(previous.status, previous.trustState, t)} · {previous.lastSeenAt ? new Date(previous.lastSeenAt).toLocaleString() : t("dashboard:runnerReleases.neverSeen")}</li>
                      ))}
                    </ul>
                  </details>
                )}
                <details className="mt-3 border-t border-slate-100 pt-2">
                  <summary className="cursor-pointer text-xs font-medium text-sky-700">
                    {t("dashboard:runnerReleases.inspectTools", { ready: runner.readyToolCount, total: runner.toolCount })}
                  </summary>
                  {(runner.toolInventory ?? []).length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">{t("dashboard:runnerReleases.noToolsFound")}</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {(runner.toolInventory ?? []).map(tool => {
                        const ready = tool.trustState === "ready" && tool.availabilityState === "available";
                        const toolStatus = tool.availabilityState === "busy"
                          ? "busy"
                          : tool.trustState === "auth_required"
                            ? "auth_required"
                            : tool.availabilityState !== "available"
                              ? tool.availabilityState
                              : tool.trustState;
                        return (
                          <li key={tool.toolId} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 text-xs">
                            <span className="min-w-0 break-words text-slate-700">
                              <span className="block">{tool.displayName}{tool.version ? ` · ${tool.version}` : ""}</span>
                              {tool.reasonCodes.length > 0 && <span className="mt-0.5 block break-words text-[11px] text-slate-500">{tool.reasonCodes.join(", ")}</span>}
                            </span>
                            <span className={ready ? "shrink-0 text-right text-emerald-700" : "shrink-0 text-right text-amber-700"}>
                              {t(`dashboard:runnerReleases.toolStatus.${toolStatus}`)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </details>
                <details className="mt-3 border-t border-slate-100 pt-2">
                  <summary className="cursor-pointer text-xs font-medium text-sky-700">
                    Capabilities: {runner.readyCapabilityCount} allowed / {runner.capabilityCount} reported
                  </summary>
                  {(runner.capabilityInventory ?? []).length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">No capability snapshot entries were published.</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {runner.capabilityInventory.map(capability => (
                        <li key={capability.capabilityId} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 text-xs">
                          <span className="min-w-0 break-words text-slate-700">
                            <span className="block">{capability.capabilityId} · {capability.implementationId}</span>
                            {capability.reasonCodes.length > 0 && <span className="mt-0.5 block text-[11px] text-slate-500">{capability.reasonCodes.join(", ")}</span>}
                          </span>
                          <span className={capability.policyDecision === "allowed" && capability.availabilityState === "available" ? "shrink-0 text-right text-emerald-700" : "shrink-0 text-right text-amber-700"}>
                            {capability.policyDecision} · {capability.availabilityState}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </article>
            ))}
          </div>
        )}
      </div>
      <p className="mt-4 flex items-center gap-2 text-xs text-slate-500"><ShieldCheck className="h-3.5 w-3.5" /> {t("dashboard:runnerReleases.verificationNote")}</p>
    </section>
  );
}
