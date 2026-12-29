"""Read-only Meta Ads Archive search using an existing SmartAIHub Meta connection."""

from __future__ import annotations

import hashlib
import hmac
import re
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.meta_oauth import _can_use_platform_meta_app, _resolve_meta_config, _verify_internal_token
from app.core.database import get_db
from app.core.smartspecweb_crypto import decrypt_smartspecweb
from app.services.social.meta_app_config import load_owned_meta_app_config

router = APIRouter(prefix="/api/internal/meta/ads-library", tags=["Meta Ads Library"])

META_REGULAR_AD_COUNTRIES = frozenset({
    "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR",
    "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK",
    "SI", "ES", "SE",
})
ARCHIVE_FIELDS = ",".join((
    "id",
    "ad_creation_time",
    "ad_creative_bodies",
    "ad_creative_link_captions",
    "ad_creative_link_descriptions",
    "ad_creative_link_titles",
    "ad_delivery_start_time",
    "ad_delivery_stop_time",
    "ad_snapshot_url",
    "page_id",
    "page_name",
    "publisher_platforms",
))


class MetaAdLibrarySearchRequest(BaseModel):
    tenant_id: str = Field(min_length=1, max_length=36)
    user_id: int = Field(ge=1)
    search_terms: str = Field(min_length=1, max_length=100)
    country: str = Field(min_length=2, max_length=2)
    after: str | None = Field(default=None, max_length=512)
    limit: int = Field(default=50, ge=1, le=100)

    @field_validator("search_terms")
    @classmethod
    def search_terms_must_not_be_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Search terms are required")
        return value

    @field_validator("country")
    @classmethod
    def country_must_be_supported(cls, value: str) -> str:
        country = value.upper()
        if country not in META_REGULAR_AD_COUNTRIES:
            raise ValueError("Meta Ads Archive API supports regular ads only for EU countries; import other ads manually.")
        return country


def _safe_snapshot_url(_raw_url: Any, library_id: str, country: str) -> str:
    # Graph snapshot URLs can carry an access_token query parameter. Rebuild a
    # public Ads Library link from the validated ID instead of forwarding it.
    return f"https://www.facebook.com/ads/library/?id={library_id}&country={country}"


def _strings(value: Any, limit: int = 12) -> list[str]:
    if not isinstance(value, list):
        return []
    result: list[str] = []
    for item in value[:limit]:
        if isinstance(item, str):
            text_value = item.strip()
            if text_value:
                result.append(text_value[:2_000])
    return result


def _normalize_ad(raw: Any, country: str) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    library_id = str(raw.get("id") or "").strip()
    if not re.fullmatch(r"\d{1,40}", library_id):
        return None
    return {
        "libraryId": library_id,
        "libraryUrl": _safe_snapshot_url(raw.get("ad_snapshot_url"), library_id, country),
        "pageName": str(raw.get("page_name") or "")[:500] or None,
        "bodyTexts": _strings(raw.get("ad_creative_bodies")),
        "linkTitles": _strings(raw.get("ad_creative_link_titles")),
        "linkCaptions": _strings(raw.get("ad_creative_link_captions")),
        "linkDescriptions": _strings(raw.get("ad_creative_link_descriptions")),
        "startedOn": str(raw.get("ad_delivery_start_time") or "")[:64] or None,
        "stoppedOn": str(raw.get("ad_delivery_stop_time") or "")[:64] or None,
        "publisherPlatforms": [item[:32] for item in raw.get("publisher_platforms", [])[:12] if isinstance(item, str)]
        if isinstance(raw.get("publisher_platforms"), list) else [],
    }


