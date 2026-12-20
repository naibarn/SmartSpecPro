"""
Celery Tasks for Media Generation
Handles async image, video, and audio generation
"""

from app.core.job_task_registry import job_task_registry
from app.core.database import AsyncSessionLocal
from app.core.media_job_validators import (
    MEDIA_PIPELINE_PERMANENT_MARKER,
    MEDIA_REFERENCE_INVALID_MARKER,
    MEDIA_REFERENCE_REQUIRES_UPLOAD_MARKER,
)
from app.models.media_task import MediaTask, TaskStatus, MediaType
from app.models.user import User
from app.services.media_callback_service import retry_due_callback_events
from app.services.image_prompt_safety import validate_image_prompt_safety
from app.services.library_indexing_service import (
    process_library_index_job,
    reindex_all_library_items,
    retry_due_library_index_jobs,
)
from app.services.library_backfill_service import run_library_backfill_batch
from app.services.media_thumbnail_backfill_service import run_missing_media_thumbnail_backfill_batch
from app.services.media_debug_trace import write_media_debug_event
from app.services.job_control_plane import dispatch_python_task
from app.services.kie_submission_rate_limiter import (
    KieSubmissionDeferred,
    KieSubmissionRateLimiter,
)
from app.llm_proxy.gateway_unified import LLMGateway
from app.llm_proxy.models import (
    ImageGenerationRequest,
    VideoGenerationRequest,
    AudioGenerationRequest,
)
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from enum import Enum
from uuid import UUID, uuid4
from sqlalchemy import and_, func, or_, select, text
from typing import Any, Optional
import re
import structlog
import asyncio
import json
import shutil
import tempfile
import os
import subprocess

logger = structlog.get_logger()


def _request_control_plane_retry(error: Exception) -> None:
    """Return retry ownership to the canonical worker_jobs lifecycle.

    Media task decorators remain import-registration compatibility surfaces for
    the PostgreSQL-pull worker.  They must never ask Celery to republish a new
    delivery: the unified executor classifies this exception and records the
    next attempt in ``worker_jobs``.
    """
    from app.tasks.unified_job_task import HardTaskRetryRequested

    raise HardTaskRetryRequested() from error


def _feature_186_postgres_pull_enabled() -> bool:
    """Whether canonical worker_jobs owns media job recovery."""
    return True


def _feature_186_hard_cutover_enabled() -> bool:
    """Whether canonical control-plane recovery owns media jobs."""
    return True


def _feature_186_external_context() -> dict[str, str]:
    """Persist the canonical identity needed by a later provider poll task."""
    if not _feature_186_postgres_pull_enabled():
        return {}
    try:
        from app.services.job_execution_context import current_canonical_job

        current = current_canonical_job()
    except Exception:
        current = None
    if current is None:
        return {}
    job_id, attempt_id = current
    return {"canonicalJobId": job_id, "attemptId": attempt_id}


def _mark_one_shot_poll_complete(result: Any) -> Any:
    """Mark a successful non-terminal provider check as a completed attempt.

    The provider/media record remains processing and has already durably
    scheduled its next poll. The queue attempt itself is finished.
    """
    if not isinstance(result, dict):
        return result
    status = str(result.get("status") or "").strip().lower()
    if status in {"processing", "submitted", "waiting_external"}:
        return {**result, "_controlPlaneAction": "complete_attempt"}
    return result


def _feature_186_current_tenant_id() -> str | None:
    """Use the tenant bound to the canonical job for follow-up work."""
    if not _feature_186_postgres_pull_enabled():
        return None
    try:
        from app.services.job_execution_context import current_tenant_id

        tenant_id = current_tenant_id()
    except Exception:
        tenant_id = None
    normalized = str(tenant_id or "").strip()
    return normalized or None


def _feature_186_required_media_poll_tenant(task_name: str) -> str:
    tenant_id = _feature_186_current_tenant_id()
    if not tenant_id:
        raise ValueError(f"MEDIA_POLL_CANONICAL_TENANT_REQUIRED:{task_name}")
    return tenant_id


def _feature_186_external_metadata(result_data: Any) -> dict[str, str] | None:
    metadata = _coerce_json_dict(result_data).get("feature_186_external")
    if not isinstance(metadata, dict):
        return None
    job_id = str(metadata.get("canonicalJobId") or "").strip()
    attempt_id = str(metadata.get("attemptId") or "").strip()
    return {"canonicalJobId": job_id, "attemptId": attempt_id} if job_id and attempt_id else None


async def _settle_feature_186_external(
    *,
    db: Any,
    task: MediaTask,
    provider: str,
    result_available: bool,
    error: str | None = None,
) -> None:
    """Settle the canonical waiting job after the domain row is committed.

    The MediaTask row remains the domain result source. The control-plane
    reference deliberately points to that row, so provider URLs are not
    promoted into canonical durable job data.
    """
    metadata = _feature_186_external_metadata(task.result_data)
    if metadata is None:
        return
    from app.services.job_control_plane import JobControlPlaneClient

    operation_key = (
        f"provider:{metadata['canonicalJobId']}:{metadata['attemptId']}:{provider}:generate"
    )
    client = JobControlPlaneClient()
    try:
        if result_available:
            completed = client.complete_external(
                metadata["canonicalJobId"],
                f"media-task:{task.id}",
                operation_key,
            )
            if not completed:
                logger.warning("feature_186_external_settlement_not_applied", task_id=task.id)
            return
        client.fail_external_wait(
            metadata["canonicalJobId"],
            (error or "provider_task_failed")[:500],
            operator_review_required=False,
            operation_key=operation_key,
        )
    except Exception as settlement_error:
        # The domain result is already committed. Keep a durable marker for a
        # later settlement sweep rather than turning a control-plane outage
        # into a false provider failure or losing the completion evidence.
        task.result_data = _merge_task_result_data(
            task.result_data,
            {
                "feature_186_external_settlement": {
                    "state": "pending",
                    "canonicalJobId": metadata["canonicalJobId"],
                    "operationKey": operation_key,
                    "lastError": str(settlement_error)[:500],
                },
            },
        )
        try:
            await db.commit()
        except Exception:
            logger.warning("feature_186_external_settlement_marker_failed", task_id=task.id)
        logger.warning("feature_186_external_settlement_pending", task_id=task.id)


def _run_async(coro):
    """
    Safely run async coroutine in Celery worker context.
    Reuses the existing event loop if available, or creates a persistent one.

    This prevents "Event loop is closed" errors that occur when using asyncio.run()
    repeatedly in Celery workers. asyncio.run() creates and closes loops, which
    causes state corruption. This function maintains a persistent loop for the
    worker process lifetime.
    """
    try:
        loop = asyncio.get_running_loop()
        # Already in async context — should not happen in Celery prefork workers
        raise RuntimeError("Already in async context - cannot run nested async")
    except RuntimeError as e:
        if "Already in async context" in str(e):
            raise
        # No running loop - this is expected in Celery workers

    try:
        # Try to get the existing event loop
        loop = asyncio.get_event_loop()
        if loop.is_closed():
            # Loop was closed (e.g., by previous asyncio.run() call)
            # Create a new one and set it as the current loop
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
    except RuntimeError:
        # No event loop exists at all - create one
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)

    # Run the coroutine to completion WITHOUT closing the loop
    # The loop will persist for subsequent tasks in this worker process
    return loop.run_until_complete(coro)


def _make_json_safe(value: Any) -> Any:
    """Convert provider payloads into JSON-serializable primitives."""
    if value is None or isinstance(value, (str, int, float, bool)):
        return value

    if isinstance(value, Decimal):
        try:
            if value == value.to_integral_value():
                return int(value)
            return float(value)
        except Exception:
            return str(value)

    if isinstance(value, (datetime,)):
        return value.isoformat()

    if isinstance(value, UUID):
        return str(value)

    if isinstance(value, Enum):
        return _make_json_safe(value.value)

    if isinstance(value, dict):
        return {str(key): _make_json_safe(item) for key, item in value.items()}

    if isinstance(value, (list, tuple, set)):
        return [_make_json_safe(item) for item in value]

    model_dump = getattr(value, "model_dump", None)
    if callable(model_dump):
        try:
            return _make_json_safe(model_dump())
        except Exception:
            return str(value)

    to_dict = getattr(value, "dict", None)
    if callable(to_dict):
        try:
            return _make_json_safe(to_dict())
        except Exception:
            return str(value)

    return str(value)


def _merge_task_result_data(
    existing: Any,
    patch: dict[str, Any],
    *,
    remove_keys: tuple[str, ...] = (),
) -> dict[str, Any]:
    """Merge task.result_data safely while allowing selected keys to be removed."""
    merged = dict(existing) if isinstance(existing, dict) else {}
    for key in remove_keys:
        merged.pop(key, None)
    merged.update(patch)
    return _make_json_safe(merged)


def _enum_value_or_str(value: Any) -> Optional[str]:
    """Return the persisted string value for SQLAlchemy enum-or-string columns."""
    if value is None:
        return None
    return value.value if hasattr(value, "value") else str(value)


def _has_wavespeed_terminal_state_bug(error_message: Any) -> bool:
    if not isinstance(error_message, str):
        return False
    return "has no attribute 'value'" in error_message.lower()


def _is_recoverable_wavespeed_failure(
    task: MediaTask,
    submission: Any,
) -> bool:
    if _enum_value_or_str(task.status) != TaskStatus.FAILED.value:
        return False
    if not isinstance(submission, dict) or submission.get("provider") != "wavespeed_ai":
        return False
    provider_task_id = str(task.task_id or submission.get("provider_task_id") or "").strip()
    if not provider_task_id:
        return False
    return _has_wavespeed_terminal_state_bug(task.error_message)


MAGNIFIC_IMAGE_POLL_POLICY = {
    "initial": 2,
    "base": 3,
    "max": 20,
    "timeout": 15 * 60,
}
MAGNIFIC_VIDEO_POLL_POLICY = {
    "initial": 5,
    "base": 10,
    "max": 60,
    "timeout": 60 * 60,
}
MAGNIFIC_UPSCALER_POLL_POLICY = {
    "initial": 10,
    "base": 20,
    "max": 90,
    "timeout": 90 * 60,
}


def _is_magnific_task(task: MediaTask, submission: Any = None) -> bool:
    if isinstance(submission, dict) and submission.get("provider") == "magnific":
        return True
    return str(task.model or "").strip().lower().startswith("magnific/")


def _get_magnific_poll_policy(model_id: str) -> dict[str, int]:
    if str(model_id or "").strip().lower() == "magnific/video-upscaler-precision":
        return MAGNIFIC_UPSCALER_POLL_POLICY
    if str(model_id or "").strip().lower().startswith("magnific/") and "video" in str(model_id or "").lower():
        return MAGNIFIC_VIDEO_POLL_POLICY
    return MAGNIFIC_IMAGE_POLL_POLICY


def _next_magnific_poll_delay(model_id: str, previous_delay: int | None = None, retry_after: int | None = None) -> int:
    policy = _get_magnific_poll_policy(model_id)
    if retry_after and retry_after > 0:
        return min(int(retry_after), policy["max"])
    if not previous_delay or previous_delay <= 0:
        return policy["initial"]
    return min(max(policy["base"], previous_delay * 2), policy["max"])


def _build_magnific_submission_record(
    *,
    provider_task_id: str | None,
    model_id: str,
    media_type: str,
    request_data: dict[str, Any],
) -> dict[str, Any]:
    from app.llm_proxy.providers.magnific_provider import MagnificProvider

    spec = MagnificProvider.MODEL_SPECS.get(model_id)
    endpoint = spec.endpoint if spec else None
    extra_params = request_data.get("extra_params") if isinstance(request_data.get("extra_params"), dict) else {}
    return _make_json_safe({
        "provider": "magnific",
        "provider_model_id": model_id,
        "provider_task_id": provider_task_id,
        "submit_endpoint": endpoint,
        "status_endpoint": f"{endpoint}/{{taskId}}" if endpoint else None,
        "dispatch_mode": spec.dispatch_mode if spec else "async-polling",
        "media_type": media_type,
        "pricing_snapshot": {
            "reserved_credits": extra_params.get("__reserved_credits"),
            "reserved_resolution": extra_params.get("__reserved_resolution"),
            "reserved_duration": extra_params.get("__reserved_duration"),
        },
        "sanitized_submission": {
            "prompt_length": len(str(request_data.get("prompt") or "")),
            "has_negative_prompt": bool(request_data.get("negative_prompt") or extra_params.get("negative_prompt")),
            "reference_image_count": len(request_data.get("reference_image_urls") or []),
            "reference_video_count": len(request_data.get("reference_video_urls") or ([] if not request_data.get("reference_video_url") else [request_data.get("reference_video_url")])),
            "resolution": request_data.get("resolution") or extra_params.get("resolution"),
            "duration": request_data.get("duration") or extra_params.get("duration"),
        },
    })


async def _rehost_provider_result_url(
    *,
    user_id: str | int,
    task_id: str,
    result_url: str,
    media_type: str,
) -> dict[str, Any]:
    from app.services.media_pipeline import (
        download_media,
        extract_metadata,
        generate_thumbnail,
        upload_to_r2,
    )

    tmp_dir = tempfile.mkdtemp(prefix=f"magnific_rehost_{task_id}_")
    try:
        file_path, file_size, content_type = await download_media(result_url, tmp_dir)
        thumb_path = await generate_thumbnail(file_path, media_type, tmp_dir)
        metadata = await extract_metadata(file_path, media_type)
        r2_info = await upload_to_r2(str(user_id), task_id, file_path, thumb_path, media_type)
        return _make_json_safe({
            "result_url": r2_info["result_url"],
            "thumbnail_url": r2_info.get("thumbnail_url"),
            "r2_keys": {
                "result": r2_info.get("result_key"),
                "thumbnail": r2_info.get("thumbnail_key"),
            },
            "metadata": {
                **metadata,
                "downloaded_content_type": content_type,
                "downloaded_file_size_bytes": file_size,
            },
        })
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


async def _extract_clip_qc_frames_async(
    *,
    source_url: str,
    positions: list[float],
    max_frames: int,
    user_id: str | int,
    task_id: str,
) -> dict[str, Any]:
    """Extract bounded clip samples on the media worker and rehost to R2.

    This deliberately runs one ffmpeg process at a time. Video QC is advisory
    and must not contend with the render workers or turn a malformed clip into
    an unbounded subprocess fan-out.
    """
    from app.services.media_pipeline import download_media, _ffprobe_metadata
    from app.services.generation.r2_storage import get_r2_storage

    normalized_positions = [
        max(0.0, min(1.0, float(position)))
        for position in positions[:max_frames]
    ] or [0.10, 0.40, 0.70, 0.95]
    tmp_dir = tempfile.mkdtemp(prefix=f"vertical_drama_clip_qc_{task_id}_")
    try:
        video_path, _, _ = await download_media(source_url, tmp_dir)
        probe = await asyncio.to_thread(_ffprobe_metadata, video_path)
        duration = max(0.0, float(probe.get("duration_seconds") or 0.0))
        r2 = get_r2_storage()
        samples: list[dict[str, Any]] = []
        for index, position in enumerate(normalized_positions):
            seek_time = duration * position if duration > 0 else 0.0
            frame_path = os.path.join(tmp_dir, f"sample-{index}.jpg")
            command = [
                "ffmpeg", "-y", "-ss", f"{seek_time:.3f}", "-i", video_path,
                "-frames:v", "1", "-q:v", "3", frame_path,
            ]
            try:
                await asyncio.to_thread(
                    subprocess.run,
                    command,
                    capture_output=True,
                    timeout=30,
                    check=True,
                )
                def _read_frame_bytes() -> bytes:
                    with open(frame_path, "rb") as frame_file:
                        return frame_file.read()

                frame_bytes = await asyncio.to_thread(_read_frame_bytes)
                key = f"temp/vertical-drama/clip-qc/{user_id}/{task_id}/sample-{index}.jpg"
                public_url = await r2.upload_bytes(frame_bytes, key, content_type="image/jpeg")
                samples.append({
                    "index": index,
                    "position": position,
                    "url": public_url,
                })
            except Exception as exc:
                logger.warning(
                    "extract_clip_qc_frame_failed",
                    task_id=task_id,
                    index=index,
                    position=position,
                    error=str(exc),
                )
        if not samples:
            raise RuntimeError("ffmpeg did not produce any clip QC samples")
        return {
            "status": "completed",
            "task_id": task_id,
            "samples": samples,
            "duration_seconds": duration,
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@job_task_registry.task(bind=True, max_retries=1)
def extract_clip_qc_frames(
    self,
    source_url: str,
    positions: list[float] | None = None,
    max_frames: int = 6,
    user_id: str | int = "0",
):
    """Feature 137 P3: bounded sequential clip sampling for identity QA."""
    task_id = str(self.request.id)
    try:
        return _run_async(
            _extract_clip_qc_frames_async(
                source_url=source_url,
                positions=positions or [0.10, 0.40, 0.70, 0.95],
                max_frames=max(1, min(int(max_frames), 6)),
                user_id=user_id,
                task_id=task_id,
            )
        )
    except Exception as exc:
        logger.warning("extract_clip_qc_frames_failed", task_id=task_id, error=str(exc))
        if self.request.retries < self.max_retries:
            _request_control_plane_retry(exc)
        return {
            "status": "samples_unavailable",
            "task_id": task_id,
            "warning": str(exc)[:500],
            "samples": [],
        }


async def _mark_task_retrying_async(task_id: str, error: Exception, retry_after_seconds: int) -> None:
    """Move a task back to a non-terminal state while worker_jobs retries it."""
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MediaTask).filter(MediaTask.id == task_id)
        )
        task = result.scalar_one_or_none()
        if task is None:
            return

        task.status = TaskStatus.PENDING
        prefix = "Queue check" if isinstance(error, KieSubmissionDeferred) else "Retry"
        task.error_message = f"{prefix} scheduled in {retry_after_seconds}s: {str(error)}"
        task.completed_at = None
        task.result_data = _merge_task_result_data(
            task.result_data,
            {
                "retry": {
                    "scheduled": True,
                    "retry_after_seconds": retry_after_seconds,
                    "next_retry_at": (datetime.now(timezone.utc) + timedelta(seconds=retry_after_seconds)).isoformat(),
                    "last_error": str(error),
                    "error_type": type(error).__name__,
                    "code": getattr(error, "code", None),
                },
                **({"last_generation_error": str(error)} if not isinstance(error, KieSubmissionDeferred) else {}),
            },
            remove_keys=("failure",),
        )
        await db.commit()


async def _mark_task_failed_async(task_id: str, error: Exception) -> None:
    """Persist terminal failure only after retries are exhausted."""
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MediaTask).filter(MediaTask.id == task_id)
        )
        task = result.scalar_one_or_none()
        if task is None:
            return

        task.status = TaskStatus.FAILED
        task.error_message = str(error)
        task.completed_at = datetime.utcnow()
        task.result_data = _merge_task_result_data(
            task.result_data,
            {
                "failure": {
                    "error": str(error),
                    "error_type": type(error).__name__,
                },
            },
            remove_keys=("retry",),
        )
        await db.commit()


async def _get_media_task_owner_id_async(task_id: str) -> int | str | None:
    async with AsyncSessionLocal() as db:
        result = await db.execute(select(MediaTask.user_id).where(MediaTask.id == task_id))
        return result.scalar_one_or_none()


def _is_non_retryable_media_error(error: Exception) -> bool:
    """Return true for provider refusals that another Celery retry cannot fix."""
    message = str(error).lower()
    if not message:
        return False
    permanent_markers = (
        # Application-side safety contract failures are deterministic input
        # errors. Retrying the same request cannot repair a stale/malformed
        # marker and only keeps the cover task pending while consuming worker
        # capacity.
        "image prompt safety review is required",
        "image prompt safety review marker is invalid",
        "image prompt safety review skill is invalid",
        "image prompt safety review mode is invalid",
        "image prompt safety review skill and mode do not match",
        "image prompt was blocked by the image safety skill",
        "kie_reference_image_access_failed",
        "kie_reference_video_access_failed",
        "kie_reference_image_invalid_data_url",
        "kie_reference_video_invalid_data_url",
        "kie_reference_image_invalid_content",
        "kie_reference_video_invalid_content",
        "kie_reference_image_too_large",
        "kie_reference_video_too_large",
        "kie_reference_image_empty",
        "kie_reference_video_empty",
        "kie_reference_image_unsupported_type",
        "kie_reference_video_unsupported_type",
        MEDIA_REFERENCE_REQUIRES_UPLOAD_MARKER.lower(),
        MEDIA_REFERENCE_INVALID_MARKER.lower(),
        MEDIA_PIPELINE_PERMANENT_MARKER.lower(),
        "kie_image_admission_timeout",
        "content policy",
        "safety policy",
        "safety filter",
        "safety system",
        "content was flagged",
        "flagged by the safety",
        "moderation",
        "content moderation",
        "prohibited",
        "disallowed",
        "not allowed",
        "violat",
        "nsfw",
        "invalid prompt",
        "prompt exceeds maximum length",
        "prompt is too long",
        "prompt too long",
        "maximum prompt length",
        "file type not supported",
        "invalid voice parameter",
        "insufficient credits",
        "credits insufficient",
        "not enough credits",
        "current balance",
        "insufficient corporate funds",
        "kie_provider_billing_rejected",
        "sensitive content",
    )
    if any(marker in message for marker in permanent_markers):
        return True
    return ("we're so sorry" in message or "we are so sorry" in message) and "prompt" in message


