"""Versioned Page Insights candidates and runtime-independent metadata.

Documentation status is not a grant of permission or proof of token access. The
per-Page runtime status is recorded separately by the analytics sync.
"""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class MetaMetricDefinition:
    name: str
    endpoint: str
    definition: str
    unit: str
    period: str
    content_types: tuple[str, ...]
    permissions: tuple[str, ...]
    breakdowns: tuple[str, ...] = ()
    page_tasks: tuple[str, ...] = ("ANALYZE",)
    deprecated_above_version: str | None = None


META_METRIC_DEFINITIONS = (
    MetaMetricDefinition(
        "page_media_view", "/{page-id}/insights", "Page media views", "views", "day",
        ("page",), ("read_insights", "pages_read_engagement"),
        breakdowns=("is_from_ads", "is_from_followers"),
    ),
    MetaMetricDefinition(
        "page_total_media_view_unique", "/{page-id}/insights", "Unique Page media viewers",
        "people", "day", ("page",), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "page_video_views", "/{page-id}/insights", "Page video plays of at least 3 seconds",
        "views", "day", ("video", "reel"), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "page_video_views_organic", "/{page-id}/insights", "Organic Page video plays",
        "views", "day", ("video", "reel"), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "page_video_views_paid", "/{page-id}/insights", "Paid Page video plays",
        "views", "day", ("video", "reel"), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "post_clicks", "/{page-id}/insights", "Clicks on Page posts without story generation",
        "clicks", "lifetime", ("page",), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "post_clicks_by_type", "/{page-id}/insights", "Page post clicks by consumption type",
        "clicks_by_type", "lifetime", ("page",), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "page_actions_post_reactions_like_total", "/{page-id}/insights", "Daily Page post reactions",
        "reactions", "day", ("page",), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "page_post_engagements", "/{page-id}/insights", "Page post engagements", "engagements",
        "day", ("page",), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "page_daily_follows_unique", "/{page-id}/insights", "Unique Page follows per day", "people",
        "day", ("page",), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "post_media_view", "/{post-id}/insights", "Post content plays or displays", "views",
        "lifetime", ("post", "photo", "video", "reel"), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "post_total_media_view_unique", "/{post-id}/insights", "Unique post media viewers", "people",
        "lifetime", ("post", "photo", "video", "reel"), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "post_reactions_like_total", "/{post-id}/insights", "Post like and care reactions", "reactions",
        "lifetime", ("post", "photo", "video", "reel"), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "post_reactions_by_type_total", "/{post-id}/insights", "Post reactions by type", "reactions_by_type",
        "lifetime", ("post", "photo", "video", "reel"), ("read_insights", "pages_read_engagement"),
    ),
    MetaMetricDefinition(
        "comments_count", "/{post-id}", "Audience comments on the Page post", "comments",
        "current", ("post", "photo", "video", "reel"), ("pages_read_engagement",),
    ),
    MetaMetricDefinition(
        "shares_count", "/{post-id}", "Shares of the Page post", "shares",
        "current", ("post", "photo", "video", "reel"), ("pages_read_engagement",),
    ),
    MetaMetricDefinition(
        "post_impressions", "/{post-id}/insights", "Post impressions", "impressions", "lifetime",
        ("post", "photo", "video", "reel"), ("read_insights", "pages_read_engagement"),
        deprecated_above_version="v25.0",
    ),
    MetaMetricDefinition(
        "post_impressions_unique", "/{post-id}/insights", "Unique post reach", "people", "lifetime",
        ("post", "photo", "video", "reel"), ("read_insights", "pages_read_engagement"),
        deprecated_above_version="v25.0",
    ),
    MetaMetricDefinition(
        "post_impressions_organic_unique", "/{post-id}/insights", "Unique organic post reach", "people",
        "lifetime", ("post", "photo", "video", "reel"), ("read_insights", "pages_read_engagement"),
        deprecated_above_version="v25.0",
    ),
    MetaMetricDefinition(
        "page_impressions_unique", "/{page-id}/insights", "Unique Page reach", "people", "day",
        ("page",), ("read_insights", "pages_read_engagement"),
        deprecated_above_version="v25.0",
    ),
    MetaMetricDefinition(
        "page_video_views_unique", "/{page-id}/insights", "Unique Page video viewers", "people", "day",
        ("video", "reel"), ("read_insights", "pages_read_engagement"),
        deprecated_above_version="v25.0",
    ),
    MetaMetricDefinition(
        "fb_reels_total_plays", "/{video-id}/video_insights", "Reel plays including replays", "plays",
        "lifetime", ("reel",), ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "blue_reels_play_count", "/{video-id}/video_insights", "Reel plays excluding replays", "plays",
        "lifetime", ("reel",), ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "fb_reels_replay_count", "/{video-id}/video_insights", "Reel replays", "plays",
        "lifetime", ("reel",), ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "post_video_avg_time_watched", "/{video-id}/video_insights", "Average time watched per play",
        "milliseconds", "lifetime", ("video", "reel"), ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "post_video_view_time", "/{video-id}/video_insights", "Total video watch time",
        "milliseconds", "lifetime", ("video", "reel"), ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "post_video_followers", "/{video-id}/video_insights", "Follows attributed to a video",
        "people", "lifetime", ("video", "reel"), ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "post_video_retention_graph", "/{video-id}/video_insights", "Video retention by normalized segment",
        "fraction_by_segment", "lifetime", ("video", "reel"), ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "post_video_social_actions", "/{video-id}/video_insights", "Video comments and shares",
        "actions", "lifetime", ("video", "reel"), ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "post_video_likes_by_reaction_type", "/{video-id}/video_insights", "Video likes by reaction type",
        "reactions_by_type", "lifetime", ("video", "reel"),
        ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "total_video_views_organic", "/{video-id}/video_insights", "Organic video views",
        "views", "lifetime", ("video",),
        ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "total_video_views_paid", "/{video-id}/video_insights", "Paid video views",
        "views", "lifetime", ("video",),
        ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "total_video_views_clicked_to_play", "/{video-id}/video_insights", "Video views after a play click",
        "views", "lifetime", ("video",),
        ("read_insights", "pages_manage_engagement"),
    ),
    MetaMetricDefinition(
        "total_video_retention_graph", "/{video-id}/video_insights", "Video views by normalized interval",
        "views_by_segment", "lifetime", ("video",),
        ("read_insights", "pages_manage_engagement"),
    ),
)

