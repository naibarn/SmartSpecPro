from __future__ import annotations

import hashlib
import hmac
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app.api import meta_ad_library


class _Result:
    def __init__(self, row):
        self._row = row

    def fetchone(self):
        return self._row


class _Db:
    def __init__(self, row):
        self.row = row
        self.last_query = None

    async def execute(self, query, params):
        self.last_query = (str(query), params)
        return _Result(self.row)


class _Response:
    status_code = 200

    def json(self):
        return {
            "data": [{
                "id": "1234567890123",
                "page_name": "Example shop",
                "ad_creative_bodies": ["Ad copy"],
                "ad_creative_link_titles": ["Offer"],
                "ad_delivery_start_time": "2026-12-01T00:00:00+0000",
                "ad_snapshot_url": "https://www.facebook.com/ads/archive/render_ad/?id=1234567890123&access_token=must-not-forward",
            }],
            "paging": {"next": "https://graph.facebook.com/next?access_token=must-not-forward", "cursors": {"after": "cursor-2"}},
        }


@pytest.mark.asyncio
async def test_search_uses_tenant_meta_connection_and_returns_sanitized_page(monkeypatch: pytest.MonkeyPatch):
    db = _Db(("active", "encrypted-token", None, "meta-config-id"))
    config = {
        "metaAppSecret": "app-secret",
        "metaGraphApiVersion": "v27.0",
    }
    monkeypatch.setattr(meta_ad_library, "load_owned_meta_app_config", AsyncMock(return_value=config))
    monkeypatch.setattr(meta_ad_library, "decrypt_smartspecweb", lambda value: "user-access-token")

    class _Client:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def get(self, url, params, headers):
            self.url = url
            self.params = params
            self.headers = headers
            return _Response()

    client = _Client()
    monkeypatch.setattr(meta_ad_library.httpx, "AsyncClient", lambda **_kwargs: client)

    result = await meta_ad_library.search_meta_ads_library(
        meta_ad_library.MetaAdLibrarySearchRequest(
            tenant_id="tenant-1", user_id=41, search_terms="shopee.co.th", country="fr", after="cursor-1",
        ),
        db,
    )

    assert db.last_query[1] == {"tenant_id": "tenant-1", "user_id": 41}
    assert client.url == "https://graph.facebook.com/v27.0/ads_archive"
    assert client.params["ad_active_status"] == "ACTIVE"
    assert client.params["ad_reached_countries"] == '["FR"]'
    assert client.params["search_terms"] == "shopee.co.th"
    assert "access_token" not in client.params
    assert client.headers["Authorization"] == "Bearer user-access-token"
    assert client.params["after"] == "cursor-1"
    assert client.params["appsecret_proof"] == hmac.new(b"app-secret", b"user-access-token", hashlib.sha256).hexdigest()
    assert result["nextCursor"] == "cursor-2"
    assert result["coverageMayBePartial"] is True
    assert result["ads"][0]["libraryUrl"] == "https://www.facebook.com/ads/library/?id=1234567890123&country=FR"
    assert "user-access-token" not in str(result)
    assert "access_token" not in str(result)


@pytest.mark.asyncio
async def test_search_rejects_missing_meta_connection():
    db = _Db(None)
    request = meta_ad_library.MetaAdLibrarySearchRequest(
        tenant_id="tenant-1", user_id=41, search_terms="shopee.co.th", country="FR",
    )

    with pytest.raises(HTTPException) as exc:
        await meta_ad_library.search_meta_ads_library(request, db)

    assert exc.value.status_code == 409
    assert "Social Channels" in exc.value.detail


def test_request_rejects_non_eu_regular_ads_country_with_manual_import_guidance():
    with pytest.raises(ValueError, match="import other ads manually"):
        meta_ad_library.MetaAdLibrarySearchRequest(
            tenant_id="tenant-1", user_id=41, search_terms="shopee.co.th", country="TH",
        )


@pytest.mark.asyncio
async def test_search_maps_meta_rate_limit_to_retryable_status(monkeypatch: pytest.MonkeyPatch):
    db = _Db(("active", "encrypted-token", None, "meta-config-id"))
    monkeypatch.setattr(meta_ad_library, "load_owned_meta_app_config", AsyncMock(return_value={
        "metaAppSecret": "app-secret", "metaGraphApiVersion": "v27.0",
    }))
    monkeypatch.setattr(meta_ad_library, "decrypt_smartspecweb", lambda _value: "user-access-token")

    class _RateLimitedResponse:
        status_code = 400

        def json(self):
            return {"error": {"code": 613, "message": "provider detail must not leak"}}

    class _Client:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def get(self, *_args, **_kwargs):
            return _RateLimitedResponse()

    monkeypatch.setattr(meta_ad_library.httpx, "AsyncClient", lambda **_kwargs: _Client())
    request = meta_ad_library.MetaAdLibrarySearchRequest(
        tenant_id="tenant-1", user_id=41, search_terms="shopee.co.th", country="FR",
    )

    with pytest.raises(HTTPException) as exc:
        await meta_ad_library.search_meta_ads_library(request, db)

    assert exc.value.status_code == 429
    assert "provider detail" not in exc.value.detail


@pytest.mark.asyncio
async def test_search_maps_missing_ads_library_permission_without_leaking_provider_message(monkeypatch: pytest.MonkeyPatch):
    db = _Db(("active", "encrypted-token", None, "meta-config-id"))
    monkeypatch.setattr(meta_ad_library, "load_owned_meta_app_config", AsyncMock(return_value={
        "metaAppSecret": "app-secret", "metaGraphApiVersion": "v27.0",
    }))
    monkeypatch.setattr(meta_ad_library, "decrypt_smartspecweb", lambda _value: "user-access-token")

    class _PermissionDeniedResponse:
        status_code = 400

        def json(self):
            return {"error": {"code": 10, "message": "raw app details must not leak"}}

    class _Client:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def get(self, *_args, **_kwargs):
            return _PermissionDeniedResponse()

    monkeypatch.setattr(meta_ad_library.httpx, "AsyncClient", lambda **_kwargs: _Client())
    request = meta_ad_library.MetaAdLibrarySearchRequest(
        tenant_id="tenant-1", user_id=41, search_terms="shopee.co.th", country="FR",
    )

    with pytest.raises(HTTPException) as exc:
        await meta_ad_library.search_meta_ads_library(request, db)

    assert exc.value.status_code == 403
    assert "approved Meta permissions" in exc.value.detail
    assert "raw app details" not in exc.value.detail
