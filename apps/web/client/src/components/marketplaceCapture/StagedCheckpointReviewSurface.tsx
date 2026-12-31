import { useMemo, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { putMarketplaceShotMediaToR2 } from "@/lib/marketplaceShotMediaUpload";
import type { StoryOverlay } from "@shared/marketplaceAutoReview/storyOverlays";
import type { MarketplaceStoryAnimationSettingData } from "@shared/marketplaceAutoReview/storyAnimation";
import {
  StagedCheckpointReviewPanel,
  type ReferenceManifestItem,
  type StagedBulkGenerateTarget,
  type StagedCheckpoint,
  type StagedCheckpointEdit,
  type StagedCheckpointRetry,
  type StagedReviewState,
  type StagedSpeakerMatchBatchStatus,
} from "./StagedCheckpointReviewPanel";
import {
  StagedAutoReviewInitializationStatusBanner,
  type StagedAutoReviewInitializationStatus,
} from "./StagedAutoReviewInitializationStatusBanner";

type StagedCheckpointQueryData = Partial<StagedReviewState> & {
  metadataInitializationPending?: boolean;
  initializationStatus?: StagedAutoReviewInitializationStatus;
};

const TERMINAL_INITIALIZATION_STATES = new Set([
  "failed",
  "cancelled",
  "needs_attention",
]);

function uiIdempotencyKey(prefix: string, value: string) {
  return `ui-staged:${prefix}:${value}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
}

export function StagedCheckpointReviewSurface(props: {
  runId?: string | null;
  enabled?: boolean;
  preferredImageModel?: string;
  productId?: string;
  productDescription?: string;
  productName?: string;
  productAiCategory?: string;
  className?: string;
  onStoryConceptConfirmed?: () => void;
  onAutoContinuationResumed?: () => void;
}) {
  const runId = props.runId?.trim() ?? "";
  const enabled = Boolean(runId && props.enabled !== false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [speakerMatchBatchStatus, setSpeakerMatchBatchStatus] =
    useState<StagedSpeakerMatchBatchStatus | null>(null);
  // Bulk prompt and media generation is tracked by the durable worker job.
  const stateQuery =
    trpc.marketplaceCapture.getStagedAutoReviewCheckpointState.useQuery(
      { runId },
      {
        enabled,
        refetchInterval: query => {
          const queryData = query.state.data as
            | StagedCheckpointQueryData
            | undefined;
          const status = queryData?.initializationStatus?.status;
          if (
            queryData?.metadataInitializationPending &&
            status &&
            TERMINAL_INITIALIZATION_STATES.has(status)
          ) {
            return false;
          }
          return status === "delayed" ? 15_000 : enabled ? 4000 : false;
        },
        refetchOnWindowFocus: true,
        retry: false,
        staleTime: 0,
      }
    );
  const refresh = async () => {
    setActionError(null);
    setActionNotice(null);
    await stateQuery.refetch();
  };
  // Raw backend reason codes that are actually user-actionable get a
  // plain-Thai explanation instead of the bare code. This lives on the
  // SHARED mutation onError (not inside one handler's catch) so every path
  // that can hit the precondition benefits — originally this remap lived
  // only inside onGenerateAndDispatch's catch block, which became
  // unreachable when the consolidated one-click button was split back into
  // separate "สร้าง Prompt" / "สร้างภาพ" steps, silently regressing the
  // message back to a raw error code for the dispatch-only video button.
  const friendlyActionError = (message: string): string => {
    if (
      message.startsWith("staged_video_prompt_requires_approved_image") ||
      message.startsWith("MARKETPLACE_VIDEO_PROMPT_APPROVED_IMAGE_REQUIRED")
    ) {
      return 'กรุณาอนุมัติภาพของช็อตนี้ก่อน จึงจะสร้างวิดีโอหรือจับคู่ผู้พูดกับคนในภาพได้';
    }
    if (message === "staged_metadata_initializing") {
      return "กำลังเตรียมแผนเนื้อเรื่องอยู่ กรุณารอให้ระบบอัปเดตสถานะก่อนทำขั้นตอนถัดไป";
    }
    if (message.startsWith("staged_metadata_initialization_")) {
      const status = message.replace("staged_metadata_initialization_", "");
      if (["queued", "pending", "running", "retry_scheduled", "waiting_external"].includes(status)) {
        return "ระบบยังเตรียมแผนเนื้อเรื่องอยู่ กรุณารอหรือกดตรวจสถานะอีกครั้ง ไม่ต้องสร้างงานซ้ำ";
      }
      return "เตรียมแผนเนื้อเรื่องไม่สำเร็จ — เปิดงานนี้จากรายการ Jobs แล้วตรวจสาเหตุใน Job Workbench ก่อน Retry; หากไม่มีปุ่ม Retry ให้ส่ง Run ID ให้ผู้ดูแลตรวจคิว";
    }
    if (message === "staged_auto_review_initialization_worker_active") {
      return "Run นี้มีงานใน Worker กำลังทำอยู่แล้ว ระบบจะตรวจสถานะต่อให้อัตโนมัติ";
    }
    if (message === "staged_auto_review_initialization_already_completed") {
      return "แผนเนื้อเรื่องถูกเตรียมแล้ว กำลังโหลดข้อมูลล่าสุด";
    }
    if (message === "staged_auto_review_initialization_retry_limit") {
      return "Run นี้ลองเตรียมแผนครบจำนวนครั้งที่กำหนดแล้ว กรุณาตรวจสาเหตุใน Job Workbench ก่อนเริ่ม Run ใหม่";
    }
    if (
      message === "staged_auto_review_initialization_job_missing" ||
      message === "staged_auto_review_initialization_retry_unavailable" ||
      message === "staged_auto_review_initialization_not_failed"
    ) {
      return "สถานะ Run เปลี่ยนหรือข้อมูลเริ่มต้นไม่ครบ ระบบรีเฟรชข้อมูลแล้ว กรุณาตรวจสถานะก่อนลองอีกครั้ง";
    }
    if (message === "staged_metadata_unavailable_for_terminal_run") {
      return "งานนี้จบแล้วและไม่มีแผนเนื้อเรื่องที่บันทึกไว้ จึงไม่สามารถเปิดหน้าตรวจ checkpoint ได้";
    }
    if (
      message === "staged_image_result_not_approved" ||
      message === "staged_image_artifact_missing"
    ) {
      return 'ตรวจภาพช็อตนี้แล้วกด "ตรวจแล้ว ใช้ภาพนี้" หรือสร้างภาพใหม่ก่อนทำต่อ';
    }
    if (message.startsWith("staged_video_prompt_requires_approved_image")) {
      return "ต้องมีภาพเริ่มต้นที่สร้างเสร็จก่อนจึงจะตรวจจับคนหรือจับคู่ผู้พูดได้";
    }
    if (message === "staged_product_fidelity_review_required") {
      return "มีคำเตือนประกอบภาพสินค้า เลือกใช้ภาพต่อหรือสร้างภาพใหม่ได้";
    }
    if (message === "staged_product_reference_selection_required") {
      return "ระบบจะใช้ภาพหลักและทำงานต่ออัตโนมัติแล้ว กรุณารอสถานะคิวงานอัปเดต";
    }
    if (message === "staged_image_prompt_missing") {
      return 'ช็อตนี้ยังไม่มี Prompt ภาพ — กรุณากดปุ่ม "สร้าง Prompt ภาพ" ของช็อตนี้ก่อน แล้วค่อยกดสร้างภาพ';
    }
    if (message === "staged_video_prompt_missing") {
      return 'ช็อตนี้ยังไม่มี Prompt วิดีโอ — กรุณากดปุ่ม "สร้าง Prompt วิดีโอ" ของช็อตนี้ก่อน แล้วค่อยกดสร้างวิดีโอ';
    }
    if (message === "staged_media_task_in_flight") {
      return "ช็อตนี้กำลังสร้างอยู่แล้ว กรุณารอให้เสร็จก่อน (สถานะจะอัปเดตอัตโนมัติ)";
    }
    if (message === "staged_video_task_in_flight") {
      return "วิดีโอช็อตนี้กำลังสร้างอยู่ กรุณารอให้เสร็จก่อนจึงเปลี่ยน Video Preview ได้";
    }
    if (message === "STAGED_PRODUCT_PREVIEW_VIDEO_MODEL_UNSUPPORTED") {
      return "โมเดลวิดีโอที่เลือกยังไม่รองรับการใช้ Video Preview ร่วมกับภาพประกอบ กรุณาเลือกโมเดลที่รองรับหรือปิด Video Preview";
    }
    if (message === "STAGED_PRODUCT_PREVIEW_VIDEO_NOT_AVAILABLE_FOR_SHOT") {
      return "Video Preview นี้ใช้กับช็อตที่ไม่มีสินค้าไม่ได้ กรุณาโหลดข้อมูลใหม่แล้วเลือกอีกครั้ง";
    }
    if (message === "staged_story_plan_not_approved") {
      return "กรุณายืนยันเนื้อเรื่องก่อนสั่งสร้าง Prompt และภาพทุกช็อต";
    }
    if (message === "staged_bulk_target_already_has_image") {
      return "บางช็อตมีภาพอยู่แล้ว ระบบรีเฟรชสถานะให้ กรุณาใช้ปุ่มสร้างใหม่เฉพาะช็อตที่ต้องการซ่อม";
    }
    if (message === "staged_bulk_video_target_not_ready") {
      return "บางช็อตยังไม่มีภาพที่พร้อมสร้างวิดีโอ กรุณารีเฟรชสถานะแล้วลองใหม่";
    }
    if (message === "staged_render_clips_incomplete") {
      return "ยังมีช็อตที่วิดีโอไม่ครบ — ต้องมีวิดีโอครบทุกช็อตก่อนจึงจะส่ง render ได้";
    }
    if (message === "staged_render_not_full_video") {
      return "งานนี้เป็นโหมดภาพนิ่ง (storyboard) จึงไม่มีขั้นรวมวิดีโอ";
    }
    if (
      message ===
      "staged_render_preflight_blocked:audio_continuity_qa_missing"
    ) {
      return "ยังไม่ส่งงาน render เพื่อป้องกันการเสียเครดิตซ้ำ — หลักฐาน Audio QA ยังไม่ครบ กรุณาตรวจหรือสร้างเสียงใหม่ให้มีไฟล์เสียง ข้อมูลระยะเวลา และผลตรวจความครอบคลุมไทม์ไลน์ก่อนลองอีกครั้ง";
    }
    if (message.startsWith("staged_render_preflight_blocked:")) {
      return "ยังไม่ส่งงาน render เพราะข้อมูลตรวจสอบก่อนเริ่มยังไม่ครบ กรุณาตรวจเสียงและสถานะช็อตก่อนลองอีกครั้ง";
    }
    if (message.startsWith("staged_render_submit_failed")) {
      const code = message.split(":")[1];
      return `ส่งงาน render ไปที่คิวไม่สำเร็จ${code ? ` (${code})` : ""} — ตรวจว่ามีวิดีโอครบและลองใหม่อีกครั้ง`;
    }
    if (message === "staged_state_drift") {
      return "ข้อมูลบนหน้าจอไม่ตรงกับเซิร์ฟเวอร์ (อาจมีการเปลี่ยนแปลงพร้อมกัน) — ระบบกำลังรีเฟรชให้ กรุณากดใหม่อีกครั้ง";
    }
    if (message === "staged_auto_continuation_not_available") {
      return "Run นี้ไม่ได้ใช้โหมดทำงานอัตโนมัติแบบต่อเนื่อง จึงทำต่อจากจุดค้างไม่ได้";
    }
    if (message === "staged_metadata_unavailable") {
      return "ข้อมูลแผนและจุดตรวจของ Run นี้ไม่ครบ จึงทำต่ออย่างปลอดภัยไม่ได้ กรุณาเปิด Run ใหม่";
    }
    if (message === "staged_auto_continuation_not_resumable") {
      return "สถานะงานเปลี่ยนแล้วหรือขั้นตอนนี้ทำต่ออัตโนมัติไม่ได้ — ระบบกำลังรีเฟรชสถานะให้";
    }
    if (message === "staged_auto_continuation_worker_active") {
      return "Run นี้ยังมีงานใน Worker กำลังทำงานอยู่ ระบบจะติดตามผลต่อให้อัตโนมัติ";
    }
    if (message === "staged_auto_continuation_model_unavailable") {
      return "โมเดลที่ Run เดิมใช้ไม่พร้อมใช้งาน กรุณาเลือกโมเดลใหม่ก่อนเริ่มทำต่อ";
    }
    if (message === "staged_auto_continuation_parent_run_terminal") {
      return "Run นี้ถูกปิดหรือยกเลิกแล้ว จึงทำต่อจาก Run เดิมไม่ได้";
    }
    if (message === "staged_auto_continuation_state_invalid") {
      return "ข้อมูลจุดทำงานต่อไม่ถูกต้อง กรุณารีเฟรชหน้าและตรวจสถานะ Run อีกครั้ง";
    }
    if (message.startsWith("staged_auto_continuation_resume_failed:")) {
      const diagnosticCode = message.slice(
        "staged_auto_continuation_resume_failed:".length
      );
      const safeCode = /^[A-Za-z0-9_]{2,96}$/.test(diagnosticCode ?? "")
        ? diagnosticCode
        : "unknown";
      return `ทำต่อจาก Run เดิมไม่สำเร็จ (${safeCode}) — รีเฟรชสถานะแล้วลองอีกครั้ง`;
    }
    return message;
  };
  const mutationOptions: {
    onSuccess: (result: unknown, variables: unknown) => Promise<void>;
    onError: (error: { message: string }) => void;
  } = {
    onSuccess: async (_result, rawVariables) => {
      setActionError(null);
      const selectedConcept = (
        rawVariables as { selectedConcept?: unknown } | null
      )?.selectedConcept;
      const targets = (rawVariables as { targets?: Array<{
        shotId: number;
        stage: "image" | "video";
        promptOnly?: boolean;
      }> } | null)?.targets;
      const target = targets?.length === 1 ? targets[0] : null;
      const referenceManifestChanged = Array.isArray(
        (rawVariables as { referenceManifest?: unknown } | null)
          ?.referenceManifest
      );
      const promptRequest = rawVariables as {
        stage?: "image" | "video";
        shotId?: number;
        idempotencyKey?: string;
      } | null;
      const queuedPromptNotice =
        promptRequest?.idempotencyKey?.startsWith(
          "ui-staged:generate-prompt-"
        ) &&
        (promptRequest.stage === "image" || promptRequest.stage === "video") &&
        typeof promptRequest.shotId === "number"
          ? `ส่งงานสร้าง Prompt ${promptRequest.stage === "image" ? "ภาพ" : "วิดีโอ"}ช็อตที่ ${promptRequest.shotId} เข้า Worker แล้ว — สถานะจะอัปเดตอัตโนมัติ`
          : targets?.length && targets.every(item => item.promptOnly)
            ? `รับงานสร้าง Prompt ${targets[0].stage === "image" ? "ภาพ" : "วิดีโอ"}ครบ ${targets.length} ช็อตแล้ว — กำลังทำงานใน Worker และผลจะอัปเดตอัตโนมัติ`
            : null;
      if (queuedPromptNotice) toast.success(queuedPromptNotice);
      setActionNotice(
        target && !target.promptOnly
          ? `ส่งงานสร้าง${target.stage === "image" ? "ภาพ" : "วิดีโอ"}ช็อตที่ ${target.shotId} เข้า Worker แล้ว — สถานะจะอัปเดตอัตโนมัติ`
          : queuedPromptNotice ??
              (referenceManifestChanged
                ? "บันทึกรายการภาพสินค้าแล้ว"
                : null)
      );
      await stateQuery.refetch();
      if (selectedConcept) await props.onStoryConceptConfirmed?.();
    },
    onError: (error: { message: string }) => {
      setActionNotice(null);
      setActionError(friendlyActionError(error.message));
      // A digest mismatch means this client is holding a stale snapshot —
      // retrying with the SAME stale digest would just drift again. Pull a
      // fresh one immediately so the user's next click actually lands.
      // Fire-and-forget: never re-enter the mutation's own error path.
      if (
        error.message === "staged_state_drift" ||
        error.message.startsWith("staged_auto_continuation_resume_failed:")
      ) {
        void stateQuery.refetch();
      }
    },
  };
  const retryInitializationProcedure = (trpc.marketplaceCapture as any)
    .retryStagedAutoReviewInitialization;
  const retryInitializationMutation =
    retryInitializationProcedure?.useMutation
      ? retryInitializationProcedure.useMutation({
          onSuccess: result => {
            setActionError(null);
            setActionNotice(
              `ส่งคำสั่งลองเตรียมแผนจาก Run เดิมแล้ว · ครั้งที่ ${result?.manualRetryAttempt ?? "ใหม่"}`
            );
            void stateQuery.refetch();
          },
          onError: (error: { message: string }) => {
            setActionNotice(null);
            setActionError(friendlyActionError(error.message));
            void stateQuery.refetch();
          },
        })
      : {
          isPending: false,
          mutate: (_input: unknown) => undefined,
        };
  const resumeAutoContinuationProcedure = (trpc.marketplaceCapture as any)
    .resumeStagedAutoReviewAutomation;
  const resumeAutoContinuationMutation =
    resumeAutoContinuationProcedure?.useMutation
      ? resumeAutoContinuationProcedure.useMutation({
          ...mutationOptions,
          onSuccess: result => {
            setActionError(null);
            setActionNotice(
              result?.status === "awaiting_user_review"
                ? "ภาพสร้างแล้ว กรุณาเลือกใช้หรือสร้างใหม่แยกตามช็อต ระบบจะเดินต่อเมื่อคุณเลือกครบ"
                : "รับคำสั่งทำต่อจาก Run เดิมแล้ว ระบบจะตรวจงานที่ยังขาดและอัปเดตความคืบหน้าให้อัตโนมัติ"
            );
            props.onAutoContinuationResumed?.();
            void stateQuery.refetch();
          },
        })
      : {
        isPending: false,
        mutate: (_input: unknown) => undefined,
      };
  const approveMutation =
    trpc.marketplaceCapture.approveStagedAutoReviewCheckpoint.useMutation(
      mutationOptions
    );
  // Older isolated component tests intentionally provide a partial tRPC
  // mock. Keep the new additive mutation optional at the client boundary so
  // those tests (and any embedded legacy surface) remain renderable; the
  // production router always supplies the real hook.
  const creativeQcProcedure = (trpc.marketplaceCapture as any)
    .startAutoReviewDraftQualityQc;
  const creativeQcMutation = creativeQcProcedure?.useMutation
    ? creativeQcProcedure.useMutation(mutationOptions)
    : {
        isPending: false,
        error: null,
        mutate: (_input: unknown) => undefined,
      };
  const creativeQcRepairProcedure = (trpc.marketplaceCapture as any)
    .startAutoReviewDraftQualityQcRepair;
  const creativeQcRepairMutation = creativeQcRepairProcedure?.useMutation
    ? creativeQcRepairProcedure.useMutation(mutationOptions)
    : {
        isPending: false,
        error: null,
        mutate: (_input: unknown) => undefined,
      };
  const creativeQcSelectRepairProcedure = (trpc.marketplaceCapture as any)
    .selectAutoReviewDraftQualityQcRepair;
  const creativeQcSelectRepairMutation = creativeQcSelectRepairProcedure?.useMutation
    ? creativeQcSelectRepairProcedure.useMutation(mutationOptions)
    : {
        isPending: false,
        error: null,
        mutate: (_input: unknown) => undefined,
      };
  const acceptImageMutation =
    trpc.marketplaceCapture.acceptStagedAutoReviewImage.useMutation(
      mutationOptions
    );
  const rejectMutation =
    trpc.marketplaceCapture.rejectStagedAutoReviewCheckpoint.useMutation(
      mutationOptions
    );
  const editShotMutation =
    trpc.marketplaceCapture.editStagedAutoReviewShot.useMutation(
      mutationOptions
    );
  const editImageMutation = trpc.marketplaceCapture.editAutoReviewSequentialShotImage.useMutation({
    onSuccess: async () => {
      setActionError(null);
      setActionNotice("ส่งคำสั่งแก้ภาพแล้ว — กำลังสร้างภาพตัวอย่างเพื่อเปรียบเทียบ");
      await stateQuery.refetch();
    },
    onError: (error: { message: string }) => {
      setActionNotice(null);
      setActionError(friendlyActionError(error.message));
    },
  });
  const acceptImageEditMutation = trpc.marketplaceCapture.acceptAutoReviewSequentialShotImageEdit.useMutation({
    onSuccess: async () => {
      setActionError(null);
      setActionNotice("ยืนยันใช้ภาพใหม่แล้ว ระบบอัปเดตช็อตและล้างผลวิดีโอเดิมที่อ้างอิงภาพเก่า");
      await stateQuery.refetch();
    },
    onError: (error: { message: string }) => {
      setActionNotice(null);
      setActionError(friendlyActionError(error.message));
    },
  });
  const discardImageEditMutation = trpc.marketplaceCapture.discardAutoReviewSequentialShotImageEdit.useMutation({
    onSuccess: async () => {
      setActionError(null);
      setActionNotice("เก็บภาพเดิมไว้แล้ว");
      await stateQuery.refetch();
    },
    onError: (error: { message: string }) => {
      setActionNotice(null);
      setActionError(friendlyActionError(error.message));
    },
  });
  const generatePromptMutation =
    trpc.marketplaceCapture.generateStagedAutoReviewShotPrompt.useMutation(
      mutationOptions
    );
  const detectPeopleProcedure = (trpc.marketplaceCapture as any)
    .detectStagedAutoReviewShotPeople;
  const detectPeopleMutation = detectPeopleProcedure?.useMutation
    ? detectPeopleProcedure.useMutation({
        onSuccess: async (_result: unknown, variables: { shotId: number }) => {
          setActionError(null);
          setActionNotice(
            `ส่งงานตรวจจับคนจากภาพของช็อตที่ ${variables.shotId} เข้า Worker แล้ว — เลือกผู้พูดได้เมื่อผลตรวจจับเสร็จ`
          );
          await stateQuery.refetch();
        },
        onError: (error: { message: string }) => {
          setActionNotice(null);
          setActionError(friendlyActionError(error.message));
          if (error.message === "staged_state_drift") {
            void stateQuery.refetch();
          }
        },
      })
    : {
        isPending: false,
        variables: null,
        mutate: (_input: unknown) => undefined,
        mutateAsync: async (_input: unknown) => undefined,
      };
  const editAudioMutation =
    trpc.marketplaceCapture.editStagedAutoReviewAudioPlan.useMutation(
      mutationOptions
    );
  const editFinalMutation =
    trpc.marketplaceCapture.editStagedAutoReviewFinalAssembly.useMutation(
      mutationOptions
    );
  const retryShotMutation =
    trpc.marketplaceCapture.retryStagedAutoReviewShot.useMutation(
      mutationOptions
    );
  const bulkGenerateMutation =
    trpc.marketplaceCapture.startStagedAutoReviewBulkGeneration.useMutation(
      mutationOptions
    );
  const retryAudioMutation =
    trpc.marketplaceCapture.retryStagedAutoReviewAudioPlan.useMutation(
      mutationOptions
    );
  const retryFinalMutation =
    trpc.marketplaceCapture.retryStagedAutoReviewFinalAssembly.useMutation(
      mutationOptions
    );
  const redraftMutation =
    trpc.marketplaceCapture.redraftStagedAutoReviewPlan.useMutation(
      mutationOptions
    );
  const saveRenderSettingsMutation =
    trpc.marketplaceCapture.updateStagedAutoReviewFinalRenderSettings.useMutation(
      mutationOptions
    );
  const animationInstructionMutation = (trpc.marketplaceCapture as any)
    .suggestStagedAutoReviewAnimationInstruction?.useMutation();
  const storyAnimationOptionsProcedure = (trpc.marketplaceCapture as any)
    .generateStagedAutoReviewStoryAnimationOptions;
  const storyAnimationOptionsMutation = storyAnimationOptionsProcedure?.useMutation
    ? storyAnimationOptionsProcedure.useMutation()
    : {
        isPending: false,
        mutateAsync: async (_input: unknown) => {
          throw new Error("Animation skill is unavailable");
        },
      };
  const submitFinalRenderMutation =
    trpc.marketplaceCapture.submitStagedAutoReviewFinalRender.useMutation(
      mutationOptions
    );
  // Deliberately NOT in `mutationOptions` / `pendingMutation`: the upload owns
  // its own inline busy state inside the panel's overlay drop zone, so an
  // in-flight upload must not raise the panel-wide pending flag that once
  // disabled every other button (2026-07-30 dead-button incident).
  const uploadOverlayImageMutation =
    trpc.marketplaceCapture.uploadStagedAutoReviewOverlayImage.useMutation();
  const saveLanguagePlanMutation =
    trpc.marketplaceCapture.saveAutoReviewSequentialLanguagePlan.useMutation(
      mutationOptions
    );
  const updateManifestMutation =
    trpc.marketplaceCapture.updateStagedAutoReviewReferenceManifest.useMutation(
      mutationOptions
    );
  const updateShotCastMutation =
    trpc.marketplaceCapture.updateStagedAutoReviewShotCast.useMutation(
      mutationOptions
    );
  const updateShotProductReferencesMutation =
    trpc.marketplaceCapture.updateStagedAutoReviewShotProductReferences.useMutation(
      mutationOptions
    );
  const updateShotProductPreviewVideoMutation =
    trpc.marketplaceCapture.updateStagedAutoReviewShotProductPreviewVideo.useMutation(
      mutationOptions
    );
  // Deliberately NOT included in mutationOptions / pendingMutation below —
  // this mutation's pending state is tracked entirely inside the Panel's own
  // per-shot, per-stage `uploadingShotMedia` Set (keyed by `${stage}:${shotId}`)
  // so an in-flight upload on one slot never disables every OTHER button in
  // the whole panel the way the shared `pendingAction` gate does for every
  // other mutation here. The upload flow owns its refetch and cleanup because
  // it spans init, an R2 PUT, and completion.
  const initShotMediaUploadMutation =
    trpc.marketplaceCapture.initStagedAutoReviewShotMediaUpload.useMutation();
  const completeShotMediaUploadMutation =
    trpc.marketplaceCapture.completeStagedAutoReviewShotMediaUpload.useMutation();
  const abortShotMediaUploadMutation =
    trpc.marketplaceCapture.abortStagedAutoReviewShotMediaUpload.useMutation();
  const pendingMutation = useMemo(() => {
    if (generatePromptMutation.isPending && generatePromptMutation.variables) {
      const variables = generatePromptMutation.variables;
      return `generate-prompt-${variables.stage}-${variables.shotId}`;
    }
    if (retryShotMutation.isPending && retryShotMutation.variables) {
      const variables = retryShotMutation.variables;
      return `dispatch-${variables.stage}-${variables.shotId}`;
    }
    if (
      bulkGenerateMutation.isPending &&
      bulkGenerateMutation.variables?.targets?.length === 1
    ) {
      const [target] = bulkGenerateMutation.variables.targets;
      if (!target.promptOnly) {
        return `dispatch-${target.stage}-${target.shotId}`;
      }
    }
    const entries: Array<[string, boolean]> = [
      ["approve", approveMutation.isPending],
      ["creative-qc", creativeQcMutation.isPending],
      ["creative-qc-repair", creativeQcRepairMutation.isPending],
      ["creative-qc-repair-select", creativeQcSelectRepairMutation.isPending],
      ["accept-image", acceptImageMutation.isPending],
      ["reject", rejectMutation.isPending],
      ["edit-shot", editShotMutation.isPending],
      ["generate-prompt", generatePromptMutation.isPending],
      ["edit-audio", editAudioMutation.isPending],
      ["edit-final", editFinalMutation.isPending],
      ["retry-shot", retryShotMutation.isPending],
      ["retry-audio", retryAudioMutation.isPending],
      ["retry-final", retryFinalMutation.isPending],
      ["retry-story", redraftMutation.isPending],
      ["language-plan", saveLanguagePlanMutation.isPending],
      ["update-manifest", updateManifestMutation.isPending],
      ["update-shot-product-references", updateShotProductReferencesMutation.isPending],
      ["update-shot-product-preview-video", updateShotProductPreviewVideoMutation.isPending],
      ["save-render-settings", saveRenderSettingsMutation.isPending],
      ["submit-final-render", submitFinalRenderMutation.isPending],
      ["bulk-generate", bulkGenerateMutation.isPending],
      ["resume-auto-continuation", resumeAutoContinuationMutation.isPending],
    ];
    return entries.find(([, pending]) => pending)?.[0] ?? null;
  }, [
    acceptImageMutation.isPending,
    approveMutation.isPending,
    bulkGenerateMutation.isPending,
    bulkGenerateMutation.variables,
    creativeQcMutation.isPending,
    creativeQcRepairMutation.isPending,
    creativeQcSelectRepairMutation.isPending,
    editAudioMutation.isPending,
    editFinalMutation.isPending,
    editShotMutation.isPending,
    generatePromptMutation.isPending,
    generatePromptMutation.variables,
    redraftMutation.isPending,
    resumeAutoContinuationMutation.isPending,
    rejectMutation.isPending,
    retryAudioMutation.isPending,
    retryFinalMutation.isPending,
    retryShotMutation.isPending,
    retryShotMutation.variables,
    saveLanguagePlanMutation.isPending,
    saveRenderSettingsMutation.isPending,
    submitFinalRenderMutation.isPending,
    updateManifestMutation.isPending,
    updateShotProductReferencesMutation.isPending,
    updateShotProductPreviewVideoMutation.isPending,
  ]);
  if (!enabled) return null;
  const queryData = stateQuery.data as StagedCheckpointQueryData | null | undefined;
  const initializationStatus = queryData?.metadataInitializationPending
    ? queryData.initializationStatus ?? null
    : null;
  const state = queryData?.metadataInitializationPending
    ? null
    : (queryData as StagedReviewState | null | undefined);
  const stateDigest = state?.stateDigest ?? "";
  // Field incident 2026-07-29 (run mar_341efe636f0e6d11fc938a37dd4b19a1,
  // shot 8): every action handler below used to silently `return` when
  // `stateDigest` was empty — a click with no visible error and (confirmed
  // via server logs) no request reaching the server at all, which read to
  // the user as "the button does nothing." `stateDigest` is only
  // empty/falsy while `stateQuery` has no data yet (first load, or a query
  // error with no prior successful fetch to fall back on). Centralized so
  // every action surfaces the same explanation instead of silently no-oping.
  const requireStateDigest = (): boolean => {
    if (stateDigest) return true;
    setActionError(
      "ระบบยังโหลดข้อมูลล่าสุดไม่เสร็จ กรุณารอสักครู่แล้วลองใหม่อีกครั้ง"
    );
    return false;
  };

  const onResumeAutoContinuation = () => {
    if (!requireStateDigest()) return;
    const expectedContinuationUpdatedAt = state?.autoContinuation?.updatedAt;
    if (!expectedContinuationUpdatedAt) {
      setActionError("ยังไม่มีข้อมูลจุดที่หยุดทำงาน กรุณารีเฟรชสถานะแล้วลองใหม่");
      return;
    }
    resumeAutoContinuationMutation.mutate({
      runId,
      expectedStateDigest: stateDigest,
      expectedContinuationUpdatedAt,
    });
  };

  const onApprove = (input: {
    checkpoint: StagedCheckpoint;
    expected: Parameters<typeof approveMutation.mutate>[0]["expected"];
  }) => {
    if (!requireStateDigest()) return;
    const payload = {
      runId,
      checkpointId: input.checkpoint.checkpointId,
      expectedStateDigest: stateDigest,
      idempotencyKey: uiIdempotencyKey(
        "approve",
        input.checkpoint.checkpointId
      ),
      expected: input.expected,
    };
    if (input.checkpoint.kind === "image_result")
      acceptImageMutation.mutate(payload);
    else approveMutation.mutate(payload);
  };
  const onReject = (checkpoint: StagedCheckpoint) => {
    if (!requireStateDigest()) return;
    rejectMutation.mutate({
      runId,
      checkpointId: checkpoint.checkpointId,
      expectedStateDigest: stateDigest,
      idempotencyKey: uiIdempotencyKey("reject", checkpoint.checkpointId),
      reasonCode: "user_requested_correction",
    });
  };
  const onEdit = async (input: StagedCheckpointEdit) => {
    if (!requireStateDigest()) return;
    if (input.audioText !== undefined) {
      editAudioMutation.mutate({
        runId,
        expectedStateDigest: stateDigest,
        idempotencyKey: uiIdempotencyKey("edit-audio", runId),
        text: input.audioText,
        language: input.audioLanguage,
      });
      return;
    }
    if (input.finalShotOrder) {
      editFinalMutation.mutate({
        runId,
        expectedStateDigest: stateDigest,
        idempotencyKey: uiIdempotencyKey("edit-final", runId),
        shotOrder: input.finalShotOrder,
        includeAudio: input.includeAudio !== false,
      });
      return;
    }
    const editPayload = {
      runId,
      shotId: input.shotId,
      expectedStateDigest: stateDigest,
      idempotencyKey: uiIdempotencyKey(
        "edit-shot",
        String(input.shotId ?? "story")
      ),
      ...(input.storySummary !== undefined
        ? { storySummary: input.storySummary }
        : {}),
      ...(input.approvedShotAction !== undefined
        ? { approvedShotAction: input.approvedShotAction }
        : {}),
      ...(input.dialogue !== undefined ? { dialogue: input.dialogue } : {}),
      ...(input.imagePrompt !== undefined
        ? { imagePrompt: input.imagePrompt }
        : {}),
      ...(input.videoPrompt !== undefined
        ? { videoPrompt: input.videoPrompt }
        : {}),
      ...(input.speakerVisualBindings !== undefined
        ? { speakerVisualBindings: input.speakerVisualBindings }
        : {}),
      ...(input.emotionalDirectionOverride !== undefined
        ? { emotionalDirectionOverride: input.emotionalDirectionOverride }
        : {}),
    };
    try {
      await editShotMutation.mutateAsync(editPayload);
    } catch (error) {
      // A worker can update the staged storyboard between the last poll and
      // this save. Shot edits are patches applied to the server's latest
      // metadata, so retry this same user patch once with a freshly-read
      // digest instead of making the user press Save a second time.
      const message = error instanceof Error ? error.message : "";
      if (input.shotId === undefined || message !== "staged_state_drift") {
        return;
      }
      const refreshed = await stateQuery.refetch();
      const latestDigest = refreshed.data?.stateDigest;
      if (!latestDigest || latestDigest === editPayload.expectedStateDigest) {
        return;
      }
      try {
        await editShotMutation.mutateAsync({
          ...editPayload,
          expectedStateDigest: latestDigest,
        });
      } catch {
        // The mutation's shared error handler already presents the reason and
        // refreshes state when the retry also loses a concurrent update.
      }
    }
  };
  const onSaveRenderSettings = (settings: {
    subtitlePresetId?: string;
    aiDisclosureEnabled?: boolean;
    silenceTrimEnabled?: boolean;
    barcodeBlurEnabled?: boolean;
    overlayText?: NonNullable<StagedReviewState["finalRender"]>["settings"]["overlayText"];
    overlayImage?: NonNullable<StagedReviewState["finalRender"]>["settings"]["overlayImage"];
    productVideoOverlays?: NonNullable<StagedReviewState["finalRender"]>["settings"]["productVideoOverlays"];
    storyAnimations?: NonNullable<StagedReviewState["finalRender"]>["settings"]["storyAnimations"];
    productVideoOverlayChange?: {
      shotId: number;
      layout: import("@shared/marketplaceAutoReview/bRoll").BRollLayout | null;
    };
    storyAnimationChange?: MarketplaceStoryAnimationSettingData;
  }) => {
    if (!requireStateDigest()) {
      if (settings.productVideoOverlayChange || settings.storyAnimationChange) return Promise.reject(new Error("ยังไม่มีข้อมูลสถานะล่าสุด กรุณารีเฟรชแล้วลองใหม่"));
      return;
    }
    const request = {
      runId,
      expectedStateDigest: stateDigest,
      idempotencyKey: uiIdempotencyKey("render-settings", runId),
      settings: settings as never,
    };
    if (settings.productVideoOverlayChange || settings.storyAnimationChange) {
      return saveRenderSettingsMutation.mutateAsync(request).then(() => undefined);
    }
    saveRenderSettingsMutation.mutate(request);
  };
  const onGenerateStoryAnimationOptions = async (input: {
    preset?: StoryOverlay;
    styleId?: import("@shared/marketplaceAutoReview/animationStyles").DirectedStyle;
    shuffle?: boolean;
    hookTiming?: boolean;
    shotId: number;
    instruction: string;
  }) => {
    if (!runId) throw new Error("Auto Review run is unavailable");
    return await storyAnimationOptionsMutation.mutateAsync({ runId, ...input }) as any;
  };
  const onUploadOverlayImage = async (file: {
    fileName: string;
    fileType: string;
    fileBase64: string;
  }): Promise<string> => {
    const result: any = await uploadOverlayImageMutation.mutateAsync({
      runId,
      ...file,
    });
    const url = typeof result?.url === "string" ? result.url : "";
    if (!url) throw new Error("เซิร์ฟเวอร์ไม่ได้คืน URL ของภาพ");
    return url;
  };
  const onSubmitFinalRender = (recheckDraft?: boolean) => {
    // Deliberately NOT gated on `requireStateDigest()` — this mutation takes
    // no digest, so a not-yet-loaded snapshot is irrelevant to it and
    // blocking on one would be another silent dead button.
    submitFinalRenderMutation.mutate(recheckDraft ? { runId, recheckDraft } : { runId });
  };
  const onRetry = (input: StagedCheckpointRetry) => {
    if (!requireStateDigest()) return;
    if (input.stage === "story") {
      redraftMutation.mutate({
        runId,
        expectedStateDigest: stateDigest,
        idempotencyKey: uiIdempotencyKey("retry-story", runId),
        notes: input.notes || undefined,
        model: input.model || undefined,
        selectedConcept: input.selectedConcept,
        ...(input.autoContinue
          ? {
              autoContinuation: {
                ...(input.imageModel?.trim()
                  ? { imageModel: input.imageModel.trim() }
                  : {}),
                ...(input.promptModel
                  ? { promptModel: input.promptModel }
                  : {}),
              },
            }
          : {}),
      });
    } else if (input.stage === "audio") {
      retryAudioMutation.mutate({
        runId,
        expectedStateDigest: stateDigest,
        idempotencyKey: uiIdempotencyKey("retry-audio", runId),
      });
    } else if (input.stage === "final") {
      retryFinalMutation.mutate({
        runId,
        expectedStateDigest: stateDigest,
        idempotencyKey: uiIdempotencyKey("retry-final", runId),
      });
    } else if (input.shotId) {
      retryShotMutation.mutate({
        runId,
        shotId: input.shotId,
        stage: input.stage,
        autoApprove: input.autoApprove === true,
        model: input.model || undefined,
        expectedStateDigest: stateDigest,
        idempotencyKey: uiIdempotencyKey(
          `retry-${input.stage}`,
          String(input.shotId)
        ),
      });
    }
  };
  // Enqueue the complete batch once. Prompt preparation and media dispatch
  // continue through worker_jobs if the browser is refreshed or closed.
  const onBulkGenerate = (targets: StagedBulkGenerateTarget[]) => {
    if (targets.length === 0 || !requireStateDigest()) return;
    bulkGenerateMutation.mutate({
      runId,
      expectedStateDigest: stateDigest,
      idempotencyKey: uiIdempotencyKey("bulk-generation", runId),
      targets: targets.map(target => ({
        shotId: target.shotId,
        stage: target.stage,
        ...(target.model ? { model: target.model } : {}),
        ...(target.promptModel ? { promptModel: target.promptModel } : {}),
        ...(target.refreshPrompt ? { refreshPrompt: true } : {}),
        ...(target.promptOnly ? { promptOnly: true } : {}),
        ...(target.replaceExisting ? { replaceExisting: true } : {}),
      })),
    });
  };
  const onGeneratePrompt = (input: {
    shotId: number;
    stage: "image" | "video";
    model?: string;
    // Optional free-text instruction from the panel's "AI ปรับแต่งด้วย
    // คำสั่งเพิ่มเติม" dialog — forwarded as-is to the mutation's own
    // optional `instruction` field. Omitted for the plain regenerate
    // button, matching the pre-existing no-instruction call shape exactly.
    instruction?: string;
  }) => {
    if (!requireStateDigest()) return;
    generatePromptMutation.mutate({
      runId,
      shotId: input.shotId,
      stage: input.stage,
      ...(input.model ? { model: input.model } : {}),
      expectedStateDigest: stateDigest,
      idempotencyKey: uiIdempotencyKey(
        `generate-prompt-${input.stage}`,
        String(input.shotId)
      ),
      ...(input.instruction ? { instruction: input.instruction } : {}),
    });
  };
  const onDetectShotPeople = (shotId: number) => {
    const shot = state?.shots.find(item => item.shotId === shotId);
    if (!shot?.imageArtifactHash) {
      setActionError("ยังไม่มีภาพเริ่มต้นที่อนุมัติแล้วสำหรับช็อตนี้");
      setActionNotice(null);
      return;
    }
    setActionError(null);
    detectPeopleMutation.mutate({
      runId,
      shotId,
      expectedImageArtifactHash: shot.imageArtifactHash,
      idempotencyKey: uiIdempotencyKey("detect-shot-people", String(shotId)),
    });
  };
  const onDetectAllShotPeople = async (shotIds: number[]) => {
    if (speakerMatchBatchStatus?.phase === "dispatching") return;
    const targets = Array.from(new Set(shotIds)).sort((a, b) => a - b);
    if (!targets.length) {
      setActionError(null);
      setActionNotice("ไม่มีช็อตที่พร้อมจับคู่ — ต้องมีภาพที่สร้างแล้วหรือกำลังสร้าง และบทพูดที่ระบุชื่อผู้พูด");
      return;
    }
    if (typeof detectPeopleMutation.mutateAsync !== "function") {
      setActionError("ระบบจับคู่ผู้พูดยังไม่พร้อมใช้งาน กรุณารีเฟรชหน้าแล้วลองใหม่");
      setActionNotice(null);
      return;
    }

    const skipped = Math.max(0, (state?.shots.length ?? targets.length) - targets.length);
    const failedShotIds: number[] = [];
    let submitted = 0;
    let currentState = state;
    setActionError(null);
    setActionNotice(null);
    setSpeakerMatchBatchStatus({
      phase: "dispatching",
      currentIndex: 0,
      total: targets.length,
      submitted: 0,
      skipped,
      failedShotIds: [],
    });

    for (let index = 0; index < targets.length; index += 1) {
      const shotId = targets[index];
      let shot = currentState?.shots.find(item => item.shotId === shotId);
      const imageTaskInFlight = () => {
        return (
          shot?.state === "image_generating" ||
          [
            "pending",
            "queued",
            "processing",
            "submitted",
            "retry_scheduled",
          ].includes(shot?.imageTaskStatus ?? "")
        );
      };
      if (
        (!shot?.imageArtifactHash || !shot.imageArtifactUrl) &&
        imageTaskInFlight()
      ) {
        setSpeakerMatchBatchStatus({
          phase: "dispatching",
          currentIndex: index + 1,
          total: targets.length,
          currentShotId: shotId,
          waitingForImage: true,
          submitted,
          skipped,
          failedShotIds: [...failedShotIds],
        });
        for (let attempt = 0; attempt < 45; attempt += 1) {
          await new Promise(resolve => window.setTimeout(resolve, 4000));
          const refreshed = await stateQuery.refetch();
          currentState = refreshed.data as StagedReviewState | null | undefined;
          shot = currentState?.shots.find(item => item.shotId === shotId);
          if (shot?.imageArtifactHash && shot.imageArtifactUrl) break;
          if (!imageTaskInFlight()) break;
        }
      }
      setSpeakerMatchBatchStatus({
        phase: "dispatching",
        currentIndex: index + 1,
        total: targets.length,
        currentShotId: shotId,
        submitted,
        skipped,
        failedShotIds: [...failedShotIds],
      });
      if (!shot?.imageArtifactHash || !shot.imageArtifactUrl) {
        failedShotIds.push(shotId);
      } else {
        try {
          await detectPeopleMutation.mutateAsync({
            runId,
            shotId,
            expectedImageArtifactHash: shot.imageArtifactHash,
            idempotencyKey: uiIdempotencyKey(
              "detect-shot-people-batch",
              `${shotId}:${shot.imageArtifactHash}`
            ),
          });
          submitted += 1;
        } catch {
          // One shot's failure should not prevent the remaining shots from
          // entering the durable worker queue.
          failedShotIds.push(shotId);
        }
      }
      setSpeakerMatchBatchStatus({
        phase: "dispatching",
        currentIndex: index + 1,
        total: targets.length,
        currentShotId: shotId,
        submitted,
        skipped,
        failedShotIds: [...failedShotIds],
      });
    }

    await stateQuery.refetch();
    const phase =
      failedShotIds.length === 0
        ? "submitted"
        : submitted > 0
          ? "partial"
          : "failed";
    setSpeakerMatchBatchStatus({
      phase,
      currentIndex: targets.length,
      total: targets.length,
      submitted,
      skipped,
      failedShotIds,
    });
    setActionError(null);
    setActionNotice(
      failedShotIds.length
        ? `ส่งงานจับคู่เข้า Worker ได้ ${submitted}/${targets.length} ช็อต · ช็อตที่ส่งไม่สำเร็จ: ${failedShotIds.join(", ")} · ระบบยังส่งช็อตอื่นต่อจนครบแล้ว`
        : `ส่งงานจับคู่เข้า Worker ครบ ${submitted} ช็อตแล้ว · ข้าม ${skipped} ช็อต · รอผลจับคู่แยกรายช็อตอัปเดตอัตโนมัติ`
    );
  };
  // The one-shot action uses the same durable worker path as bulk generation.
  const onGenerateAndDispatch = (input: {
    shotId: number;
    stage: "image" | "video";
    model?: string;
    replaceExisting?: boolean;
  }) => {
    if (!requireStateDigest()) return;
    setActionError(null);
    setActionNotice(
      `กำลังส่งงานสร้าง${input.stage === "image" ? "ภาพ" : "วิดีโอ"}ช็อตที่ ${input.shotId} เข้า Worker…`
    );
    bulkGenerateMutation.mutate({
      runId,
      expectedStateDigest: stateDigest,
      idempotencyKey: uiIdempotencyKey(
        `single-generation-${input.stage}`,
        String(input.shotId)
      ),
      targets: [{
        shotId: input.shotId,
        stage: input.stage,
        ...(input.model ? { model: input.model } : {}),
        ...(input.replaceExisting ? { replaceExisting: true } : {}),
      }],
    });
  };
  // Manual drag-and-drop / tap-to-browse replacement of a shot's image or
  // video slot with a local file (see the Panel's per-slot drop zones and
  // "📤 อัปโหลดไฟล์แทน" fallback button). Request a scoped presigned URL,
  // PUT the original File bytes directly to R2, then attach the verified
  // object to the staged shot.
  const onUploadShotMedia = async (input: {
    shotId: number;
    stage: "image" | "video";
    file: File;
  }) => {
    if (!requireStateDigest()) return;
    const idempotencyKey = uiIdempotencyKey(
      `upload-shot-media-${input.stage}`,
      String(input.shotId)
    );
    let uploadToken: string | null = null;
    try {
      // Uploads can be initiated after a worker updates the shot while the
      // user is choosing a file. Read the latest digest immediately before
      // creating the presigned upload, then recover once if another update
      // lands in the small gap between this read and the mutation.
      const getLatestStateDigest = async () => {
        const refreshed = await stateQuery.refetch();
        return refreshed.data?.stateDigest ?? "";
      };
      const createUpload = (expectedStateDigest: string) =>
        initShotMediaUploadMutation.mutateAsync({
          runId,
          shotId: input.shotId,
          stage: input.stage,
          fileName: input.file.name,
          fileType: input.file.type || "application/octet-stream",
          fileSizeBytes: input.file.size,
          expectedStateDigest,
          idempotencyKey,
        });
      const init = await (async () => {
        let expectedStateDigest = await getLatestStateDigest();
        if (!expectedStateDigest) {
          throw new Error(
            "ยังโหลดสถานะช็อตล่าสุดไม่สำเร็จ กรุณารีเฟรชแล้วลองอีกครั้ง"
          );
        }
        try {
          return await createUpload(expectedStateDigest);
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (!message.includes("staged_state_drift")) throw error;
          expectedStateDigest = await getLatestStateDigest();
          if (!expectedStateDigest) throw error;
          return await createUpload(expectedStateDigest);
        }
      })();
      uploadToken = init.uploadToken;
      await putMarketplaceShotMediaToR2(
        input.file,
        init.uploadUrl,
        init.requiredHeaders
      );
      await completeShotMediaUploadMutation.mutateAsync({ uploadToken });
      setActionError(null);
      setActionNotice(`อัปโหลด${input.stage === "video" ? "วิดีโอ" : "ภาพ"}ช็อตที่ ${input.shotId} ไป R2 แล้ว`);
      await stateQuery.refetch();
    } catch (error) {
      if (uploadToken) {
        await abortShotMediaUploadMutation
          .mutateAsync({ uploadToken })
          .catch(() => undefined);
      }
      const message = error instanceof Error ? error.message : "";
      if (message.includes("staged_state_drift")) {
        await stateQuery.refetch();
        throw new Error("ข้อมูลช็อตเปลี่ยนระหว่างอัปโหลด ระบบรีเฟรชข้อมูลแล้ว กรุณาอัปโหลดอีกครั้ง");
      }
      if (message.includes("R2_MEDIA_UPLOAD_FAILED_413")) {
        throw new Error("R2 ปฏิเสธไฟล์นี้เพราะขนาดเกินขีดจำกัดของ storage");
      }
      if (error instanceof TypeError) {
        throw new Error("เชื่อมต่อ R2 เพื่ออัปโหลดไฟล์ไม่ได้ กรุณาตรวจเครือข่ายแล้วลองอีกครั้ง");
      }
      throw error;
    }
  };
  const onLanguagePlanChange = (plan: {
    summaryLanguage: "th" | "en";
    dialogueLanguage: "th" | "en";
    promptLanguage: "th" | "en";
  }) => {
    saveLanguagePlanMutation.mutate({ runId, ...plan });
  };
  const onUpdateReferenceManifest = (manifest: ReferenceManifestItem[]) => {
    return updateManifestMutation.mutateAsync({ runId, referenceManifest: manifest }).then(() => undefined);
  };
  /** Per-shot cast presence / look override
   *  (`planning/marketplace-four-character-cast/plan.md` §6) — free, so it
   *  follows the same fire-and-refetch shape as the manifest update above. */
  const onUpdateShotCast = (input: {
    shotId: number;
    castInShot?: string[];
    castLooks?: Record<
      string,
      { url: string; vdCharacterId?: string; variantLabel?: string }
    >;
  }) => {
    updateShotCastMutation.mutate({ runId, ...input });
  };
  const onUpdateShotProductReferences = (input: {
    shotId: number;
    productReferenceUrls: string[] | null;
  }) => {
    return updateShotProductReferencesMutation.mutateAsync({ runId, ...input }).then(() => undefined);
  };
  const onUpdateShotProductPreviewVideo = (input: {
    shotId: number;
    productPreviewVideoId: string | null;
  }) => {
    return updateShotProductPreviewVideoMutation.mutateAsync({ runId, ...input }).then(() => undefined);
  };
  return (
    <div className={props.className}>
      <StagedAutoReviewInitializationStatusBanner
        status={initializationStatus}
        refreshing={stateQuery.isFetching}
        onRefresh={() => void refresh()}
        retrying={retryInitializationMutation.isPending}
        onRetry={
          initializationStatus?.status === "failed"
            ? () => retryInitializationMutation.mutate({ runId })
            : undefined
        }
      />
      <StagedCheckpointReviewPanel
        runId={runId}
        state={state}
        preferredImageModel={props.preferredImageModel}
        productId={props.productId}
        productDescription={props.productDescription}
        productName={props.productName}
        productAiCategory={props.productAiCategory}
        loading={stateQuery.isLoading}
        error={
          actionError ??
          (stateQuery.error?.message
            ? friendlyActionError(stateQuery.error.message)
            : null)
        }
        notice={actionNotice}
        pending={Boolean(pendingMutation)}
        pendingAction={pendingMutation}
        onRefresh={refresh}
        onResumeAutoContinuation={onResumeAutoContinuation}
        autoContinuationResuming={resumeAutoContinuationMutation.isPending}
        onApprove={onApprove}
        onStartCreativeQc={rounds =>
          creativeQcMutation.mutate({ runId, maxImprovementRounds: rounds })
        }
        creativeQcStarting={creativeQcMutation.isPending}
        creativeQcError={creativeQcMutation.error?.message ?? null}
        onRepairCreativeQc={() => creativeQcRepairMutation.mutate({ runId })}
        onSelectCreativeQcRepair={() =>
          creativeQcSelectRepairMutation.mutate({ runId })
        }
        creativeQcRepairing={creativeQcRepairMutation.isPending}
        creativeQcRepairError={creativeQcRepairMutation.error?.message ?? null}
        onReject={onReject}
        onEdit={onEdit}
        onDetectShotPeople={onDetectShotPeople}
        onDetectAllShotPeople={onDetectAllShotPeople}
        speakerMatchBatchStatus={speakerMatchBatchStatus}
        detectingPeopleShotId={
          detectPeopleMutation.isPending
            ? (detectPeopleMutation.variables?.shotId ?? null)
            : null
        }
        onGeneratePrompt={onGeneratePrompt}
        onEditShotImage={({ shotId, instruction }) => editImageMutation.mutate({
          runId,
          shotId,
          instruction,
          idempotencyKey: uiIdempotencyKey("edit-shot-image", `${shotId}-${Date.now()}`),
        })}
        onAcceptShotImageEdit={shotId => acceptImageEditMutation.mutate({ runId, shotId })}
        onDiscardShotImageEdit={shotId => discardImageEditMutation.mutate({ runId, shotId })}
        imageEditSubmittingShotId={editImageMutation.isPending ? editImageMutation.variables?.shotId ?? null : null}
        onGenerateAndDispatch={onGenerateAndDispatch}
        onRetry={onRetry}
        onBulkGenerate={onBulkGenerate}
        onUploadShotMedia={onUploadShotMedia}
        onLanguagePlanChange={onLanguagePlanChange}
        onUpdateReferenceManifest={onUpdateReferenceManifest}
        onUpdateShotCast={onUpdateShotCast}
        onUpdateShotProductReferences={onUpdateShotProductReferences}
        onUpdateShotProductPreviewVideo={onUpdateShotProductPreviewVideo}
        onSaveRenderSettings={onSaveRenderSettings}
        onSuggestAnimationInstruction={animationInstructionMutation && runId
          ? (shotId, styleId) => animationInstructionMutation.mutateAsync({ runId, shotId, styleId })
          : undefined}
        onGenerateStoryAnimationOptions={onGenerateStoryAnimationOptions}
        onSubmitFinalRender={onSubmitFinalRender}
        onUploadOverlayImage={onUploadOverlayImage}
      />
    </div>
  );
}