_BY_NAME = {definition.name: definition for definition in META_METRIC_DEFINITIONS}


def _version_tuple(value: str | None) -> tuple[int, int] | None:
    match = re.fullmatch(r"v(\d+)\.(\d+)", value or "")
    return (int(match.group(1)), int(match.group(2))) if match else None


def metric_documentation_status(metric_name: str, api_version: str) -> str:
    definition = _BY_NAME.get(metric_name)
    if not definition:
        return "unknown_metric"
    current = _version_tuple(api_version)
    deprecated_above = _version_tuple(definition.deprecated_above_version)
    if current and deprecated_above and current > deprecated_above:
        return "documented_deprecated"
    return "documented_candidate"


def get_metric_definition(metric_name: str) -> MetaMetricDefinition | None:
    return _BY_NAME.get(metric_name)


def metric_documentation_source(endpoint: str) -> str:
    if endpoint == "/{video-id}/video_insights":
        return "https://developers.facebook.com/docs/graph-api/reference/video/video_insights/"
    if endpoint == "/{post-id}/insights":
        return "https://developers.facebook.com/docs/graph-api/reference/post/insights/"
    if endpoint == "/{post-id}":
        return "https://developers.facebook.com/docs/graph-api/reference/pagepost/"
    return "https://developers.facebook.com/docs/graph-api/reference/insights/"


def metric_registry_payload(api_version: str) -> list[dict[str, object]]:
    return [
        {
            "apiVersion": api_version,
            "endpoint": item.endpoint,
            "metricName": item.name,
            "definition": item.definition,
            "unit": item.unit,
            "period": item.period,
            "supportedContentTypes": list(item.content_types),
            "supportedBreakdowns": list(item.breakdowns),
            "requiredPermissions": list(item.permissions),
            "requiredPageTasks": list(item.page_tasks),
            "documentationStatus": metric_documentation_status(item.name, api_version),
            "documentationSource": metric_documentation_source(item.endpoint),
            "documentationCheckedAt": "2026-12-13",
        }
        for item in META_METRIC_DEFINITIONS
    ]
