import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Film,
  Loader2,
  Package,
  Square,
  Trash2,
} from "lucide-react";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { useEffect, useState } from "react";
import { useLocation, useRoute } from "wouter";
import { StagedCheckpointReviewSurface } from "@/components/marketplaceCapture/StagedCheckpointReviewSurface";
import { MarketplaceAutoReviewJobNavigator } from "@/components/marketplaceCapture/MarketplaceAutoReviewJobNavigator";
import { MarketplaceAutoReviewLegacyDetails } from "@/components/marketplaceCapture/MarketplaceAutoReviewLegacyDetails";
import { trpc } from "@/lib/trpc";
import { savedMarketplaceAiCategoryLabel } from "@/lib/marketplaceSavedAiCategory";
import { projectSequentialShotCards } from "@/lib/marketplaceSequentialStoryboardUi";
import {
  isMarketplaceAutoReviewRunAwaitingUserInput,
  matchesMarketplaceAutoReviewRunId,
  shouldPollMarketplaceAutoReviewRun,
} from "@/lib/marketplaceAutoReviewRunPolling";
import { isMarketplaceAutoReviewNoProductId } from "@shared/marketplaceAutoReview/productContext";

const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"]);

function statusLabel(status: unknown, isStaged = false) {
  switch (String(status ?? "")) {
    case "completed":
      return "เสร็จสมบูรณ์";
    case "failed":
      return "ต้องตรวจสอบข้อผิดพลาด";
    case "cancelled":
      return "ยกเลิกแล้ว";
    case "waiting_provider":
      return "รอผลจากผู้ให้บริการ";
    case "blocked_needs_user":
      return "รอตรวจข้อมูลก่อนทำต่อ";
    case "queued":
      return "รอเริ่มงาน";
    case "running":
      return isStaged ? "รอ user ตรวจ/ยืนยัน" : "กำลังทำงาน";
    case "stale":
      return "ไม่มีอัปเดตเกิน 2 นาที";
    default:
      return "กำลังโหลดสถานะ";
  }
}

function statusClass(status: unknown, isStaged = false) {
  switch (String(status ?? "")) {
    case "completed":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "failed":
      return "border-red-200 bg-red-50 text-red-800";
    case "cancelled":
      return "border-slate-200 bg-slate-100 text-slate-700";
    case "waiting_provider":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "blocked_needs_user":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "running":
      return isStaged
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-violet-200 bg-violet-50 text-violet-800";
    case "stale":
      return "border-amber-200 bg-amber-50 text-amber-800";
    default:
      return "border-violet-200 bg-violet-50 text-violet-800";
  }
}

function stageLabel(stage: unknown) {
  switch (String(stage ?? "")) {
    case "concept_story":
      return "ตรวจเนื้อเรื่อง";
    case "prompt_plan":
      return "ตรวจ Prompt ภาพ";
    case "storyboard_review":
      return "Storyboard Review / ผลภาพ";
    case "video_generation":
      return "ตรวจ Prompt/ผลวิดีโอ";
    case "audio_generation":
      return "ตรวจแผนเสียง";
    case "render":
      return "ยืนยันการประกอบ";
    default:
      return String(stage || "รอระบบเลือกขั้นตอน");
  }
}

function safeOutputLinks(run: Record<string, any> | undefined) {
  const links = Array.isArray(run?.outputLinks) ? run.outputLinks : [];
  return links.filter(
    (link: any) => typeof link?.url === "string" && link.url.length > 0
  );
}

