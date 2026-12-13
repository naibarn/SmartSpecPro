"""Internal Meta Insights sync for connected Facebook Pages."""

from __future__ import annotations

import asyncio
import os
import re
from datetime import UTC, date, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.smartspecweb_crypto import decrypt_smartspecweb
from app.services.social.exceptions import (
    MetaApiError,
    PermissionDeniedError,
    RateLimitExceededError,
    TokenExpiredError,
)
from app.services.social.meta_graph_client import MetaGraphClient
from app.services.social.meta_metric_registry import (
    get_metric_definition,
    metric_documentation_source,
    metric_documentation_status,
    metric_registry_payload,
)

from .meta_pages import _verify_internal_token

router = APIRouter(prefix="/api/internal/meta/analytics", tags=["meta-analytics"])

PAGE_METRIC_FIELDS = {
    "page_media_view": "views",
    "page_actions_post_reactions_like_total": "likes",
    "page_post_engagements": "engagements",
    "page_daily_follows_unique": "follows",
}
POST_INSIGHT_METRICS = ["post_media_view", "post_reactions_like_total"]
POST_FIELD_METRICS = ["comments_count", "shares_count"]
VIDEO_INSIGHT_METRICS = [
    "fb_reels_total_plays",
    "blue_reels_play_count",
    "fb_reels_replay_count",
    "post_video_avg_time_watched",
    "post_video_view_time",
    "post_video_followers",
    "post_video_retention_graph",
    "post_video_social_actions",
    "post_video_likes_by_reaction_type",
]
MAX_FEED_PAGES = 50
META_FEED_PAGE_SIZE = 100
POST_FEED_FIELDS = (
    "id,object_id,message,created_time,permalink_url,shares,"
    "reactions.limit(0).summary(true),comments.limit(0).summary(true),"
    "attachments{media_type,target{id},media{id}}"
)


class MetaAnalyticsCapturePost(BaseModel):
    post_id: str = Field(min_length=1, max_length=255)
    video_id: str | None = Field(default=None, max_length=255)
    published_at: str | None = Field(default=None, max_length=64)
    permalink_url: str | None = Field(default=None, max_length=2000)
    content_text: str | None = Field(default=None, max_length=4000)
    media_type: str = Field(default="unknown", max_length=40)


class MetaAnalyticsSyncRequest(BaseModel):
    tenant_id: str = Field(min_length=1, max_length=64)
    page_id: int = Field(ge=1)
    date_from: str
    date_to: str
    capture_posts: list[MetaAnalyticsCapturePost] | None = Field(default=None, max_length=100)


def _numeric(value: Any) -> int | float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return value
    return None


