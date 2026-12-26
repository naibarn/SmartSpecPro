import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  MonitorPlay,
  RefreshCw,
  Scissors,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { inferRouterInputs } from "@trpc/server";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Banner } from "@astryxdesign/core/Banner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { trpc } from "@/lib/trpc";
import type { AppRouter } from "@server/routers";
import { cn } from "@/lib/utils";
import { mapEditorError } from "@/components/videoeditor/ui/editorUiState";
import { projectExecutionStatus, type ExecutionJobLike } from "@/components/videoeditor/ui/executionStatusUi";

type WorkerJobListInput = Extract<
  inferRouterInputs<AppRouter>["workerJobs"]["list"],
  { status?: unknown }
>;
type WorkerJobStatus = NonNullable<WorkerJobListInput["status"]>;

const STATUS_OPTIONS = [
  "all",
  "pending",
  "queued",
  "claimed",
  "leased",
  "preparing",
  "waiting_external",
  "running",
  "uploading",
  "publishing",
  "indexing",
  "retry_scheduled",
  "completed",
  "succeeded",
  "failed",
  "expired",
  "cancelled",
  "canceled",
] as const satisfies readonly ("all" | WorkerJobStatus)[];

/**
 * Feature 133 (Video Intelligence Platform) additive Thai label for the
 * `remotion_render_video` `worker_jobs.jobType` — its `sceneIndex`/
 * `sceneTotal` <-> `shotIndex`/`shotTotal` progress-event mapping needs no
 * structural change (section-04/07 already emit the same shot-shaped event
 * fields for this job type). Falls back to the raw `jobType` string for
 * every other/unrecognized job type, unchanged from prior behavior.
 */
const JOB_TYPE_LABELS: Record<string, string> = {
  editor_video_render: "เรนเดอร์วิดีโอจาก Web Editor",
  editor_media_probe: "ตรวจสื่อจาก Web Editor",
  editor_media_proxy: "สร้าง Proxy จาก Web Editor",
  editor_media_waveform: "สร้าง Waveform จาก Web Editor",
  editor_media_thumbnail: "สร้าง Thumbnail จาก Web Editor",
  editor_media_analysis: "วิเคราะห์สื่อจาก Web Editor",
  editor_media_audio_extract: "แยกเสียงจาก Web Editor",
  editor_media_audio_export: "ส่งออกเสียง MP3 จาก Web Editor",
  editor_media_ai_music: "สร้างดนตรี AI จาก Web Editor",
  editor_media_ai_media_studio: "สร้างสื่อ AI จาก Web Editor",
  editor_media_privacy_track: "ติดตามวัตถุสำหรับเบลอ",
  editor_media_recording_normalize: "ปรับเสียงอัดให้มาตรฐาน",
  editor_video_render_still: "บันทึกเฟรมภาพจาก Web Editor",
  remotion_render_video: "เรนเดอร์วิดีโอ Remotion",
  // Feature 135 (Hermes Grok media worker) section 12 — Thai labels for the
  // hermes job types; `workerJobs` router already lists these jobs, no
  // other change needed here.
  hermes_media_image_generate: "สร้างภาพ (Grok ผ่าน Hermes)",
  hermes_media_video_generate: "สร้างวิดีโอ (Grok ผ่าน Hermes)",
  hermes_connection_authorize: "เชื่อมต่อบัญชี Grok (Hermes)",
  hermes_connection_probe: "ตรวจสอบการเชื่อมต่อ Grok (Hermes)",
  hermes_connection_disconnect: "ยกเลิกการเชื่อมต่อ Grok (Hermes)",
  // Feature 175 (Vertical Drama Native Cinematic Audio) worker job types
  vertical_drama_ffmpeg_assembly: "รวมวิดีโอตอนย่อยซีรีส์แนวตั้ง (FFmpeg)",
  vd_audio_demucs_separation: "แยกสเต็มเสียง Demucs v4 (GPU)",
  vd_audio_surgical_repair: "ซ่อมเสียงเฉพาะจุด Stage 4b (TTS + IR)",
  vd_audio_qc_inspection: "ตรวจคุณภาพเสียงและซิงก์ปาก (QC)",
  vd_audio_mastering: "มาสเตอร์เสียงมาตรฐาน EBU R128",
};

function formatJobType(jobType: string): string {
  return JOB_TYPE_LABELS[jobType] ?? jobType;
}

function formatWorkerJobTitle(job: {
  jobType: string;
  purposeLabel?: string | null;
}): string {
  return job.purposeLabel || formatJobType(job.jobType);
}

function formatSpecId(specId: string): string {
  const number = /^(?:SPEC-)?(\d+)(?:-|$)/i.exec(specId)?.[1];
  return number ? `SPEC-${number}` : specId;
}

function formatRequestedSpec(
  spec: { specId: string; title: string } | null | undefined,
  hasWorkPackageContext = false,
): string | null {
  if (spec) return `คำสั่งจาก ${formatSpecId(spec.specId)} · ${spec.title}`;
  return hasWorkPackageContext ? "ไม่พบ SPEC ของคำสั่งในประวัติเดิม" : null;
}

function formatWorkPackageSources(job: {
  specSources?: Array<{ specId: string; fileName?: string }> | null;
  workPackageExternalId?: string | null;
}): string | null {
  const sources = job.specSources?.map(source =>
    `${formatSpecId(source.specId)}${source.fileName ? ` · ${source.fileName}` : ""}`
  ) ?? [];
  if (sources.length) return `แหล่ง Requirement ของ WorkPackage: ${sources.join(", ")}`;
  return job.workPackageExternalId ? `WorkPackage ${job.workPackageExternalId}` : null;
}