def _is_retryable_media_download_error(error: Exception) -> bool:
    """Classify transient result/reference downloads without parsing provider prose."""
    import httpx

    if isinstance(error, (httpx.TimeoutException, httpx.RequestError)):
        return True
    if isinstance(error, httpx.HTTPStatusError):
        status_code = error.response.status_code
        return status_code in {408, 425, 429} or status_code >= 500
    message = str(error).lower()
    return any(
        marker in message
        for marker in (
            "kie_reference_image_download_failed",
            "kie_reference_video_download_failed",
            "media_result_download_retryable",
        )
    )


def _is_retryable_kie_image_fetch_failure(message: str) -> bool:
    """Return true only for Kie reference-fetch failures that may recover later."""
    normalized = str(message or "").lower()
    return any(
        marker in normalized
        for marker in (
            "image fetch failed",
            "could not fetch image",
            "failed to fetch image",
        )
    )


KIE_IMAGE_PROVIDER_MAX_RETRIES = max(
    0,
    int(os.getenv("KIE_IMAGE_PROVIDER_MAX_RETRIES", "3")),
)
KIE_IMAGE_PROVIDER_RETRY_DELAYS_SECONDS = (15, 30, 60)
# `media_tasks.celery_task_id` is varchar(36). Keep the claim identifier
# inside that column's contract while retaining a recognizable claim prefix.
KIE_IMAGE_RETRY_CLAIM_PREFIX = "kr:"


def _kie_image_provider_retry_delay(retry_number: int) -> int:
    """Return the delay before retry number 1..N, capped at the last policy step."""
    index = max(1, int(retry_number)) - 1
    return KIE_IMAGE_PROVIDER_RETRY_DELAYS_SECONDS[
        min(index, len(KIE_IMAGE_PROVIDER_RETRY_DELAYS_SECONDS) - 1)
    ]


def _is_kie_image_retry_claim(task: Any) -> bool:
    """Identify a pending task reserved for a delayed provider retry."""
    claim = getattr(task, "celery_task_id", None)
    if not isinstance(claim, str) or not claim.startswith(KIE_IMAGE_RETRY_CLAIM_PREFIX):
        return False
    polling = _coerce_json_dict(getattr(task, "result_data", None)).get("polling")
    return isinstance(polling, dict) and polling.get("state") == "retry_scheduled"


def _is_openai_policy_media_error(error: Exception | str) -> bool:
    """Return true for user-input content-policy refusals, not system faults."""
    message = str(error).lower()
    policy_markers = (
        "content policy",
        "content policies",
        "safety policy",
        "safety filter",
        "safety system",
        "content was flagged",
        "flagged by the safety",
        "moderation",
        "content moderation",
        "prohibited",
        "disallowed",
        "not allowed",
        "violat",
        "nsfw",
        "sensitive content",
    )
    return any(marker in message for marker in policy_markers)


def _extract_model_query_endpoint(config_json: Any) -> Optional[str]:
    """Extract model-specific status/query endpoint from configJson."""
    if not config_json:
        return None

    cfg = config_json
    if isinstance(cfg, str):
        try:
            cfg = json.loads(cfg)
        except json.JSONDecodeError:
            return None

    if not isinstance(cfg, dict):
        return None

    endpoint = (
        cfg.get("apiQueryEndpoint")
        or cfg.get("queryEndpoint")
        or cfg.get("statusEndpoint")
        or cfg.get("apiStatusEndpoint")
    )
    if isinstance(endpoint, str) and endpoint.strip():
        return endpoint.strip()
    return None


def _normalize_kie_task_state(status_response: dict) -> tuple[str, str]:
    """Normalize provider state to one of: success, fail, processing, unknown."""
    if not isinstance(status_response, dict):
        return "unknown", ""

    data = status_response.get("data", {})
    if not isinstance(data, dict):
        data = {}

    def _normalize_success_flag(value: Any) -> Any:
        if isinstance(value, bool):
            return int(value)
        if isinstance(value, str):
            normalized = value.strip().lower()
            if normalized.isdigit():
                return int(normalized)
            if normalized == "true":
                return 1
            if normalized == "false":
                return 0
        return value

    raw_state = str(
        status_response.get("state", "")
        or data.get("state", "")
        or status_response.get("status", "")
        or data.get("status", "")
        or (data.get("response", {}) if isinstance(data.get("response"), dict) else {}).get("state", "")
        or (data.get("response", {}) if isinstance(data.get("response"), dict) else {}).get("status", "")
        or (data.get("taskResult", {}) if isinstance(data.get("taskResult"), dict) else {}).get("state", "")
        or (data.get("taskResult", {}) if isinstance(data.get("taskResult"), dict) else {}).get("status", "")
    ).strip().lower()

    provider_failure_code = data.get("failCode") or data.get("errorCode")
    provider_failure_message = data.get("failMsg") or data.get("errorMessage")
    if raw_state in {"fail", "failed", "error", "cancelled", "canceled"}:
        return "fail", raw_state
    if provider_failure_code or provider_failure_message:
        return "fail", "provider_error"

    success_flag = _normalize_success_flag(data.get("successFlag"))
    if success_flag == 1:
        return "success", "successflag_1"
    if success_flag in (2, 3):
        return "fail", f"successflag_{success_flag}"
    if success_flag == 0:
        return "processing", "successflag_0"

    if raw_state in {"success", "completed", "complete", "done", "finished", "finish"}:
        result_url = _extract_first_kie_result_url(status_response)
        return "success", "result_url" if result_url else raw_state

    result_url = _extract_first_kie_result_url(status_response)
    if result_url:
        return "success", "result_url"

    complete_time = data.get("completeTime") or data.get("complete_time")
    if complete_time:
        return "success", "complete_time"

    if raw_state in {"pending", "processing", "running", "created", "queued", "queueing", "in_progress", "in-progress"}:
        return "processing", raw_state
    if raw_state:
        return "unknown", raw_state

    code = status_response.get("code")
    if isinstance(code, int) and code != 200:
        msg = str(status_response.get("msg") or status_response.get("message") or "").lower()
        if any(x in msg for x in ("null", "not found", "not success", "processing", "pending")):
            return "processing", msg or f"code_{code}"
        return "fail", msg or f"code_{code}"

    return "unknown", ""


def _extract_kie_failure_message(status_response: dict) -> str:
    """Extract a provider failure message without treating top-level msg=success as an error."""
    if not isinstance(status_response, dict):
        return "Unknown error from provider"

    data = status_response.get("data", {})
    if not isinstance(data, dict):
        data = {}

    def _message_from(value: Any) -> Optional[str]:
        if isinstance(value, str):
            text = value.strip()
            if text and text.lower() not in {"success", "ok"}:
                return text
            return None
        if isinstance(value, dict):
            for key in ("message", "detail", "error", "errorMessage", "msg"):
                nested = _message_from(value.get(key))
                if nested:
                    return nested
        return None

    for candidate in (
        data.get("failMsg"),
        data.get("errorMessage"),
        data.get("error"),
        data.get("message"),
        data.get("msg"),
        status_response.get("failMsg"),
        status_response.get("error"),
        status_response.get("message"),
        status_response.get("msg"),
    ):
        message = _message_from(candidate)
        if message:
            return message

    error_code = data.get("errorCode") or status_response.get("errorCode")
    if error_code not in (None, ""):
        return f"Provider error code: {error_code}"
    return "Unknown error from provider"


def _normalize_byteplus_task_state(status_response: dict) -> tuple[str, str]:
    """Normalize BytePlus task status to internal state.

    Returns a (normalized_state, raw_status) tuple where normalized_state is
    one of: 'success', 'fail', 'processing', 'unknown'.

    BytePlus status values: succeeded, failed, cancelled, queued, processing.
    """
    raw_status = status_response.get("status", "")
    if raw_status == "succeeded":
        return "success", "succeeded"
    if raw_status in ("failed", "cancelled"):
        return "fail", raw_status
    if raw_status in ("queued", "processing"):
        return "processing", raw_status
    return "unknown", raw_status


def _extract_byteplus_result_url(status_response: dict) -> Optional[str]:
    """Extract result URL from BytePlus task status response.

    Iterates over status_response['content'] items. Returns the first URL found
    in a 'video_url' or 'image_url' item that starts with 'http'. Returns None
    if no valid URL is found.
    """
    for item in status_response.get("content", []):
        item_type = item.get("type")
        if item_type == "video_url":
            url = item.get("video_url", {}).get("url", "")
            if url.startswith("http"):
                return url
        elif item_type == "image_url":
            url = item.get("image_url", {}).get("url", "")
            if url.startswith("http"):
                return url
    return None


def _extract_url_from_value(value: Any) -> Optional[str]:
    """Extract a media URL from common provider response value shapes."""
    if isinstance(value, str) and value.startswith("http"):
        return value

    if isinstance(value, dict):
        for key in ("url", "image_url", "video_url", "audio_url", "imageUrl", "videoUrl", "audioUrl", "result_url"):
            candidate = value.get(key)
            if isinstance(candidate, str) and candidate.startswith("http"):
                return candidate

    return None


def _extract_first_kie_result_url(status_response: dict) -> Optional[str]:
    """Extract the first result URL from known Kie response shapes."""
    if not isinstance(status_response, dict):
        return None

    data = status_response.get("data", {})
    if not isinstance(data, dict):
        data = {}

    result_json = data.get("resultJson")
    if isinstance(result_json, str):
        try:
            result_json = json.loads(result_json)
        except json.JSONDecodeError:
            result_json = {}
    if isinstance(result_json, dict):
        result_urls = result_json.get("resultUrls")
        if isinstance(result_urls, list):
            for item in result_urls:
                url = _extract_url_from_value(item)
                if url:
                    return url
        url = _extract_url_from_value(result_json)
        if url:
            return url

    task_result = data.get("taskResult")
    if isinstance(task_result, dict):
        for key in ("images", "videos", "audios", "files", "outputs", "resultUrls"):
            items = task_result.get(key)
            if isinstance(items, list):
                for item in items:
                    url = _extract_url_from_value(item)
                    if url:
                        return url
            elif items is not None:
                url = _extract_url_from_value(items)
                if url:
                    return url
        url = _extract_url_from_value(task_result)
        if url:
            return url

    provider_response = data.get("response")
    if isinstance(provider_response, dict):
        result_urls = provider_response.get("resultUrls") or provider_response.get("urls")
        if isinstance(result_urls, list):
            for item in result_urls:
                url = _extract_url_from_value(item)
                if url:
                    return url
        url = _extract_url_from_value(provider_response)
        if url:
            return url

    output = data.get("output")
    if isinstance(output, list):
        for item in output:
            url = _extract_url_from_value(item)
            if url:
                return url
    elif output is not None:
        url = _extract_url_from_value(output)
        if url:
            return url

    url = _extract_url_from_value(data)
    if url:
        return url
    return _extract_url_from_value(status_response)


def _coerce_json_dict(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return dict(value)
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError:
            return {}
        return dict(parsed) if isinstance(parsed, dict) else {}
    return {}


def _normalize_utc_datetime(value: Any) -> Optional[datetime]:
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _get_wavespeed_poll_age_seconds(task: MediaTask) -> float:
    anchor = _normalize_utc_datetime(task.started_at) or _normalize_utc_datetime(task.created_at)
    if anchor is None:
        return 0.0
    return max(0.0, (datetime.now(timezone.utc) - anchor).total_seconds())


def _get_wavespeed_requested_duration(
    request_data: dict[str, Any],
    submission: dict[str, Any],
) -> int:
    request_summary = submission.get("request_summary")
    if isinstance(request_summary, dict):
        requested_duration = request_summary.get("requested_duration") or request_summary.get("duration")
        if isinstance(requested_duration, (int, float)) and requested_duration > 0:
            return int(requested_duration)
        if isinstance(requested_duration, str) and requested_duration.strip().isdigit():
            return int(requested_duration.strip())

    raw_duration = request_data.get("duration")
    if isinstance(raw_duration, (int, float)) and raw_duration > 0:
        return int(raw_duration)

    extra_params = request_data.get("extra_params")
    if isinstance(extra_params, dict):
        extra_duration = extra_params.get("duration") or extra_params.get("seconds")
        if isinstance(extra_duration, (int, float)) and extra_duration > 0:
            return int(extra_duration)
        if isinstance(extra_duration, str) and extra_duration.strip().isdigit():
            return int(extra_duration.strip())

    return 5


def _enqueue_wavespeed_poll(task_id: str, delay_seconds: int) -> None:
    tenant_id = _feature_186_required_media_poll_tenant(poll_wavespeed_video_task.name)
    dispatch_python_task(
        poll_wavespeed_video_task.name,
        args=[task_id],
        countdown=max(0, int(delay_seconds)),
        tenant_id=tenant_id,
        idempotency_key=f"media:poll:wavespeed:{task_id}:{int(delay_seconds)}",
        correlation_id=f"media:poll:wavespeed:{task_id}",
        legacy_task=poll_wavespeed_video_task,
        admission_mode="durable_queue",
    )


def _enqueue_magnific_poll(task_id: str, delay_seconds: int) -> None:
    tenant_id = _feature_186_required_media_poll_tenant(poll_magnific_media_task.name)
    dispatch_python_task(
        poll_magnific_media_task.name,
        args=[task_id],
        countdown=max(0, int(delay_seconds)),
        tenant_id=tenant_id,
        idempotency_key=f"media:poll:magnific:{task_id}:{int(delay_seconds)}",
        correlation_id=f"media:poll:magnific:{task_id}",
        legacy_task=poll_magnific_media_task,
        admission_mode="durable_queue",
    )


KIE_IMAGE_POLL_INITIAL_SECONDS = max(
    1,
    int(os.getenv("KIE_IMAGE_POLL_INITIAL_SECONDS", "2")),
)
KIE_IMAGE_CALLBACK_FALLBACK_SECONDS = min(
    600,
    max(30, int(os.getenv("KIE_IMAGE_CALLBACK_FALLBACK_SECONDS", "120"))),
)
KIE_IMAGE_POLL_MAX_SECONDS = max(
    KIE_IMAGE_POLL_INITIAL_SECONDS,
    int(os.getenv("KIE_IMAGE_POLL_MAX_SECONDS", "30")),
)
# Keep the old setting as the soft-deadline compatibility knob.  A provider
# task can legitimately outlive the local worker's first polling window (Kie
# image-to-image jobs have been observed to complete after ~13 minutes), so a
# soft deadline must not turn a still-running provider job into a permanent
# failure.
KIE_IMAGE_POLL_SOFT_TIMEOUT_SECONDS = max(
    60,
    int(
        os.getenv(
            "KIE_IMAGE_POLL_SOFT_TIMEOUT_SECONDS",
            os.getenv("KIE_IMAGE_POLL_TIMEOUT_SECONDS", "600"),
        )
    ),
)
KIE_IMAGE_POLL_HARD_TIMEOUT_SECONDS = max(
    KIE_IMAGE_POLL_SOFT_TIMEOUT_SECONDS,
    int(os.getenv("KIE_IMAGE_POLL_HARD_TIMEOUT_SECONDS", "1800")),
)
# Existing imports/tests and deployments may still refer to this name.
KIE_IMAGE_POLL_TIMEOUT_SECONDS = KIE_IMAGE_POLL_SOFT_TIMEOUT_SECONDS
KIE_IMAGE_TIMEOUT_ERROR = "Kie.ai image polling timed out"
_kie_image_poll_rate_limiter = KieSubmissionRateLimiter(
    max_requests=int(os.getenv("KIE_IMAGE_POLLS_PER_WINDOW", "60")),
    window_seconds=int(os.getenv("KIE_IMAGE_POLL_WINDOW_SECONDS", "10")),
    key="rate_limit:kie_ai:image_polls",
)


def _enqueue_kie_image_poll(
    task_id: str,
    delay_seconds: int,
    *,
    reconciliation_only: bool = False,
) -> None:
    tenant_id = _feature_186_required_media_poll_tenant(poll_kie_image_task.name)
    parent = _feature_186_external_context()
    occurrence = ":".join(
        (parent.get("canonicalJobId", ""), parent.get("attemptId", ""))
    ) or str(uuid4())
    dispatch_python_task(
        poll_kie_image_task.name,
        args=[task_id],
        kwargs={"reconciliation_only": True} if reconciliation_only else None,
        countdown=max(0, int(delay_seconds)),
        tenant_id=tenant_id,
        idempotency_key=f"media:poll:kie:{task_id}:{occurrence}",
        correlation_id=f"media:poll:kie:{task_id}",
        legacy_task=poll_kie_image_task,
        # This is continuation work for a provider task that has already been
        # accepted (and potentially charged). It must remain durable even when
        # new provider submissions are at their admission limit.
        admission_mode="durable_queue",
    )


async def _release_kie_image_retry_claim_and_dispatch_async(
    task_id: str,
    user_id: int | str,
    retry_claim: str,
) -> dict[str, Any]:
    """Release a delayed-retry claim, then admit the user's next image slot."""
    released = False
    async with AsyncSessionLocal() as db:
        await db.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
            {"lock_key": f"kie-image-user:{user_id}"},
        )
        result = await db.execute(
            select(MediaTask).where(MediaTask.id == task_id).with_for_update()
        )
        task = result.scalar_one_or_none()
        if (
            task is not None
            and str(task.user_id) == str(user_id)
            and task.celery_task_id == retry_claim
        ):
            result_data = _coerce_json_dict(task.result_data)
            polling = result_data.get("polling")
            retry_state = polling.get("state") if isinstance(polling, dict) else None
            recoverable_failed_retry = (
                task.status == TaskStatus.FAILED.value
                and retry_state == "retry_ready"
                and str(task.error_message or "").startswith("EXTERNAL_WAIT_TIMEOUT:")
            )
            if not (
                task.status == TaskStatus.PENDING.value
                and retry_state in {"retry_scheduled", "retry_ready"}
            ) and not recoverable_failed_retry:
                return {"status": "noop", "task_id": task_id}
            task.status = TaskStatus.PENDING.value
            task.celery_task_id = None
            task.error_message = None
            task.completed_at = None
            if isinstance(polling, dict):
                result_data["polling"] = {
                    **polling,
                    "state": "retry_ready",
                    "retry_ready_at": datetime.now(timezone.utc).isoformat(),
                }
            task.result_data = _make_json_safe(result_data)
            await db.commit()
            released = True

    if not released:
        return {"status": "noop", "task_id": task_id}
    return await _dispatch_pending_image_tasks_async(user_id)


@job_task_registry.task
def dispatch_kie_image_retry(task_id: str, user_id: int | str, retry_claim: str):
    """Wake one delayed Kie image retry and pass it through the fair dispatcher."""
    return _run_async(
        _release_kie_image_retry_claim_and_dispatch_async(
            task_id,
            user_id,
            retry_claim,
        )
    )


def _enqueue_kie_image_retry(
    task_id: str,
    user_id: int | str,
    retry_claim: str,
    delay_seconds: int,
) -> None:
    dispatch_python_task(
        dispatch_kie_image_retry.name,
        args=[task_id, user_id, retry_claim],
        countdown=max(1, int(delay_seconds)),
        tenant_id=os.getenv("FEATURE_186_SYSTEM_TENANT_ID"),
        idempotency_key=f"media:retry:kie:{task_id}:{retry_claim}",
        correlation_id=f"media:retry:kie:{task_id}",
        legacy_task=dispatch_kie_image_retry,
    )


def _image_request_from_task(task: MediaTask) -> dict[str, Any]:
    parameters = _coerce_json_dict(task.parameters)
    return _make_json_safe({"model": task.model, "prompt": task.prompt, **parameters})


def _is_codex_runner_image_request(request_data: dict[str, Any]) -> bool:
    if request_data.get("model") != "codex-cli-image-generation":
        return False
    api_config = request_data.get("api_config")
    if not isinstance(api_config, dict):
        api_config = request_data.get("apiConfig")
    provider = str(api_config.get("provider") or "").strip().lower() if isinstance(api_config, dict) else ""
    return provider == "codex_runner"


