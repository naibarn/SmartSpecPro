from datetime import date
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app.api.meta_analytics import (
    _aggregate_metric_statuses,
    _date_range,
    _fetch_paginated_page_feed,
    _payload_metric_status,
    _read_metric_group,
    normalize_page_insights,
    normalize_post_analytics,
)
from app.services.social.exceptions import MetaApiError
from app.services.social.meta_metric_registry import (
    metric_documentation_status,
    metric_registry_payload,
)


def test_normalize_page_insights_merges_daily_metric_series_without_filling_missing_as_zero() -> (
    None
):
    normalized = normalize_page_insights(
        {
            "page_media_view": {
                "data": [
                    {
                        "name": "page_media_view",
                        "values": [
                            {"value": 12, "end_time": "2026-11-01T08:00:00+0000"},
                            {"value": 18, "end_time": "2026-11-02T08:00:00+0000"},
                        ],
                    }
                ],
            },
            "page_actions_post_reactions_like_total": {
                "data": [
                    {
                        "name": "page_actions_post_reactions_like_total",
                        "values": [{"value": 3, "end_time": "2026-11-01T08:00:00+0000"}],
                    }
                ],
            },
        }
    )

    assert normalized == [
        {
            "date": "2026-11-01",
            "views": 12,
            "likes": 3,
            "engagements": None,
            "follows": None,
            "rawMetrics": {"page_media_view": 12, "page_actions_post_reactions_like_total": 3},
        },
        {
            "date": "2026-11-02",
            "views": 18,
            "likes": None,
            "engagements": None,
            "follows": None,
            "rawMetrics": {"page_media_view": 18},
        },
    ]


def test_normalize_post_analytics_reads_summary_counts_and_provider_metric_values() -> None:
    normalized = normalize_post_analytics(
        {
            "data": [
                {"name": "post_media_view", "values": [{"value": 120}]},
                {"name": "post_reactions_like_total", "values": [{"value": 8}]},
            ]
        },
        {
            "id": "123_456",
            "message": "A useful post",
            "created_time": "2026-11-01T09:30:00+0000",
            "permalink_url": "https://www.facebook.com/123/posts/456",
            "shares": {"count": 2},
            "comments": {"summary": {"total_count": 4}},
            "attachments": {"data": [{"media_type": "video"}]},
        },
    )

    assert normalized == {
        "providerPostId": "123_456",
        "publishedAt": "2026-11-01T09:30:00+0000",
        "contentText": "A useful post",
        "permalinkUrl": "https://www.facebook.com/123/posts/456",
        "mediaType": "video",
        "providerVideoId": None,
        "views": 120,
        "likes": 8,
        "comments": 4,
        "shares": 2,
        "rawMetrics": {"post_media_view": 120, "post_reactions_like_total": 8},
    }


def test_zero_is_a_valid_value_and_missing_is_not_zero() -> None:
    assert _payload_metric_status(
        {"data": [{"name": "post_media_view", "values": [{"value": 0}]}]},
        "post_media_view",
    ) == "available"
    assert _payload_metric_status({"data": []}, "post_media_view") == "missing"


def test_metric_documentation_status_tracks_versioned_deprecation() -> None:
    assert metric_documentation_status("post_impressions", "v25.0") == "documented_candidate"
    assert metric_documentation_status("post_impressions", "v27.0") == "documented_deprecated"
    assert metric_documentation_status("post_media_view", "v27.0") == "documented_candidate"


def test_metric_registry_exposes_candidate_breakdowns_and_required_metadata() -> None:
    metrics = metric_registry_payload("v27.0")
    page_media_view = next(item for item in metrics if item["metricName"] == "page_media_view")

    assert page_media_view["apiVersion"] == "v27.0"
    assert page_media_view["endpoint"] == "/{page-id}/insights"
    assert page_media_view["supportedBreakdowns"] == ["is_from_ads", "is_from_followers"]
    assert "read_insights" in page_media_view["requiredPermissions"]
    assert page_media_view["documentationSource"].startswith("https://developers.facebook.com/")