function formatGoalRunReference(job: { goalId?: string | null; runId?: string | null }, full = false): string | null {
  const goal = job.goalId ? `Goal ID ${job.goalId.slice(0, 8)}` : null;
  const run = job.runId ? `Run ID ${full ? job.runId : job.runId.slice(0, 16)}` : null;
  const reference = [goal, run].filter(Boolean).join(" · ");
  return reference || null;
}

function runnerStatusLabel(job: { jobType?: string | null; runnerBound?: boolean; status?: string | null }): string | null {
  if (!job.runnerBound) return null;
  if (job.jobType === "external_agent_task" && job.status === "waiting_external") return "Runner ส่งงานแล้ว · รอผลจากบริการภายนอก";
  if (["pending", "queued", "leased", "retry_scheduled"].includes(job.status ?? "")) return "กำหนด Runner แล้ว · รอยืนยันรับงาน";
  return "กำหนด Runner แล้ว";
}

// Spec 143 §5 R1: job-type filter options, sourced from the same Thai label
// map used to render job type text elsewhere on this page, so the filter
// dropdown always matches what the user sees in the table/detail panel.
// "all" is the default and maps to no jobType filter being sent to the API.
const JOB_TYPE_FILTER_OPTIONS = ["all", ...Object.keys(JOB_TYPE_LABELS)] as const;

function formatJobTypeFilterLabel(jobType: (typeof JOB_TYPE_FILTER_OPTIONS)[number]): string {
  if (jobType === "all") return "ทั้งหมด";
  return formatJobType(jobType);
}

const STATUS_LABELS: Record<string, string> = {
  all: "ทั้งหมด",
  pending: "กำลังเตรียมรับงาน",
  queued: "รอ worker",
  leased: "กำลังจัดคิวให้ worker",
  claimed: "มี worker รับงานแล้ว",
  preparing: "กำลังเตรียมงาน",
  running: "กำลังเรนเดอร์",
  uploading: "กำลังอัปโหลด",
  publishing: "กำลังเผยแพร่",
  indexing: "กำลังจัดทำดัชนี",
  waiting_external: "รอระบบภายนอก",
  retry_scheduled: "รอลองใหม่",
  completed: "สำเร็จ",
  succeeded: "สำเร็จ",
  failed: "ล้มเหลว",
  canceled: "ยกเลิกแล้ว",
  expired: "หมดเวลา",
  cancelled: "ยกเลิกแล้ว",
};

const STATUS_BADGE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  completed: "default",
  failed: "destructive",
  canceled: "destructive",
  expired: "destructive",
  running: "secondary",
  uploading: "secondary",
  publishing: "secondary",
  claimed: "outline",
  queued: "outline",
  pending: "outline",
  leased: "outline",
  preparing: "secondary",
  waiting_external: "outline",
  retry_scheduled: "outline",
  succeeded: "default",
  cancelled: "destructive",
};

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function statusIcon(status: string) {
  if (status === "completed") return <CheckCircle2 className="h-4 w-4" />;
  if (status === "failed" || status === "canceled" || status === "expired") {
    return <XCircle className="h-4 w-4" />;
  }
  if (["running", "uploading", "publishing", "preparing", "retrying", "claimed"].includes(status)) {
    return <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />;
  }
  return <Clock className="h-4 w-4" />;
}