async def _dispatch_pending_image_tasks_async(user_id: int | str) -> dict[str, Any]:
    """Publish all unclaimed image tasks to the canonical job control plane.

    The PostgreSQL advisory lock serializes dispatchers for one user while
    leaving different users independent. A pending row with a job ID is a
    durable claim, so another API/worker process cannot submit it twice. Queue
    admission and execution concurrency belong to worker_jobs, not this feeder.
    """
    claimed: list[tuple[str, int | str, str | None, dict[str, Any], str, int]] = []
    async with AsyncSessionLocal() as db:
        await db.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
            {"lock_key": f"kie-image-user:{user_id}"},
        )
        pending_result = await db.execute(
            select(MediaTask)
            .where(
                MediaTask.user_id == user_id,
                MediaTask.media_type == MediaType.IMAGE.value,
                MediaTask.status == TaskStatus.PENDING.value,
                MediaTask.task_id.is_(None),
                MediaTask.celery_task_id.is_(None),
            )
            .order_by(MediaTask.created_at.asc(), MediaTask.id.asc())
            .with_for_update(skip_locked=True)
        )
        for task in pending_result.scalars().all():
            celery_task_id = str(uuid4())
            task.celery_task_id = celery_task_id
            polling = _coerce_json_dict(getattr(task, "result_data", None)).get("polling")
            retry_number = (
                int(polling.get("provider_retry_count") or 0)
                if isinstance(polling, dict)
                else 0
            )
            claimed.append(
                (
                    task.id,
                    task.user_id,
                    str(task.tenant_id).strip() if task.tenant_id else None,
                    _image_request_from_task(task),
                    celery_task_id,
                    retry_number,
                )
            )
        await db.commit()

    dispatched: list[str] = []
    failed: list[str] = []
    for task_id, owner_id, tenant_id, request_data, celery_task_id, retry_number in claimed:
        try:
            tenant_id = str(tenant_id or "").strip()
            if not tenant_id:
                raise RuntimeError("MEDIA_IMAGE_TENANT_REQUIRED")
            if _is_codex_runner_image_request(request_data):
                from app.services.job_control_plane import JobControlPlaneClient

                dispatch_result = JobControlPlaneClient().create(
                    {
                        "jobType": "codex_media_image_generation",
                        "contractVersion": "codex-media-image-v1",
                        "executionClass": "long",
                        "priority": 40,
                        "input": {
                            "contractVersion": "codex-media-image-v1",
                            "mediaTaskId": str(task_id),
                        },
                        "retryPolicy": {
                            "maxAttempts": 1,
                            "baseDelayMs": 0,
                            "maxDelayMs": 0,
                            "jitter": "none",
                            "deadlineMode": "fixed",
                            "deadlineMs": 30 * 60 * 1000,
                            "allowedErrorClasses": ["retryable", "timeout", "unavailable"],
                        },
                        "timeoutPolicy": {
                            "softTimeoutMs": 25 * 60 * 1000,
                            "hardTimeoutMs": 30 * 60 * 1000,
                        },
                    },
                    tenant_id=tenant_id,
                    actor_type="user",
                    actor_id=int(owner_id),
                    authorization_scope="media.codex-image.generate",
                    correlation_id=f"media:codex-image:{task_id}",
                    idempotency_key=f"media:codex-image:{tenant_id}:{task_id}",
                    runtime_type="node_job_worker",
                    admission_mode="durable_queue",
                )
                canonical_job_id = dispatch_result.job_id
            else:
                dispatch_result = dispatch_python_task(
                    generate_image_task.name,
                    args=[task_id, owner_id, request_data],
                    tenant_id=tenant_id,
                    user_id=owner_id,
                    idempotency_key=(
                        f"media:image:{tenant_id}:{task_id}:retry:{retry_number}"
                    ),
                    queue="media",
                    legacy_task=generate_image_task,
                    admission_mode="durable_queue",
                )
                canonical_job_id = dispatch_result.id
            async with AsyncSessionLocal() as db:
                published_result = await db.execute(
                    select(MediaTask).where(MediaTask.id == task_id).with_for_update()
                )
                published_task = published_result.scalar_one_or_none()
                if (
                    published_task is not None
                    and published_task.status == TaskStatus.PENDING.value
                    and published_task.celery_task_id == celery_task_id
                ):
                    published_task.celery_task_id = canonical_job_id
                    await db.commit()
            logger.info(
                "media_image_user_task_dispatched",
                task_id=task_id,
                user_id=owner_id,
                canonical_job_id=canonical_job_id,
            )
            dispatched.append(task_id)
        except Exception as exc:
            failed.append(task_id)
            logger.error(
                "kie_image_user_task_dispatch_failed",
                task_id=task_id,
                user_id=owner_id,
                error_type=type(exc).__name__,
                error_code=getattr(exc, "code", None),
            )
            async with AsyncSessionLocal() as db:
                failed_claim_result = await db.execute(
                    select(MediaTask).where(MediaTask.id == task_id).with_for_update()
                )
                failed_claim = failed_claim_result.scalar_one_or_none()
                if (
                    failed_claim is not None
                    and failed_claim.status == TaskStatus.PENDING.value
                    and failed_claim.celery_task_id == celery_task_id
                ):
                    failed_claim.celery_task_id = None
                    failed_claim.error_message = "Local queue dispatch failed; recovery will retry."
                    await db.commit()

    return {
        "user_id": user_id,
        "submitted_count": len(dispatched),
        "dispatched_task_ids": dispatched,
        "failed_count": len(failed),
    }


def _next_kie_image_poll_delay(previous_delay: int) -> int:
    if previous_delay <= 0:
        return KIE_IMAGE_POLL_INITIAL_SECONDS
    return min(KIE_IMAGE_POLL_MAX_SECONDS, max(previous_delay + 1, previous_delay * 2))


def _kie_poll_started_at(polling: dict[str, Any], fallback: datetime) -> datetime:
    """Read the provider submission time, with a legacy task fallback."""
    raw_started_at = polling.get("started_at")
    if isinstance(raw_started_at, str) and raw_started_at.strip():
        try:
            parsed = datetime.fromisoformat(raw_started_at.replace("Z", "+00:00"))
            return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed
        except ValueError:
            logger.warning("kie_image_invalid_poll_started_at")
    return fallback.replace(tzinfo=timezone.utc) if fallback.tzinfo is None else fallback.astimezone(timezone.utc)


def _compact_kie_status(status_response: Any, state: str, raw_state: str) -> dict[str, Any]:
    """Keep operational metadata without prompts, params, or signed result URLs."""
    payload = status_response if isinstance(status_response, dict) else {}
    data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    failure_code = data.get("failCode") or data.get("errorCode")
    failure_message = _extract_kie_failure_message(payload) if state == "fail" else None
    failure_kind, failure_retryable = _classify_kie_task_failure(payload)
    return _make_json_safe(
        {
            "provider": "kie_ai",
            "state": state,
            "raw_state": raw_state,
            "code": payload.get("code"),
            "provider_task_id": data.get("taskId") or payload.get("taskId"),
            "credits_consumed": data.get("creditsConsumed") or payload.get("creditsConsumed"),
            "failure_code": failure_code,
            "failure_message": failure_message[:500] if failure_message else None,
            "failure_kind": failure_kind if state == "fail" else None,
            "failure_retryable": failure_retryable if state == "fail" else None,
        }
    )


def _classify_kie_task_failure(status_response: Any) -> tuple[str, bool]:
    """Classify terminal Kie failures without conflating billing and rate limits."""
    payload = status_response if isinstance(status_response, dict) else {}
    data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    code = data.get("failCode") or data.get("errorCode") or data.get("code")
    code_text = str(code or "").strip().lower()
    message = _extract_kie_failure_message(payload).lower()

    if code_text == "400" and any(
        marker in message
        for marker in ("flagged as sensitive", "sensitive content", "content policy", "safety filter")
    ):
        return "content_policy_rejected", False

    if code_text == "812" or "corporate funds" in message:
        # Kie's task record reports this as a provider billing/account failure.
        # It is not an HTTP 429 and available account balance alone cannot
        # establish that this model/account route can be charged.
        return "provider_billing_rejected", False

    if code_text == "429" or any(
        marker in message
        for marker in ("rate limit", "rate-limit", "too many requests", "requests per")
    ):
        return "rate_limited", True

    if code_text in {"408", "425", "500", "502", "503", "504"} or any(
        marker in message
        for marker in (
            "temporarily unavailable",
            "please try again later",
            "system busy",
            "server exception",
            "internal server error",
            "service unavailable",
            "upstream timeout",
        )
    ):
        return "temporary_provider_error", True

    return "provider_error", False


async def _kie_query_endpoint_for_task(db: Any, task: MediaTask) -> Optional[str]:
    parameters = _coerce_json_dict(task.parameters)
    api_config = parameters.get("api_config")
    if isinstance(api_config, dict):
        endpoint = (
            api_config.get("query_endpoint")
            or api_config.get("status_endpoint")
            or api_config.get("api_query_endpoint")
            or api_config.get("api_status_endpoint")
            or api_config.get("apiQueryEndpoint")
            or api_config.get("statusEndpoint")
        )
        if isinstance(endpoint, str) and endpoint.strip():
            return endpoint.strip()

    try:
        model_result = await db.execute(
            text('SELECT "configJson" FROM media_models WHERE "modelId" = :model_id LIMIT 1'),
            {"model_id": task.model},
        )
        model_row = model_result.fetchone()
        if model_row:
            return _extract_model_query_endpoint(model_row[0])
    except Exception as exc:
        logger.warning(
            "kie_image_query_endpoint_lookup_failed",
            task_id=task.id,
            error_type=type(exc).__name__,
        )
    return None


async def _poll_kie_image_task_async(
    task_id: str,
    *,
    schedule_next_poll: bool = True,
    allow_failed_recovery: bool = False,
    reconciliation_only: bool = False,
) -> dict[str, Any]:
    """Perform one Kie status check and release/admit the user's next slot."""
    from app.llm_proxy.providers.kie_ai_provider import KieAIProvider
    from app.services.media_provider_service import get_media_provider_key

    owner_id: int | str | None = None
    terminal = False
    result_payload: dict[str, Any]
    async with AsyncSessionLocal() as db:
        # Serialize pollers for the same task. A webhook, recovery sweep, and
        # scheduled poll can otherwise observe the same provider failure and
        # schedule duplicate retries.
        task_result = await db.execute(
            select(MediaTask).where(MediaTask.id == task_id).with_for_update()
        )
        task = task_result.scalar_one_or_none()
        if task is None:
            return {"status": "missing", "task_id": task_id}

        owner_id = task.user_id
        persisted_state = _enum_value_or_str(task.status)
        can_recover_failed_timeout = (
            allow_failed_recovery
            and persisted_state == TaskStatus.FAILED.value
            and str(task.error_message or "").startswith(KIE_IMAGE_TIMEOUT_ERROR)
        )
        if persisted_state in {
            TaskStatus.COMPLETED.value,
            TaskStatus.CANCELLED.value,
        } or (persisted_state == TaskStatus.FAILED.value and not can_recover_failed_timeout):
            return {"status": "terminal", "task_id": task_id, "state": persisted_state}
        if not task.task_id:
            return {"status": "skipped", "task_id": task_id, "reason": "missing_provider_task_id"}

        now = datetime.now(timezone.utc)
        result_data = _coerce_json_dict(task.result_data)
        polling = result_data.get("polling") if isinstance(result_data.get("polling"), dict) else {}
        reconciliation_only = reconciliation_only or bool(
            polling.get("reconciliation_only")
        )
        # Some legacy rows were written with naive datetime.utcnow() values
        # into a timezone-aware column. PostgreSQL interpreted those as local
        # time, making started_at appear hours earlier than created_at and
        # prematurely exhausting the provider deadline. Use the later durable
        # timestamp when no provider-specific timestamp was recorded.
        legacy_started_at = _normalize_utc_datetime(task.started_at)
        created_at = _normalize_utc_datetime(task.created_at)
        legacy_anchor = max(
            (value for value in (legacy_started_at, created_at) if value is not None),
            default=now,
        )
        started_at = _kie_poll_started_at(polling, legacy_anchor)
        elapsed_seconds = max(0, int((now - started_at).total_seconds()))
        soft_timeout_reached = elapsed_seconds >= KIE_IMAGE_POLL_SOFT_TIMEOUT_SECONDS
        hard_timeout_reached = elapsed_seconds >= KIE_IMAGE_POLL_HARD_TIMEOUT_SECONDS
        attempts = int(polling.get("attempts") or 0)
        previous_delay = int(polling.get("next_delay_seconds") or 0)

        if soft_timeout_reached:
            logger.info(
                "kie_image_soft_poll_deadline_reached",
                task_id=task_id,
                external_task_id=task.task_id,
                elapsed_seconds=elapsed_seconds,
                hard_timeout_seconds=KIE_IMAGE_POLL_HARD_TIMEOUT_SECONDS,
            )

        poll_rate_state = await _kie_image_poll_rate_limiter.acquire(task_id=task_id)
        if not poll_rate_state.allowed:
            next_delay = max(
                _next_kie_image_poll_delay(previous_delay),
                poll_rate_state.retry_after_seconds,
            )
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "kie_ai",
                        "state": "rate_limited",
                        "attempts": attempts,
                        "last_polled_at": now.isoformat(),
                        "next_delay_seconds": next_delay,
                        "storage_available": poll_rate_state.storage_available,
                        "started_at": started_at.isoformat(),
                        "elapsed_seconds": elapsed_seconds,
                        "soft_timeout_reached": soft_timeout_reached,
                    }
                },
                remove_keys=("failure",),
            )
            await db.commit()
            if schedule_next_poll:
                _enqueue_kie_image_poll(
                    task_id, next_delay, reconciliation_only=reconciliation_only
                )
            return {
                "status": "processing",
                "task_id": task_id,
                "rate_limited": True,
                "next_delay_seconds": next_delay,
            }

        provider_config = await get_media_provider_key("kie_ai")
        if not provider_config or not provider_config.get("apiKey"):
            raise RuntimeError("Kie.ai provider configuration unavailable during polling")
        provider = KieAIProvider(
            api_key=provider_config["apiKey"],
            base_url=provider_config.get("baseUrl") or "https://api.kie.ai/api/v1",
            callback_url=provider_config.get("callbackUrl"),
        )
        preferred_endpoint = await _kie_query_endpoint_for_task(db, task)
        status_response = await provider.get_task_status(
            task.task_id,
            preferred_status_endpoint=preferred_endpoint,
        )
        state, raw_state = _normalize_kie_task_state(status_response)
        compact_status = _compact_kie_status(status_response, state, raw_state)
        polling_metadata = {
            "provider": "kie_ai",
            "attempts": attempts + 1,
            "last_polled_at": now.isoformat(),
            "started_at": started_at.isoformat(),
            "elapsed_seconds": elapsed_seconds,
            "soft_timeout_reached": soft_timeout_reached,
            **({"reconciliation_only": True} if reconciliation_only else {}),
        }

        if state == "success":
            result_url = _extract_first_kie_result_url(status_response)
            if not result_url:
                state = "processing"
            else:
                task.status = TaskStatus.COMPLETED.value
                task.result_url = result_url
                task.error_message = None
                task.completed_at = now
                task.result_data = _merge_task_result_data(
                    result_data,
                    {
                        "provider_status": compact_status,
                        "polling": {**polling_metadata, "state": "completed"},
                    },
                    remove_keys=("failure", "retry"),
                )
                await db.commit()
                terminal = True
                result_payload = {"status": "completed", "task_id": task_id}

        if state == "fail":
            raw_failure_message = _extract_kie_failure_message(status_response)
            failure_kind, failure_retryable = _classify_kie_task_failure(status_response)
            failure_code = (
                status_response.get("data", {}).get("failCode")
                or status_response.get("data", {}).get("errorCode")
            ) if isinstance(status_response.get("data"), dict) else None
            code_label = f" code={failure_code}" if failure_code is not None else ""
            if failure_kind == "content_policy_rejected":
                failure_message = (
                    f"KIE_CONTENT_POLICY_REJECTED{code_label} (not retryable). Kie.ai blocked "
                    "the prompt or generated result as sensitive. Revise the prompt or reference "
                    "media to comply with the provider's content policy, then submit a new job. "
                    f"Provider message: {raw_failure_message}"
                )
            elif failure_kind == "provider_billing_rejected":
                failure_message = (
                    f"KIE_PROVIDER_BILLING_REJECTED{code_label} (not an HTTP 429 rate limit; "
                    "not a SmartAIHub credit shortage). Kie.ai rejected billing for this task. "
                    "Check the task in Kie.ai Logs or contact Kie.ai support before retrying. "
                    f"Provider message: {raw_failure_message}"
                )
            elif failure_kind == "rate_limited":
                failure_message = (
                    f"KIE_RATE_LIMIT{code_label} (retryable). Kie.ai rate-limited this task; "
                    f"the system will wait before retrying. Provider message: {raw_failure_message}"
                )
            elif failure_kind == "temporary_provider_error":
                failure_message = (
                    f"KIE_TEMPORARY_ERROR{code_label} (retryable). Kie.ai reported a temporary "
                    f"failure; the system will wait before retrying. Provider message: {raw_failure_message}"
                )
            else:
                failure_message = f"KIE_PROVIDER_ERROR{code_label}: {raw_failure_message}"
            provider_retry_count = int(polling.get("provider_retry_count") or 0)
            if (
                (failure_retryable or _is_retryable_kie_image_fetch_failure(raw_failure_message))
                and provider_retry_count < KIE_IMAGE_PROVIDER_MAX_RETRIES
                and not reconciliation_only
            ):
                retry_number = provider_retry_count + 1
                retry_delay = _kie_image_provider_retry_delay(retry_number)
                retry_claim = f"{KIE_IMAGE_RETRY_CLAIM_PREFIX}{uuid4().hex}"
                retry_at = now + timedelta(seconds=retry_delay)
                task.status = TaskStatus.PENDING.value
                task.task_id = None
                task.celery_task_id = retry_claim
                task.started_at = None
                task.completed_at = None
                task.error_message = (
                    f"Retry scheduled in {retry_delay}s "
                    f"(attempt {retry_number}/{KIE_IMAGE_PROVIDER_MAX_RETRIES}): "
                    f"Provider failed: {failure_message}"
                )
                task.result_data = _merge_task_result_data(
                    result_data,
                    {
                        "provider_status": compact_status,
                        "polling": {
                            **polling_metadata,
                            "state": "retry_scheduled",
                            "provider_retry_count": retry_number,
                            "max_provider_retries": KIE_IMAGE_PROVIDER_MAX_RETRIES,
                            "retry_delay_seconds": retry_delay,
                            "next_retry_at": retry_at.isoformat(),
                            "retry_claim": retry_claim,
                            "last_failure_message": failure_message[:500],
                            "failure_kind": failure_kind,
                            "failure_retryable": failure_retryable,
                        },
                    },
                    remove_keys=("retry",),
                )
                await db.commit()
                _enqueue_kie_image_retry(
                    task_id,
                    owner_id,
                    retry_claim,
                    retry_delay,
                )
                return {
                    "status": "retry_scheduled",
                    "task_id": task_id,
                    "retry_number": retry_number,
                    "max_retries": KIE_IMAGE_PROVIDER_MAX_RETRIES,
                    "next_retry_seconds": retry_delay,
                }

            task.status = TaskStatus.FAILED.value
            task.error_message = f"Provider failed: {failure_message}"
            task.completed_at = now
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "provider_status": compact_status,
                    "polling": {
                        **polling_metadata,
                        "state": "failed",
                        "provider_retry_count": provider_retry_count,
                        "max_provider_retries": KIE_IMAGE_PROVIDER_MAX_RETRIES,
                        "failure_kind": failure_kind,
                        "failure_retryable": failure_retryable,
                    },
                },
                remove_keys=("retry",),
            )
            await db.commit()
            terminal = True
            result_payload = {"status": "failed", "task_id": task_id}
        elif not terminal and hard_timeout_reached:
            # The provider was queried at the hard boundary and is still not
            # complete. Only now is it safe to fail locally; a soft deadline
            # alone must never discard a provider job that can still finish.
            task.status = TaskStatus.FAILED.value
            task.error_message = (
                f"{KIE_IMAGE_TIMEOUT_ERROR} after {elapsed_seconds}s "
                f"(provider state: {raw_state or state})"
            )
            task.completed_at = now
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "provider_status": compact_status,
                    "polling": {
                        **polling_metadata,
                        "state": "timeout",
                        "timeout_stage": "hard",
                        "raw_state": raw_state,
                    },
                },
                remove_keys=("retry",),
            )
            await db.commit()
            terminal = True
            result_payload = {"status": "failed", "task_id": task_id, "reason": "timeout"}
        elif not terminal:
            next_delay = _next_kie_image_poll_delay(previous_delay)
            task.status = TaskStatus.PROCESSING.value
            if can_recover_failed_timeout:
                task.error_message = None
                task.completed_at = None
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "provider_status": compact_status,
                    "polling": {
                        **polling_metadata,
                        "state": "processing",
                        "last_delay_seconds": previous_delay,
                        "next_delay_seconds": next_delay,
                        "timeout_stage": "soft" if soft_timeout_reached else "normal",
                    },
                },
                remove_keys=("failure",),
            )
            await db.commit()
            if schedule_next_poll:
                _enqueue_kie_image_poll(
                    task_id, next_delay, reconciliation_only=reconciliation_only
                )
            result_payload = {
                "status": "processing",
                "task_id": task_id,
                "next_delay_seconds": next_delay,
            }

    if terminal:
        await _settle_feature_186_external(
            db=db,
            task=task,
            provider="kie_ai",
            result_available=result_payload.get("status") == "completed",
            error=task.error_message,
        )
    if terminal and owner_id is not None:
        if result_payload.get("status") == "failed" and not allow_failed_recovery:
            await _send_failure_notifications(
                task_id,
                owner_id,
                "image",
                task.error_message or "Kie.ai image generation failed",
            )
        await _dispatch_pending_image_tasks_async(owner_id)
    return result_payload


