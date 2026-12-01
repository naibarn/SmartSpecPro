from datetime import date

import pytest
from fastapi import HTTPException

from app.api.meta_analytics import _date_range, normalize_page_insights, normalize_post_analytics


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
        "views": 120,
        "likes": 8,
        "comments": 4,
        "shares": 2,
        "rawMetrics": {"post_media_view": 120, "post_reactions_like_total": 8},
    }


def test_date_range_allows_up_to_ninety_days_and_rejects_longer_ranges() -> None:
    assert _date_range("2026-09-03", "2026-12-01") == (
        date(2026, 9, 3),
        date(2026, 12, 1),
    )
    with pytest.raises(HTTPException) as exc:
        _date_range("2026-09-02", "2026-12-01")
    assert exc.value.status_code == 400
