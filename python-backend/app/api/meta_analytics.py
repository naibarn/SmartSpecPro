"""Internal Meta Insights sync for connected Facebook Pages."""

from __future__ import annotations

import asyncio
import os
from datetime import UTC, date, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.smartspecweb_crypto import decrypt_smartspecweb
from app.services.social.exceptions import MetaApiError, PermissionDeniedError, TokenExpiredError
from app.services.social.meta_graph_client import MetaGraphClient
from .meta_pages import _verify_internal_token

router = APIRouter(prefix="/api/internal/meta/analytics", tags=["meta-analytics"])

PAGE_METRIC_FIELDS = {
    "page_media_view": "views",
    "page_actions_post_reactions_like_total": "likes",
    "page_post_engagements": "engagements",
    "page_daily_follows_unique": "follows",
}
POST_INSIGHT_METRICS = ["post_media_view", "post_reactions_like_total"]
POST_FEED_FIELDS = (
    "id,message,created_time,permalink_url,shares,"
    "reactions.limit(0).summary(true),comments.limit(0).summary(true),attachments{media_type}"
)


class MetaAnalyticsSyncRequest(BaseModel):
    tenant_id: str = Field(min_length=1, max_length=64)
    page_id: int = Field(ge=1)
    date_from: str
    date_to: str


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


def _post_metric_values(payload: dict[str, Any]) -> dict[str, int | float]:
    values: dict[str, int | float] = {}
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
        numeric = _numeric(first_value.get("value"))
        if numeric is not None:
            values[metric_name] = numeric
    return values


def normalize_post_analytics(insights: dict[str, Any], post: dict[str, Any]) -> dict[str, Any]:
    metrics = _post_metric_values(insights)
    attachments = post.get("attachments")
    attachment_items = attachments.get("data") if isinstance(attachments, dict) else None
    first_attachment = (
        attachment_items[0] if isinstance(attachment_items, list) and attachment_items else {}
    )
    media_type = first_attachment.get("media_type") if isinstance(first_attachment, dict) else None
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
    warnings: list[str] = []
    try:
        async with api:
            for metric in PAGE_METRIC_FIELDS:
                try:
                    page_metric_payloads[metric] = await api.get_page_insights(
                        [metric], period="day", since=start.isoformat(), until=end.isoformat()
                    )
                except TokenExpiredError:
                    raise HTTPException(
                        status_code=401, detail={"code": "META_ANALYTICS_TOKEN_EXPIRED"}
                    ) from None
                except PermissionDeniedError:
                    warnings.append("page_insight_permission_denied")
                except MetaApiError:
                    warnings.append(f"metric_unavailable:{metric}")

            posts: list[dict[str, Any]] = []
            try:
                feed = await api.get_page_feed(
                    limit=50,
                    since=start.isoformat(),
                    until=end.isoformat(),
                    fields=POST_FEED_FIELDS,
                )
                feed_items = feed.get("data") if isinstance(feed, dict) else None
                if isinstance(feed_items, list):
                    semaphore = asyncio.Semaphore(5)

                    async def read_post(post: Any) -> dict[str, Any] | None:
                        if not isinstance(post, dict) or not isinstance(post.get("id"), str):
                            return None
                        async with semaphore:
                            insights: dict[str, Any] = {"data": []}
                            try:
                                insights = await api.get_post_insights(
                                    post["id"], POST_INSIGHT_METRICS
                                )
                            except TokenExpiredError:
                                raise
                            except PermissionDeniedError:
                                warnings.append("post_insight_permission_denied")
                            except MetaApiError:
                                warnings.append("post_insight_unavailable")
                            return normalize_post_analytics(insights, post)

                    results = await asyncio.gather(*(read_post(post) for post in feed_items))
                    posts = [item for item in results if item is not None]
            except TokenExpiredError:
                raise HTTPException(
                    status_code=401, detail={"code": "META_ANALYTICS_TOKEN_EXPIRED"}
                ) from None
            except PermissionDeniedError:
                warnings.append("page_feed_permission_denied")
            except MetaApiError:
                warnings.append("page_feed_unavailable")
    finally:
        await api.close()

    return {
        "pageId": request.page_id,
        "providerPageId": str(page[0]),
        "dateFrom": start.isoformat(),
        "dateTo": end.isoformat(),
        "capturedAt": datetime.now(UTC).isoformat(),
        "pageMetrics": normalize_page_insights(page_metric_payloads),
        "posts": posts,
        "warnings": sorted(set(warnings)),
    }