async def _poll_wavespeed_video_task_async(
    task_id: str,
    *,
    schedule_next_poll: bool = True,
) -> dict[str, Any]:
    from app.llm_proxy.providers.wavespeed_media_provider import (
        WAVESPEED_RETRYABLE_POLL_STATUS_CODES,
        WaveSpeedMediaProvider,
    )
    from app.services.media_provider_service import get_media_provider_key
    import httpx

    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MediaTask).filter(MediaTask.id == task_id)
        )
        task = result.scalar_one_or_none()
        if task is None:
            return {"status": "missing", "task_id": task_id}

        result_data = _coerce_json_dict(task.result_data)
        submission = result_data.get("submission")
        persisted_state = _enum_value_or_str(task.status)

        if (
            persisted_state == TaskStatus.FAILED.value
            and _is_recoverable_wavespeed_failure(task, submission)
            and isinstance(task.result_url, str)
            and task.result_url.strip()
        ):
            task.status = TaskStatus.COMPLETED
            task.error_message = None
            task.completed_at = task.completed_at or datetime.now(timezone.utc)
            await db.commit()
            return {
                "status": "completed",
                "task_id": task_id,
                "result_url": task.result_url,
                "recovered": True,
            }

        if persisted_state in {TaskStatus.COMPLETED.value, TaskStatus.FAILED.value, TaskStatus.CANCELLED.value} and not (
            persisted_state == TaskStatus.FAILED.value
            and _is_recoverable_wavespeed_failure(task, submission)
        ):
            return {
                "status": "terminal",
                "task_id": task_id,
                "state": persisted_state,
            }

        if not isinstance(submission, dict) or submission.get("provider") != "wavespeed_ai":
            return {"status": "skipped", "task_id": task_id}

        polling_state = result_data.get("polling")
        polling_state = polling_state if isinstance(polling_state, dict) else {}
        attempts = int(polling_state.get("attempts") or 0)
        previous_delay = int(
            polling_state.get("next_delay_seconds")
            or polling_state.get("last_delay_seconds")
            or WaveSpeedMediaProvider.POLL_INITIAL_SECONDS
        )
        now = datetime.now(timezone.utc)
        provider_task_id = str(task.task_id or submission.get("provider_task_id") or "").strip()

        if not provider_task_id:
            task.status = TaskStatus.FAILED
            task.error_message = "WaveSpeed submission metadata is missing provider_task_id"
            task.completed_at = now
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "failure": {
                        "error": task.error_message,
                        "error_type": "WaveSpeedSubmissionError",
                    },
                },
                remove_keys=("retry",),
            )
            await db.commit()
            await _settle_feature_186_external(
                db=db,
                task=task,
                provider="wavespeed_ai",
                result_available=False,
                error=task.error_message,
            )
            return {"status": "failed", "task_id": task_id}

        age_seconds = _get_wavespeed_poll_age_seconds(task)
        if age_seconds >= WaveSpeedMediaProvider.POLL_TIMEOUT_SECONDS:
            last_raw_status = str(polling_state.get("raw_status") or "unknown")
            error_message = f"WaveSpeed polling timed out after 30 minutes (last status: {last_raw_status})"
            task.status = TaskStatus.FAILED
            task.error_message = error_message
            task.completed_at = now
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "wavespeed_ai",
                        "state": "timeout",
                        "attempts": attempts,
                        "raw_status": last_raw_status,
                        "last_polled_at": now.isoformat(),
                        "last_delay_seconds": previous_delay,
                    },
                    "failure": {
                        "error": error_message,
                        "error_type": "WaveSpeedPollingTimeoutError",
                        "raw_status": last_raw_status,
                    },
                },
                remove_keys=("retry",),
            )
            await db.commit()
            await _settle_feature_186_external(
                db=db,
                task=task,
                provider="wavespeed_ai",
                result_available=False,
                error=task.error_message,
            )
            return {"status": "failed", "task_id": task_id, "reason": "timeout"}

        provider_config = await get_media_provider_key("wavespeed_ai")
        if not provider_config or not provider_config.get("apiKey"):
            next_delay = WaveSpeedMediaProvider.calculate_next_poll_delay(previous_delay)
            task.status = TaskStatus.PROCESSING
            task.error_message = None
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "wavespeed_ai",
                        "state": "processing",
                        "attempts": attempts + 1,
                        "raw_status": str(polling_state.get("raw_status") or ""),
                        "last_polled_at": now.isoformat(),
                        "last_delay_seconds": previous_delay,
                        "next_delay_seconds": next_delay,
                        "last_error": "WaveSpeed provider configuration unavailable during polling",
                    },
                },
                remove_keys=("failure",),
            )
            await db.commit()
            if schedule_next_poll:
                _enqueue_wavespeed_poll(task.id, next_delay)
            return {"status": "processing", "task_id": task_id, "next_delay_seconds": next_delay}

        provider = None
        try:
            provider = WaveSpeedMediaProvider(
                api_key=provider_config["apiKey"],
                base_url=submission.get("base_url"),
                submit_endpoint=submission.get("submit_endpoint"),
                result_endpoint_template=submission.get("result_endpoint_template"),
                provider_model_id=submission.get("provider_model_id"),
            )
            poll_result = await provider.poll_prediction(provider_task_id)
        except httpx.TimeoutException:
            next_delay = WaveSpeedMediaProvider.calculate_next_poll_delay(previous_delay)
            task.status = TaskStatus.PROCESSING
            task.error_message = None
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "wavespeed_ai",
                        "state": "processing",
                        "attempts": attempts + 1,
                        "raw_status": str(polling_state.get("raw_status") or ""),
                        "last_polled_at": now.isoformat(),
                        "last_delay_seconds": previous_delay,
                        "next_delay_seconds": next_delay,
                        "last_error": "WaveSpeed polling request timed out",
                    },
                },
                remove_keys=("failure",),
            )
            await db.commit()
            if schedule_next_poll:
                _enqueue_wavespeed_poll(task.id, next_delay)
            return {"status": "processing", "task_id": task_id, "next_delay_seconds": next_delay}
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code in WAVESPEED_RETRYABLE_POLL_STATUS_CODES:
                retry_after = WaveSpeedMediaProvider.extract_retry_after_seconds(exc.response.headers)
                next_delay = WaveSpeedMediaProvider.calculate_next_poll_delay(previous_delay, retry_after)
                task.status = TaskStatus.PROCESSING
                task.error_message = None
                task.result_data = _merge_task_result_data(
                    result_data,
                    {
                        "polling": {
                            "provider": "wavespeed_ai",
                            "state": "processing",
                            "attempts": attempts + 1,
                            "raw_status": str(polling_state.get("raw_status") or ""),
                            "last_polled_at": now.isoformat(),
                            "last_delay_seconds": previous_delay,
                            "next_delay_seconds": next_delay,
                            "last_error": f"WaveSpeed poll HTTP {exc.response.status_code}",
                            "last_http_status": exc.response.status_code,
                        },
                    },
                    remove_keys=("failure",),
                )
                await db.commit()
                if schedule_next_poll:
                    _enqueue_wavespeed_poll(task.id, next_delay)
                return {"status": "processing", "task_id": task_id, "next_delay_seconds": next_delay}

            task.status = TaskStatus.FAILED
            task.error_message = f"WaveSpeed poll HTTP {exc.response.status_code}"
            task.completed_at = now
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "wavespeed_ai",
                        "state": "failed",
                        "attempts": attempts + 1,
                        "raw_status": str(polling_state.get("raw_status") or ""),
                        "last_polled_at": now.isoformat(),
                        "last_delay_seconds": previous_delay,
                        "last_http_status": exc.response.status_code,
                    },
                    "failure": {
                        "error": task.error_message,
                        "error_type": "WaveSpeedPollingHttpError",
                        "http_status_code": exc.response.status_code,
                    },
                },
                remove_keys=("retry",),
            )
            await db.commit()
            return {"status": "failed", "task_id": task_id}
        finally:
            if provider is not None:
                await provider.aclose()

        if poll_result.state == "success" and poll_result.result_url:
            actual_duration = None
            if task.media_type != MediaType.IMAGE.value:
                actual_duration = _get_wavespeed_requested_duration(
                    _coerce_json_dict(task.parameters),
                    submission,
                )
            task.status = TaskStatus.COMPLETED
            task.error_message = None
            task.result_url = poll_result.result_url
            task.completed_at = now
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "wavespeed_ai",
                        "state": "completed",
                        "attempts": attempts + 1,
                        "raw_status": poll_result.raw_status,
                        "last_polled_at": now.isoformat(),
                        "last_delay_seconds": previous_delay,
                    },
                    "provider_status": poll_result.raw_status,
                    "provider_response": poll_result.raw_response,
                    **({"actual_duration": actual_duration} if actual_duration is not None else {}),
                },
                remove_keys=("failure", "retry"),
            )
            await db.commit()
            await _settle_feature_186_external(
                db=db,
                task=task,
                provider="wavespeed_ai",
                result_available=True,
            )
            return {"status": "completed", "task_id": task_id, "result_url": poll_result.result_url}

        if poll_result.state == "failure":
            task.status = TaskStatus.FAILED
            task.error_message = f"WaveSpeed failed: {(poll_result.error_message or 'Unknown error')[:200]}"
            task.completed_at = now
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "wavespeed_ai",
                        "state": "failed",
                        "attempts": attempts + 1,
                        "raw_status": poll_result.raw_status,
                        "last_polled_at": now.isoformat(),
                        "last_delay_seconds": previous_delay,
                    },
                    "provider_status": poll_result.raw_status,
                    "provider_response": poll_result.raw_response,
                    "failure": {
                        "error": poll_result.error_message or "WaveSpeed returned a terminal failure",
                        "error_type": "WaveSpeedTerminalError",
                        "raw_status": poll_result.raw_status,
                    },
                },
                remove_keys=("retry",),
            )
            await db.commit()
            await _settle_feature_186_external(
                db=db,
                task=task,
                provider="wavespeed_ai",
                result_available=False,
                error=task.error_message,
            )
            return {"status": "failed", "task_id": task_id}

        next_delay = WaveSpeedMediaProvider.calculate_next_poll_delay(previous_delay)
        task.status = TaskStatus.PROCESSING
        task.error_message = None
        task.result_data = _merge_task_result_data(
            result_data,
            {
                "polling": {
                    "provider": "wavespeed_ai",
                    "state": "processing",
                    "attempts": attempts + 1,
                    "raw_status": poll_result.raw_status,
                    "last_polled_at": now.isoformat(),
                    "last_delay_seconds": previous_delay,
                    "next_delay_seconds": next_delay,
                },
                "provider_status": poll_result.raw_status,
            },
            remove_keys=("failure",),
        )
        await db.commit()
        if schedule_next_poll:
            _enqueue_wavespeed_poll(task.id, next_delay)
        return {"status": "processing", "task_id": task_id, "next_delay_seconds": next_delay}


async def _poll_magnific_media_task_async(
    task_id: str,
    *,
    schedule_next_poll: bool = True,
) -> dict[str, Any]:
    from app.llm_proxy.providers.magnific_provider import MagnificProvider, MagnificProviderError
    from app.services.media_provider_service import get_media_provider_key

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(MediaTask).filter(MediaTask.id == task_id))
        task = result.scalar_one_or_none()
        if task is None:
            return {"status": "missing", "task_id": task_id}

        result_data = _coerce_json_dict(task.result_data)
        submission = result_data.get("submission")
        persisted_state = _enum_value_or_str(task.status)
        if persisted_state in {TaskStatus.COMPLETED.value, TaskStatus.FAILED.value, TaskStatus.CANCELLED.value}:
            return {"status": "terminal", "task_id": task_id, "state": persisted_state}
        if not _is_magnific_task(task, submission):
            return {"status": "skipped", "task_id": task_id}

        provider_task_id = str(task.task_id or (submission or {}).get("provider_task_id") or "").strip()
        now = datetime.now(timezone.utc)
        if not provider_task_id:
            task.status = TaskStatus.FAILED
            task.error_message = "Magnific submission metadata is missing provider_task_id"
            task.completed_at = now
            task.result_data = _merge_task_result_data(
                result_data,
                {"failure": {"error": task.error_message, "error_type": "MagnificSubmissionMetadataError"}},
                remove_keys=("retry",),
            )
            await db.commit()
            return {"status": "failed", "task_id": task_id}

        model_id = str((submission or {}).get("provider_model_id") or task.model or "").strip()
        media_type = str((submission or {}).get("media_type") or task.media_type or "image").strip().lower()
        policy = _get_magnific_poll_policy(model_id)
        polling_state = result_data.get("polling") if isinstance(result_data.get("polling"), dict) else {}
        attempts = int(polling_state.get("attempts") or 0)
        previous_delay = int(polling_state.get("next_delay_seconds") or polling_state.get("last_delay_seconds") or 0)
        started_at = task.started_at or task.created_at or now
        if started_at.tzinfo is None:
            started_at = started_at.replace(tzinfo=timezone.utc)
        age_seconds = (now - started_at).total_seconds()
        if age_seconds >= policy["timeout"]:
            task.status = TaskStatus.FAILED
            task.error_message = "Magnific polling timed out"
            task.completed_at = now
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "magnific",
                        "state": "timeout",
                        "attempts": attempts,
                        "last_polled_at": now.isoformat(),
                    },
                    "failure": {
                        "error": task.error_message,
                        "error_type": "MagnificPollingTimeoutError",
                    },
                },
                remove_keys=("retry",),
            )
            await db.commit()
            return {"status": "failed", "task_id": task_id, "reason": "timeout"}

        provider_config = await get_media_provider_key("magnific")
        if not provider_config or not provider_config.get("apiKey"):
            next_delay = _next_magnific_poll_delay(model_id, previous_delay)
            task.status = TaskStatus.PROCESSING
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "magnific",
                        "state": "processing",
                        "attempts": attempts + 1,
                        "last_polled_at": now.isoformat(),
                        "last_delay_seconds": previous_delay,
                        "next_delay_seconds": next_delay,
                        "last_error": "Magnific provider configuration unavailable during polling",
                    },
                },
                remove_keys=("failure",),
            )
            await db.commit()
            if schedule_next_poll:
                _enqueue_magnific_poll(task.id, next_delay)
            return {"status": "processing", "task_id": task_id, "next_delay_seconds": next_delay}

        client = None
        try:
            client = MagnificProvider(
                api_key=provider_config["apiKey"],
                base_url=provider_config.get("baseUrl"),
            )
            status_result = await client.get_task_status(model_id, provider_task_id, media_type)
        except MagnificProviderError as exc:
            if exc.category in {"timeout", "provider_unavailable", "rate_limit"}:
                retry_after = None
                next_delay = _next_magnific_poll_delay(model_id, previous_delay, retry_after)
                task.status = TaskStatus.PROCESSING
                task.result_data = _merge_task_result_data(
                    result_data,
                    {
                        "polling": {
                            "provider": "magnific",
                            "state": "processing",
                            "attempts": attempts + 1,
                            "last_polled_at": now.isoformat(),
                            "last_delay_seconds": previous_delay,
                            "next_delay_seconds": next_delay,
                            "last_error": str(exc),
                            "last_error_category": exc.category,
                        },
                    },
                    remove_keys=("failure",),
                )
                await db.commit()
                if schedule_next_poll:
                    _enqueue_magnific_poll(task.id, next_delay)
                return {"status": "processing", "task_id": task_id, "next_delay_seconds": next_delay}

            task.status = TaskStatus.FAILED
            task.error_message = str(exc)
            task.completed_at = now
            provider_detail = getattr(exc, "provider_detail", None)
            failure_payload = {
                "error": str(exc),
                "error_type": "MagnificProviderError",
                "category": exc.category,
            }
            if isinstance(provider_detail, dict):
                failure_payload["provider_message"] = _extract_first_string(
                    provider_detail.get("message"),
                    provider_detail.get("detail"),
                    provider_detail.get("error"),
                )
                failure_payload["provider_detail"] = _mask_sensitive_debug_value(provider_detail)
                provider_response = provider_detail.get("response")
                if provider_response is not None:
                    failure_payload["provider_response"] = _mask_sensitive_debug_value(provider_response)
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "magnific",
                        "state": "failed",
                        "attempts": attempts + 1,
                        "last_polled_at": now.isoformat(),
                        "last_error_category": exc.category,
                    },
                    "failure": failure_payload,
                },
                remove_keys=("retry",),
            )
            await db.commit()
            return {"status": "failed", "task_id": task_id}
        finally:
            if client is not None:
                await client.aclose()

        provider_status = str(status_result.get("status") or "processing")
        if provider_status == "completed":
            data = status_result.get("data") if isinstance(status_result.get("data"), list) else []
            provider_url = data[0].get("url") if data and isinstance(data[0], dict) else None
            if not provider_url:
                task.status = TaskStatus.FAILED
                task.error_message = "Magnific completed without a result URL"
                task.completed_at = now
                task.result_data = _merge_task_result_data(
                    result_data,
                    {"failure": {"error": task.error_message, "error_type": "MagnificResultExtractionError"}},
                    remove_keys=("retry",),
                )
                await db.commit()
                return {"status": "failed", "task_id": task_id}

            try:
                rehosted = await _rehost_provider_result_url(
                    user_id=task.user_id,
                    task_id=task.id,
                    result_url=provider_url,
                    media_type=media_type,
                )
            except Exception as exc:
                if _is_retryable_media_download_error(exc):
                    next_delay = _next_magnific_poll_delay(model_id, previous_delay)
                    task.status = TaskStatus.PROCESSING
                    task.error_message = (
                        "MEDIA_RESULT_DOWNLOAD_RETRYABLE: "
                        f"{type(exc).__name__}"
                    )
                    task.result_data = _merge_task_result_data(
                        result_data,
                        {
                            "polling": {
                                "provider": "magnific",
                                "state": "processing",
                                "attempts": attempts + 1,
                                "last_polled_at": now.isoformat(),
                                "last_delay_seconds": previous_delay,
                                "next_delay_seconds": next_delay,
                                "last_error": task.error_message,
                                "last_error_type": type(exc).__name__,
                            },
                        },
                        remove_keys=("failure",),
                    )
                    await db.commit()
                    if schedule_next_poll:
                        _enqueue_magnific_poll(task.id, next_delay)
                    return {
                        "status": "processing",
                        "task_id": task_id,
                        "next_delay_seconds": next_delay,
                    }
                task.status = TaskStatus.FAILED
                task.error_message = "Magnific result re-hosting failed"
                task.completed_at = now
                task.result_data = _merge_task_result_data(
                    result_data,
                    {
                        "failure": {
                            "error": task.error_message,
                            "error_type": type(exc).__name__,
                        },
                    },
                    remove_keys=("retry",),
                )
                await db.commit()
                return {"status": "failed", "task_id": task_id, "reason": "rehost_failed"}

            task.status = TaskStatus.COMPLETED
            task.error_message = None
            task.result_url = rehosted["result_url"]
            task.completed_at = now
            task.result_data = _merge_task_result_data(
                result_data,
                {
                    "polling": {
                        "provider": "magnific",
                        "state": "completed",
                        "attempts": attempts + 1,
                        "provider_status": provider_status,
                        "last_polled_at": now.isoformat(),
                    },
                    "provider_status": provider_status,
                    "result": {
                        "url": rehosted["result_url"],
                        "thumbnail_url": rehosted.get("thumbnail_url"),
                    },
                    "r2_keys": rehosted.get("r2_keys"),
                    "metadata": rehosted.get("metadata"),
                },
                remove_keys=("failure", "retry"),
            )
            await db.commit()
            return {"status": "completed", "task_id": task_id, "result_url": task.result_url}

        next_delay = _next_magnific_poll_delay(model_id, previous_delay)
        task.status = TaskStatus.PROCESSING
        task.error_message = None
        task.result_data = _merge_task_result_data(
            result_data,
            {
                "polling": {
                    "provider": "magnific",
                    "state": provider_status if provider_status in {"queued", "processing"} else "processing",
                    "attempts": attempts + 1,
                    "provider_status": provider_status,
                    "last_polled_at": now.isoformat(),
                    "last_delay_seconds": previous_delay,
                    "next_delay_seconds": next_delay,
                },
            },
            remove_keys=("failure",),
        )
        await db.commit()
        if schedule_next_poll:
            _enqueue_magnific_poll(task.id, next_delay)
        return {"status": "processing", "task_id": task_id, "next_delay_seconds": next_delay}


SENSITIVE_DEBUG_FIELD_MARKERS = (
    "api_key",
    "apikey",
    "authorization",
    "token",
    "secret",
    "password",
)


def _truncate_debug_text(value: Optional[str], limit: int = 2000) -> Optional[str]:
    if not isinstance(value, str):
        return None
    trimmed = value.strip()
    if len(trimmed) <= limit:
        return trimmed
    return f"{trimmed[:limit]}...(truncated)"