def normalize_page_insights(payloads: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    by_date: dict[str, dict[str, Any]] = {}
    for requested_metric, payload in payloads.items():
        data = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(data, list):
            continue
        for item in data:
            if not isinstance(item, dict):
                continue
            metric_name = str(item.get("name") or requested_metric)
            field_name = PAGE_METRIC_FIELDS.get(metric_name)
            values = item.get("values")
            if not field_name or not isinstance(values, list):
                continue
            for item_value in values:
                if not isinstance(item_value, dict):
                    continue
                end_time = item_value.get("end_time")
                value = _numeric(item_value.get("value"))
                if not isinstance(end_time, str) or len(end_time) < 10 or value is None:
                    continue
                metric_date = end_time[:10]
                row = by_date.setdefault(metric_date, {"date": metric_date, "rawMetrics": {}})
                row[field_name] = value
                row["rawMetrics"][metric_name] = value

    return [
        {
            "date": metric_date,
            "views": row.get("views"),
            "likes": row.get("likes"),
            "engagements": row.get("engagements"),
            "follows": row.get("follows"),
            "rawMetrics": row["rawMetrics"],
        }
        for metric_date, row in sorted(by_date.items())
    ]


def _summary_total(value: Any) -> int | None:
    if not isinstance(value, dict):
        return None
    summary = value.get("summary")
    candidate = summary.get("total_count") if isinstance(summary, dict) else value.get("count")
    numeric = _numeric(candidate)
    return int(numeric) if numeric is not None else None


def _post_metric_values(payload: dict[str, Any]) -> dict[str, Any]:
    values: dict[str, Any] = {}
    data = payload.get("data")
    if not isinstance(data, list):
        return values
    for item in data:
        if not isinstance(item, dict):
            continue
        metric_name = str(item.get("name") or "")
        metric_values = item.get("values")
        if not metric_name or not isinstance(metric_values, list) or not metric_values:
            continue
        first_value = metric_values[0]
        if not isinstance(first_value, dict):
            continue
        candidate = first_value.get("value")
        numeric = _numeric(candidate)
        if numeric is not None:
            values[metric_name] = numeric
        elif isinstance(candidate, (dict, list)):
            values[metric_name] = candidate
    return values


def _api_error_code(error: MetaApiError) -> str:
    payload_error = error.payload.get("error") if isinstance(error.payload, dict) else None
    code = payload_error.get("code") if isinstance(payload_error, dict) else None
    return f"meta_{code}" if isinstance(code, (int, str)) else error.__class__.__name__.lower()


def _metric_status(
    *,
    metric_name: str,
    endpoint: str,
    api_version: str,
    status: str,
    captured_at: str,
    error_code: str | None = None,
    succeeded: bool = False,
    attempted: bool = True,
) -> dict[str, Any]:
    definition = get_metric_definition(metric_name)
    return {
        "apiVersion": api_version,
        "endpoint": endpoint,
        "metricName": metric_name,
        "documentationStatus": metric_documentation_status(metric_name, api_version),
        "documentationSource": metric_documentation_source(endpoint),
        "documentationCheckedAt": "2026-12-13",
        "status": status,
        "lastAttemptedAt": captured_at if attempted else None,
        "lastSuccessfulAt": captured_at if succeeded else None,
        "errorCode": error_code,
        "definition": definition.definition if definition else None,
        "unit": definition.unit if definition else None,
        "period": definition.period if definition else None,
        "supportedContentTypes": list(definition.content_types) if definition else [],
        "supportedBreakdowns": list(definition.breakdowns) if definition else [],
        "requiredPermissions": list(definition.permissions) if definition else [],
        "requiredPageTasks": list(definition.page_tasks) if definition else [],
    }


def _payload_metric_status(payload: dict[str, Any], metric_name: str | None = None) -> str:
    data = payload.get("data")
    if not isinstance(data, list):
        return "missing"
    for item in data:
        if not isinstance(item, dict):
            continue
        if metric_name and str(item.get("name") or "") != metric_name:
            continue
        values = item.get("values")
        if not isinstance(values, list):
            continue
        for value in values:
            if not isinstance(value, dict):
                continue
            candidate = value.get("value")
            if _numeric(candidate) is not None or isinstance(candidate, (dict, list)):
                return "available"
    return "missing"


def _error_metric_status(error: MetaApiError) -> str:
    if isinstance(error, PermissionDeniedError):
        return "permission_denied"
    if isinstance(error, RateLimitExceededError):
        return "failed"
    payload_error = error.payload.get("error") if isinstance(error.payload, dict) else None
    code = payload_error.get("code") if isinstance(payload_error, dict) else None
    message = str(payload_error.get("message") or "").casefold() if isinstance(payload_error, dict) else ""
    if code == 100 and ("metric" in message or "insight" in message):
        return "unsupported"
    return "failed"


def _explicit_video_id(post: dict[str, Any]) -> str | None:
    """Accept only an explicit Graph response ID for a video attachment."""
    has_video_attachment = False
    attachments = post.get("attachments")
    items = attachments.get("data") if isinstance(attachments, dict) else None
    if isinstance(items, list):
        for item in items:
            if not isinstance(item, dict):
                continue
            media_type = str(item.get("media_type") or "").casefold()
            if "video" not in media_type and "reel" not in media_type:
                continue
            has_video_attachment = True
            for container_key in ("target", "media"):
                container = item.get(container_key)
                candidate = container.get("id") if isinstance(container, dict) else None
                if isinstance(candidate, str) and candidate.isdigit():
                    return candidate
    explicit = post.get("video_id")
    if isinstance(explicit, (int, str)) and str(explicit).isdigit():
        return str(explicit)
    object_id = post.get("object_id")
    if has_video_attachment and isinstance(object_id, (int, str)) and str(object_id).isdigit():
        return str(object_id)
    return None


async def _read_metric_group(
    request_metrics: Any,
    metric_names: list[str],
    *,
    endpoint: str,
    api_version: str,
    captured_at: str,
) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    """Use one batch when supported, then isolate failures by metric."""
    statuses: dict[str, dict[str, Any]] = {}
    try:
        payload = await request_metrics(metric_names)
        for metric_name in metric_names:
            status = _payload_metric_status(payload, metric_name)
            statuses[metric_name] = _metric_status(
                metric_name=metric_name,
                endpoint=endpoint,
                api_version=api_version,
                status=status,
                captured_at=captured_at,
                succeeded=status == "available",
            )
        return payload, statuses
    except (TokenExpiredError, RateLimitExceededError):
        raise
    except MetaApiError:
        combined: dict[str, Any] = {"data": []}
        for metric_name in metric_names:
            try:
                metric_payload = await request_metrics([metric_name])
                data = metric_payload.get("data")
                if isinstance(data, list):
                    combined["data"].extend(data)
                status = _payload_metric_status(metric_payload, metric_name)
                statuses[metric_name] = _metric_status(
                    metric_name=metric_name,
                    endpoint=endpoint,
                    api_version=api_version,
                    status=status,
                    captured_at=captured_at,
                    succeeded=status == "available",
                )
            except (TokenExpiredError, RateLimitExceededError):
                raise
            except MetaApiError as error:
                status = _error_metric_status(error)
                statuses[metric_name] = _metric_status(
                    metric_name=metric_name,
                    endpoint=endpoint,
                    api_version=api_version,
                    status=status,
                    captured_at=captured_at,
                    error_code=_api_error_code(error),
                )
        return combined, statuses


def _aggregate_metric_statuses(
    posts: list[dict[str, Any]],
    metric_names: list[str],
    *,
    endpoint: str,
    api_version: str,
    captured_at: str,
    eligible_posts: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for metric_name in metric_names:
        values = [
            (post.get("metricStatuses") or {}).get(metric_name)
            for post in posts
        ]
        values = [value for value in values if isinstance(value, dict)]
        states = [str(value.get("status")) for value in values]
        successes = sum(state == "available" for state in states)
        attempt_count = sum(state != "pending" for state in states)
        eligible_count = len(eligible_posts) if eligible_posts is not None else len(posts)
        attempted_states = {state for state in states if state != "pending"}
        if attempt_count == 0:
            status = "pending"
        elif successes and successes < eligible_count:
            status = "partial"
        elif successes:
            status = "available"
        elif len(attempted_states) == 1:
            status = next(iter(attempted_states))
        elif "permission_denied" in states:
            status = "permission_denied"
        else:
            status = "failed"
        error_codes = sorted({
            str(value["errorCode"])
            for value in values
            if value.get("errorCode")
        })
        summary = _metric_status(
            metric_name=metric_name,
            endpoint=endpoint,
            api_version=api_version,
            status=status,
            captured_at=captured_at,
            succeeded=successes > 0,
            attempted=attempt_count > 0,
            error_code=error_codes[0] if error_codes else None,
        )
        summary.update({
            "sampleCount": successes,
            "attemptCount": attempt_count,
            "eligibleCount": eligible_count,
            "errorCodes": error_codes,
        })
        result.append(summary)
    return result


def _pending_post_metric_statuses(*, api_version: str, captured_at: str, error_code: str) -> list[dict[str, Any]]:
    result = []
    groups = (
        (POST_FIELD_METRICS, "/{post-id}"),
        (POST_INSIGHT_METRICS, "/{post-id}/insights"),
        (VIDEO_INSIGHT_METRICS, "/{video-id}/video_insights"),
    )
    for metric_names, endpoint in groups:
        for metric_name in metric_names:
            status = _metric_status(
                metric_name=metric_name,
                endpoint=endpoint,
                api_version=api_version,
                status="pending",
                captured_at=captured_at,
                error_code=error_code,
                attempted=False,
            )
            status.update({"sampleCount": 0, "attemptCount": 0, "eligibleCount": None})
            result.append(status)
    return result


async def _fetch_paginated_page_feed(
    api: MetaGraphClient, *, since: str, until: str, fields: str,
) -> tuple[list[dict[str, Any]], bool]:
    """Read every page indicated by Meta paging links, with a hard upper bound."""
    result: list[dict[str, Any]] = []
    seen_post_ids: set[str] = set()
    page = await api.get_page_feed(
        limit=META_FEED_PAGE_SIZE, since=since, until=until, fields=fields,
    )
    for page_number in range(MAX_FEED_PAGES):
        items = page.get("data") if isinstance(page, dict) else None
        if isinstance(items, list):
            for post in items:
                if not isinstance(post, dict):
                    continue
                post_id = post.get("id")
                if not isinstance(post_id, str) or not post_id or post_id in seen_post_ids:
                    continue
                seen_post_ids.add(post_id)
                result.append(post)

        paging = page.get("paging") if isinstance(page, dict) else None
        next_url = paging.get("next") if isinstance(paging, dict) else None
        if not isinstance(next_url, str) or not next_url:
            return result, False
        if page_number + 1 >= MAX_FEED_PAGES:
            return result, True
        page = await api.get_page_feed_next_page(next_url)
    return result, True


def normalize_post_analytics(insights: dict[str, Any], post: dict[str, Any]) -> dict[str, Any]:
    metrics = _post_metric_values(insights)
    attachments = post.get("attachments")
    attachment_items = attachments.get("data") if isinstance(attachments, dict) else None
    first_attachment = (
        attachment_items[0] if isinstance(attachment_items, list) and attachment_items else {}
    )
    media_type = first_attachment.get("media_type") if isinstance(first_attachment, dict) else None
    if not isinstance(media_type, str):
        media_type = post.get("media_type")
    return {
        "providerPostId": str(post.get("id") or ""),
        "publishedAt": post.get("created_time")
        if isinstance(post.get("created_time"), str)
        else None,
        "contentText": str(post.get("message") or "")[:4000],
        "permalinkUrl": post.get("permalink_url")
        if isinstance(post.get("permalink_url"), str)
        else None,
        "mediaType": str(media_type)[:40] if isinstance(media_type, str) else "unknown",
        "providerVideoId": _explicit_video_id(post),
        "views": metrics.get("post_media_view"),
        "likes": metrics.get("post_reactions_like_total"),
        "comments": _summary_total(post.get("comments")),
        "shares": _summary_total(post.get("shares")),
        "rawMetrics": metrics,
    }


def _date_range(date_from: str, date_to: str) -> tuple[date, date]:
    try:
        start = date.fromisoformat(date_from)
        end = date.fromisoformat(date_to)
    except ValueError:
        raise HTTPException(
            status_code=400, detail={"code": "META_ANALYTICS_DATE_INVALID"}
        ) from None
    if start > end or (end - start).days >= 90:
        raise HTTPException(status_code=400, detail={"code": "META_ANALYTICS_DATE_RANGE_INVALID"})
    return start, end


@router.post("/sync")
async def sync_page_analytics(
    request: MetaAnalyticsSyncRequest,
    db: AsyncSession = Depends(get_db),
    _auth: None = Depends(_verify_internal_token),
) -> dict[str, Any]:
    start, end = _date_range(request.date_from, request.date_to)
    if request.capture_posts is not None:
        post_ids = [post.post_id for post in request.capture_posts]
        if (
            not request.capture_posts
            or len(post_ids) > 100
            or any(not re.fullmatch(r"[0-9_]{1,255}", post_id) for post_id in post_ids)
            or len(set(post_ids)) != len(post_ids)
            or any(
                post.video_id is not None
                and not re.fullmatch(r"[0-9_]{1,255}", post.video_id)
                for post in request.capture_posts
            )
        ):
            raise HTTPException(
                status_code=400,
                detail={"code": "META_ANALYTICS_CAPTURE_POSTS_INVALID"},
            )
    row_result = await db.execute(
        text(
            """
            SELECT sp."providerPageId", sp.status, sp."encryptedPageAccessToken", sp.metadata,
                   pc.status, pc."grantedScopes", mac."graphApiVersion"
            FROM social_pages sp
            JOIN social_provider_connections pc ON pc.id = sp."connectionId"
            LEFT JOIN meta_app_configurations mac ON mac.id = pc."metaAppConfigId"
            WHERE sp.id = :page_id AND sp."tenantId" = :tenant_id
              AND pc."tenantId" = sp."tenantId" AND pc.provider = 'meta'
            LIMIT 1
            """
        ),
        {"page_id": request.page_id, "tenant_id": request.tenant_id},
    )
    page = row_result.fetchone()
    if not page:
        raise HTTPException(status_code=404, detail={"code": "META_ANALYTICS_PAGE_NOT_FOUND"})
    if page[1] != "active" or page[4] != "active":
        raise HTTPException(status_code=409, detail={"code": "META_ANALYTICS_PAGE_INACTIVE"})

    granted_scopes = set(page[5] or [])
    required_scopes = {"read_insights", "pages_read_engagement"}
    missing_scopes = sorted(required_scopes - granted_scopes)
    if missing_scopes:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "META_ANALYTICS_PERMISSION_REQUIRED",
                "missingScopes": missing_scopes,
            },
        )

    metadata = page[3] if isinstance(page[3], dict) else {}
    provider_page = (
        metadata.get("providerPage") if isinstance(metadata.get("providerPage"), dict) else {}
    )
    page_tasks = set(provider_page.get("tasks") or [])
    if "ANALYZE" not in page_tasks:
        raise HTTPException(status_code=403, detail={"code": "META_ANALYTICS_PAGE_TASK_REQUIRED"})

    encrypted_token = page[2]
    token = decrypt_smartspecweb(str(encrypted_token or ""))
    if not token:
        raise HTTPException(status_code=409, detail={"code": "META_ANALYTICS_TOKEN_UNAVAILABLE"})

    api_version = str(page[6] or os.getenv("META_GRAPH_API_VERSION") or "v25.0")
    api = MetaGraphClient(token, page_id=str(page[0]), api_version=api_version)
    page_metric_payloads: dict[str, dict[str, Any]] = {}
    captured_at = datetime.now(UTC).isoformat()
    metric_statuses: list[dict[str, Any]] = []
    warnings: list[str] = []
    feed_items: list[dict[str, Any]] = []
    targeted_posts = request.capture_posts
    try:
        async with api:
            if targeted_posts is None:
                for metric in PAGE_METRIC_FIELDS:
                    try:
                        payload = await api.get_page_insights(
                            [metric], period="day", since=start.isoformat(), until=end.isoformat()
                        )
                        page_metric_payloads[metric] = payload
                        status = _payload_metric_status(payload, metric)
                        metric_statuses.append(_metric_status(
                            metric_name=metric,
                            endpoint="/{page-id}/insights",
                            api_version=api_version,
                            status=status,
                            captured_at=captured_at,
                            succeeded=status == "available",
                        ))
                    except TokenExpiredError:
                        raise HTTPException(
                            status_code=401, detail={"code": "META_ANALYTICS_TOKEN_EXPIRED"}
                        ) from None
                    except RateLimitExceededError:
                        raise HTTPException(
                            status_code=429,
                            detail={"code": "META_ANALYTICS_RATE_LIMITED", "metric": metric},
                        ) from None
                    except MetaApiError as error:
                        status = _error_metric_status(error)
                        metric_statuses.append(_metric_status(
                            metric_name=metric,
                            endpoint="/{page-id}/insights",
                            api_version=api_version,
                            status=status,
                            captured_at=captured_at,
                            error_code=_api_error_code(error),
                        ))
                        warnings.append(f"metric_{status}:{metric}")

            posts: list[dict[str, Any]] = []
            try:
                feed_truncated = False
                if targeted_posts is None:
                    feed_items, feed_truncated = await _fetch_paginated_page_feed(
                        api,
                        since=start.isoformat(),
                        until=end.isoformat(),
                        fields=POST_FEED_FIELDS,
                    )
                else:
                    feed_items = [
                        {
                            "id": post.post_id,
                            "video_id": post.video_id,
                            "created_time": post.published_at,
                            "permalink_url": post.permalink_url,
                            "message": post.content_text,
                            "media_type": post.media_type,
                        }
                        for post in targeted_posts
                    ]
                if feed_truncated:
                    warnings.append("page_feed_pagination_cap_reached")
                semaphore = asyncio.Semaphore(5)
                targeted_by_id = {post.post_id: post for post in targeted_posts or []}

                async def read_post(post: Any) -> dict[str, Any] | None:
                    if not isinstance(post, dict) or not isinstance(post.get("id"), str):
                        return None
                    async with semaphore:
                        post_id = post["id"]
                        post_detail_status: str | None = None
                        post_detail_error: str | None = None
                        source = None
                        if targeted_posts is not None:
                            source = targeted_by_id.get(post_id)
                            if source is None:
                                return None
                            try:
                                details = await api.get_post_details(post_id)
                                post = {**post, **details, "id": post_id}
                            except (TokenExpiredError, RateLimitExceededError):
                                raise
                            except MetaApiError as error:
                                post_detail_status = _error_metric_status(error)
                                post_detail_error = _api_error_code(error)
                        insights, post_metric_statuses = await _read_metric_group(
                            lambda metrics: api.get_post_insights(post_id, metrics),
                            POST_INSIGHT_METRICS,
                            endpoint="/{post-id}/insights",
                            api_version=api_version,
                            captured_at=captured_at,
                        )
                        normalized = normalize_post_analytics(insights, post)
                        if targeted_posts is not None and source is not None:
                            normalized["providerVideoId"] = (
                                source.video_id or normalized.get("providerVideoId")
                            )
                        normalized["metricStatuses"] = post_metric_statuses
                        for metric_name, metric_value in (
                            ("comments_count", normalized["comments"]),
                            ("shares_count", normalized["shares"]),
                        ):
                            normalized["metricStatuses"][metric_name] = _metric_status(
                                metric_name=metric_name,
                                endpoint="/{post-id}",
                                api_version=api_version,
                                status=(
                                    post_detail_status
                                    if metric_value is None and post_detail_status
                                    else "available" if metric_value is not None else "missing"
                                ),
                                captured_at=captured_at,
                                succeeded=metric_value is not None,
                                error_code=post_detail_error if metric_value is None else None,
                            )
                        video_id = normalized.get("providerVideoId")
                        if video_id:
                            video_insights, video_metric_statuses = await _read_metric_group(
                                lambda metrics: api.get_video_insights(video_id, metrics),
                                VIDEO_INSIGHT_METRICS,
                                endpoint="/{video-id}/video_insights",
                                api_version=api_version,
                                captured_at=captured_at,
                            )
                            normalized["rawMetrics"].update(_post_metric_values(video_insights))
                            normalized["metricStatuses"].update(video_metric_statuses)
                        else:
                            for metric_name in VIDEO_INSIGHT_METRICS:
                                normalized["metricStatuses"][metric_name] = _metric_status(
                                    metric_name=metric_name,
                                    endpoint="/{video-id}/video_insights",
                                    api_version=api_version,
                                    status="pending",
                                    captured_at=captured_at,
                                    error_code="video_id_unavailable",
                                )
                        return normalized

                results = await asyncio.gather(*(read_post(post) for post in feed_items))
                posts = [item for item in results if item is not None]
                metric_statuses.extend(_aggregate_metric_statuses(
                    posts,
                    POST_FIELD_METRICS,
                    endpoint="/{post-id}",
                    api_version=api_version,
                    captured_at=captured_at,
                ))
                metric_statuses.extend(_aggregate_metric_statuses(
                    posts,
                    POST_INSIGHT_METRICS,
                    endpoint="/{post-id}/insights",
                    api_version=api_version,
                    captured_at=captured_at,
                ))
                video_eligible_posts = [
                    post for post in posts
                    if "video" in str(post.get("mediaType") or "").casefold()
                    or "reel" in str(post.get("mediaType") or "").casefold()
                ]
                metric_statuses.extend(_aggregate_metric_statuses(
                    posts,
                    VIDEO_INSIGHT_METRICS,
                    endpoint="/{video-id}/video_insights",
                    api_version=api_version,
                    captured_at=captured_at,
                    eligible_posts=(
                        [
                            post
                            for post in feed_items
                            if post.get("video_id")
                            or "video" in str(post.get("media_type") or "").casefold()
                            or "reel" in str(post.get("media_type") or "").casefold()
                        ]
                        if targeted_posts is not None
                        else video_eligible_posts
                    ),
                ))
                for status in metric_statuses:
                    if status["status"] in {"unsupported", "permission_denied", "failed", "partial"}:
                        warnings.append(f"metric_{status['status']}:{status['metricName']}")
            except TokenExpiredError:
                raise HTTPException(
                    status_code=401, detail={"code": "META_ANALYTICS_TOKEN_EXPIRED"}
                ) from None
            except RateLimitExceededError:
                raise HTTPException(
                    status_code=429, detail={"code": "META_ANALYTICS_RATE_LIMITED"}
                ) from None
            except PermissionDeniedError:
                warnings.append("page_feed_permission_denied")
                metric_statuses.extend(_pending_post_metric_statuses(
                    api_version=api_version, captured_at=captured_at,
                    error_code="page_feed_permission_denied",
                ))
            except MetaApiError:
                warnings.append("page_feed_unavailable")
                metric_statuses.extend(_pending_post_metric_statuses(
                    api_version=api_version, captured_at=captured_at,
                    error_code="page_feed_unavailable",
                ))
    finally:
        await api.close()

    return {
        "pageId": request.page_id,
        "providerPageId": str(page[0]),
        "dateFrom": start.isoformat(),
        "dateTo": end.isoformat(),
        "capturedAt": captured_at,
        "apiVersion": api_version,
        "pageMetrics": normalize_page_insights(page_metric_payloads),
        "posts": posts,
        "metricStatuses": metric_statuses,
        "metricRegistry": metric_registry_payload(api_version),
        "collectionCoverage": {
            "eligiblePosts": len(feed_items),
            "collectedPosts": len(posts),
            "videoIdsMapped": sum(bool(post.get("providerVideoId")) for post in posts),
            "videoIdsMissing": sum(
                ("video" in str(post.get("mediaType") or "").casefold()
                 or "reel" in str(post.get("mediaType") or "").casefold())
                and not post.get("providerVideoId")
                for post in posts
            ),
        },
        "warnings": sorted(set(warnings)),
    }