function JobStatusBadge({ status, job }: { status: string; job?: ExecutionJobLike }) {
  const projection = job ? projectExecutionStatus(job) : null;
  const displayStatus = projection?.state ?? status;
  return (
    <Badge variant={STATUS_BADGE[displayStatus] ?? "outline"} className="gap-1" data-status={displayStatus}>
      {statusIcon(displayStatus)}
      {projection?.label ?? STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

type RenderJobOutputRef = {
  artifactId?: string | null;
  artifactType?: string | null;
  storageRef?: string | null;
  publishedItemId?: number | null;
  sourceUrl?: string | null;
  downloadUrl?: string | null;
  contentHash?: string | null;
};

type RenderJobEvent = {
  id: string;
  eventType: string;
  sidecarEventType?: string | null;
  message?: string | null;
  progressPercent?: number | null;
  phase?: string | null;
  shotId?: string | null;
  shotIndex?: number | null;
  shotTotal?: number | null;
  cacheHit?: boolean | null;
  errorCode?: string | null;
  rootCause?: string | null;
  concatMode?: string | null;
  createdAt: Date | string;
};

function getOutputDownloadUrl(ref: RenderJobOutputRef): string {
  return (
    ref.downloadUrl?.trim() ||
    ref.sourceUrl?.trim() ||
    ""
  );
}

function formatShotLabel(event: RenderJobEvent | null | undefined): string | null {
  if (!event || typeof event.shotIndex !== "number" || typeof event.shotTotal !== "number") {
    return null;
  }
  return `Shot ${event.shotIndex + 1}/${event.shotTotal}`;
}

function formatEventMessage(event: RenderJobEvent | null | undefined): string {
  if (!event) return "-";
  const shotLabel = formatShotLabel(event);
  const message = event.message ?? event.phase ?? event.sidecarEventType ?? event.eventType;
  return shotLabel ? `${shotLabel}: ${message}` : message;
}

function isShotEvent(event: RenderJobEvent): boolean {
  return typeof event.shotIndex === "number" && typeof event.shotTotal === "number";
}

function getCurrentShotEvent(events: RenderJobEvent[]): RenderJobEvent | null {
  return [...events]
    .reverse()
    .find((event) =>
      isShotEvent(event)
      && !String(event.sidecarEventType ?? "").endsWith(".succeeded")
      && !String(event.sidecarEventType ?? "").endsWith(".cache_hit")
    ) ?? null;
}

function getShotRows(events: RenderJobEvent[]) {
  const rows = new Map<number, {
    shotIndex: number;
    shotTotal: number;
    shotId: string | null;
    status: "queued" | "cached" | "rendering" | "completed" | "failed";
    message: string;
    rootCause: string | null;
  }>();
  for (const event of events) {
    if (!isShotEvent(event)) continue;
    const type = String(event.sidecarEventType ?? "");
    let status: "queued" | "cached" | "rendering" | "completed" | "failed" = "rendering";
    if (type.endsWith(".cache_hit")) status = "cached";
    if (type.endsWith(".succeeded")) status = "completed";
    if (type.endsWith(".failed")) status = "failed";
    rows.set(event.shotIndex!, {
      shotIndex: event.shotIndex!,
      shotTotal: event.shotTotal!,
      shotId: event.shotId ?? null,
      status,
      message: event.message ?? type,
      rootCause: event.rootCause ?? null,
    });
  }
  return [...rows.values()].sort((a, b) => a.shotIndex - b.shotIndex);
}

function getOutputLibraryRoute(ref: RenderJobOutputRef): string {
  return ref.publishedItemId
    ? `/media-history?type=video&source=marketplace_auto_review_hyperframes_render`
    : "/media-history";
}

function getOutputVideoEditorRoute(ref: RenderJobOutputRef): string | null {
  return ref.publishedItemId
    ? `/video-editor?libraryItemId=${encodeURIComponent(String(ref.publishedItemId))}`
    : null;
}

function createWorkerRetryActionId(): string | null {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : null;
}

export default function RenderJobsPage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Worker Jobs | SmartAIHub";
    return () => {
      document.title = previousTitle;
    };
  }, []);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_OPTIONS)[number]>("all");
  const [jobTypeFilter, setJobTypeFilter] = useState<(typeof JOB_TYPE_FILTER_OPTIONS)[number]>("all");
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const utils = trpc.useUtils();

  const listQuery = trpc.workerJobs.list.useQuery(
    {
      status: statusFilter === "all" ? undefined : statusFilter,
      jobType: jobTypeFilter === "all" ? undefined : jobTypeFilter,
      limit: 50,
      // Offset is always 0 here (this page has no pager yet), so changing
      // either filter already "resets" paging for free — no extra offset
      // state to reset.
      offset: 0,
    },
    { refetchInterval: 10_000 },
  );
  const recentFailuresQuery = trpc.workerJobs.list.useQuery(
    { status: "failed", limit: 100, offset: 0 },
    { refetchInterval: 10_000 },
  );

  const jobs = useMemo(() => [...(listQuery.data?.items ?? [])].sort((left, right) => {
    const leftCreatedAt = new Date(left.createdAt).getTime();
    const rightCreatedAt = new Date(right.createdAt).getTime();
    return (Number.isFinite(rightCreatedAt) ? rightCreatedAt : 0) - (Number.isFinite(leftCreatedAt) ? leftCreatedAt : 0);
  }), [listQuery.data?.items]);
  const repeatedFailureAlert = useMemo(() => {
    const recentCutoff = Date.now() - 15 * 60 * 1000;
    const groups = new Map<
      string,
      { jobType: string; reason: string; count: number }
    >();
    for (const job of recentFailuresQuery.data?.items ?? []) {
      if (job.status !== "failed") continue;
      const failedAt = new Date(job.finishedAt ?? job.createdAt).getTime();
      if (!Number.isFinite(failedAt) || failedAt < recentCutoff) continue;
      const isAudioQaFailure = /Render finalization requires audio continuity QA/i.test(
        job.failureReason ?? "",
      );
      const errorCode = job.errorCode?.trim() ?? "";
      const failureSignature = isAudioQaFailure
        ? "audio_continuity_qa_missing"
        : errorCode ||
          (job.failureReason ?? "unknown_failure")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, " ")
            .slice(0, 160);
      const groupKey = `${job.jobType}:${failureSignature}`;
      const group = groups.get(groupKey);
      if (group) {
        group.count += 1;
      } else {
        groups.set(groupKey, {
          jobType: job.jobType,
          reason: isAudioQaFailure
            ? "หลักฐาน Audio QA ไม่ครบ"
            : /^[A-Z][A-Z0-9_]+$/.test(errorCode)
              ? `รหัส ${errorCode}`
              : "รูปแบบข้อผิดพลาดเดิม",
          count: 1,
        });
      }
    }
    return [...groups.values()]
      .filter(group => group.count >= 3)
      .sort((left, right) => right.count - left.count)[0] ?? null;
  }, [recentFailuresQuery.data?.items]);
  const selectedJob = selectedJobId ?? jobs[0]?.id ?? null;

  const detailQuery = trpc.workerJobs.detail.useQuery(
    { jobId: selectedJob ?? "" },
    { enabled: Boolean(selectedJob) },
  );

  const cancelMutation = trpc.workerJobs.cancelQueued.useMutation({
    onSuccess: async () => {
      toast.success("ยกเลิกงานแล้ว");
      await Promise.all([
        utils.workerJobs.list.invalidate(),
        utils.workerJobs.detail.invalidate(),
      ]);
    },
    onError: (error) => {
      const projection = mapEditorError(error, "th");
      toast.error(projection.kind === "unknown" ? "ยกเลิกงานไม่สำเร็จ" : projection.message);
    },
  });

  const retryMutation = trpc.workerJobs.retry.useMutation({
    onSuccess: async result => {
      if (result.mode === "prompt_replacement") {
        setSelectedJobId(result.jobId);
        toast.success("ส่งงานสร้าง Prompt จากข้อมูลล่าสุดเข้าคิวแล้ว");
      } else {
        toast.success("สั่ง retry งานเดิมแล้ว");
      }
      await Promise.all([
        utils.workerJobs.list.invalidate(),
        utils.workerJobs.detail.invalidate(),
      ]);
    },
    onError: (error, variables) => {
      if (error.message === "PROMPT_RETRY_REFRESH_REQUIRED") {
        setSelectedJobId(variables.jobId);
        void utils.workerJobs.list.invalidate();
        void utils.workerJobs.detail.invalidate();
        toast.error("ข้อมูลเปลี่ยนแล้ว กรุณาตรวจรายละเอียดงานล่าสุดก่อนลองใหม่");
        return;
      }
      const projection = mapEditorError(error, "th");
      toast.error(projection.kind === "unknown" ? "สั่ง retry งานไม่สำเร็จ" : projection.message);
    },
  });

  const requestRetry = (jobId: string, reason?: string | null) => {
    const confirmation = reason === "prompt_recovery"
      ? "ลองสร้าง Prompt ของช็อตนี้จากข้อมูลล่าสุดอีกครั้งไหม? อาจใช้เครดิตสำหรับสร้าง Prompt โดยจะไม่สั่งสร้างภาพหรือวิดีโอ"
      : "ยืนยัน retry งานเดิม? ระบบจะไม่สร้าง workflow ใหม่และจะไม่ทำขั้นตอนที่สำเร็จแล้วซ้ำ";
    if (!window.confirm(confirmation)) return;
    const actionId = createWorkerRetryActionId();
    if (!actionId) {
      toast.error("เบราว์เซอร์นี้ไม่รองรับการสร้างรหัส retry");
      return;
    }
    retryMutation.mutate({ jobId, actionId });
  };

  const activeCount = useMemo(
    () => jobs.filter((job) => ["claimed", "preparing", "running", "uploading", "publishing", "indexing"].includes(job.status)).length,
    [jobs],
  );
  const detailEvents = (detailQuery.data?.events ?? []) as RenderJobEvent[];
  const detailProjection = detailQuery.data ? projectExecutionStatus(detailQuery.data) : null;
  const currentShotEvent = getCurrentShotEvent(detailEvents);
  const shotRows = getShotRows(detailEvents);
  const failedShotRows = shotRows.filter((row) => row.status === "failed");

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_top_left,rgba(14,165,233,0.22),transparent_30%),radial-gradient(circle_at_85%_10%,rgba(99,102,241,0.20),transparent_26%),linear-gradient(180deg,rgba(15,23,42,0.92),rgba(2,6,23,1))]" />
      <div className="relative flex min-h-screen flex-col">
        <header className="border-b border-white/10 bg-slate-950/80 px-4 py-4 backdrop-blur-xl sm:px-6">
          <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <Button asChild variant="ghost" size="icon" className="shrink-0 text-slate-300 hover:bg-white/10 hover:text-white">
                <Link href="/dashboard" aria-label="กลับไป Dashboard">
                  <ArrowLeft className="h-5 w-5" />
                </Link>
              </Button>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-cyan-300/20 bg-cyan-400/10 text-cyan-200">
                <MonitorPlay className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-semibold tracking-normal text-white sm:text-2xl">
                    คิวงานประมวลผลของฉัน
                  </h1>
                  <Badge variant="outline" className="border-cyan-300/30 bg-cyan-400/10 text-cyan-100">
                    Worker queue
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-slate-300">
                  ติดตามงาน worker ที่คุณส่งไว้ ดูคิว คนรับงาน ความคืบหน้า และลิงก์ผลลัพธ์จากหน้าเดียว
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" className="border-white/15 bg-white/5 text-slate-100 hover:bg-white/10">
                <Link href="/media-history">Media History</Link>
              </Button>
              <Button asChild variant="outline" className="border-white/15 bg-white/5 text-slate-100 hover:bg-white/10">
                <Link href="/media-studio">Media Studio</Link>
              </Button>
              <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as typeof statusFilter)}>
                <SelectTrigger className="w-44 border-white/15 bg-white/10 text-slate-100">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((status) => (
                    <SelectItem key={status} value={status}>
                      {STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={jobTypeFilter}
                onValueChange={(value) => setJobTypeFilter(value as typeof jobTypeFilter)}
              >
                <SelectTrigger
                  data-testid="render-jobs-type-filter"
                  className="w-52 border-white/15 bg-white/10 text-slate-100"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {JOB_TYPE_FILTER_OPTIONS.map((jobType) => (
                    <SelectItem key={jobType} value={jobType}>
                      {formatJobTypeFilterLabel(jobType)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                size="icon"
                aria-label="รีเฟรชรายการงาน"
                onClick={() => listQuery.refetch()}
                disabled={listQuery.isFetching}
                className="border-white/15 bg-white/5 text-slate-100 hover:bg-white/10"
              >
                <RefreshCw className={cn("h-4 w-4", listQuery.isFetching && "animate-spin")} />
              </Button>
            </div>
          </div>
        </header>

        <div className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col gap-5 px-4 py-5 sm:px-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-white/10 p-4 shadow-2xl shadow-black/10 backdrop-blur-xl">
              <div className="text-xs text-slate-300">ทั้งหมดในหน้านี้</div>
              <div className="mt-1 text-3xl font-semibold text-white">{jobs.length}</div>
            </div>
            <div className="rounded-2xl border border-cyan-300/20 bg-cyan-400/10 p-4 shadow-2xl shadow-black/10 backdrop-blur-xl">
              <div className="text-xs text-cyan-100/80">กำลังทำงาน</div>
              <div className="mt-1 text-3xl font-semibold text-cyan-50">{activeCount}</div>
            </div>
            <div className="rounded-2xl border border-amber-300/20 bg-amber-400/10 p-4 shadow-2xl shadow-black/10 backdrop-blur-xl">
              <div className="text-xs text-amber-100/80">รอ worker</div>
              <div className="mt-1 text-3xl font-semibold text-amber-50">{jobs.filter((job) => job.status === "queued").length}</div>
            </div>
            <div className="rounded-2xl border border-emerald-300/20 bg-emerald-400/10 p-4 shadow-2xl shadow-black/10 backdrop-blur-xl">
              <div className="text-xs text-emerald-100/80">สำเร็จ</div>
              <div className="mt-1 text-3xl font-semibold text-emerald-50">{jobs.filter((job) => job.status === "completed").length}</div>
            </div>
          </div>

          {listQuery.isError ? (
            <div className="flex items-center gap-2 rounded-2xl border border-rose-300/30 bg-rose-500/10 p-4 text-sm text-rose-100">
              <AlertCircle className="h-4 w-4" />
              โหลดรายการงานไม่สำเร็จ กรุณาลองใหม่อีกครั้ง
            </div>
          ) : null}

          {repeatedFailureAlert ? (
            <Banner
              status="warning"
              title="ตรวจพบงานล้มซ้ำในช่วง 15 นาที"
              description={`พบ ${repeatedFailureAlert.count} งานประเภท ${formatJobType(repeatedFailureAlert.jobType)} ที่มี${repeatedFailureAlert.reason} — ตรวจรายละเอียดงานล่าสุดก่อน Retry เพื่อป้องกันการส่งซ้ำโดยไม่แก้สาเหตุ`}
            />
          ) : null}

          <div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(380px,0.75fr)]">
            <section className="overflow-hidden rounded-3xl border border-white/10 bg-white/95 text-slate-900 shadow-2xl shadow-black/20">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4">
                <div>
                  <h2 className="text-base font-semibold">รายการงาน</h2>
                  <p className="text-xs text-slate-500">คลิกงานเพื่อดูรายละเอียดและ output ที่ตรวจสอบแล้ว</p>
                </div>
                {listQuery.isFetching ? (
                  <Badge variant="outline" className="border-cyan-200 bg-cyan-50 text-cyan-700">
                    <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                    กำลังอัปเดต
                  </Badge>
                ) : null}
              </div>

              {listQuery.isLoading ? (
                <div className="flex min-h-80 items-center justify-center text-slate-500">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  กำลังโหลดงาน
                </div>
              ) : jobs.length === 0 ? (
                <div className="flex min-h-80 items-center justify-center px-4 text-center text-sm text-slate-500">
                  ยังไม่มีงานในสถานะนี้
                </div>
              ) : (
                <>
                  <div className="hidden overflow-x-auto md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>งาน</TableHead>
                          <TableHead>สถานะ</TableHead>
                          <TableHead>Worker</TableHead>
                          <TableHead>ความคืบหน้า</TableHead>
                          <TableHead className="text-right">สร้างเมื่อ</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {jobs.map((job) => (
                          <TableRow
                            key={job.id}
                            className={cn("cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500", selectedJob === job.id && "bg-cyan-50")}
                            tabIndex={0}
                            aria-selected={selectedJob === job.id}
                            onClick={() => setSelectedJobId(job.id)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                setSelectedJobId(job.id);
                              }
                            }}
                          >
                            <TableCell>
                              <div className="font-medium" title={job.purposeLabel ?? undefined}>{formatWorkerJobTitle(job)}</div>
                              {job.contextLabel ? (
                                <div className="max-w-72 truncate text-xs text-slate-600" title={job.contextLabel}>
                                  {job.contextLabel}
                                </div>
                              ) : null}
                              {formatRequestedSpec(job.requestedSpec, Boolean(job.workPackageExternalId || job.specSources?.length)) ? <p className="max-w-72 truncate text-xs text-sky-700">{formatRequestedSpec(job.requestedSpec, Boolean(job.workPackageExternalId || job.specSources?.length))}</p> : null}
                              {formatWorkPackageSources(job) ? <p className="max-w-72 truncate text-xs text-slate-500">{formatWorkPackageSources(job)}</p> : null}
                              {formatGoalRunReference(job) ? <p className="max-w-72 truncate text-xs text-slate-500">{formatGoalRunReference(job)}</p> : null}
                              <div className="max-w-52 truncate text-xs text-slate-500">{job.id}</div>
                              {job.canRetry ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="mt-2 h-7 gap-1 border-cyan-300/30 px-2 text-[11px] text-cyan-700 hover:bg-cyan-50"
                                  data-testid={`worker-job-retry-${job.id}`}
                                  disabled={retryMutation.isPending}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    requestRetry(job.id, job.retryReason);
                                  }}
                                >
                                  {retryMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                                  {job.retryReason === "prompt_recovery" ? "ลองสร้าง Prompt อีกครั้ง" : "Retry งานเดิม"}
                                </Button>
                              ) : null}
                            </TableCell>
                            <TableCell><JobStatusBadge status={job.status} job={job} /></TableCell>
                            <TableCell>
                              <p>{job.worker?.displayName ?? (job.runnerBound ? "SmartAIHub Runner" : "ยังไม่ assign")}</p>
                              {!job.worker ? <p className="text-xs text-slate-500">{runnerStatusLabel(job) ?? ""}</p> : null}
                              {job.worker?.machineName ? (
                                <div className="text-xs text-slate-500">{job.worker.machineName}</div>
                              ) : null}
                            </TableCell>
                            <TableCell>
                              <div className="max-w-72 truncate text-sm">
                                {formatEventMessage(job.latestEvent as RenderJobEvent | null | undefined)}
                              </div>
                              <div className={cn("max-w-72 text-xs text-slate-500", job.status !== "failed" && "truncate")}>
                                {projectExecutionStatus(job).reason}
                              </div>
                              {job.errorCode ? <p className="max-w-72 truncate font-mono text-[11px] text-rose-700">{job.errorCode}</p> : null}
                              {job.latestEvent?.cacheHit ? (
                                <div className="text-xs text-emerald-600">ใช้ cache แล้ว</div>
                              ) : null}
                              {typeof job.latestEvent?.progressPercent === "number" ? (
                                <div className="text-xs text-slate-500">{job.latestEvent.progressPercent}%</div>
                              ) : null}
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-500">
                              {formatDate(job.createdAt)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  <div className="grid gap-2 p-3 md:hidden">
                    {jobs.map((job) => (
                      <button
                        key={job.id}
                        type="button"
                        onClick={() => setSelectedJobId(job.id)}
                        className={cn(
                          "rounded-2xl border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500",
                          selectedJob === job.id && "border-cyan-300 bg-cyan-50",
                        )}
                        aria-pressed={selectedJob === job.id}
                      >
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <span className="truncate font-medium" title={job.purposeLabel ?? undefined}>{formatWorkerJobTitle(job)}</span>
                          <JobStatusBadge status={job.status} job={job} />
                        </div>
                        {job.contextLabel ? <div className="mb-1 line-clamp-2 text-xs text-slate-600">{job.contextLabel}</div> : null}
                        {formatRequestedSpec(job.requestedSpec, Boolean(job.workPackageExternalId || job.specSources?.length)) ? <p className="text-xs text-sky-700">{formatRequestedSpec(job.requestedSpec, Boolean(job.workPackageExternalId || job.specSources?.length))}</p> : null}
                        {formatWorkPackageSources(job) ? <p className="text-xs text-slate-500">{formatWorkPackageSources(job)}</p> : null}
                        {formatGoalRunReference(job) ? <p className="text-xs text-slate-500">{formatGoalRunReference(job)}</p> : null}
                        <div className="text-xs text-slate-500">{formatDate(job.createdAt)}</div>
                        <div className="mt-2 truncate text-sm">
                          {formatEventMessage(job.latestEvent as RenderJobEvent | null | undefined) || "ยังไม่มี progress event"}
                        </div>
                        <div className={cn("mt-1 text-xs text-slate-500", job.status !== "failed" && "line-clamp-2")}>{projectExecutionStatus(job).reason}</div>
                        {job.errorCode ? <p className="mt-1 font-mono text-[11px] text-rose-700">{job.errorCode}</p> : null}
                        <p className="mt-1 text-xs text-slate-500">{job.worker?.displayName ?? (job.runnerBound ? "SmartAIHub Runner" : "ยังไม่ assign")}{!job.worker && runnerStatusLabel(job) ? ` · ${runnerStatusLabel(job)}` : ""}</p>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </section>

            <aside className="overflow-hidden rounded-3xl border border-cyan-300/15 bg-slate-900/85 shadow-2xl shadow-black/20 backdrop-blur-xl">
              <div className="border-b border-white/10 px-5 py-4">
                <h2 className="text-base font-semibold text-white">รายละเอียดงาน</h2>
                <p className="text-xs text-slate-400">สถานะ worker, เวลา, output และ progress events</p>
              </div>

              {!selectedJob ? (
                <div className="p-5 text-sm text-slate-400">เลือกงานเพื่อดูรายละเอียด</div>
              ) : detailQuery.isLoading ? (
                <div className="flex min-h-56 items-center justify-center text-slate-400">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  กำลังโหลดรายละเอียด
                </div>
              ) : detailQuery.isError ? (
                <div className="p-5 text-sm text-rose-200">โหลดรายละเอียดงานไม่สำเร็จ กรุณาลองใหม่อีกครั้ง</div>
              ) : detailQuery.data ? (
                <div className="max-h-[calc(100vh-260px)] space-y-5 overflow-y-auto p-5">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-white" title={detailQuery.data.purposeLabel ?? undefined}>{formatWorkerJobTitle(detailQuery.data)}</div>
                        {detailQuery.data.contextLabel ? <div className="line-clamp-3 text-xs text-slate-300">{detailQuery.data.contextLabel}</div> : null}
                        {formatRequestedSpec(detailQuery.data.requestedSpec, Boolean(detailQuery.data.workPackageExternalId || detailQuery.data.specSources?.length)) ? <p className="text-xs text-cyan-200">{formatRequestedSpec(detailQuery.data.requestedSpec, Boolean(detailQuery.data.workPackageExternalId || detailQuery.data.specSources?.length))}</p> : null}
                        {formatWorkPackageSources(detailQuery.data) ? <p className="text-xs text-slate-300">{formatWorkPackageSources(detailQuery.data)}</p> : null}
                        {formatGoalRunReference(detailQuery.data, true) ? <p className="break-all font-mono text-xs text-slate-400">{formatGoalRunReference(detailQuery.data, true)}</p> : null}
                        <div className="truncate text-xs text-slate-400">{detailQuery.data.id}</div>
                      </div>
                      <JobStatusBadge status={detailQuery.data.status} job={detailQuery.data} />
                    </div>
                    {detailQuery.data.executionSession ? (
                      <Banner
                        status="info"
                        title="สถานะ session ยังยืนยันไม่ได้ / Session status unverified"
                        description={`มีบันทึก session รุ่น ${detailQuery.data.executionSession.generation} แต่ยังยืนยัน liveness และสิทธิ์ปัจจุบันไม่ได้ / A session record exists, but current liveness and authority are not verified.`}
                      />
                    ) : null}
                    <div className="grid grid-cols-2 gap-2 text-sm text-slate-200">
                      <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                        <div className="text-xs text-slate-400">เริ่ม</div>
                        {formatDate(detailQuery.data.startedAt)}
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                        <div className="text-xs text-slate-400">จบ</div>
                        {formatDate(detailQuery.data.finishedAt)}
                      </div>
                    </div>
                    {detailProjection ? (
                      <div className="rounded-2xl border border-cyan-300/20 bg-cyan-400/5 p-3 text-sm text-slate-200" role="status">
                        <div className="text-xs text-slate-400">เหตุผลสถานะ</div>
                        <div className="mt-1">{detailProjection.reason}</div>
                        {detailProjection.context ? <div className="mt-1 break-words text-xs text-slate-400">{detailProjection.context}</div> : null}
                      </div>
                    ) : null}
                    <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-slate-200">
                      <div className="text-xs text-slate-400">Worker</div>
                      {detailQuery.data.worker?.displayName ?? (detailQuery.data.runnerBound ? "SmartAIHub Runner" : "ยังไม่มี worker รับงาน")}
                      {!detailQuery.data.worker && runnerStatusLabel(detailQuery.data) ? <p className="text-xs text-slate-400">{runnerStatusLabel(detailQuery.data)}</p> : null}
                      {detailQuery.data.worker?.status ? (
                        <span className="ml-2 text-xs text-slate-400">({detailQuery.data.worker.status})</span>
                      ) : null}
                    </div>
                    {currentShotEvent ? (
                      <div className="rounded-2xl border border-cyan-300/25 bg-cyan-400/10 p-3 text-sm text-cyan-50">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="text-xs text-cyan-100/70">กำลังทำงานที่</div>
                            <div className="font-medium">{formatShotLabel(currentShotEvent)}</div>
                          </div>
                          {typeof currentShotEvent.progressPercent === "number" ? (
                            <div className="text-lg font-semibold">{currentShotEvent.progressPercent}%</div>
                          ) : null}
                        </div>
                        <div className="mt-2 text-xs text-cyan-100/80">{currentShotEvent.message}</div>
                      </div>
                    ) : null}
                  </div>

                  {detailQuery.data.failureReason || detailQuery.data.errorCode ? (
                    <div className="rounded-2xl border border-rose-300/30 bg-rose-500/10 p-3 text-sm text-rose-100">
                      {detailQuery.data.errorCode ? <p className="mb-1 font-mono text-xs">{detailQuery.data.errorCode}</p> : null}
                      {detailQuery.data.failureReason ?? "ยังไม่มีรายละเอียดความล้มเหลว"}
                    </div>
                  ) : null}

                  {failedShotRows.length > 0 ? (
                    <div className="rounded-2xl border border-rose-300/30 bg-rose-500/10 p-3 text-sm text-rose-100">
                      <div className="mb-2 flex items-center gap-2 font-medium">
                        <AlertCircle className="h-4 w-4" />
                        Shot ที่ render มีปัญหา
                      </div>
                      <div className="space-y-2">
                        {failedShotRows.map((row) => (
                          <div key={row.shotIndex} className="rounded-xl bg-rose-950/40 p-2">
                            <div className="font-medium">Shot {row.shotIndex + 1}/{row.shotTotal}: {row.shotId ?? "-"}</div>
                            <div className="text-xs text-rose-100/80">{row.rootCause ?? row.message}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    {detailQuery.data.canRetry ? (
                      <Button
                        variant="default"
                        size="sm"
                        data-testid="worker-job-retry"
                        disabled={retryMutation.isPending}
                        onClick={() => requestRetry(detailQuery.data!.id, detailQuery.data!.retryReason)}
                      >
                        {retryMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                        {detailQuery.data.retryReason === "prompt_recovery" ? "ลองสร้าง Prompt อีกครั้ง" : "Retry งานเดิม"}
                      </Button>
                    ) : null}
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={!detailQuery.data.canCancel || cancelMutation.isPending}
                      onClick={() => cancelMutation.mutate({ jobId: detailQuery.data.id })}
                    >
                      {cancelMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                      ยกเลิกงาน
                    </Button>
                    {detailQuery.data.workflowRunId ? (
                      <span className="inline-flex min-h-9 items-center rounded-md border border-white/10 px-3 py-2 text-xs text-slate-400">
                        Source workflow: {detailQuery.data.workflowRunId}
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-white">Shot progress</h3>
                    {shotRows.length === 0 ? (
                      <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-slate-400">
                        ยังไม่มีข้อมูลราย shot
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {shotRows.map((row) => (
                          <div key={row.shotIndex} className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-slate-200">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="font-medium text-white">Shot {row.shotIndex + 1}/{row.shotTotal}</div>
                                <div className="truncate text-xs text-slate-400">{row.shotId ?? row.message}</div>
                              </div>
                              <Badge
                                variant={row.status === "failed" ? "destructive" : row.status === "completed" || row.status === "cached" ? "default" : "secondary"}
                              >
                                {row.status === "cached" ? "ใช้ cache" : row.status === "completed" ? "สำเร็จ" : row.status === "failed" ? "ล้มเหลว" : "กำลังเรนเดอร์"}
                              </Badge>
                            </div>
                            {row.rootCause ? (
                              <div className="mt-2 text-xs text-rose-200">{row.rootCause}</div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                        <Download className="h-4 w-4" />
                      {detailProjection?.outputReady ? "ผลลัพธ์ที่ตรวจสอบแล้ว" : "ผลลัพธ์ (ยังไม่เปิดใช้งาน)"}
                    </h3>
                    {detailQuery.data.outputRefs.length === 0 ? (
                      <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-slate-400">
                        ยังไม่มี output ที่ผ่านการตรวจสอบ
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {detailQuery.data.outputRefs.map((ref, index) => {
                          const downloadUrl = getOutputDownloadUrl(ref);
                          const videoEditorRoute = getOutputVideoEditorRoute(ref);
                          const libraryRoute = getOutputLibraryRoute(ref);
                          return (
                            <div key={`${ref.artifactId ?? ref.publishedItemId ?? index}`} className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-slate-200">
                              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                <div className="min-w-0">
                                  <div className="font-medium text-white">{ref.artifactType}</div>
                                  <div className="break-all text-xs text-slate-400">
                                    {ref.publishedItemId ? `Library item #${ref.publishedItemId}` : ref.storageRef ?? ref.contentHash ?? "verified output"}
                                  </div>
                                </div>
                                <div className="flex shrink-0 flex-wrap gap-2">
                                  {downloadUrl && detailProjection?.outputReady ? (
                                    <>
                                      {/\.(wav|flac|mp3|aac|m4a|ogg)$/i.test(downloadUrl) || String(ref.artifactType).toLowerCase().includes("audio") ? (
                                        <audio
                                          controls
                                          src={downloadUrl}
                                          className="h-8 max-w-[200px]"
                                          data-testid="worker-job-audio-preview"
                                        />
                                      ) : null}
                                      <Button asChild variant="outline" size="sm" className="border-white/15 bg-white/5 text-slate-100 hover:bg-white/10">
                                        <a href={downloadUrl} target="_blank" rel="noreferrer" download>
                                          <Download className="mr-2 h-4 w-4" />
                                          ดาวน์โหลด
                                        </a>
                                      </Button>
                                    </>
                                  ) : detailProjection?.outputReady ? null : (
                                    <Badge variant="outline" className="border-amber-300/30 text-amber-200">รอ artifact/QC</Badge>
                                  )}
                                  {videoEditorRoute && detailProjection?.outputReady ? (
                                    <Button asChild variant="outline" size="sm" className="border-white/15 bg-white/5 text-slate-100 hover:bg-white/10">
                                      <Link href={videoEditorRoute}>
                                        <Scissors className="mr-2 h-4 w-4" />
                                        เปิดวิดีโอ
                                      </Link>
                                    </Button>
                                  ) : null}
                                  {ref.publishedItemId && detailProjection?.outputReady ? (
                                    <Button asChild variant="outline" size="sm" className="border-white/15 bg-white/5 text-slate-100 hover:bg-white/10">
                                      <Link href={libraryRoute}>
                                        <ExternalLink className="mr-2 h-4 w-4" />
                                        Media History
                                      </Link>
                                    </Button>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-white">Progress events</h3>
                    {detailQuery.data.events.length === 0 ? (
                      <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-slate-400">
                        ยังไม่มี event
                      </div>
                    ) : (
                      <ol className="space-y-2">
                        {detailQuery.data.events.map((event) => (
                          <li key={event.id} className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-slate-200">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="truncate font-medium text-white">{formatEventMessage(event as RenderJobEvent)}</div>
                                <div className="text-xs text-slate-400">
                                  {(event as RenderJobEvent).sidecarEventType ?? event.eventType}
                                  {(event as RenderJobEvent).cacheHit ? " · cache" : ""}
                                </div>
                                {(event as RenderJobEvent).rootCause ? (
                                  <div className="mt-1 text-xs text-rose-200">{(event as RenderJobEvent).rootCause}</div>
                                ) : null}
                              </div>
                              <div className="shrink-0 text-xs text-slate-400">{formatDate(event.createdAt)}</div>
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </div>
              ) : null}
            </aside>
          </div>
        </div>
      </div>
    </main>
  );
}