def _mask_sensitive_debug_value(value: Any, key_hint: Optional[str] = None) -> Any:
    normalized_key = str(key_hint or "").lower()
    if any(marker in normalized_key for marker in SENSITIVE_DEBUG_FIELD_MARKERS):
        return "***redacted***"

    if isinstance(value, dict):
        return {
            str(k): _mask_sensitive_debug_value(v, str(k))
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [_mask_sensitive_debug_value(item, key_hint) for item in value]
    if isinstance(value, str):
        return _truncate_debug_text(value, limit=3000)
    return value


def _extract_first_string(*values: Any) -> Optional[str]:
    for value in values:
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def _infer_audio_provider_hint(model: Any, api_config: dict[str, Any]) -> str:
    provider_raw = str(api_config.get("provider") or "").strip().lower()
    if "uvoice" in provider_raw:
        return "uvoice"
    if "wavespeed" in provider_raw:
        return "wavespeed_ai"
    if "elevenlabs" in provider_raw or "eleven_labs" in provider_raw:
        return "elevenlabs"
    if "kie" in provider_raw:
        return "kie_ai"

    model_raw = str(model or "").strip().lower()
    if model_raw.startswith("uvoice/"):
        return "uvoice"
    if (
        model_raw.startswith("wavespeed/")
        or model_raw.startswith("wavespeed-ai/elevenlabs/")
        or model_raw.startswith("google/lyria-")
        or model_raw.startswith("google/gemini-")
        or model_raw.startswith("alibaba/qwen3-tts")
    ):
        return "wavespeed_ai"
    if model_raw.startswith("elevenlabs/"):
        return "elevenlabs"
    return "kie_ai"


def _resolve_audio_api_target(provider_hint: str, api_config: dict[str, Any]) -> tuple[str, str]:
    endpoint = _extract_first_string(
        api_config.get("endpoint"),
        api_config.get("api_endpoint"),
        api_config.get("apiEndpoint"),
    )
    if not endpoint:
        if provider_hint == "uvoice":
            endpoint = "/generate"
        elif provider_hint == "elevenlabs":
            endpoint = "/v1"
        else:
            endpoint = "/api/v1/jobs/createTask"

    if endpoint.startswith("http://") or endpoint.startswith("https://"):
        return endpoint, endpoint

    base_url = _extract_first_string(
        api_config.get("base_url"),
        api_config.get("baseUrl"),
        api_config.get("url"),
    )
    if not base_url:
        if provider_hint == "uvoice":
            base_url = "https://api.uvoice.ai"
        elif provider_hint == "wavespeed_ai":
            base_url = "https://api.wavespeed.ai/api/v3"
        elif provider_hint == "elevenlabs":
            base_url = "https://api.elevenlabs.io"
        else:
            base_url = "https://api.kie.ai/api/v1"

    if provider_hint == "kie_ai":
        # Keep the routing/debug snapshot on the same canonical join contract
        # as the live Kie client. This also repairs legacy duplicate prefixes
        # before they can hide the real target in diagnostics.
        from app.llm_proxy.providers.kie_ai_provider import KieAIProvider, _clean_endpoint

        base_url = KieAIProvider.normalize_base_url(base_url)
        endpoint = _clean_endpoint(endpoint)

    request_url = f"{base_url.rstrip('/')}/{endpoint.lstrip('/')}"
    return endpoint, request_url


def _build_uvoice_payload_preview(
    request_data: dict[str, Any],
    api_config: dict[str, Any],
    selected_voice_id: Optional[str],
) -> dict[str, Any]:
    extra_params = request_data.get("extra_params") if isinstance(request_data.get("extra_params"), dict) else {}
    settings: dict[str, Any] = {}

    text_value = request_data.get("text")
    if isinstance(text_value, str):
        settings["text"] = _truncate_debug_text(text_value, limit=1200)

    if selected_voice_id:
        settings["voiceID"] = selected_voice_id

    for key in ("speed", "volume", "pitch", "key"):
        value = request_data.get(key)
        if value is None and isinstance(extra_params, dict):
            value = extra_params.get(key)
        if value is not None:
            settings[key] = value

    auto_break = request_data.get("auto_break")
    if auto_break is None and isinstance(extra_params, dict):
        auto_break = (
            extra_params.get("autoBreak")
            if "autoBreak" in extra_params
            else extra_params.get("auto_break")
        )
    if auto_break is not None:
        settings["autoBreak"] = auto_break

    output_format = _extract_first_string(
        request_data.get("output_format"),
        request_data.get("outputFormat"),
        extra_params.get("output_format") if isinstance(extra_params, dict) else None,
        extra_params.get("outputFormat") if isinstance(extra_params, dict) else None,
    ) or "mp3"
    output_type = _extract_first_string(
        request_data.get("output_type"),
        request_data.get("outputType"),
        extra_params.get("output_type") if isinstance(extra_params, dict) else None,
        extra_params.get("outputType") if isinstance(extra_params, dict) else None,
    ) or "url"
    settings["outputFormat"] = output_format
    settings["outputType"] = output_type

    payload: dict[str, Any] = {"settings": settings}
    explicit_model = _extract_first_string(
        api_config.get("uvoice_model_id"),
        api_config.get("uvoiceModelId"),
        api_config.get("model_id"),
        api_config.get("modelId"),
    )
    if explicit_model:
        payload["model"] = explicit_model
    return payload


def _build_audio_debug_request_snapshot(request_data: dict[str, Any]) -> dict[str, Any]:
    api_config_raw = request_data.get("api_config")
    api_config = api_config_raw if isinstance(api_config_raw, dict) else {}
    extra_params_raw = request_data.get("extra_params")
    extra_params = extra_params_raw if isinstance(extra_params_raw, dict) else {}

    selected_voice_id = _extract_first_string(
        request_data.get("voice_id"),
        request_data.get("voice"),
        extra_params.get("voiceID"),
        extra_params.get("voiceId"),
        extra_params.get("voice_id"),
        extra_params.get("voice"),
    )
    provider_hint = _infer_audio_provider_hint(request_data.get("model"), api_config)
    endpoint, request_url = _resolve_audio_api_target(provider_hint, api_config)

    if provider_hint == "uvoice":
        provider_payload = _build_uvoice_payload_preview(request_data, api_config, selected_voice_id)
    elif provider_hint == "wavespeed_ai":
        text_input_key = _extract_first_string(
            api_config.get("text_input_key"),
            api_config.get("textInputKey"),
        ) or "text"
        provider_payload = {
            key: _mask_sensitive_debug_value(value, key)
            for key, value in extra_params.items()
            if value is not None
        }
        provider_payload[text_input_key] = _truncate_debug_text(
            str(request_data.get("text") or ""),
            limit=1200,
        )
        if request_data.get("voice"):
            provider_payload.setdefault("voice", request_data.get("voice"))
        if request_data.get("voice_id"):
            provider_payload.setdefault("voice_id", request_data.get("voice_id"))
        if request_data.get("speed") is not None:
            provider_payload.setdefault("speed", request_data.get("speed"))
        if request_data.get("output_format"):
            provider_payload.setdefault("format", request_data.get("output_format"))
    else:
        provider_payload = {
            "model": request_data.get("model"),
            "text": _truncate_debug_text(str(request_data.get("text") or ""), limit=1200),
            "voice": request_data.get("voice"),
            "voice_id": request_data.get("voice_id"),
            "speed": request_data.get("speed"),
            "extra_params": extra_params,
        }

    text_value = str(request_data.get("text") or "")
    return _mask_sensitive_debug_value({
        "provider_hint": provider_hint,
        "selected_voice_id": selected_voice_id,
        "text_length": len(text_value),
        "text_preview": _truncate_debug_text(text_value, limit=320),
        "api": {
            "provider": provider_hint,
            "method": "POST",
            "endpoint": endpoint,
            "request_url": request_url,
            "voice_id": selected_voice_id,
            "request_payload": provider_payload,
        },
    })


def _extract_exception_debug_payload(error: Exception) -> dict[str, Any]:
    status_code = getattr(error, "status_code", None)
    detail = getattr(error, "detail", None)

    parsed_message = None
    provider_detail: Any = None
    if isinstance(detail, dict):
        parsed_message = _extract_first_string(
            detail.get("message"),
            detail.get("detail"),
            detail.get("error"),
        )
        provider_detail = detail
    elif isinstance(detail, str):
        parsed_message = detail.strip() or None
        provider_detail = detail

    return {
        "status_code": int(status_code) if isinstance(status_code, int) else None,
        "message": parsed_message or str(error),
        "detail": _mask_sensitive_debug_value(provider_detail),
    }


async def _send_failure_notifications(task_id: str, user_id: str, media_type: str, error: str):
    """Notify the owner of a failed task and auto-report genuine system failures."""
    is_policy_error = media_type == "image" and _is_openai_policy_media_error(error)
    is_kie_billing_rejection = "KIE_PROVIDER_BILLING_REJECTED" in str(error)
    async with AsyncSessionLocal() as db:
        model_name = None
        external_task_id = None
        try:
            from app.services.notification_service import notify_task_failed, notify_admin_task_alert

            # Notify the user who owns the task
            await notify_task_failed(
                db=db, user_id=str(user_id), task_id=task_id,
                media_type=media_type, error=error,
                user_message=(
                    "Image generation was blocked because OpenAI's content policy rejected "
                    "this request. Please revise the prompt or reference image and try again."
                    if is_policy_error else
                    (
                        "Kie.ai ปฏิเสธการคิดเงินของงานนี้ (รหัส 812) แม้ยอดเครดิต SmartAIHub "
                        "ไม่ใช่สาเหตุของข้อผิดพลาดนี้ และรหัสนี้ไม่ใช่ rate limit 429 ระบบจึงยังไม่ลองส่งซ้ำอัตโนมัติ "
                        "กรุณาตรวจงานใน Kie.ai Logs หรือติดต่อ Kie.ai support ก่อนลองใหม่ "
                        f"รายละเอียด: {error[:400]}"
                    ) if is_kie_billing_rejection else None
                ),
            )

            # A policy refusal is caused by the user's prompt/reference, not by
            # SmartAIHub. Keep it out of admin alerts.
            if is_policy_error:
                return

            # Notify all admins
            await notify_admin_task_alert(
                db=db,
                title=(
                    "Kie.ai billing/account rejection requires provider review"
                    if is_kie_billing_rejection
                    else "Media task failed after max retries"
                ),
                message=f"User {user_id} — {media_type} task {task_id}: {error[:200]}",
                data={"task_id": task_id, "user_id": user_id, "media_type": media_type},
                send_email=True,
            )
        except Exception as notify_err:
            logger.warning("failure_notification_error", task_id=task_id, error=str(notify_err))

        # Even if owner notification itself failed, a policy refusal must never
        # become an automatic feedback ticket.
        if is_policy_error:
            return

        # Best-effort lookup of extra context for the auto-report. Runs even if
        # the notification calls above failed — the auto-report must not be
        # skipped just because in-app notifications had a problem.
        try:
            lookup_result = await db.execute(
                select(MediaTask.model, MediaTask.task_id).filter(MediaTask.id == task_id)
            )
            lookup_row = lookup_result.first()
            if lookup_row:
                model_name, external_task_id = lookup_row[0], lookup_row[1]
        except Exception as lookup_err:
            logger.debug(
                "failure_notification_task_lookup_failed", task_id=task_id, error=str(lookup_err)
            )

        # Auto-file an admin feedback ticket for this permanent failure.
        # Fire-and-forget: report_system_failure() never raises and never
        # affects Celery task retry/failure semantics.
        from app.services.system_auto_report import report_system_failure

        await report_system_failure(
            source="python_media_tasks",
            user_id=user_id,
            title=f"Media generation failed ({media_type})",
            error_message=error,
            job_id=task_id,
            extra={
                "media_type": media_type,
                "model": model_name,
                "external_task_id": external_task_id,
            },
        )


async def _generate_image_async(task_id: str, user_id: str, request_data: dict):
    """
    Async implementation of image generation
    """
    async with AsyncSessionLocal() as db:
        task = None
        user = None
        api_config = request_data.get("api_config") if isinstance(request_data, dict) else None
        if not isinstance(api_config, dict):
            api_config = {}
        trace_id = str(
            api_config.get("trace_id")
            or api_config.get("debug_trace_id")
            or ""
        ).strip() or None
        try:
            debug_log_file = write_media_debug_event("image.task.start", {
                "trace_id": trace_id,
                "task_id": task_id,
                "user_id": user_id,
                "model": request_data.get("model"),
                "provider_hint": api_config.get("provider"),
                "request_keys": sorted(list(request_data.keys())) if isinstance(request_data, dict) else [],
            })
            # Celery is at-least-once. Serialize duplicate deliveries so a
            # re-published claim cannot create a second provider task.
            await db.execute(
                text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
                {"lock_key": f"kie-image-user:{user_id}"},
            )
            result = await db.execute(
                select(MediaTask).filter(MediaTask.id == task_id).with_for_update()
            )
            task = result.scalar_one_or_none()

            if task is not None:
                persisted_state = _enum_value_or_str(task.status)
                if persisted_state in {
                    TaskStatus.COMPLETED.value,
                    TaskStatus.FAILED.value,
                    TaskStatus.CANCELLED.value,
                }:
                    return {"status": "terminal", "task_id": task_id, "state": persisted_state}
                existing_provider_task_id = (
                    task.task_id.strip()
                    if isinstance(task.task_id, str)
                    else ""
                )
                if existing_provider_task_id:
                    task.status = TaskStatus.PROCESSING.value
                    await db.commit()
                    _enqueue_kie_image_poll(task_id, KIE_IMAGE_CALLBACK_FALLBACK_SECONDS)
                    polling = _coerce_json_dict(task.result_data).get("polling")
                    return {
                        "status": "submitted",
                        "task_id": task_id,
                        "external_task_id": existing_provider_task_id,
                        "provider": polling.get("provider") if isinstance(polling, dict) else None,
                        "duplicate_delivery": True,
                    }
                if persisted_state == TaskStatus.PROCESSING.value and task.started_at is not None:
                    await db.commit()
                    return {
                        "status": "processing",
                        "task_id": task_id,
                        "duplicate_delivery": True,
                    }

            result = await db.execute(
                select(User).filter(User.id == user_id)
            )
            user = result.scalar_one_or_none()

            if not task or not user:
                logger.error("task_or_user_not_found", task_id=task_id, user_id=user_id)
                return {"status": "failed", "error": "Task or user not found"}

            # Update status to processing
            task.status = TaskStatus.PROCESSING
            task.started_at = datetime.now(timezone.utc)
            await db.commit()

            # Create generation request
            request = ImageGenerationRequest(**request_data)
            validate_image_prompt_safety(request.extra_params)

            # Call LLM Gateway
            gateway = LLMGateway(db)
            response = await gateway.generate_image(
                request,
                user,
                wait_for_completion=False,
            )

            provider_task_id = response.id or None
            if provider_task_id:
                task.task_id = provider_task_id

            result_url = response.data[0].get("url") if response.data else None
            if response.provider == "kie_ai" and not provider_task_id and not result_url:
                raise RuntimeError("Kie.ai submission returned no provider task ID")
            task.result_url = result_url
            submission_record = None
            kie_polling_record = None
            wavespeed_polling_record = None
            if response.provider == "wavespeed_ai" and provider_task_id:
                from app.llm_proxy.providers.wavespeed_media_provider import WaveSpeedMediaProvider
                from app.services.media_provider_service import get_media_provider_key

                provider_config = await get_media_provider_key("wavespeed_ai")
                if not provider_config or not provider_config.get("apiKey"):
                    raise RuntimeError("WaveSpeed provider configuration unavailable after image submission")
                extra_params = request.extra_params if isinstance(request.extra_params, dict) else {}
                api_config = request.api_config if isinstance(request.api_config, dict) else {}
                reference_image_urls = request.reference_image_urls or extra_params.get("images")
                has_references = bool(reference_image_urls)
                submit_endpoint = gateway._get_api_config_string(
                    api_config,
                    "endpoint_with_references" if has_references else "endpoint",
                )
                provider_model_id = gateway._get_api_config_string(
                    api_config,
                    "provider_model_id_with_references" if has_references else "provider_model_id",
                )
                if not submit_endpoint:
                    model_stem = request.model.split("/text-to-image", 1)[0]
                    submit_endpoint = f"/{model_stem}/edit" if has_references else f"/{model_stem}/text-to-image"
                if not provider_model_id:
                    model_stem = request.model.split("/text-to-image", 1)[0]
                    provider_model_id = f"{model_stem}/edit" if has_references else request.model
                wavespeed_provider = WaveSpeedMediaProvider(
                    api_key=provider_config["apiKey"],
                    base_url=provider_config.get("baseUrl"),
                    submit_endpoint=submit_endpoint,
                    result_endpoint_template=WaveSpeedMediaProvider.resolve_result_endpoint_template(api_config),
                    provider_model_id=provider_model_id,
                )
                try:
                    wavespeed_submission = {
                        "provider": "wavespeed_ai",
                        "provider_model_id": provider_model_id,
                        "provider_task_id": provider_task_id,
                        "base_url": wavespeed_provider.base_url,
                        "submit_endpoint": wavespeed_provider.submit_endpoint,
                        "result_endpoint_template": wavespeed_provider.result_endpoint_template,
                        "media_type": "image",
                        "request_summary": {
                            "prompt_length": len(request.prompt or ""),
                            "reference_image_count": len(reference_image_urls or []),
                            "aspect_ratio": request.aspect_ratio or extra_params.get("aspect_ratio") or "1:1",
                            "resolution": request.resolution or extra_params.get("resolution") or "1k",
                            "quality": extra_params.get("quality") or "medium",
                            "output_format": request.output_format or extra_params.get("output_format") or "png",
                        },
                    }
                finally:
                    await wavespeed_provider.aclose()
                submission_record = _make_json_safe(wavespeed_submission)
                wavespeed_polling_record = {
                    "provider": "wavespeed_ai",
                    "state": "scheduled",
                    "attempts": 0,
                    "raw_status": "created",
                    "last_delay_seconds": 0,
                    "next_delay_seconds": 3,
                }
            if response.provider == "magnific":
                submission_record = _build_magnific_submission_record(
                    provider_task_id=provider_task_id,
                    model_id=request.model,
                    media_type="image",
                    request_data=request_data,
                )
            if response.provider == "kie_ai" and provider_task_id and not result_url:
                # Anchor the deadline to the provider submission, not the
                # local task-processing timestamp. The latter can include
                # queue/admission time and caused valid Kie jobs to be timed
                # out before the provider finished them.
                previous_polling = _coerce_json_dict(task.result_data).get("polling")
                previous_retry_count = (
                    int(previous_polling.get("provider_retry_count") or 0)
                    if isinstance(previous_polling, dict)
                    else 0
                )
                kie_polling_record = {
                    "provider": "kie_ai",
                    "state": "scheduled",
                    "attempts": 0,
                    "provider_retry_count": previous_retry_count,
                    "raw_state": "created",
                    "started_at": datetime.now(timezone.utc).isoformat(),
                }
            task.result_data = _make_json_safe({
                "response": response.dict(),
                **({"feature_186_external": _feature_186_external_context()} if _feature_186_external_context() else {}),
                **({"submission": submission_record} if submission_record else {}),
                **(
                    {
                        "polling": {
                            "provider": "magnific",
                            "state": "scheduled",
                            "attempts": 0,
                            "raw_status": "created",
                            "last_delay_seconds": 0,
                            "next_delay_seconds": _get_magnific_poll_policy(request.model)["initial"],
                        },
                    }
                    if response.provider == "magnific" and provider_task_id and not result_url
                    else {}
                ),
                **({"polling": kie_polling_record} if kie_polling_record else {}),
                **({"polling": wavespeed_polling_record} if wavespeed_polling_record else {}),
            })
            task.credits_used = int(response.credits_used) if response.credits_used else None
            task.credits_balance = int(response.credits_balance) if response.credits_balance else None
            if result_url:
                task.status = TaskStatus.COMPLETED
                task.completed_at = datetime.utcnow()
            await db.commit()
            write_media_debug_event("image.task.completed", {
                "trace_id": trace_id,
                "task_id": task_id,
                "provider_task_id": provider_task_id,
                "has_result_url": bool(task.result_url),
                "provider": response.provider,
                "log_file": debug_log_file,
            })

            if result_url:
                logger.info("generate_image_task_completed", task_id=task_id, provider_task_id=provider_task_id)
                await _dispatch_pending_image_tasks_async(user_id)
                return {
                    "status": "completed",
                    "task_id": task_id,
                    "external_task_id": provider_task_id,
                    "result_url": task.result_url,
                }

            if response.provider == "magnific" and provider_task_id:
                _enqueue_magnific_poll(task_id, _get_magnific_poll_policy(request.model)["initial"])
            if response.provider == "wavespeed_ai" and provider_task_id:
                _enqueue_wavespeed_poll(task_id, 3)
            if response.provider == "kie_ai" and provider_task_id:
                _enqueue_kie_image_poll(task_id, KIE_IMAGE_CALLBACK_FALLBACK_SECONDS)

            logger.info("generate_image_task_submitted", task_id=task_id, provider_task_id=provider_task_id)
            return {
                "status": "submitted",
                "task_id": task_id,
                "external_task_id": provider_task_id,
                "provider": response.provider,
                "result_url": None,
            }

        except KieSubmissionDeferred:
            # Admission is a queue state, not a generation failure.
            raise
        except Exception as e:
            logger.error("generate_image_task_failed", task_id=task_id, error=str(e))
            debug_log_file = write_media_debug_event("image.task.failed", {
                "trace_id": trace_id,
                "task_id": task_id,
                "user_id": user_id,
                "model": request_data.get("model") if isinstance(request_data, dict) else None,
                "provider_hint": api_config.get("provider"),
                "error": str(e),
            })

            # Update task status to failed
            try:
                if task is not None:
                    task.result_data = _merge_task_result_data(
                        task.result_data,
                        {
                            "debug": {
                                "trace_id": trace_id,
                                "provider_hint": api_config.get("provider"),
                                "log_file": debug_log_file,
                            },
                            "failure": {
                                "error": str(e),
                                "error_type": type(e).__name__,
                                "provider": (
                                    api_config.get("provider")
                                    or api_config.get("providerName")
                                ),
                                "provider_message": str(e),
                            },
                        },
                        remove_keys=("retry",),
                    )
                    await db.commit()
            except:
                pass

            raise


KIE_IMAGE_ADMISSION_MAX_WAIT_SECONDS = 600


@job_task_registry.task(bind=True, max_retries=3, retry_deadline_seconds=600)
def generate_image_task(self, task_id: str, user_id: str, request_data: dict):
    """Compatibility task registration for canonical image execution."""
    logger.info("generate_image_task_started", task_id=task_id, user_id=user_id)
    headers = dict(self.request.headers or {})
    deferred_count = int(headers.get("kie_admission_deferrals", 0))
    generation_retries = max(0, self.request.retries - deferred_count)

    try:
        result = _run_async(_generate_image_async(task_id, user_id, request_data))
        return result

    except KieSubmissionDeferred as e:
        logger.info(
            "generate_image_task_rate_limited",
            task_id=task_id,
            user_id=user_id,
            retry_after_seconds=e.retry_after_seconds,
            storage_available=e.storage_available,
        )
        now = datetime.now(timezone.utc).timestamp()
        deadline = float(headers.setdefault(
            "kie_admission_deadline", now + KIE_IMAGE_ADMISSION_MAX_WAIT_SECONDS
        ))
        if now < deadline:
            delay = min(e.retry_after_seconds, max(1, int(deadline - now)))
            headers["kie_admission_deferrals"] = deferred_count + 1
            _run_async(
                _mark_task_retrying_async(
                    task_id,
                    e,
                    retry_after_seconds=delay,
                )
            )
            _request_control_plane_retry(e)

        error = RuntimeError(
            f"KIE_IMAGE_ADMISSION_TIMEOUT: Image submission could not proceed within "
            f"{KIE_IMAGE_ADMISSION_MAX_WAIT_SECONDS}s. Last queue check: {e} "
            "Please try again after the queue service is available."
        )
        _run_async(_mark_task_failed_async(task_id, error))
        _run_async(_send_failure_notifications(task_id, user_id, "image", str(error)))
        _run_async(_dispatch_pending_image_tasks_async(user_id))
        return {"status": "failed", "task_id": task_id, "error": str(error)}

    except Exception as e:
        logger.error("generate_image_task_exception", task_id=task_id, error=str(e))

        if _is_non_retryable_media_error(e):
            try:
                _run_async(_mark_task_failed_async(task_id, e))
            except Exception as fail_state_error:
                logger.warning("generate_image_task_non_retryable_state_update_failed", task_id=task_id, error=str(fail_state_error))
            _run_async(_send_failure_notifications(task_id, user_id, "image", str(e)))
            _run_async(_dispatch_pending_image_tasks_async(user_id))
            return {"status": "failed", "task_id": task_id, "error": str(e), "retryable": False}

        # Retry if max_retries not reached
        if generation_retries < self.max_retries:
            try:
                _run_async(_mark_task_retrying_async(task_id, e, retry_after_seconds=60))
            except Exception as retry_state_error:
                logger.warning("generate_image_task_retry_state_update_failed", task_id=task_id, error=str(retry_state_error))
            _request_control_plane_retry(e)

        # Max retries exhausted — notify user + admins
        try:
            _run_async(_mark_task_failed_async(task_id, e))
        except Exception as fail_state_error:
            logger.warning("generate_image_task_final_state_update_failed", task_id=task_id, error=str(fail_state_error))
        _run_async(_send_failure_notifications(task_id, user_id, "image", str(e)))
        _run_async(_dispatch_pending_image_tasks_async(user_id))
        return {"status": "failed", "task_id": task_id, "error": str(e)}


@job_task_registry.task(bind=True, max_retries=3)
def poll_kie_image_task(self, task_id: str, reconciliation_only: bool = False):
    """Perform a single Kie image status check without occupying a worker."""
    logger.info("poll_kie_image_task_started", task_id=task_id)
    try:
        return _mark_one_shot_poll_complete(
            _run_async(
                _poll_kie_image_task_async(
                    task_id,
                    schedule_next_poll=True,
                    reconciliation_only=reconciliation_only,
                )
            )
        )
    except Exception as exc:
        logger.warning(
            "poll_kie_image_task_exception",
            task_id=task_id,
            error_type=type(exc).__name__,
        )
        # A policy/input refusal is terminal even when the provider surfaces
        # it as an exception instead of a normal `state=fail` response. Do
        # not spend Celery retries polling or resubmitting the same request.
        if _is_non_retryable_media_error(exc):
            try:
                _run_async(_mark_task_failed_async(task_id, exc))
                owner_id = _run_async(_get_media_task_owner_id_async(task_id))
                if owner_id is not None:
                    _run_async(_send_failure_notifications(task_id, owner_id, "image", str(exc)))
                    _run_async(_dispatch_pending_image_tasks_async(owner_id))
            except Exception as state_error:
                logger.warning(
                    "poll_kie_image_task_non_retryable_state_update_failed",
                    task_id=task_id,
                    error_type=type(state_error).__name__,
                )
            return {"status": "failed", "task_id": task_id, "error": str(exc), "retryable": False}
        if self.request.retries < self.max_retries:
            _request_control_plane_retry(exc)
        try:
            _run_async(_mark_task_failed_async(task_id, exc))
            owner_id = _run_async(_get_media_task_owner_id_async(task_id))
            if owner_id is not None:
                _run_async(_send_failure_notifications(task_id, owner_id, "image", str(exc)))
                _run_async(_dispatch_pending_image_tasks_async(owner_id))
        except Exception as state_error:
            logger.warning(
                "poll_kie_image_task_final_state_update_failed",
                task_id=task_id,
                error_type=type(state_error).__name__,
            )
        return {"status": "failed", "task_id": task_id, "error": str(exc)}


async def _generate_video_async(task_id: str, user_id: str, request_data: dict):
    """
    Async implementation of video generation
    """
    async with AsyncSessionLocal() as db:
        task = None
        try:
            result = await db.execute(
                select(MediaTask).filter(MediaTask.id == task_id)
            )
            task = result.scalar_one_or_none()

            result = await db.execute(
                select(User).filter(User.id == user_id)
            )
            user = result.scalar_one_or_none()

            if not task or not user:
                logger.error("task_or_user_not_found", task_id=task_id, user_id=user_id)
                return {"status": "failed", "error": "Task or user not found"}

            task.status = TaskStatus.PROCESSING
            task.started_at = datetime.now(timezone.utc)
            await db.commit()

            request = VideoGenerationRequest(**request_data)
            gateway = LLMGateway(db)
            # Async queue mode: submit to provider quickly and avoid blocking worker on long polling.
            response = await gateway.generate_video(request, user, wait_for_completion=False)

            external_task_id = response.id or None
            if external_task_id:
                task.task_id = external_task_id

            submission_record: dict[str, Any] | None = None
            if response.provider == "wavespeed_ai" and external_task_id:
                from app.llm_proxy.providers.wavespeed_media_provider import WaveSpeedMediaProvider
                from app.services.media_provider_service import get_media_provider_key

                provider_config = await get_media_provider_key("wavespeed_ai")
                if not provider_config or not provider_config.get("apiKey"):
                    raise RuntimeError("WaveSpeed provider configuration unavailable after submission")

                extra_params = request.extra_params if isinstance(request.extra_params, dict) else {}
                api_config = request.api_config if isinstance(request.api_config, dict) else {}
                aspect_ratio = (
                    request.aspect_ratio
                    or gateway._get_api_config_string(extra_params, "aspect_ratio", "aspectRatio")
                    or "16:9"
                )
                duration = request.duration or int(
                    gateway._get_api_config_string(extra_params, "duration", "seconds") or 5
                )
                resolution = request.resolution or gateway._get_api_config_string(extra_params, "resolution", "size")

                wavespeed_provider = WaveSpeedMediaProvider(
                    api_key=provider_config["apiKey"],
                    base_url=provider_config.get("baseUrl"),
                    submit_endpoint=WaveSpeedMediaProvider.resolve_submit_endpoint(api_config),
                    result_endpoint_template=WaveSpeedMediaProvider.resolve_result_endpoint_template(api_config),
                    provider_model_id=WaveSpeedMediaProvider.resolve_provider_model_id(request.model, api_config),
                )
                try:
                    submission_record = wavespeed_provider.build_submission_record(
                        provider_task_id=external_task_id,
                        prompt=request.prompt,
                        reference_image_urls=request.reference_image_urls,
                        aspect_ratio=aspect_ratio,
                        duration=duration,
                        resolution=resolution,
                        used_sync_mode=False,
                    )
                finally:
                    await wavespeed_provider.aclose()
            elif response.provider == "magnific" and external_task_id:
                submission_record = _build_magnific_submission_record(
                    provider_task_id=external_task_id,
                    model_id=request.model,
                    media_type="video",
                    request_data=request_data,
                )

            task.result_data = _make_json_safe({
                **({"feature_186_external": _feature_186_external_context()} if _feature_186_external_context() else {}),
                **({"submission": submission_record} if submission_record else {"submission": response.dict()}),
                "response": response.dict(),
                **(
                    {
                        "polling": {
                            "provider": "wavespeed_ai",
                            "state": "scheduled",
                            "attempts": 0,
                            "raw_status": "created",
                            "last_delay_seconds": 0,
                            "next_delay_seconds": 3,
                        },
                    }
                    if response.provider == "wavespeed_ai"
                    else {}
                ),
                **(
                    {
                        "polling": {
                            "provider": "magnific",
                            "state": "scheduled",
                            "attempts": 0,
                            "raw_status": "created",
                            "last_delay_seconds": 0,
                            "next_delay_seconds": _get_magnific_poll_policy(request.model)["initial"],
                        },
                    }
                    if response.provider == "magnific"
                    else {}
                ),
            })
            task.credits_used = int(response.credits_used) if response.credits_used else None
            task.credits_balance = int(response.credits_balance) if response.credits_balance else None

            # If provider returns a ready URL immediately, finish now. Otherwise stay processing.
            immediate_url = response.data[0].get("url") if response.data else None
            if immediate_url:
                task.status = TaskStatus.COMPLETED
                task.result_url = immediate_url
                task.completed_at = datetime.utcnow()
                await db.commit()
                logger.info("generate_video_task_completed_immediate", task_id=task_id, external_task_id=external_task_id)
                return {
                    "status": "completed",
                    "task_id": task_id,
                    "external_task_id": external_task_id,
                    "provider": response.provider,
                    "result_url": task.result_url,
                }

            await db.commit()
            if response.provider == "wavespeed_ai":
                _enqueue_wavespeed_poll(task_id, 3)
            if response.provider == "magnific":
                _enqueue_magnific_poll(task_id, _get_magnific_poll_policy(request.model)["initial"])
            logger.info("generate_video_task_submitted", task_id=task_id, external_task_id=external_task_id)
            return {
                "status": "submitted",
                "task_id": task_id,
                "external_task_id": external_task_id,
                "provider": response.provider,
            }

        except Exception as e:
            logger.error("generate_video_task_failed", task_id=task_id, error=str(e))

            try:
                if task is not None:
                    task.result_data = _merge_task_result_data(
                        task.result_data,
                        {
                            "failure": {
                                "error": str(e),
                                "error_type": type(e).__name__,
                            },
                        },
                        remove_keys=("retry",),
                    )
                    await db.commit()
            except:
                pass

            raise


@job_task_registry.task(bind=True, max_retries=3)
def generate_video_task(self, task_id: str, user_id: str, request_data: dict):
    """Compatibility task registration for canonical video execution."""
    logger.info("generate_video_task_started", task_id=task_id, user_id=user_id)

    try:
        result = _run_async(_generate_video_async(task_id, user_id, request_data))
        return result

    except Exception as e:
        logger.error("generate_video_task_exception", task_id=task_id, error=str(e))

        if _is_non_retryable_media_error(e):
            try:
                _run_async(_mark_task_failed_async(task_id, e))
            except Exception as fail_state_error:
                logger.warning("generate_video_task_non_retryable_state_update_failed", task_id=task_id, error=str(fail_state_error))
            _run_async(_send_failure_notifications(task_id, user_id, "video", str(e)))
            return {"status": "failed", "task_id": task_id, "error": str(e), "retryable": False}

        if self.request.retries < self.max_retries:
            try:
                _run_async(_mark_task_retrying_async(task_id, e, retry_after_seconds=120))
            except Exception as retry_state_error:
                logger.warning("generate_video_task_retry_state_update_failed", task_id=task_id, error=str(retry_state_error))
            _request_control_plane_retry(e)

        # Max retries exhausted — notify user + admins
        try:
            _run_async(_mark_task_failed_async(task_id, e))
        except Exception as fail_state_error:
            logger.warning("generate_video_task_final_state_update_failed", task_id=task_id, error=str(fail_state_error))
        _run_async(_send_failure_notifications(task_id, user_id, "video", str(e)))
        return {"status": "failed", "task_id": task_id, "error": str(e)}


@job_task_registry.task(bind=True, max_retries=3)
def poll_wavespeed_video_task(self, task_id: str):
    """Poll a submitted WaveSpeed task and reschedule until terminal or timed out."""
    logger.info("poll_wavespeed_video_task_started", task_id=task_id)

    try:
        return _mark_one_shot_poll_complete(
            _run_async(_poll_wavespeed_video_task_async(task_id, schedule_next_poll=True))
        )
    except Exception as e:
        logger.error("poll_wavespeed_video_task_exception", task_id=task_id, error=str(e))

        if self.request.retries < self.max_retries:
            _request_control_plane_retry(e)

        try:
            _run_async(_mark_task_failed_async(task_id, e))
        except Exception as fail_state_error:
            logger.warning(
                "poll_wavespeed_video_task_final_state_update_failed",
                task_id=task_id,
                error=str(fail_state_error),
            )
        return {"status": "failed", "task_id": task_id, "error": str(e)}


@job_task_registry.task(bind=True, max_retries=3)
def poll_magnific_media_task(self, task_id: str):
    """Poll a submitted Magnific task and reschedule until terminal or timed out."""
    logger.info("poll_magnific_media_task_started", task_id=task_id)

    try:
        return _mark_one_shot_poll_complete(
            _run_async(_poll_magnific_media_task_async(task_id, schedule_next_poll=True))
        )
    except Exception as e:
        logger.error("poll_magnific_media_task_exception", task_id=task_id, error=str(e))

        if self.request.retries < self.max_retries:
            _request_control_plane_retry(e)

        try:
            _run_async(_mark_task_failed_async(task_id, e))
        except Exception as fail_state_error:
            logger.warning(
                "poll_magnific_media_task_final_state_update_failed",
                task_id=task_id,
                error=str(fail_state_error),
            )
        return {"status": "failed", "task_id": task_id, "error": str(e)}


async def _generate_audio_async(task_id: str, user_id: str, request_data: dict):
    """
    Async implementation of audio generation
    """
    async with AsyncSessionLocal() as db:
        task = None
        api_config = request_data.get("api_config") if isinstance(request_data, dict) else None
        if not isinstance(api_config, dict):
            api_config = {}
        trace_id = str(
            api_config.get("trace_id")
            or api_config.get("debug_trace_id")
            or ""
        ).strip() or None
        audio_debug_snapshot = _build_audio_debug_request_snapshot(
            request_data if isinstance(request_data, dict) else {}
        )
        debug_log_file = write_media_debug_event("audio.task.start", {
            "trace_id": trace_id,
            "task_id": task_id,
            "user_id": user_id,
            "model": request_data.get("model") if isinstance(request_data, dict) else None,
            "provider_hint": audio_debug_snapshot.get("provider_hint"),
            "selected_voice_id": audio_debug_snapshot.get("selected_voice_id"),
            "api": audio_debug_snapshot.get("api"),
            "request_keys": sorted(list(request_data.keys())) if isinstance(request_data, dict) else [],
        })
        try:
            result = await db.execute(
                select(MediaTask).filter(MediaTask.id == task_id)
            )
            task = result.scalar_one_or_none()

            result = await db.execute(
                select(User).filter(User.id == user_id)
            )
            user = result.scalar_one_or_none()

            if not task or not user:
                logger.error("task_or_user_not_found", task_id=task_id, user_id=user_id)
                return {"status": "failed", "error": "Task or user not found"}

            task.status = TaskStatus.PROCESSING
            task.started_at = datetime.now(timezone.utc)
            await db.commit()

            request = AudioGenerationRequest(**request_data)
            gateway = LLMGateway(db)
            response = await gateway.generate_audio(request, user)

            provider_task_id = response.id or None
            if provider_task_id:
                task.task_id = provider_task_id

            result_url = response.data[0].get("url") if response.data else None
            task.result_url = result_url
            response_metadata = response.metadata if isinstance(response.metadata, dict) else {}
            task.result_data = _make_json_safe({
                "response": response.dict(),
                **response_metadata,
                "debug": {
                    "trace_id": trace_id,
                    "provider_hint": audio_debug_snapshot.get("provider_hint"),
                    "selected_voice_id": audio_debug_snapshot.get("selected_voice_id"),
                    "log_file": debug_log_file,
                    "api": audio_debug_snapshot.get("api"),
                },
            })
            task.credits_used = int(response.credits_used) if response.credits_used else None
            task.credits_balance = int(response.credits_balance) if response.credits_balance else None
            if result_url or response_metadata.get("artifactKind") == "transcript":
                task.status = TaskStatus.COMPLETED
                task.completed_at = datetime.utcnow()
            await db.commit()
            write_media_debug_event("audio.task.completed", {
                "trace_id": trace_id,
                "task_id": task_id,
                "provider_task_id": provider_task_id,
                "result_url": task.result_url,
                "provider": response.provider,
                "log_file": debug_log_file,
            })

            if result_url or response_metadata.get("artifactKind") == "transcript":
                logger.info("generate_audio_task_completed", task_id=task_id, provider_task_id=provider_task_id)
                return {
                    "status": "completed",
                    "task_id": task_id,
                    "external_task_id": provider_task_id,
                    "result_url": task.result_url,
                }

            logger.info("generate_audio_task_submitted", task_id=task_id, provider_task_id=provider_task_id)
            return {
                "status": "submitted",
                "task_id": task_id,
                "external_task_id": provider_task_id,
                "result_url": None,
            }

        except Exception as e:
            logger.error("generate_audio_task_failed", task_id=task_id, error=str(e))
            exception_debug = _extract_exception_debug_payload(e)
            write_media_debug_event("audio.task.failed", {
                "trace_id": trace_id,
                "task_id": task_id,
                "user_id": user_id,
                "model": request_data.get("model") if isinstance(request_data, dict) else None,
                "provider_hint": audio_debug_snapshot.get("provider_hint"),
                "selected_voice_id": audio_debug_snapshot.get("selected_voice_id"),
                "error": str(e),
                "error_type": type(e).__name__,
                "api": {
                    **(audio_debug_snapshot.get("api") if isinstance(audio_debug_snapshot.get("api"), dict) else {}),
                    "response_status": exception_debug.get("status_code"),
                },
                "provider_detail": exception_debug.get("detail"),
                "log_file": debug_log_file,
            })

            try:
                if task is not None:
                    existing_result_data = task.result_data if isinstance(task.result_data, dict) else {}
                    api_debug = (
                        audio_debug_snapshot.get("api")
                        if isinstance(audio_debug_snapshot.get("api"), dict)
                        else {}
                    )
                    task.result_data = _make_json_safe({
                        **{
                            key: value
                            for key, value in existing_result_data.items()
                            if key != "retry"
                        },
                        "debug": {
                            "trace_id": trace_id,
                            "provider_hint": audio_debug_snapshot.get("provider_hint"),
                            "selected_voice_id": audio_debug_snapshot.get("selected_voice_id"),
                            "log_file": debug_log_file,
                            "api": {
                                **api_debug,
                                "response_status": exception_debug.get("status_code"),
                            },
                        },
                        "failure": {
                            "error": str(e),
                            "error_type": type(e).__name__,
                            "http_status_code": exception_debug.get("status_code"),
                            "provider_message": exception_debug.get("message"),
                            "provider_detail": exception_debug.get("detail"),
                        },
                    })
                    await db.commit()
            except Exception:
                pass

            raise


@job_task_registry.task(bind=True, max_retries=3)
def generate_audio_task(self, task_id: str, user_id: str, request_data: dict):
    """Compatibility task registration for canonical audio execution."""
    logger.info("generate_audio_task_started", task_id=task_id, user_id=user_id)

    try:
        result = _run_async(_generate_audio_async(task_id, user_id, request_data))
        return result

    except Exception as e:
        logger.error("generate_audio_task_exception", task_id=task_id, error=str(e))

        if _is_non_retryable_media_error(e):
            try:
                _run_async(_mark_task_failed_async(task_id, e))
            except Exception as fail_state_error:
                logger.warning("generate_audio_task_non_retryable_state_update_failed", task_id=task_id, error=str(fail_state_error))
            _run_async(_send_failure_notifications(task_id, user_id, "audio", str(e)))
            return {"status": "failed", "task_id": task_id, "error": str(e), "retryable": False}

        if self.request.retries < self.max_retries:
            try:
                _run_async(_mark_task_retrying_async(task_id, e, retry_after_seconds=60))
            except Exception as retry_state_error:
                logger.warning("generate_audio_task_retry_state_update_failed", task_id=task_id, error=str(retry_state_error))
            _request_control_plane_retry(e)

        # Max retries exhausted — notify user + admins
        try:
            _run_async(_mark_task_failed_async(task_id, e))
        except Exception as fail_state_error:
            logger.warning("generate_audio_task_final_state_update_failed", task_id=task_id, error=str(fail_state_error))
        _run_async(_send_failure_notifications(task_id, user_id, "audio", str(e)))
        return {"status": "failed", "task_id": task_id, "error": str(e)}


async def _cleanup_expired_tasks_async():
    """
    Async implementation of cleanup expired tasks.
    Deletes terminal media-task rows older than the retention window.
    """
    async with AsyncSessionLocal() as db:
        try:
            # Delete tasks older than 12 days (data retention policy)
            cutoff_date = datetime.utcnow() - timedelta(days=12)

            result = await db.execute(
                select(MediaTask).filter(
                    MediaTask.status.in_([TaskStatus.COMPLETED, TaskStatus.FAILED, TaskStatus.CANCELLED]),
                    MediaTask.completed_at < cutoff_date
                )
            )
            tasks = result.scalars().all()

            deleted_count = 0
            for task in tasks:
                await db.delete(task)
                deleted_count += 1

            await db.commit()

            logger.info(
                "cleanup_expired_tasks_completed",
                deleted_count=deleted_count,
            )
            return {"status": "success", "deleted_count": deleted_count}

        except Exception as e:
            logger.error("cleanup_expired_tasks_failed", error=str(e))
            raise


@job_task_registry.task
def cleanup_expired_tasks():
    """
    Periodic task to cleanup old completed/failed tasks.
    Runs daily at 3:00 AM UTC.
    Deletes tasks older than 12 days to manage storage.
    """
    logger.info("cleanup_expired_tasks_started")

    try:
        result = _run_async(_cleanup_expired_tasks_async())
        return result

    except Exception as e:
        logger.error("cleanup_expired_tasks_exception", error=str(e))
        return {"status": "failed", "error": str(e)}


async def _retry_failed_tasks_async():
    """
    Async implementation of retry failed tasks
    """
    async with AsyncSessionLocal() as db:
        try:
            # Find recently failed tasks (last 1 hour) that might be retryable
            cutoff_date = datetime.utcnow() - timedelta(hours=1)

            result = await db.execute(
                select(MediaTask).filter(
                    MediaTask.status == TaskStatus.FAILED,
                    MediaTask.completed_at > cutoff_date,
                    (MediaTask.error_message.like("%timeout%") |
                     MediaTask.error_message.like("%connection%") |
                     MediaTask.error_message.like("%temporary%"))
                ).limit(10)
            )
            failed_tasks = result.scalars().all()

            retried_count = 0
            image_user_ids: set[int | str] = set()
            for task in failed_tasks:
                # Keep the database query broad enough to recover transient
                # failures, but never let a mixed error string (for example a
                # provider policy refusal mentioning a timeout) re-enter the
                # paid generation queue.
                if _is_non_retryable_media_error(
                    RuntimeError(task.error_message or "")
                ):
                    continue
                # Reset task to pending
                task.status = TaskStatus.PENDING
                task.error_message = None
                task.completed_at = None

                # Re-submit to Celery based on media type
                if task.media_type == MediaType.IMAGE:
                    # Re-arm through the same per-user dispatcher as new
                    # requests. The shared dispatch port preserves the
                    # three-task admission cap and avoids a provider burst.
                    task.task_id = None
                    task.started_at = None
                    task.celery_task_id = None
                    image_user_ids.add(task.user_id)
                elif task.media_type == MediaType.VIDEO:
                    dispatch_python_task(
                        generate_video_task.name,
                        args=[task.id, task.user_id, task.parameters or {}],
                        tenant_id=str(task.tenant_id or "").strip() or None,
                        user_id=task.user_id,
                        idempotency_key=f"media:retry:video:{task.id}",
                        correlation_id=f"media:retry:video:{task.id}",
                        legacy_task=generate_video_task,
                    )
                elif task.media_type == MediaType.AUDIO:
                    dispatch_python_task(
                        generate_audio_task.name,
                        args=[task.id, task.user_id, task.parameters or {}],
                        tenant_id=str(task.tenant_id or "").strip() or None,
                        user_id=task.user_id,
                        idempotency_key=f"media:retry:audio:{task.id}",
                        correlation_id=f"media:retry:audio:{task.id}",
                        legacy_task=generate_audio_task,
                    )

                retried_count += 1

            await db.commit()

            for image_user_id in image_user_ids:
                await _dispatch_pending_image_tasks_async(image_user_id)

            logger.info("retry_failed_tasks_completed", retried_count=retried_count)
            return {"status": "success", "retried_count": retried_count}

        except Exception as e:
            logger.error("retry_failed_tasks_failed", error=str(e))
            raise


@job_task_registry.task
def retry_failed_tasks():
    """
    Periodic task to retry failed tasks with transient errors
    Runs every 15 minutes
    """
    logger.info("retry_failed_tasks_started")

    try:
        result = _run_async(_retry_failed_tasks_async())
        return result

    except Exception as e:
        logger.error("retry_failed_tasks_exception", error=str(e))
        return {"status": "failed", "error": str(e)}


async def _retry_media_callback_events_async():
    """Retry due durable callback events from retry queue."""
    async with AsyncSessionLocal() as db:
        try:
            result = await retry_due_callback_events(db, limit=100)
            logger.info("retry_media_callback_events_completed", **result)
            return {"status": "success", **result}
        except Exception as e:
            logger.error("retry_media_callback_events_failed", error=str(e))
            raise


@job_task_registry.task
def retry_media_callback_events():
    """Periodic retry for callback events in retry_pending status."""
    logger.info("retry_media_callback_events_started")
    try:
        result = _run_async(_retry_media_callback_events_async())
        return result
    except Exception as e:
        logger.error("retry_media_callback_events_exception", error=str(e))
        return {"status": "failed", "error": str(e)}


async def _process_library_index_job_async(job_id: int):
    """Async worker entrypoint for a single library index job."""
    async with AsyncSessionLocal() as db:
        try:
            result = await process_library_index_job(db, job_id)
            logger.info("process_library_index_job_completed", **result)
            return {"status": "success", **result}
        except Exception as e:
            logger.error("process_library_index_job_failed", job_id=job_id, error=str(e))
            raise


@job_task_registry.task
def process_library_index_job_task(job_id: int):
    """Queue worker task for extract/chunk/embed/upsert pipeline."""
    logger.info("process_library_index_job_started", job_id=job_id)
    try:
        return _run_async(_process_library_index_job_async(job_id))
    except Exception as e:
        logger.error("process_library_index_job_exception", job_id=job_id, error=str(e))
        return {"status": "failed", "error": str(e), "job_id": job_id}


async def _retry_library_index_jobs_async():
    """Retry due library index jobs in retry_pending/pending state."""
    async with AsyncSessionLocal() as db:
        try:
            result = await retry_due_library_index_jobs(db, limit=100)
            logger.info("retry_library_index_jobs_completed", **result)
            return {"status": "success", **result}
        except Exception as e:
            logger.error("retry_library_index_jobs_failed", error=str(e))
            raise


@job_task_registry.task
def retry_library_index_jobs():
    """Periodic retry for library index jobs due for execution."""
    logger.info("retry_library_index_jobs_started")
    try:
        return _run_async(_retry_library_index_jobs_async())
    except Exception as e:
        logger.error("retry_library_index_jobs_exception", error=str(e))
        return {"status": "failed", "error": str(e)}


async def _run_library_backfill_batch_async(
    *,
    tenant_id: int | None,
    cursor: int,
    batch_size: int,
    dry_run: bool,
    paused: bool,
    max_enqueue: int,
    rebuild_from_canonical: bool,
):
    """Run one operator-controlled backfill batch for library indexing."""
    async with AsyncSessionLocal() as db:
        try:
            result = await run_library_backfill_batch(
                db,
                tenant_id=tenant_id,
                cursor=cursor,
                batch_size=batch_size,
                dry_run=dry_run,
                paused=paused,
                max_enqueue=max_enqueue,
                rebuild_from_canonical=rebuild_from_canonical,
            )
            logger.info("library_backfill_batch_task_completed", **result)
            return {"status": "success", **result}
        except Exception as e:
            logger.error(
                "library_backfill_batch_task_failed",
                tenant_id=tenant_id,
                cursor=cursor,
                error=str(e),
            )
            raise


@job_task_registry.task
def run_library_backfill_batch_task(
    tenant_id: int | None = None,
    cursor: int = 0,
    batch_size: int = 100,
    dry_run: bool = True,
    paused: bool = False,
    max_enqueue: int = 25,
    rebuild_from_canonical: bool = False,
):
    """Operator-triggered backfill batch with dry-run/pause/resume controls."""
    logger.info(
        "library_backfill_batch_task_started",
        tenant_id=tenant_id,
        cursor=cursor,
        batch_size=batch_size,
        dry_run=dry_run,
        paused=paused,
        max_enqueue=max_enqueue,
        rebuild_from_canonical=rebuild_from_canonical,
    )
    try:
        return _run_async(
            _run_library_backfill_batch_async(
                tenant_id=tenant_id,
                cursor=cursor,
                batch_size=batch_size,
                dry_run=dry_run,
                paused=paused,
                max_enqueue=max_enqueue,
                rebuild_from_canonical=rebuild_from_canonical,
            )
        )
    except Exception as e:
        logger.error("library_backfill_batch_task_exception", error=str(e))
        return {"status": "failed", "error": str(e)}


async def _reindex_all_library_async(tenant_id: int | None):
    """Reindex all library items for the specified tenant (or all tenants)."""
    async with AsyncSessionLocal() as db:
        try:
            result = await reindex_all_library_items(
                db,
                tenant_id=str(tenant_id) if tenant_id else None,
            )
            logger.info("reindex_all_library_task_completed", **result)
            return {"status": "success", **result}
        except Exception as e:
            logger.error("reindex_all_library_task_failed", error=str(e))
            raise


@job_task_registry.task
def reindex_all_library_task(tenant_id: int | None = None):
    """Admin-triggered full reindex of all library items."""
    logger.info("reindex_all_library_task_started", tenant_id=tenant_id)
    try:
        return _run_async(_reindex_all_library_async(tenant_id))
    except Exception as e:
        logger.error("reindex_all_library_task_exception", error=str(e))
        return {"status": "failed", "error": str(e)}


async def _recover_stuck_tasks_async():
    """
    Find and recover tasks stuck in 'processing' status
    This handles tasks that were interrupted by worker restarts or timeouts
    """
    if _feature_186_hard_cutover_enabled():
        # The canonical lease/reconciler and the durable provider poller own
        # this path in PostgreSQL-pull mode. Running the legacy janitor here
        # would race the same MediaTask row and could poll or settle a
        # provider operation outside the canonical lease fence.
        logger.info("feature_186_media_recovery_deferred_to_control_plane")
        return {"status": "skipped", "reason": "feature_186_hard_cutover"}
    async with AsyncSessionLocal() as db:
        try:
            from datetime import timezone

            # Poll tasks that have been processing for at least a short period.
            # This keeps status fresh even when provider callbacks are unavailable.
            cutoff_time = datetime.now(timezone.utc) - timedelta(minutes=2)

            result = await db.execute(
                select(MediaTask).filter(
                    MediaTask.status == TaskStatus.PROCESSING,
                    MediaTask.started_at < cutoff_time,
                ).limit(20)
            )
            stuck_tasks = list(result.scalars().all())

            failed_cutoff_time = datetime.now(timezone.utc) - timedelta(hours=1)
            failed_result = await db.execute(
                select(MediaTask).filter(
                    MediaTask.status == TaskStatus.FAILED,
                    MediaTask.task_id.isnot(None),
                    MediaTask.completed_at > failed_cutoff_time,
                    or_(
                        MediaTask.error_message.like("%has no attribute 'value'%"),
                        MediaTask.error_message.like("%object has no attribute 'value'%"),
                    ),
                ).limit(20)
            )
            recoverable_failed_tasks = [
                task
                for task in failed_result.scalars().all()
                if _is_recoverable_wavespeed_failure(
                    task,
                    _coerce_json_dict(task.result_data).get("submission"),
                )
            ]

            # A legacy poller could mark a Kie task failed at the soft
            # deadline even though the provider was still generating it. Give
            # those rows a bounded reconciliation window so a late provider
            # success is restored instead of leaving a permanent false error.
            kie_failed_result = await db.execute(
                select(MediaTask).filter(
                    MediaTask.status == TaskStatus.FAILED,
                    MediaTask.media_type == MediaType.IMAGE.value,
                    MediaTask.task_id.isnot(None),
                    MediaTask.completed_at > failed_cutoff_time,
                    MediaTask.error_message.like(f"%{KIE_IMAGE_TIMEOUT_ERROR}%"),
                ).limit(20)
            )
            recoverable_failed_kie_tasks = [
                task
                for task in kie_failed_result.scalars().all()
                if (
                    _coerce_json_dict(task.result_data).get("polling", {}).get("provider")
                    == "kie_ai"
                )
            ]
            recoverable_failed_tasks.extend(recoverable_failed_kie_tasks)

            if recoverable_failed_tasks:
                deduped_tasks = {task.id: task for task in stuck_tasks}
                for task in recoverable_failed_tasks:
                    deduped_tasks.setdefault(task.id, task)
                stuck_tasks = list(deduped_tasks.values())

            if not stuck_tasks:
                logger.info("recover_stuck_tasks_none_found")
                return {"status": "success", "recovered_count": 0}

            logger.info(
                "recover_stuck_tasks_found",
                count=len(stuck_tasks),
                recoverable_failed_count=len(recoverable_failed_tasks),
            )

            recovered_count = 0
            failed_count = 0

            for task in stuck_tasks:
                previous_status = task.status
                try:
                    # If a task reached processing but never recorded a provider
                    # task id, there is nothing to poll. Fail it after a short
                    # grace period so Media Studio cannot show it forever.
                    if not task.task_id:
                        now = datetime.now(timezone.utc)
                        task_started = task.started_at or task.created_at
                        if task_started and task_started.tzinfo is None:
                            task_started = task_started.replace(tzinfo=timezone.utc)
                        age_minutes = int((now - task_started).total_seconds() / 60) if task_started else 0
                        if age_minutes < 10:
                            logger.info(
                                "recover_stuck_task_waiting_for_provider_task_id",
                                task_id=task.id,
                                age_minutes=age_minutes,
                            )
                            continue

                        task.status = TaskStatus.FAILED
                        task.error_message = (
                            f"Task was processing for {age_minutes} minutes but no provider task ID "
                            "was recorded. Likely lost before provider submission."
                        )
                        task.completed_at = now
                        failed_count += 1
                        logger.warning(
                            "recover_stuck_task_missing_provider_task_id",
                            task_id=task.id,
                            age_minutes=age_minutes,
                        )
                        continue

                    raw_task_model = str(task.model or "").strip().lower()
                    task_model_name = raw_task_model.split("/", 1)[-1]
                    normalized_task_model = re.sub(r"[^a-z0-9]+", "-", task_model_name).strip("-")
                    logger.info(
                        "recover_stuck_task_polling",
                        task_id=task.id,
                        external_task_id=task.task_id,
                        model=task.model,
                        stuck_since=task.started_at.isoformat() if task.started_at else None,
                    )

                    from app.llm_proxy.providers.byteplus_modelark_provider import BytePlusModelArkProvider
                    from app.llm_proxy.providers.knplabai_provider import KNPLabsProvider
                    from app.llm_proxy.providers.fal_ai_provider import FalAIProvider
                    import httpx
                    task_result_data = _coerce_json_dict(task.result_data)
                    wavespeed_submission = task_result_data.get("submission")

                    if isinstance(wavespeed_submission, dict) and wavespeed_submission.get("provider") == "wavespeed_ai":
                        wavespeed_result = await _poll_wavespeed_video_task_async(
                            task.id,
                            schedule_next_poll=True,
                        )
                        if wavespeed_result.get("status") == "completed":
                            recovered_count += 1
                        elif wavespeed_result.get("status") == "failed":
                            failed_count += 1
                        continue

                    if _is_magnific_task(task, task_result_data.get("submission")):
                        magnific_result = await _poll_magnific_media_task_async(
                            task.id,
                            schedule_next_poll=True,
                        )
                        if magnific_result.get("status") == "completed":
                            recovered_count += 1
                        elif magnific_result.get("status") == "failed":
                            failed_count += 1
                        continue

                    kie_polling = task_result_data.get("polling")
                    if (
                        task.media_type == MediaType.IMAGE.value
                        and isinstance(kie_polling, dict)
                        and kie_polling.get("provider") == "kie_ai"
                    ):
                        is_failed_kie_timeout = (
                            _enum_value_or_str(previous_status) == TaskStatus.FAILED.value
                            and str(task.error_message or "").startswith(KIE_IMAGE_TIMEOUT_ERROR)
                        )
                        kie_result = await _poll_kie_image_task_async(
                            task.id,
                            schedule_next_poll=True,
                            allow_failed_recovery=is_failed_kie_timeout,
                        )
                        if kie_result.get("status") == "completed":
                            recovered_count += 1
                        elif kie_result.get("status") == "failed":
                            failed_count += 1
                        continue

                    if task.model in BytePlusModelArkProvider.VIDEO_MODELS:
                        # --- BytePlus polling branch ---
                        from app.services.media_provider_service import get_media_provider_key
                        provider_config = await get_media_provider_key("byteplus_modelark")
                        if not provider_config or not provider_config.get("apiKey"):
                            logger.warning(
                                "recover_stuck_task_byteplus_not_configured",
                                task_id=task.id,
                            )
                            continue

                        byteplus_client = None
                        try:
                            byteplus_client = BytePlusModelArkProvider(
                                api_key=provider_config["apiKey"],
                                base_url=provider_config.get("baseUrl"),
                            )
                            import httpx
                            try:
                                status_response = await byteplus_client.get_task_status(task.task_id)
                            except httpx.HTTPStatusError as http_err:
                                if http_err.response.status_code == 429:
                                    logger.warning(
                                        "recover_stuck_task_byteplus_rate_limited",
                                        task_id=task.id,
                                        external_task_id=task.task_id,
                                    )
                                    # `continue` propagates through the outer try/finally,
                                    # so byteplus_client.aclose() is called before the loop advances.
                                    continue
                                raise

                            task_state, raw_state = _normalize_byteplus_task_state(status_response)
                            logger.info(
                                "recover_stuck_task_byteplus_status",
                                task_id=task.id,
                                task_state=task_state,
                                raw_state=raw_state,
                            )

                            if task_state == "success":
                                result_url = _extract_byteplus_result_url(status_response)
                                if result_url:
                                    task.status = TaskStatus.COMPLETED
                                    task.result_url = result_url
                                    task.result_data = _make_json_safe(status_response)
                                    task.completed_at = datetime.now(timezone.utc)
                                    recovered_count += 1
                                    logger.info(
                                        "recover_stuck_task_byteplus_completed",
                                        task_id=task.id,
                                        result_url=result_url,
                                    )
                                else:
                                    logger.warning(
                                        "recover_stuck_task_byteplus_success_no_url",
                                        task_id=task.id,
                                    )

                            elif task_state == "fail":
                                error_msg = (
                                    (status_response.get("error") or {}).get("message")
                                    or "Task failed"
                                )
                                task.status = TaskStatus.FAILED
                                task.error_message = f"BytePlus failed: {error_msg[:200]}"
                                task.result_data = _make_json_safe(status_response)
                                task.completed_at = datetime.now(timezone.utc)
                                failed_count += 1
                                logger.warning(
                                    "recover_stuck_task_byteplus_failed",
                                    task_id=task.id,
                                    error=error_msg,
                                )

                            # "processing"/"unknown": do nothing, re-check next cycle

                        finally:
                            if byteplus_client is not None:
                                await byteplus_client.aclose()

                    elif normalized_task_model in {
                        re.sub(r"[^a-z0-9]+", "-", model_name.strip().lower()).strip("-")
                        for model_name in KNPLabsProvider.VIDEO_MODELS
                    }:
                        # --- KNPLabs polling branch ---
                        from app.services.media_provider_service import get_media_provider_key
                        provider_config = await get_media_provider_key("knplabai")
                        if not provider_config or not provider_config.get("apiKey"):
                            provider_config = await get_media_provider_key("knplabs")

                        if not provider_config or not provider_config.get("apiKey"):
                            logger.warning(
                                "recover_stuck_task_knplabs_not_configured",
                                task_id=task.id,
                            )
                            continue

                        knplabs_client = None
                        try:
                            knplabs_client = KNPLabsProvider(
                                api_key=provider_config["apiKey"],
                                base_url=provider_config.get("baseUrl"),
                            )

                            status_response = await knplabs_client.poll_video_status(task.task_id, task.model)
                            task_state = str(status_response.get("status") or status_response.get("state") or "").lower()
                            logger.info(
                                "recover_stuck_task_knplabs_status",
                                task_id=task.id,
                                task_state=task_state,
                                raw_state=status_response.get("status") or status_response.get("state"),
                            )

                            if task_state in {"completed", "complete", "success", "succeeded"}:
                                result_url = knplabs_client.extract_result_url(status_response)
                                if result_url:
                                    task.status = TaskStatus.COMPLETED
                                    task.result_url = result_url
                                    task.result_data = _make_json_safe(status_response)
                                    task.completed_at = datetime.now(timezone.utc)
                                    recovered_count += 1
                                    logger.info(
                                        "recover_stuck_task_knplabs_completed",
                                        task_id=task.id,
                                        result_url=result_url,
                                    )
                                else:
                                    logger.warning(
                                        "recover_stuck_task_knplabs_success_no_url",
                                        task_id=task.id,
                                    )
                            elif task_state in {"failed", "fail", "error", "cancelled", "canceled"}:
                                error_msg = (
                                    status_response.get("error")
                                    or status_response.get("message")
                                    or "Task failed"
                                )
                                task.status = TaskStatus.FAILED
                                task.error_message = f"KNPLabs failed: {str(error_msg)[:200]}"
                                task.result_data = _make_json_safe(status_response)
                                task.completed_at = datetime.now(timezone.utc)
                                failed_count += 1
                                logger.warning(
                                    "recover_stuck_task_knplabs_failed",
                                    task_id=task.id,
                                    error=str(error_msg)[:200],
                                )

                        except httpx.HTTPStatusError as http_err:
                            if http_err.response.status_code == 429:
                                logger.warning(
                                    "recover_stuck_task_knplabs_rate_limited",
                                    task_id=task.id,
                                    external_task_id=task.task_id,
                                )
                                continue
                            raise
                        finally:
                            if knplabs_client is not None:
                                await knplabs_client.aclose()

                    elif task.model in FalAIProvider.VIDEO_MODELS or task.model in FalAIProvider.AUDIO_MODELS:
                        # --- fal.ai polling branch ---
                        from app.services.media_provider_service import get_media_provider_key as get_fal_key
                        provider_config = await get_fal_key("fal_ai")
                        if not provider_config or not provider_config.get("apiKey"):
                            logger.warning("recover_stuck_task_fal_ai_not_configured", task_id=task.id)
                            continue

                        fal_client = None
                        try:
                            fal_client = FalAIProvider(api_key=provider_config["apiKey"])

                            # Check timeout first (avoid unnecessary API calls)
                            FAL_QUEUE_TIMEOUT_MINUTES = 30
                            age = (datetime.now(timezone.utc) - task.created_at).total_seconds() / 60
                            if age > FAL_QUEUE_TIMEOUT_MINUTES:
                                task.status = TaskStatus.FAILED
                                task.error_message = "fal.ai queue timeout (>30 min)"
                                task.completed_at = datetime.now(timezone.utc)
                                failed_count += 1
                                continue

                            status_response = await fal_client.get_queue_status(task.model, task.task_id)

                            if status_response.get("status") == "COMPLETED":
                                # get_queue_result returns normalized:
                                # {data: [{url}], actual_duration, actual_resolution}
                                result = await fal_client.get_queue_result(task.model, task.task_id)
                                task.status = TaskStatus.COMPLETED
                                data_list = result.get("data", [])
                                raw_url = data_list[0]["url"] if data_list else None
                                # SECURITY: Validate result URL from fal.ai before storing
                                if raw_url:
                                    try:
                                        from app.core.media_job_validators import validate_uri_strict
                                        validate_uri_strict(raw_url)
                                        task.result_url = raw_url
                                    except ValueError:
                                        logger.warning(
                                            "recover_stuck_task_fal_invalid_result_url",
                                            task_id=task.id,
                                            url_prefix=raw_url[:80] if raw_url else "",
                                        )
                                        task.result_url = None
                                else:
                                    task.result_url = None
                                task.result_data = _make_json_safe(result)
                                task.completed_at = datetime.now(timezone.utc)
                                recovered_count += 1
                                logger.info(
                                    "recover_stuck_task_fal_completed",
                                    task_id=task.id,
                                    has_url=task.result_url is not None,
                                )

                            elif status_response.get("status") == "FAILED":
                                error_msg = status_response.get("error", "Unknown error")
                                task.status = TaskStatus.FAILED
                                task.error_message = f"fal.ai failed: {str(error_msg)[:200]}"
                                task.completed_at = datetime.now(timezone.utc)
                                failed_count += 1
                                logger.warning(
                                    "recover_stuck_task_fal_failed",
                                    task_id=task.id,
                                    error=str(error_msg)[:200],
                                )

                            # IN_QUEUE / IN_PROGRESS: skip, re-check next cycle

                        except httpx.HTTPStatusError as http_err:
                            if http_err.response.status_code == 429:
                                logger.warning(
                                    "recover_stuck_task_fal_rate_limited",
                                    task_id=task.id,
                                    external_task_id=task.task_id,
                                )
                                continue
                            if 400 <= http_err.response.status_code < 500:
                                task.status = TaskStatus.FAILED
                                task.error_message = f"fal.ai HTTP {http_err.response.status_code}"
                                task.completed_at = datetime.now(timezone.utc)
                                failed_count += 1
                                continue
                            raise
                        finally:
                            if fal_client is not None:
                                await fal_client.aclose()

                    else:
                        # --- Kie.ai polling branch ---
                        # Get Kie.ai provider config from shared media_providers table
                        from app.services.media_provider_service import get_media_provider_key
                        provider_config = await get_media_provider_key("kie_ai")
                        if not provider_config or not provider_config.get("apiKey"):
                            logger.warning("recover_stuck_task_provider_not_configured", task_id=task.id)
                            continue

                        from app.llm_proxy.providers.kie_ai_provider import KieAIProvider
                        provider = KieAIProvider(
                            api_key=provider_config["apiKey"],
                            base_url=provider_config.get("baseUrl") or "https://api.kie.ai/api/v1",
                            callback_url=provider_config.get("callbackUrl"),
                        )

                        preferred_query_endpoint = None

                        task_parameters = task.parameters
                        if isinstance(task_parameters, str):
                            try:
                                task_parameters = json.loads(task_parameters)
                            except json.JSONDecodeError:
                                task_parameters = {}

                        if isinstance(task_parameters, dict):
                            api_cfg = task_parameters.get("api_config")
                            if isinstance(api_cfg, dict):
                                preferred_query_endpoint = (
                                    api_cfg.get("query_endpoint")
                                    or api_cfg.get("status_endpoint")
                                    or api_cfg.get("api_query_endpoint")
                                    or api_cfg.get("api_status_endpoint")
                                )

                        if not preferred_query_endpoint and task.model:
                            try:
                                model_result = await db.execute(
                                    text('SELECT "configJson" FROM media_models WHERE "modelId" = :model_id LIMIT 1'),
                                    {"model_id": task.model}
                                )
                                model_row = model_result.fetchone()
                                if model_row:
                                    preferred_query_endpoint = _extract_model_query_endpoint(model_row[0])
                            except Exception as lookup_error:
                                logger.warning(
                                    "recover_stuck_task_query_endpoint_lookup_failed",
                                    task_id=task.id,
                                    model=task.model,
                                    error=str(lookup_error),
                                )

                        # Poll for current status (single check, no wait)
                        status_response = await provider.get_task_status(
                            task.task_id,
                            preferred_status_endpoint=preferred_query_endpoint,
                        )
                        task_state, raw_state = _normalize_kie_task_state(status_response)

                        logger.info(
                            "recover_stuck_task_status",
                            task_id=task.id,
                            task_state=task_state,
                            raw_state=raw_state,
                            preferred_query_endpoint=preferred_query_endpoint,
                        )

                        if task_state == "success":
                            result_url = _extract_first_kie_result_url(status_response)
                            if result_url:
                                task.status = TaskStatus.COMPLETED
                                task.result_url = result_url
                                task.result_data = _make_json_safe(status_response)
                                task.completed_at = datetime.now(timezone.utc)
                                recovered_count += 1
                                logger.info("recover_stuck_task_completed", task_id=task.id, result_url=result_url)
                            else:
                                logger.warning(
                                    "recover_stuck_task_success_without_result_url",
                                    task_id=task.id,
                                    external_task_id=task.task_id,
                                )

                        elif task_state == "fail":
                            # Task failed on provider side
                            error_msg = _extract_kie_failure_message(status_response)
                            task.status = TaskStatus.FAILED
                            task.error_message = f"Provider failed: {error_msg}"
                            task.result_data = _make_json_safe(status_response)
                            task.completed_at = datetime.now(timezone.utc)
                            failed_count += 1
                            logger.warning("recover_stuck_task_failed", task_id=task.id, error=error_msg)

                        else:
                            # Still processing or unknown: keep task as-is and retry on next cycle.
                            logger.info(
                                "recover_stuck_task_still_processing",
                                task_id=task.id,
                                task_state=task_state,
                                raw_state=raw_state,
                            )

                except Exception as task_error:
                    logger.error(
                        "recover_stuck_task_error",
                        task_id=task.id,
                        error=str(task_error)
                    )
                    # Don't mark as failed yet - will retry on next recovery cycle
                    continue
                finally:
                    # Auto-file an admin feedback ticket the moment recovery marks a
                    # task as permanently failed. Runs regardless of which branch
                    # above set the status (missing provider id, provider polling
                    # failure, timeout, etc.) and even when a `continue` fired.
                    # Fire-and-forget: never raises, never affects recovery flow.
                    if task.status == TaskStatus.FAILED and previous_status != TaskStatus.FAILED:
                        try:
                            from app.services.system_auto_report import report_system_failure

                            await report_system_failure(
                                source="python_recover_stuck_tasks",
                                user_id=getattr(task, "user_id", None),
                                title=f"Media task recovery marked failed ({task.media_type or task.model})",
                                error_message=str(task.error_message or "")[:2000],
                                job_id=task.id,
                                extra={
                                    "media_type": task.media_type,
                                    "model": task.model,
                                    "external_task_id": task.task_id,
                                },
                            )
                        except Exception as report_err:
                            logger.debug(
                                "recover_stuck_task_auto_report_failed",
                                task_id=task.id,
                                error=str(report_err),
                            )

            await db.commit()

            logger.info(
                "recover_stuck_tasks_completed",
                recovered_count=recovered_count,
                failed_count=failed_count,
                total_processed=len(stuck_tasks)
            )

            return {
                "status": "success",
                "recovered_count": recovered_count,
                "failed_count": failed_count,
                "total_processed": len(stuck_tasks)
            }

        except Exception as e:
            logger.error("recover_stuck_tasks_failed", error=str(e))
            raise


async def _recover_stuck_pending_tasks_async():
    """Canonical worker_jobs lease recovery owns stale execution state."""
    logger.info("media_pending_recovery_owned_by_worker_jobs")
    return {"status": "delegated", "owner": "worker_jobs"}


async def _recover_unclaimed_pending_image_tasks_async(
    *, after_user_id: int | None = None
) -> dict[str, Any]:
    """Re-arm unclaimed rows and restore polling for orphaned Kie submissions.

    A provider task ID is the handoff boundary: recovery must only enqueue a
    status check for that existing provider task and must never create a new
    generation request.
    """
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(seconds=10)
    async with AsyncSessionLocal() as db:
        user_query = (
            select(MediaTask.user_id)
            .where(
                MediaTask.media_type == MediaType.IMAGE.value,
                MediaTask.status == TaskStatus.PENDING.value,
                MediaTask.task_id.is_(None),
                MediaTask.celery_task_id.is_(None),
                MediaTask.created_at < cutoff,
            )
            .distinct()
            .order_by(MediaTask.user_id.asc())
            .limit(50)
        )
        if after_user_id is not None:
            user_query = user_query.where(MediaTask.user_id > after_user_id)
        result = await db.execute(user_query)
        user_ids = list(result.scalars().all())

        # A retry claim is committed before its delayed dispatch is enqueued.
        # If that message is lost, the ordinary unclaimed-row sweep cannot see
        # it. Re-arm only claims whose persisted retry deadline has elapsed.
        retry_claim_result = await db.execute(
            text(
                "SELECT task.id::text, task.user_id, task.celery_task_id "
                "FROM media_tasks AS task "
                "WHERE task.media_type = 'image' AND task.task_id IS NULL AND ( "
                "  (task.status = 'pending' AND task.celery_task_id LIKE :claim_prefix "
                "   AND task.result_data #>> '{polling,state}' = 'retry_scheduled' "
                "   AND NULLIF(task.result_data #>> '{polling,next_retry_at}', '') "
                "     IS NOT NULL "
                "   AND (task.result_data #>> '{polling,next_retry_at}')::timestamptz <= :now) "
                "  OR (task.status = 'pending' "
                "      AND task.result_data #>> '{polling,state}' = 'retry_ready' "
                "      AND EXISTS (SELECT 1 FROM worker_jobs AS job "
                "                  WHERE job.id::text = task.celery_task_id "
                "                    AND job.status IN ('failed', 'cancelled'))) "
                "  OR (task.status = 'failed' "
                "      AND task.error_message LIKE 'EXTERNAL_WAIT_TIMEOUT:%' "
                "      AND task.result_data #>> '{polling,state}' = 'retry_ready' "
                "      AND EXISTS (SELECT 1 FROM worker_jobs AS job "
                "                  WHERE job.id::text = task.celery_task_id "
                "                    AND job.status IN ('failed', 'cancelled'))) "
                ") ORDER BY task.created_at ASC LIMIT 100"
            ),
            {
                "claim_prefix": f"{KIE_IMAGE_RETRY_CLAIM_PREFIX}%",
                "now": now,
            },
        )
        due_retry_claims = retry_claim_result.fetchall()

        # Provider-backed tasks can outlive the worker job that submitted
        # them. In particular, a rejected first poll dispatch leaves the
        # media row processing even though Kie already accepted the request.
        # Scan a bounded batch; only old Kie image submissions are eligible.
        provider_cutoff = datetime.now(timezone.utc) - timedelta(
            seconds=KIE_IMAGE_CALLBACK_FALLBACK_SECONDS
        )
        provider_result = await db.execute(
            select(MediaTask)
            .where(
                MediaTask.media_type == MediaType.IMAGE.value,
                MediaTask.status == TaskStatus.PROCESSING.value,
                MediaTask.task_id.is_not(None),
                MediaTask.tenant_id.is_not(None),
                MediaTask.created_at < provider_cutoff,
            )
            .order_by(MediaTask.created_at.asc())
            .limit(500)
        )
        provider_tasks = [
            task
            for task in provider_result.scalars().all()
            if isinstance(task, MediaTask)
        ]

    dispatched = 0
    dispatch_failures = 0
    for user_id in user_ids:
        dispatch_result = await _dispatch_pending_image_tasks_async(user_id)
        dispatched += len(dispatch_result["dispatched_task_ids"])
        dispatch_failures += int(dispatch_result.get("failed_count", 0))

    retry_claims_recovered = 0
    for task_id, user_id, retry_claim in due_retry_claims:
        try:
            retry_result = await _release_kie_image_retry_claim_and_dispatch_async(
                str(task_id), user_id, retry_claim
            )
            if retry_result.get("status") != "noop":
                retry_claims_recovered += 1
                dispatched += len(retry_result.get("dispatched_task_ids", []))
                dispatch_failures += int(retry_result.get("failed_count", 0))
        except Exception as exc:
            dispatch_failures += 1
            logger.warning(
                "orphaned_kie_image_retry_dispatch_failed",
                task_id=str(task_id),
                error_type=type(exc).__name__,
            )

    orphan_polls_dispatched = 0
    orphan_polls_skipped = 0
    poll_task_name = poll_kie_image_task.name
    poll_fallback_seconds = KIE_IMAGE_CALLBACK_FALLBACK_SECONDS
    now = datetime.now(timezone.utc)
    for task in provider_tasks:
        submission_anchor = max(
            (
                value
                for value in (
                    _normalize_utc_datetime(task.started_at),
                    _normalize_utc_datetime(task.created_at),
                )
                if value is not None
            ),
            default=now,
        )
        if (now - submission_anchor).total_seconds() < poll_fallback_seconds:
            orphan_polls_skipped += 1
            continue

        result_data = _coerce_json_dict(task.result_data)
        response = result_data.get("response")
        polling = result_data.get("polling")
        provider = (
            polling.get("provider") if isinstance(polling, dict) else None
        ) or (response.get("provider") if isinstance(response, dict) else None)
        if provider != "kie_ai":
            continue

        last_polled_at = None
        if isinstance(polling, dict):
            last_polled_value = polling.get("last_polled_at")
            if isinstance(last_polled_value, str):
                try:
                    last_polled_at = datetime.fromisoformat(
                        last_polled_value.replace("Z", "+00:00")
                    )
                    if last_polled_at.tzinfo is None:
                        last_polled_at = last_polled_at.replace(tzinfo=timezone.utc)
                except ValueError:
                    last_polled_at = None
        if last_polled_at and (now - last_polled_at).total_seconds() < poll_fallback_seconds:
            orphan_polls_skipped += 1
            continue

        async with AsyncSessionLocal() as db:
            active_poll = await db.execute(
                text(
                    'SELECT 1 FROM "worker_jobs" '
                    'WHERE "tenantId" = :tenant_id '
                    'AND "jobType" = \'python.legacy_task\' '
                    'AND "inputJson" @> CAST(:expected_input AS jsonb) '
                    'AND "status" IN (\'pending\', \'queued\', \'leased\', '
                    '\'claimed\', \'preparing\', \'running\', \'waiting_external\', '
                    '\'retry_scheduled\') LIMIT 1'
                ),
                {
                    "tenant_id": str(task.tenant_id),
                    "expected_input": json.dumps(
                        {"taskName": poll_task_name, "args": [task.id]}
                    ),
                },
            )
            if active_poll.first() is not None:
                orphan_polls_skipped += 1
                continue

        # Share an idempotency window across reconcilers. If a dispatch failed,
        # the next window can retry; concurrent sweeps in the same window
        # resolve to one canonical poll job.
        poll_window = int(now.timestamp() // poll_fallback_seconds)
        try:
            dispatch_python_task(
                poll_task_name,
                args=[task.id],
                kwargs={"reconciliation_only": True},
                tenant_id=str(task.tenant_id),
                user_id=task.user_id,
                idempotency_key=f"media:poll:kie:{task.id}:reconcile:{poll_window}",
                correlation_id=f"media:poll:kie:{task.id}:reconcile",
                legacy_task=poll_kie_image_task,
                admission_mode="durable_queue",
            )
            orphan_polls_dispatched += 1
        except Exception as exc:
            dispatch_failures += 1
            logger.warning(
                "orphaned_kie_image_poll_dispatch_failed",
                task_id=task.id,
                provider_task_id=task.task_id,
                error_type=type(exc).__name__,
            )

    if orphan_polls_dispatched or orphan_polls_skipped:
        logger.info(
            "orphaned_kie_image_polls_reconciled",
            candidates=len(provider_tasks),
            dispatched=orphan_polls_dispatched,
            skipped=orphan_polls_skipped,
        )
    summary = {
        "users_checked": len(user_ids),
        "dispatched": dispatched,
        "dispatch_failures": dispatch_failures,
        "retry_claims_recovered": retry_claims_recovered,
        "next_after_user_id": user_ids[-1] if len(user_ids) == 50 else None,
    }
    if provider_tasks:
        summary.update(
            {
                "orphan_polls_checked": len(provider_tasks),
                "orphan_polls_dispatched": orphan_polls_dispatched,
                "orphan_polls_skipped": orphan_polls_skipped,
            }
        )
    return summary


@job_task_registry.task
def recover_stuck_tasks():
    """
    Periodic task to recover tasks stuck in 'processing' or 'pending' status.
    Handles cases where worker restarts, asyncpg errors, or other failures
    left tasks in a non-terminal state.
    Runs every minute through the PostgreSQL worker job scheduler.
    """
    if _feature_186_hard_cutover_enabled():
        # Claimed work belongs to worker_jobs; only rows with no canonical
        # claim can be safely admitted here. This closes the dispatch-failure
        # window without racing an active worker lease.
        try:
            unclaimed = _run_async(_recover_unclaimed_pending_image_tasks_async())
            return {
                "status": "partial" if unclaimed.get("dispatch_failures") else "success",
                "pending_dispatched": unclaimed.get("dispatched", 0),
                "dispatch_failures": unclaimed.get("dispatch_failures", 0),
            }
        except Exception as exc:
            logger.error("recover_unclaimed_pending_images_exception", error=str(exc))
            return {"status": "partial", "pending_dispatched": 0, "phase_errors": ["unclaimed_pending_images"]}

    logger.info("recover_stuck_tasks_started")
    result: dict[str, Any] = {"status": "success"}
    phase_errors: list[str] = []

    # Keep each recovery phase independent. A failure while inspecting an
    # unrelated processing task must not prevent unclaimed image rows from
    # being dispatched; those rows have no Celery task to recover later.
    try:
        result.update(_run_async(_recover_stuck_tasks_async()))
    except Exception as e:
        phase_errors.append("processing")
        logger.error("recover_stuck_tasks_exception", error=str(e))

    # Also recover tasks stuck in 'pending' (silently dropped by Celery).
    try:
        pending_result = _run_async(_recover_stuck_pending_tasks_async())
        result["pending_recovered"] = pending_result.get("recovered", 0)
    except Exception as e:
        phase_errors.append("claimed_pending")
        logger.error("recover_stuck_pending_exception", error=str(e))

    try:
        unclaimed_result = _run_async(_recover_unclaimed_pending_image_tasks_async())
        result["pending_dispatched"] = unclaimed_result.get("dispatched", 0)
    except Exception as e:
        phase_errors.append("unclaimed_pending_images")
        logger.error("recover_unclaimed_pending_images_exception", error=str(e))

    if phase_errors:
        result["status"] = "partial"
        result["phase_errors"] = phase_errors
    return result


async def _backfill_missing_media_thumbnails_async(
    *,
    limit: int = 10,
    media_type: str | None = None,
):
    async with AsyncSessionLocal() as db:
        return await run_missing_media_thumbnail_backfill_batch(
            db,
            limit=limit,
            media_type=media_type,
        )


@job_task_registry.task
def backfill_missing_media_thumbnails(limit: int = 10, media_type: str | None = None):
    """Create lightweight thumbnails for historical completed image/video tasks."""
    logger.info("backfill_missing_media_thumbnails_started", limit=limit, media_type=media_type)
    try:
        result = _run_async(_backfill_missing_media_thumbnails_async(limit=limit, media_type=media_type))
        logger.info("backfill_missing_media_thumbnails_completed", **result)
        return result
    except Exception as e:
        logger.error("backfill_missing_media_thumbnails_exception", error=str(e))
        return {"status": "failed", "error": str(e)}