def test_video_id_requires_explicit_video_attachment_identity() -> None:
    video = normalize_post_analytics(
        {"data": []},
        {
            "id": "page_post_1",
            "object_id": "9001",
            "attachments": {
                "data": [{"media_type": "video", "target": {"id": "9001"}}],
            },
        },
    )
    photo = normalize_post_analytics(
        {"data": []},
        {"id": "page_post_2", "object_id": "9002", "attachments": {"data": [{"media_type": "photo"}]}},
    )

    assert video["providerVideoId"] == "9001"
    assert photo["providerVideoId"] is None


@pytest.mark.asyncio
async def test_paginated_feed_deduplicates_posts_and_stops_when_next_is_absent() -> None:
    class FakeApi:
        def __init__(self) -> None:
            self.get_page_feed = AsyncMock(return_value={
                "data": [{"id": "1"}, {"id": "2"}],
                "paging": {"next": "https://graph.facebook.com/v27.0/page/feed?after=cursor"},
            })
            self.get_page_feed_next_page = AsyncMock(return_value={
                "data": [{"id": "2"}, {"id": "3"}],
                "paging": {},
            })

    api = FakeApi()
    posts, truncated = await _fetch_paginated_page_feed(
        api, since="2026-11-01", until="2026-11-30", fields="id",
    )

    assert [post["id"] for post in posts] == ["1", "2", "3"]
    assert truncated is False
    api.get_page_feed.assert_awaited_once()
    assert api.get_page_feed.await_args.kwargs["limit"] == 100
    api.get_page_feed_next_page.assert_awaited_once_with(
        "https://graph.facebook.com/v27.0/page/feed?after=cursor"
    )