async def _load_connection_and_config(db: AsyncSession, tenant_id: str, user_id: int) -> tuple[str, dict[str, str]]:
    result = await db.execute(text("""
        SELECT status, "encryptedAccessToken", "tokenExpiresAt", "metaAppConfigId"
          FROM social_provider_connections
         WHERE "tenantId" = :tenant_id AND "userId" = :user_id AND provider = 'meta'
         ORDER BY "updatedAt" DESC, id DESC
         LIMIT 1
    """), {"tenant_id": tenant_id, "user_id": user_id})
    row = result.fetchone()
    if not row:
        raise HTTPException(status_code=409, detail="Connect a Meta account in Social Channels before searching ads.")
    status, encrypted_token, expires_at, meta_app_config_id = row
    if status != "active" or not encrypted_token:
        raise HTTPException(status_code=409, detail="The connected Meta account needs to be reconnected.")
    if expires_at:
        normalized_expiry = expires_at.replace(tzinfo=UTC) if expires_at.tzinfo is None else expires_at.astimezone(UTC)
        if normalized_expiry <= datetime.now(UTC):
            raise HTTPException(status_code=401, detail="The connected Meta account has expired. Reconnect it in Social Channels.")

    if meta_app_config_id:
        config = await load_owned_meta_app_config(db, str(meta_app_config_id), tenant_id, user_id)
    else:
        if not await _can_use_platform_meta_app(db, user_id):
            raise HTTPException(status_code=403, detail="The Meta connection no longer has access to its App configuration.")
        config = await _resolve_meta_config(db)

    try:
        access_token = decrypt_smartspecweb(str(encrypted_token))
    except ValueError:
        raise HTTPException(status_code=409, detail="The connected Meta account needs to be reconnected.") from None
    if not access_token:
        raise HTTPException(status_code=409, detail="The connected Meta account needs to be reconnected.")
    return access_token, config


@router.post("/search", dependencies=[Depends(_verify_internal_token)])
async def search_meta_ads_library(
    request: MetaAdLibrarySearchRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    access_token, config = await _load_connection_and_config(db, request.tenant_id, request.user_id)
    graph_version = str(config.get("metaGraphApiVersion") or "")
    app_secret = str(config.get("metaAppSecret") or "")
    if not re.fullmatch(r"v\d+\.\d+", graph_version) or not app_secret:
        raise HTTPException(status_code=503, detail="Meta Ads Library API configuration is unavailable.")

    app_secret_proof = hmac.new(app_secret.encode(), access_token.encode(), hashlib.sha256).hexdigest()
    params: dict[str, str | int] = {
        "appsecret_proof": app_secret_proof,
        "ad_active_status": "ACTIVE",
        "ad_reached_countries": f'["{request.country}"]',
        "ad_type": "ALL",
        "search_terms": request.search_terms,
        "search_type": "KEYWORD_UNORDERED",
        "fields": ARCHIVE_FIELDS,
        "limit": request.limit,
    }
    if request.after:
        params["after"] = request.after

    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as client:
            response = await client.get(
                f"https://graph.facebook.com/{graph_version}/ads_archive",
                params=params,
                headers={"Authorization": f"Bearer {access_token}"},
            )
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Meta Ads Library search timed out. Try again.") from None
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Meta Ads Library is temporarily unavailable.") from None

    try:
        payload = response.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="Meta Ads Library returned an unreadable response.") from None
    if response.status_code >= 400 or isinstance(payload, dict) and isinstance(payload.get("error"), dict):
        error = payload.get("error", {}) if isinstance(payload, dict) else {}
        error_code = error.get("code") if isinstance(error, dict) else None
        if error_code == 190:
            raise HTTPException(status_code=401, detail="The connected Meta account needs to be reconnected.")
        if error_code == 613:
            raise HTTPException(status_code=429, detail="Meta Ads Library rate limit reached. Try again later.")
        if error_code in {10, 200}:
            raise HTTPException(
                status_code=403,
                detail="This Meta app or connection does not have Ads Library API access. Check the app's approved Meta permissions and Ads Library access.",
            )
        if error_code == 100:
            raise HTTPException(status_code=400, detail="Meta rejected the Ads Library search parameters.")
        raise HTTPException(status_code=502, detail="Meta Ads Library could not complete this search.")

    raw_ads = payload.get("data", []) if isinstance(payload, dict) else []
    ads_by_id: dict[str, dict[str, Any]] = {}
    if isinstance(raw_ads, list):
        for raw_ad in raw_ads[: request.limit]:
            ad = _normalize_ad(raw_ad, request.country)
            if ad:
                ads_by_id[ad["libraryId"]] = ad
    paging = payload.get("paging", {}) if isinstance(payload, dict) else {}
    cursors = paging.get("cursors", {}) if isinstance(paging, dict) else {}
    next_cursor = cursors.get("after") if isinstance(paging, dict) and paging.get("next") and isinstance(cursors, dict) else None
    return {
        "ads": list(ads_by_id.values()),
        "nextCursor": str(next_cursor)[:512] if next_cursor else None,
        "scannedCount": len(ads_by_id),
        "coverageMayBePartial": True,
    }