function numeric(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDateTime(value: unknown) {
  if (
    typeof value !== "string" &&
    typeof value !== "number" &&
    !(value instanceof Date)
  ) {
    return "ยังไม่มีเวลา";
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "ยังไม่มีเวลา";
  return date.toLocaleString("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function hasPendingSequentialImageEdit(runData: unknown): boolean {
  const metadata =
    runData && typeof runData === "object"
      ? (runData as Record<string, any>).metadataJson
      : null;
  const candidates =
    metadata && typeof metadata === "object"
      ? (metadata as Record<string, any>).sequentialImageEditCandidates
      : null;
  return Boolean(
    candidates &&
      typeof candidates === "object" &&
      Object.values(candidates).some(
        candidate =>
          candidate &&
          typeof candidate === "object" &&
          String((candidate as Record<string, any>).status ?? "") === "submitted"
      )
  );
}

export default function MarketplaceAutoReviewWorkflowPage() {
  const [, params] = useRoute("/marketplace/auto-review/:runId");
  const [, setLocation] = useLocation();
  const runId = params?.runId ?? "";
  const runQuery = trpc.marketplaceCapture.getAutoReviewRun.useQuery(
    { runId },
    {
      enabled: Boolean(runId),
      refetchOnWindowFocus: true,
      staleTime: 5_000,
      refetchInterval: query => {
        // A resumed continuation can reopen a failed parent run. Keep polling
        // after a transient read error, and keep polling terminal runs while
        // their linked image tasks are still waiting in Media History.
        return shouldPollMarketplaceAutoReviewRun(
          query.state.data,
          query.state.status,
          hasPendingSequentialImageEdit(query.state.data)
        )
          ? 12_000
          : false;
      },
    }
  );
  const fetchedRun = runQuery.data as Record<string, any> | undefined;
  const run = matchesMarketplaceAutoReviewRunId(runId, fetchedRun)
    ? fetchedRun
    : undefined;
  const metadata =
    run?.metadataJson && typeof run.metadataJson === "object"
      ? (run.metadataJson as Record<string, any>)
      : {};
  const isStaged = metadata.planningArchitecture === "staged_two_skill_v2";
  const creditSummary =
    run?.creditSummary && typeof run.creditSummary === "object"
      ? run.creditSummary
      : metadata.creditSummary && typeof metadata.creditSummary === "object"
        ? metadata.creditSummary
        : {};
  const productId = typeof run?.productId === "string" ? run.productId : "";
  const hasMarketplaceProduct =
    Boolean(productId) && !isMarketplaceAutoReviewNoProductId(productId);
  const isProductlessRun = Boolean(run) && !hasMarketplaceProduct;
  const hasLegacyShots = projectSequentialShotCards(run?.metadataJson).length > 0;
  const [selectedProductFilter, setSelectedProductFilter] =
    useState("__all_products__");
  const productOptionsQuery = trpc.marketplaceCapture.listAutoReviewRunProducts.useQuery(
    undefined,
    { staleTime: 60_000 }
  );
  const jobsQuery = trpc.marketplaceCapture.listAutoReviewRuns.useQuery(
    {
      productId:
        selectedProductFilter === "__all_products__"
          ? undefined
          : selectedProductFilter,
      limit: 50,
      summary: true,
    },
    {
      refetchOnWindowFocus: true,
      staleTime: 15_000,
      refetchInterval: query => {
        const runs = (query.state.data as any[]) ?? [];
        return runs.some(item => !TERMINAL_STATUSES.has(String(item?.status)))
          ? 30_000
          : 60_000;
      },
    }
  );
  /**
   * Delete a job from the navigator.
   *
   * Dependent rows cascade server-side; already-generated media stays in the
   * user's Media library. If the job being deleted is the one currently open,
   * navigate to the newest remaining job (or the product's "new job" screen)
   * rather than leaving the page bound to a run that no longer exists.
   */
  const [deletingRunId, setDeletingRunId] = useState<string | null>(null);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleteRunMutation =
    trpc.marketplaceCapture.deleteAutoReviewRun.useMutation({
      onSuccess: (_result, variables) => {
        setDeleteArmed(false);
        setDeleteError(null);
        const deletedId = variables.runId;
        const remaining = ((jobsQuery.data as any[]) ?? []).filter(
          item => String(item?.id ?? item?.productionRunId) !== deletedId
        );
        void jobsQuery.refetch();
        if (deletedId === runId) {
          const nextId = String(
            remaining[0]?.id ?? remaining[0]?.productionRunId ?? ""
          );
          setLocation(
            nextId
              ? `/marketplace/auto-review/${encodeURIComponent(nextId)}`
              : productId
                ? `/marketplace/auto-review/new/${encodeURIComponent(productId)}`
                : "/marketplace"
          );
        }
      },
      onError: error => setDeleteError(error.message),
      onSettled: () => setDeletingRunId(null),
    });
  const handleDeleteRun = (targetRunId: string) => {
    setDeletingRunId(targetRunId);
    deleteRunMutation.mutate({ runId: targetRunId });
  };

  const productQuery = trpc.marketplaceCapture.getProduct.useQuery(
    { productId },
    { enabled: hasMarketplaceProduct, retry: false, staleTime: 60_000 }
  );
  const productComplianceProfile =
    trpc.marketplaceCapture.getProductComplianceProfile.useQuery(
      { productId },
      { enabled: hasMarketplaceProduct, retry: false, staleTime: 60_000 }
    );
  const product = (productQuery.data as any)?.product ?? productQuery.data;
  const productTitle =
    typeof product?.productName === "string" && product.productName.trim()
      ? product.productName.trim()
      : typeof product?.title === "string" && product.title.trim()
        ? product.title.trim()
        : typeof product?.name === "string" && product.name.trim()
          ? product.name.trim()
          : "";
  const productName = isProductlessRun
    ? "ไม่มีสินค้า (N/A)"
    : productTitle || "Marketplace product";
  const productDetailHref = hasMarketplaceProduct
    ? `/marketplace-capture/products/${encodeURIComponent(productId)}`
    : null;
  const backHref = productDetailHref ?? "/marketplace/auto-review";
  const outputLinks = safeOutputLinks(run);
  const storyboardLink =
    outputLinks.find((link: any) => link.kind === "storyboard_review") ?? null;
  const videoEditorLink =
    outputLinks.find((link: any) => link.kind === "video_editor") ?? null;
  const status = String(run?.status ?? "");
  const awaitingUserInput = Boolean(
    run && isMarketplaceAutoReviewRunAwaitingUserInput(run)
  );
  const statusUpdatedAt = run?.updatedAt ?? run?.createdAt;
  const statusUpdatedAtMs =
    statusUpdatedAt instanceof Date
      ? statusUpdatedAt.getTime()
      : typeof statusUpdatedAt === "number"
        ? statusUpdatedAt
        : Date.parse(String(statusUpdatedAt ?? ""));
  const statusHeartbeatStale =
    status === "running" &&
    !awaitingUserInput &&
    (!isStaged ||
      String(metadata.stagedPipeline?.autoContinuation?.status ?? "") ===
        "running") &&
    Number.isFinite(statusUpdatedAtMs) &&
    Date.now() - statusUpdatedAtMs >= 120_000;
  const displayedStatus = awaitingUserInput
    ? "blocked_needs_user"
    : statusHeartbeatStale
      ? "stale"
      : status;
  const [cancelArmed, setCancelArmed] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancelMutation =
    trpc.marketplaceCapture.cancelAutoReviewRun.useMutation({
      onSuccess: async () => {
        setCancelArmed(false);
        setCancelError(null);
        await runQuery.refetch();
      },
      onError: error => setCancelError(error.message),
    });
  const canCancel = Boolean(
    runId && !TERMINAL_STATUSES.has(status) && !cancelMutation.isPending
  );
  const [legacyRegeneratingShotId, setLegacyRegeneratingShotId] = useState<
    number | null
  >(null);
  const [legacySavingShotId, setLegacySavingShotId] = useState<number | null>(
    null
  );
  const [legacySwappingShotId, setLegacySwappingShotId] = useState<
    number | null
  >(null);
  const [legacyShotError, setLegacyShotError] = useState<{
    shotId: number;
    blockerId: string;
    message: string;
  } | null>(null);
  const [legacyPromptGeneration, setLegacyPromptGeneration] = useState<{
    shotId: number;
    stage: "image" | "video" | "summary" | "dialogue";
  } | null>(null);
  const [legacyImageEditSubmittingShotId, setLegacyImageEditSubmittingShotId] =
    useState<number | null>(null);
  const [legacyImageEditResultByShot, setLegacyImageEditResultByShot] = useState<
    Record<number, { beforeUrl: string; afterUrl: string }>
  >({});
  const persistedLanguagePlan = (() => {
    const sequential =
      metadata.sequentialStoryboard &&
      typeof metadata.sequentialStoryboard === "object"
        ? metadata.sequentialStoryboard
        : {};
    const plan =
      sequential.languagePlan && typeof sequential.languagePlan === "object"
        ? sequential.languagePlan
        : sequential.userInputs?.languagePlan;
    return {
      summaryLanguage: plan?.summaryLanguage === "en" ? "en" : "th",
      dialogueLanguage: plan?.dialogueLanguage === "en" ? "en" : "th",
      promptLanguage: plan?.promptLanguage === "th" ? "th" : "en",
    } as const;
  })();
  useEffect(() => {
    // Job navigation reuses this page instance. Clear card-local mutation
    // indicators so a request from the previously selected job cannot make
    // the same shot number in the newly selected job look busy.
    setLegacyRegeneratingShotId(null);
    setLegacySavingShotId(null);
    setLegacySwappingShotId(null);
    setLegacyPromptGeneration(null);
    setLegacyImageEditSubmittingShotId(null);
    setLegacyImageEditResultByShot({});
    setLegacyShotError(null);
    setDeleteArmed(false);
    setDeleteError(null);
  }, [runId]);
  const regenerateLegacyShotMutation =
    trpc.marketplaceCapture.regenerateAutoReviewSequentialShot.useMutation({
      onSuccess: async () => {
        setLegacyShotError(null);
        await runQuery.refetch();
      },
      onError: (error, variables) => {
        setLegacyShotError({
          shotId: variables.shotId,
          blockerId: "sequential_shot_regeneration_failed",
          message: error.message,
        });
      },
      onSettled: () => setLegacyRegeneratingShotId(null),
    });
  const saveLegacyShotMutation =
    trpc.marketplaceCapture.saveAutoReviewSequentialShotOverride.useMutation({
      onSuccess: async () => {
        setLegacyShotError(null);
        await runQuery.refetch();
      },
      onError: (error, variables) => {
        const blocker = /\[ids:\s*([^,\]]+)/.exec(error.message);
        setLegacyShotError({
          shotId: variables.shotId,
          blockerId: blocker?.[1]?.trim() || "sequential_shot_override_failed",
          message: error.message,
        });
      },
      onSettled: () => setLegacySavingShotId(null),
    });
  const selectLegacyShotAlternateMutation =
    trpc.marketplaceCapture.selectAutoReviewSequentialShotAlternate.useMutation(
      {
        onSuccess: async () => {
          setLegacyShotError(null);
          await runQuery.refetch();
        },
        onError: (error, variables) => {
          setLegacyShotError({
            shotId: variables.shotId,
            blockerId: "sequential_shot_alternate_swap_failed",
            message: error.message,
          });
        },
        onSettled: () => setLegacySwappingShotId(null),
      }
    );
  const generateLegacyPromptMutation =
    trpc.marketplaceCapture.generateAutoReviewSequentialShotPrompt.useMutation({
      onSuccess: async () => {
        setLegacyPromptGeneration(null);
        setLegacyShotError(null);
        await runQuery.refetch();
      },
      onError: (error, variables) => {
        setLegacyPromptGeneration(null);
        setLegacyShotError({
          shotId: variables.shotId,
          blockerId: "sequential_shot_prompt_generation_failed",
          message: error.message,
        });
      },
    });
  const saveLegacyLanguagePlanMutation =
    trpc.marketplaceCapture.saveAutoReviewSequentialLanguagePlan.useMutation({
      onSuccess: async () => {
        await runQuery.refetch();
      },
    });
  const editLegacyImageMutation =
    trpc.marketplaceCapture.editAutoReviewSequentialShotImage.useMutation({
      onSuccess: async () => {
        setLegacyImageEditSubmittingShotId(null);
        await runQuery.refetch();
      },
      onError: (error, variables) => {
        setLegacyImageEditSubmittingShotId(null);
        setLegacyShotError({
          shotId: variables.shotId,
          blockerId: "sequential_shot_image_edit_failed",
          message: error.message,
        });
      },
    });
  const acceptLegacyImageMutation =
    trpc.marketplaceCapture.acceptAutoReviewSequentialShotImageEdit.useMutation({
      onSuccess: async () => {
        setLegacyImageEditResultByShot({});
        await runQuery.refetch();
      },
      onError: (error, variables) => {
        setLegacyShotError({
          shotId: variables.shotId,
          blockerId: "sequential_shot_image_edit_accept_failed",
          message: error.message,
        });
      },
    });
  const discardLegacyImageMutation =
    trpc.marketplaceCapture.discardAutoReviewSequentialShotImageEdit.useMutation({
      onSuccess: async () => {
        setLegacyImageEditResultByShot({});
        await runQuery.refetch();
      },
      onError: (error, variables) => {
        setLegacyShotError({
          shotId: variables.shotId,
          blockerId: "sequential_shot_image_edit_discard_failed",
          message: error.message,
        });
      },
    });

  return (
    <main className="min-h-dvh bg-[radial-gradient(circle_at_top,_rgba(124,58,237,0.08),_transparent_42%),#f8fafc] px-3 py-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <nav
          aria-label="เส้นทางงาน"
          className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-500"
        >
          <button
            type="button"
            className="transition hover:text-slate-950"
            onClick={() => setLocation("/marketplace-capture")}
          >
            Marketplace Capture
          </button>
          <span aria-hidden="true">/</span>
          {hasMarketplaceProduct ? (
            <button
              type="button"
              className="max-w-[15rem] truncate transition hover:text-slate-950"
              onClick={() =>
                setLocation(backHref)
              }
            >
              {productName}
            </button>
          ) : null}
          {hasMarketplaceProduct ? <span aria-hidden="true">/</span> : null}
          <span className="font-medium text-slate-700">Job Workbench</span>
        </nav>

        <div className="grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
          <MarketplaceAutoReviewJobNavigator
            runs={(jobsQuery.data as any[]) ?? []}
            selectedRunId={runId}
            loading={jobsQuery.isFetching}
            error={jobsQuery.error?.message ?? null}
            productId={productId}
            productName={productName}
            productOptions={productOptionsQuery.data ?? []}
            selectedProductFilter={selectedProductFilter}
            onProductFilterChange={setSelectedProductFilter}
            onMediaLoadError={() => void jobsQuery.refetch()}
            onOpenRun={nextRunId =>
              setLocation(
                `/marketplace/auto-review/${encodeURIComponent(nextRunId)}`
              )
            }
            onCreateNew={() => {
              if (productId) {
                setLocation(
                  `/marketplace/auto-review/new/${encodeURIComponent(productId)}`
                );
              }
            }}
            onDeleteRun={handleDeleteRun}
            deletingRunId={deleteRunMutation.isPending ? deletingRunId : null}
            className="order-2 xl:order-1 xl:sticky xl:top-4 xl:h-[calc(100dvh-2rem)] xl:min-h-0"
          />
          <div className="min-w-0 order-1 xl:order-2">
            <header className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-white shadow-xl shadow-violet-950/10">
              <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center rounded-lg text-xs text-slate-300 transition hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
                    onClick={() =>
                      setLocation(backHref)
                    }
                  >
                    <ArrowLeft className="mr-1.5 h-4 w-4" />
                    {hasMarketplaceProduct
                      ? "กลับไปหน้าสินค้า"
                      : "กลับไปงาน Auto Review"}
                  </button>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h1 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
                      Job Workbench
                    </h1>
                    <p className="text-xs leading-5 text-slate-300">
                      ตรวจ Prompt และผลลัพธ์รายช็อต · กลับมาทำต่อจาก Run เดิมได้
                    </p>
                  </div>
                  <section
                    aria-label="ข้อมูล Job Workbench"
                    className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-slate-300"
                  >
                    <HStack
                      as="span"
                      gap={1.5}
                      className="max-w-full rounded-full border border-white/10 bg-white/10 px-2.5 py-1"
                    >
                      <Package
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0"
                      />
                      {productDetailHref ? (
                        <Link
                          href={productDetailHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          isExternalLink
                          newTabLabel="(เปิดในแท็บใหม่)"
                          type="inherit"
                          color="inherit"
                          maxLines={1}
                        >
                          {productName}
                        </Link>
                      ) : (
                        productName
                      )}
                    </HStack>
                    {hasMarketplaceProduct ? (
                      <span
                        className="max-w-[18rem] truncate rounded-full border border-white/10 bg-white/10 px-2.5 py-1"
                        title={productId}
                      >
                        รหัสสินค้า {productId}
                      </span>
                    ) : null}
                    <span
                      className="max-w-[18rem] truncate rounded-full border border-white/10 bg-white/10 px-2.5 py-1"
                      title={`Run ${runId}`}
                    >
                      Run {runId}
                    </span>
                    <span className="rounded-full border border-white/10 bg-white/10 px-2.5 py-1">
                      ขั้นตอน {stageLabel(run?.currentStage)}
                    </span>
                  </section>
                  {run ? (
                    <p className="mt-2 text-[11px] leading-4 text-slate-400">
                      สร้าง {formatDateTime(run.createdAt)} · อัปเดตล่าสุด{" "}
                      {formatDateTime(run.updatedAt ?? run.createdAt)}
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <a
                      className="inline-flex min-h-11 items-center rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                      href="/marketplace/auto-review"
                    >
                      ดูงานทั้งหมด / ค้นหางานเก่า
                    </a>
                    {isStaged || hasLegacyShots ? (
                      <a
                        className="inline-flex min-h-11 items-center rounded-lg border border-sky-300/40 bg-sky-400/15 px-2.5 py-1.5 text-xs font-medium text-sky-100 transition hover:bg-sky-400/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                        href={
                          isStaged
                            ? "#staged-auto-review-shot-list"
                            : "#auto-review-legacy-shot-list"
                        }
                      >
                        ดูข้อมูลแยกรายช็อต
                      </a>
                    ) : null}
                  </div>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2 lg:max-w-[35%] lg:justify-end">
                  <span
                    className={`inline-flex min-h-8 items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium ${statusClass(displayedStatus, isStaged)}`}
                  >
                    {displayedStatus === "completed" ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <span className="h-2 w-2 rounded-full bg-current" />
                    )}
                    {statusLabel(displayedStatus, isStaged)}
                  </span>
                  {run && !deleteArmed ? (
                    <button
                      type="button"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-red-300/60 px-2.5 py-1.5 text-xs font-medium text-red-200 transition hover:bg-red-500/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300 disabled:opacity-60"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteArmed(true);
                      }}
                      disabled={deleteRunMutation.isPending}
                      aria-label="ลบ Job งานนี้ออก"
                      title="ลบ Job งานนี้ออก"
                    >
                      <Trash2 className="h-4 w-4" />
                      ลบ Job นี้
                    </button>
                  ) : null}
                  {run && deleteArmed ? (
                    <div
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-red-300/50 bg-red-950/60 p-2 text-xs text-red-100"
                      role="group"
                      aria-label="ยืนยันการลบ Job"
                    >
                      <span>
                        ยืนยันลบ Job และข้อมูล checkpoint? สื่อที่สร้างแล้วจะยังอยู่ในคลัง
                      </span>
                      <button
                        type="button"
                        className="inline-flex min-h-9 items-center rounded-md bg-red-700 px-3 py-1.5 font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                        onClick={() => handleDeleteRun(runId)}
                        disabled={deleteRunMutation.isPending}
                      >
                        {deleteRunMutation.isPending ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        ยืนยันลบ Job
                      </button>
                      <button
                        type="button"
                        className="min-h-9 rounded-md px-3 py-1.5 text-red-100 hover:bg-white/10 disabled:opacity-60"
                        onClick={() => setDeleteArmed(false)}
                        disabled={deleteRunMutation.isPending}
                      >
                        ยกเลิก
                      </button>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-1.5">
                    {storyboardLink ? (
                      <a
                        className="inline-flex min-h-11 items-center rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-medium text-emerald-950 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                        href={storyboardLink.url}
                      >
                        <Film className="mr-1.5 h-4 w-4" />
                        ไป Storyboard Review
                      </a>
                    ) : null}
                    {videoEditorLink ? (
                      <a
                        className="inline-flex min-h-11 items-center rounded-lg border border-white/20 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
                        href={videoEditorLink.url}
                      >
                        <ExternalLink className="mr-1.5 h-4 w-4" />
                        เปิด Video Editor
                      </a>
                    ) : null}
                    {canCancel && !cancelArmed ? (
                      <button
                        type="button"
                        className="inline-flex min-h-11 items-center rounded-lg border border-red-300/60 px-2.5 py-1.5 text-xs font-medium text-red-200 transition hover:bg-red-500/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300 disabled:opacity-60"
                        onClick={() => {
                          setCancelError(null);
                          setCancelArmed(true);
                        }}
                        disabled={cancelMutation.isPending}
                      >
                        <Square className="mr-1.5 h-4 w-4" />
                        หยุดงาน
                      </button>
                    ) : null}
                    {canCancel && cancelArmed ? (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-300/50 bg-red-950/60 p-2 text-xs text-red-100">
                        <span>หยุดถาวรและคืนเครดิตที่ยังค้างกับ provider</span>
                        <button
                          type="button"
                          className="inline-flex min-h-9 items-center rounded-md bg-red-700 px-3 py-1.5 font-semibold text-white hover:bg-red-800 disabled:opacity-90"
                          onClick={() => cancelMutation.mutate({ runId })}
                          disabled={cancelMutation.isPending}
                        >
                          <Square className="mr-1.5 h-3.5 w-3.5" />
                          {cancelMutation.isPending
                            ? "กำลังหยุดงาน…"
                            : "ยืนยันหยุดงาน"}
                        </button>
                        <button
                          type="button"
                          className="min-h-9 rounded-md px-3 py-1.5 text-red-100 hover:bg-white/10 disabled:opacity-60"
                          onClick={() => setCancelArmed(false)}
                          disabled={cancelMutation.isPending}
                        >
                          กลับ
                        </button>
                      </div>
                    ) : null}
                  </div>
                  {cancelError ? (
                    <p
                      className="mt-2 max-w-sm text-right text-xs text-red-300"
                      role="alert"
                    >
                      หยุดงานไม่สำเร็จ: {cancelError}
                    </p>
                  ) : null}
                  {deleteError ? (
                    <p
                      className="mt-2 max-w-sm text-right text-xs text-red-300"
                      role="alert"
                    >
                      ลบ Job ไม่สำเร็จ: {deleteError}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="border-t border-white/10 bg-white/[0.04] px-4 py-2 text-[11px] leading-4 text-slate-300 sm:px-5">
                <span className="font-medium text-white">ลำดับการทำงาน:</span>{" "}
                ตรวจเนื้อเรื่อง → Prompt ภาพ → ผลภาพ → Prompt วิดีโอ → ผลวิดีโอ
                → เสียง → การประกอบ
              </div>
            </header>
            <section
              className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
              aria-label="สรุปการทำงานและเครดิต"
            >
              <div className="rounded-lg border border-violet-200 bg-white p-3 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">
                  1 · ตรวจ
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  อ่านเนื้อหาและ Prompt ให้ตรงเป้าหมาย
                </p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-white p-3 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                  2 · ยืนยัน
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  กดยืนยันเฉพาะ checkpoint ที่พร้อมใช้เครดิต
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-white p-3 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  3 · ส่งต่อ
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  เมื่อ output พร้อม จึงไปแก้ละเอียดต่อใน Storyboard Review
                </p>
              </div>
              <div className="rounded-lg border border-sky-200 bg-white p-3 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
                  เครดิต
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  ใช้แล้ว {numeric(creditSummary.spentCredits)} · คืนแล้ว{" "}
                  {numeric(creditSummary.refundedCredits)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  คงค้าง {numeric(creditSummary.outstandingCredits)} ·
                  checkpoint ถัดไปจะแสดงค่าใช้จ่ายก่อนยืนยัน
                </p>
              </div>
            </section>
            {runQuery.isLoading ? (
              <div className="mt-4 flex items-center gap-2 rounded-lg border bg-white p-4 text-sm text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin" />
                กำลังโหลดงานตรวจสอบ…
              </div>
            ) : null}
            {runQuery.error ? (
              <p
                className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                role="alert"
              >
                {runQuery.error.message}
              </p>
            ) : null}
            {!runQuery.isLoading && !runQuery.error && run && !isStaged ? (
              <MarketplaceAutoReviewLegacyDetails
                run={run}
                productName={productName}
                busyShotId={legacyRegeneratingShotId}
                savingShotId={legacySavingShotId}
                swappingShotId={legacySwappingShotId}
                shotError={legacyShotError}
                generatingPrompt={legacyPromptGeneration}
                onRegenerateShot={shotId => {
                  if (!runId) return;
                  setLegacyShotError(null);
                  setLegacyRegeneratingShotId(shotId);
                  regenerateLegacyShotMutation.mutate({ runId, shotId });
                }}
                onSaveShotEdits={input => {
                  if (!runId) return;
                  setLegacyShotError(null);
                  setLegacySavingShotId(input.shotId);
                  saveLegacyShotMutation.mutate({
                    runId,
                    shotId: input.shotId,
                    visualSummary: input.storySummary,
                    dialogue: input.dialogue,
                    startFrameImagePrompt: input.imagePrompt,
                    videoPrompt: input.videoPrompt,
                    cameraBeats: input.cameraBeats,
                  });
                }}
                onGenerateShotPrompt={input => {
                  if (!runId || legacyPromptGeneration) return;
                  setLegacyShotError(null);
                  setLegacyPromptGeneration(input);
                  generateLegacyPromptMutation.mutate({ runId, ...input });
                }}
                onGenerateShotContent={input => {
                  if (!runId || legacyPromptGeneration) return;
                  setLegacyShotError(null);
                  setLegacyPromptGeneration(input);
                  generateLegacyPromptMutation.mutate({ runId, ...input });
                }}
                languagePlan={persistedLanguagePlan}
                onLanguagePlanChange={plan => {
                  if (!runId || saveLegacyLanguagePlanMutation.isPending) return;
                  saveLegacyLanguagePlanMutation.mutate({ runId, ...plan });
                }}
                onEditShotImage={({ shotId, instruction }) => {
                  if (!runId || legacyImageEditSubmittingShotId !== null) return;
                  setLegacyShotError(null);
                  setLegacyImageEditSubmittingShotId(shotId);
                  editLegacyImageMutation.mutate({
                    runId,
                    shotId,
                    instruction,
                    idempotencyKey: crypto.randomUUID(),
                  });
                }}
                onAcceptEditedShotImage={shotId => {
                  if (!runId) return;
                  acceptLegacyImageMutation.mutate({ runId, shotId });
                }}
                onDiscardEditedShotImage={shotId => {
                  if (!runId) return;
                  discardLegacyImageMutation.mutate({ runId, shotId });
                }}
                onPollEditedShotImage={() => {
                  setLegacyShotError(null);
                  void runQuery.refetch();
                }}
                imageEditSubmittingShotId={legacyImageEditSubmittingShotId}
                imageEditResultByShot={legacyImageEditResultByShot}
                onSelectShotAlternate={input => {
                  if (!runId) return;
                  setLegacyShotError(null);
                  setLegacySwappingShotId(input.shotId);
                  selectLegacyShotAlternateMutation.mutate({
                    runId,
                    shotId: input.shotId,
                    attempt: input.attempt,
                  });
                }}
                onCreateStaged={() => {
                  if (productId) {
                    setLocation(
                      `/marketplace/auto-review/new/${encodeURIComponent(productId)}`
                    );
                  }
                }}
              />
            ) : null}
            <StagedCheckpointReviewSurface
              runId={runId}
              enabled={isStaged}
              productId={hasMarketplaceProduct ? productId : undefined}
              onAutoContinuationResumed={() => {
                void runQuery.refetch();
                void jobsQuery.refetch();
              }}
              productName={productTitle}
              productAiCategory={savedMarketplaceAiCategoryLabel(
                productComplianceProfile.data
              )}
              productDescription={
                typeof product?.descriptionText === "string"
                  ? product.descriptionText
                  : ""
              }
              className="mt-4"
            />
          </div>
        </div>
      </div>
    </main>
  );
}