@pytest.mark.asyncio
async def test_paginated_feed_reports_hard_page_cap(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.api import meta_analytics

    class FakeApi:
        def __init__(self) -> None:
            self.get_page_feed = AsyncMock(return_value={
                "data": [{"id": "1"}],
                "paging": {"next": "https://graph.facebook.com/v27.0/page/feed?after=1"},
            })
            self.get_page_feed_next_page = AsyncMock(return_value={
                "data": [{"id": "2"}],
                "paging": {"next": "https://graph.facebook.com/v27.0/page/feed?after=2"},
            })

    monkeypatch.setattr(meta_analytics, "MAX_FEED_PAGES", 2)
    api = FakeApi()
    posts, truncated = await _fetch_paginated_page_feed(
        api, since="2026-11-01", until="2026-11-30", fields="id",
    )

    assert [post["id"] for post in posts] == ["1", "2"]
    assert truncated is True
    api.get_page_feed_next_page.assert_awaited_once()


@pytest.mark.asyncio
async def test_targeted_capture_reads_requested_post_without_page_feed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.api import meta_analytics

    class FakeResult:
        def fetchone(self):
            return (
                "meta-page-1",
                "active",
                "encrypted-token",
                {"providerPage": {"tasks": ["ANALYZE"]}},
                "active",
                ["read_insights", "pages_read_engagement"],
                "v27.0",
            )

    class FakeDb:
        async def execute(self, *_args, **_kwargs):
            return FakeResult()

    class FakeApi:
        def __init__(self, *_args, **_kwargs):
            type(self).instance = self
            self.get_post_details = AsyncMock(return_value={
                "message": "A targeted video",
                "created_time": "2026-12-13T00:00:00+0000",
                "permalink_url": "https://www.facebook.com/123/posts/456",
                "shares": {"count": 2},
                "comments": {"summary": {"total_count": 3}},
                "attachments": {"data": [{"media_type": "video"}]},
            })
            self.get_post_insights = AsyncMock(return_value={
                "data": [{"name": "post_media_view", "values": [{"value": 10}]}],
            })
            self.get_video_insights = AsyncMock(return_value={"data": []})
            self.close = AsyncMock()

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

    monkeypatch.setattr(meta_analytics, "MetaGraphClient", FakeApi)
    monkeypatch.setattr(meta_analytics, "decrypt_smartspecweb", lambda _value: "page-token")
    request = meta_analytics.MetaAnalyticsSyncRequest(
        tenant_id="tenant-1",
        page_id=1,
        date_from="2026-12-13",
        date_to="2026-12-13",
        capture_posts=[{
            "post_id": "123_456",
            "video_id": "9001",
            "media_type": "video",
        }],
    )

    result = await meta_analytics.sync_page_analytics(request, FakeDb())

    assert result["pageMetrics"] == []
    assert result["collectionCoverage"]["eligiblePosts"] == 1
    assert result["posts"][0]["providerPostId"] == "123_456"
    assert result["posts"][0]["providerVideoId"] == "9001"
    assert result["posts"][0]["views"] == 10
    assert result["posts"][0]["comments"] == 3
    assert result["posts"][0]["shares"] == 2
    FakeApi.instance.get_post_details.assert_awaited_once_with("123_456")
    FakeApi.instance.get_post_insights.assert_awaited_once()
    FakeApi.instance.get_video_insights.assert_awaited_once_with(
        "9001", meta_analytics.VIDEO_INSIGHT_METRICS,
    )


@pytest.mark.asyncio
async def test_targeted_capture_rejects_malformed_provider_ids() -> None:
    from app.api.meta_analytics import MetaAnalyticsSyncRequest, sync_page_analytics

    request = MetaAnalyticsSyncRequest(
        tenant_id="tenant-1",
        page_id=1,
        date_from="2026-12-13",
        date_to="2026-12-13",
        capture_posts=[{"post_id": "123/not-an-id", "media_type": "video"}],
    )
    with pytest.raises(HTTPException) as exc:
        await sync_page_analytics(request, object())
    assert exc.value.status_code == 400
    assert exc.value.detail["code"] == "META_ANALYTICS_CAPTURE_POSTS_INVALID"


@pytest.mark.asyncio
async def test_unsupported_metric_does_not_erase_valid_zero_metric() -> None:
    async def request_metrics(metrics: list[str]) -> dict:
        if len(metrics) > 1:
            raise MetaApiError(
                "Unsupported metric",
                status_code=400,
                payload={"error": {"code": 100, "message": "Unsupported metric"}},
            )
        if metrics == ["post_media_view"]:
            return {"data": [{"name": "post_media_view", "values": [{"value": 0}]}]}
        raise MetaApiError(
            "Unsupported metric",
            status_code=400,
            payload={"error": {"code": 100, "message": "Unsupported metric"}},
        )

    payload, statuses = await _read_metric_group(
        request_metrics,
        ["post_media_view", "post_reactions_like_total"],
        endpoint="/{post-id}/insights",
        api_version="v27.0",
        captured_at="2026-12-13T00:00:00+00:00",
    )

    assert payload["data"][0]["values"][0]["value"] == 0
    assert statuses["post_media_view"]["status"] == "available"
    assert statuses["post_media_view"]["lastSuccessfulAt"] is not None
    assert statuses["post_reactions_like_total"]["status"] == "unsupported"


def test_aggregate_statuses_reports_eligible_denominator_and_pending_separately() -> None:
    statuses = _aggregate_metric_statuses(
        [
            {"metricStatuses": {"fb_reels_total_plays": {"status": "available"}}},
            {"metricStatuses": {"fb_reels_total_plays": {"status": "pending"}}},
        ],
        ["fb_reels_total_plays"],
        endpoint="/{video-id}/video_insights",
        api_version="v27.0",
        captured_at="2026-12-13T00:00:00+00:00",
        eligible_posts=[{"providerVideoId": "42"}, {"providerVideoId": None}],
    )

    assert statuses[0]["status"] == "partial"
    assert statuses[0]["sampleCount"] == 1
    assert statuses[0]["attemptCount"] == 1
    assert statuses[0]["eligibleCount"] == 2


def test_date_range_allows_up_to_ninety_days_and_rejects_longer_ranges() -> None:
    assert _date_range("2026-09-03", "2026-12-01") == (
        date(2026, 9, 3),
        date(2026, 12, 1),
    )
    with pytest.raises(HTTPException) as exc:
        _date_range("2026-09-02", "2026-12-01")
    assert exc.value.status_code == 400
