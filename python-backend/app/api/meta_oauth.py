"""Meta Pages OAuth flow and connection management."""

from __future__ import annotations

import os
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx
import structlog
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import JSON, bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.smartspecweb_crypto import decrypt_smartspecweb, encrypt_smartspecweb
from app.core.system_settings_loader import get_category_settings
from app.services.postgres_ephemeral_store import put_value, take_value
from app.services.social.meta_app_config import load_owned_meta_app_config

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/api/oauth/meta", tags=["meta-oauth"])

META_OAUTH_SCOPES = [
    "pages_show_list",
    "pages_manage_metadata",
    "pages_read_engagement",
    "pages_manage_posts",
    "pages_manage_engagement",
    "read_insights",
    "instagram_basic",
    "instagram_content_publish",
]
META_REELS_REQUIRED_SCOPES = ["pages_show_list", "pages_manage_posts", "pages_read_engagement"]
META_INSTAGRAM_REELS_REQUIRED_SCOPES = [
    "instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement",
]
META_PAGE_LIST_PAGE_SIZE = 100
META_PAGE_LIST_MAX_BATCHES = 100


async def _verify_internal_token(
    x_internal_token: str | None = Header(None),
    x_proxy_token: str | None = Header(None),
) -> None:
    expected = getattr(settings, "SMARTSPEC_WEB_GATEWAY_TOKEN", None) or getattr(settings, "SMARTSPEC_PROXY_TOKEN", None)
    if not expected:
        raise HTTPException(status_code=500, detail="Internal token not configured")
    token = x_internal_token or x_proxy_token
    if not token:
        raise HTTPException(status_code=401, detail="Missing internal token")
    if not secrets.compare_digest(token, expected):
        raise HTTPException(status_code=401, detail="Invalid internal token")


class MetaOAuthCallbackRequest(BaseModel):
    code: str = Field(min_length=1)
    state: str = Field(min_length=1)
    tenant_id: str = Field(min_length=1, max_length=36)
    user_id: int = Field(ge=1)


class MetaOAuthStatusRequest(BaseModel):
    tenant_id: str
    user_id: int


class MetaOAuthSyncPagesRequest(BaseModel):
    tenant_id: str = Field(min_length=1, max_length=36)
    user_id: int = Field(ge=1)
    meta_app_config_id: UUID | None = None


def _meta_defaults() -> dict[str, str]:
    return {
        "metaAppId": os.getenv("META_APP_ID", ""),
        "metaAppSecret": os.getenv("META_APP_SECRET", ""),
        "metaRedirectUri": os.getenv("META_REDIRECT_URI", "http://localhost:3000/auth/callback/meta"),
        "metaGraphApiVersion": os.getenv("META_GRAPH_API_VERSION", "v25.0"),
    }


async def _load_meta_config(db: AsyncSession) -> dict[str, str]:
    config = _meta_defaults()
    try:
        loaded = await get_category_settings("oauth", db)
        for key in config:
            if loaded.get(key):
                config[key] = loaded[key]
    except Exception as exc:
        logger.warning("meta_oauth_config_load_failed", error=str(exc))
    return config


async def _resolve_meta_config(db: AsyncSession) -> dict[str, str]:
    cfg = await _load_meta_config(db)
    if not cfg.get("metaAppId") or not cfg.get("metaAppSecret"):
        raise HTTPException(status_code=503, detail="Meta OAuth is not configured")
    if not cfg.get("metaRedirectUri", "").startswith("https://"):
        raise HTTPException(status_code=503, detail="Meta OAuth callback must use HTTPS")
    if not cfg.get("metaGraphApiVersion", "").startswith("v"):
        raise HTTPException(status_code=503, detail="Meta Graph API version is not configured")
    return cfg


async def _can_use_platform_meta_app(db: AsyncSession, user_id: int) -> bool:
    result = await db.execute(
        text("SELECT 1 FROM users WHERE id = :user_id AND role = 'admin' AND lower(btrim(email)) = :email"),
        {"user_id": user_id, "email": "smartaihubapp@gmail.com"},
    )
    return result.scalar_one_or_none() is not None


async def _resolve_connection_config(
    db: AsyncSession, tenant_id: str, user_id: int, config_id: UUID | None,
) -> dict[str, str]:
    if config_id is not None:
        return await load_owned_meta_app_config(db, str(config_id), tenant_id, user_id)
    if not await _can_use_platform_meta_app(db, user_id):
        raise HTTPException(status_code=403, detail="Register your own Meta app before connecting")
    return await _resolve_meta_config(db)


def _build_auth_url(cfg: dict[str, str], state: str) -> str:
    base = f"https://www.facebook.com/{cfg['metaGraphApiVersion'].strip('/')}/dialog/oauth"
    login_config_id = cfg.get("metaLoginConfigId")
    permissions = (
        f"config_id={quote(login_config_id, safe='')}&override_default_response_type=true"
        if login_config_id else f"scope={quote(','.join(META_OAUTH_SCOPES), safe='')}"
    )
    return (
        f"{base}"
        f"?client_id={quote(cfg['metaAppId'], safe='')}"
        f"&redirect_uri={quote(cfg['metaRedirectUri'], safe='')}"
        f"&response_type=code"
        f"&{permissions}"
        f"&state={quote(state, safe='')}"
    )


def _threads_redirect_uri(cfg: dict[str, str]) -> str:
    current = cfg.get("metaRedirectUri", "")
    marker = "/auth/callback/meta"
    if current.endswith(marker):
        return current[:-len(marker)] + "/auth/callback/threads"
    return current.rsplit("/", 1)[0] + "/threads"


async def _resolve_threads_config(
    db: AsyncSession, tenant_id: str, user_id: int, config_id: UUID | None,
) -> dict[str, str]:
    if config_id is not None:
        cfg = await load_owned_meta_app_config(db, str(config_id), tenant_id, user_id)
    else:
        if not await _can_use_platform_meta_app(db, user_id):
            raise HTTPException(status_code=403, detail="Register your own Meta app before connecting")
        cfg = await _resolve_meta_config(db)
    cfg["threadsRedirectUri"] = _threads_redirect_uri(cfg)
    return cfg


@router.get("/threads/authorize")
async def threads_authorize(
    tenant_id: str = Query(..., min_length=1),
    user_id: int = Query(..., ge=1),
    db: AsyncSession = Depends(get_db),
    _auth: None = Depends(_verify_internal_token),
    meta_app_config_id: UUID | None = None,
):
    cfg = await _resolve_threads_config(db, tenant_id, user_id, meta_app_config_id)
    state = secrets.token_urlsafe(32)
    payload = {
        "tenant_id": tenant_id,
        "user_id": user_id,
        "created_at": datetime.now(UTC).isoformat(),
        "redirect_uri": cfg["threadsRedirectUri"],
        "meta_app_id": cfg["metaAppId"],
        "meta_app_config_id": str(meta_app_config_id) if meta_app_config_id else "platform",
    }
    await put_value("threads_oauth_state", state, payload, 600)
    auth_url = "https://threads.com/oauth/authorize?" + "&".join((
        f"client_id={quote(cfg['metaAppId'], safe='')}",
        f"redirect_uri={quote(cfg['threadsRedirectUri'], safe='')}",
        "scope=threads_basic%2Cthreads_content_publish",
        "response_type=code",
        f"state={quote(state, safe='')}",
    ))
    return {"authorization_url": auth_url, "state": state, "expires_in": 600}


@router.get("/threads/status")
async def threads_status(
    tenant_id: str = Query(..., min_length=1),
    user_id: int = Query(..., ge=1),
    db: AsyncSession = Depends(get_db),
    _auth: None = Depends(_verify_internal_token),
    meta_app_config_id: UUID | None = None,
):
    await _resolve_threads_config(db, tenant_id, user_id, meta_app_config_id)
    rows = await db.execute(text("""
        SELECT c.id, c."providerUserId", c.status, p.id, p."providerPageId", p."pageName", p.status
          FROM social_provider_connections c
          LEFT JOIN social_pages p ON p."connectionId" = c.id AND p."tenantId" = c."tenantId"
         WHERE c."tenantId" = :tenant_id AND c."userId" = :user_id
           AND c.provider = 'threads' AND c.metadata->>'metaAppConfigId' = :config_id
         ORDER BY c.id DESC, p.id DESC
    """), {"tenant_id": tenant_id, "user_id": user_id, "config_id": str(meta_app_config_id) if meta_app_config_id else "platform"})
    accounts = [{"pageId": int(r[3]), "providerUserId": r[4], "username": str(r[5] or "").lstrip("@"), "status": r[6]}
                for r in rows.fetchall() if r[3] is not None]
    return {"status": "connected" if accounts else "not_connected", "accounts": accounts}


@router.post("/threads/callback")
async def threads_callback(
    request: MetaOAuthCallbackRequest,
    db: AsyncSession = Depends(get_db),
    _auth: None = Depends(_verify_internal_token),
):
    state_data = await take_value("threads_oauth_state", request.state)
    if not isinstance(state_data, dict) or state_data.get("tenant_id") != request.tenant_id or state_data.get("user_id") != request.user_id:
        raise HTTPException(status_code=403, detail="Invalid or expired OAuth state")
    raw_config_id = str(state_data.get("meta_app_config_id") or "")
    config_id = UUID(raw_config_id) if raw_config_id != "platform" else None
    cfg = await _resolve_threads_config(db, request.tenant_id, request.user_id, config_id)
    if state_data.get("meta_app_id") != cfg["metaAppId"] or state_data.get("redirect_uri") != cfg["threadsRedirectUri"]:
        raise HTTPException(status_code=409, detail="Threads app settings changed. Start the connection again.")
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            exchanged = await client.post("https://graph.threads.com/oauth/access_token", data={
                "client_id": cfg["metaAppId"],
                "client_secret": cfg["metaAppSecret"],
                "grant_type": "authorization_code",
                "redirect_uri": cfg["threadsRedirectUri"],
                "code": request.code,
            })
            exchanged.raise_for_status()
            short = exchanged.json()
            short_token = str(short.get("access_token") or "")
            if not short_token:
                raise ValueError("Missing Threads access token")
            long_response = await client.get("https://graph.threads.com/access_token", params={
                "grant_type": "th_exchange_token",
                "client_secret": cfg["metaAppSecret"],
                "access_token": short_token,
            })
            long_response.raise_for_status()
            token_payload = long_response.json()
            access_token = str(token_payload.get("access_token") or short_token)
            expires_in = int(token_payload.get("expires_in") or short.get("expires_in") or 0)
            profile_response = await client.get("https://graph.threads.com/v1.0/me", params={
                "fields": "id,username", "access_token": access_token,
            })
            profile_response.raise_for_status()
            profile = profile_response.json()
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        raise HTTPException(status_code=502, detail="Threads could not complete the connection") from None
    provider_user_id = str(profile.get("id") or "")
    if not provider_user_id:
        raise HTTPException(status_code=502, detail="Threads profile could not be loaded")
    encrypted_token = encrypt_smartspecweb(access_token)
    token_expiry = datetime.now(UTC) + timedelta(seconds=expires_in) if expires_in else None
    username = str(profile.get("username") or provider_user_id)
    metadata = {"username": username, "metaAppConfigId": str(config_id) if config_id else "platform"}
    existing = await db.execute(text("""
        SELECT id FROM social_provider_connections
         WHERE "tenantId" = :tenant_id AND "userId" = :user_id AND provider = 'threads'
           AND "providerUserId" = :provider_user_id
         ORDER BY id DESC LIMIT 1
    """), {"tenant_id": request.tenant_id, "user_id": request.user_id, "provider_user_id": provider_user_id})
    connection_row = existing.fetchone()
    if connection_row:
        connection_id = int(connection_row[0])
        await db.execute(text("""
            UPDATE social_provider_connections SET status='active', "grantedScopes"=:scopes,
              "encryptedAccessToken"=:token, "tokenExpiresAt"=:expires, metadata=:metadata, "updatedAt"=NOW()
             WHERE id=:id
        """).bindparams(bindparam("scopes", type_=JSON), bindparam("metadata", type_=JSON)), {
            "scopes": ["threads_basic", "threads_content_publish"], "token": encrypted_token,
            "expires": token_expiry, "metadata": metadata, "id": connection_id,
        })
    else:
        inserted = await db.execute(text("""
            INSERT INTO social_provider_connections ("tenantId", "userId", provider, "providerUserId", status,
              "grantedScopes", "encryptedAccessToken", "tokenExpiresAt", metadata, "createdAt", "updatedAt")
            VALUES (:tenant_id, :user_id, 'threads', :provider_user_id, 'active', :scopes, :token, :expires, :metadata, NOW(), NOW())
            RETURNING id
        """).bindparams(bindparam("scopes", type_=JSON), bindparam("metadata", type_=JSON)), {
            "tenant_id": request.tenant_id, "user_id": request.user_id, "provider_user_id": provider_user_id,
            "scopes": ["threads_basic", "threads_content_publish"], "token": encrypted_token,
            "expires": token_expiry, "metadata": metadata,
        })
        connection_id = int(inserted.scalar_one())
    account_page = await db.execute(text("""
        SELECT id FROM social_pages WHERE "tenantId"=:tenant_id AND "connectionId"=:connection_id
          AND "providerPageId"=:provider_user_id ORDER BY id DESC LIMIT 1
    """), {"tenant_id": request.tenant_id, "connection_id": connection_id, "provider_user_id": provider_user_id})
    page_row = account_page.fetchone()
    page_metadata = {"threadsUserId": provider_user_id, "username": username}
    if page_row:
        page_id = int(page_row[0])
        await db.execute(text("""
            UPDATE social_pages SET "pageName"=:page_name, "pageCategory"='Threads', status='active',
              "selectedForPublishing"=true, metadata=:metadata, "updatedAt"=NOW() WHERE id=:id
        """).bindparams(bindparam("metadata", type_=JSON)), {
            "page_name": f"@{username}", "metadata": page_metadata, "id": page_id,
        })
    else:
        page_result = await db.execute(text("""
            INSERT INTO social_pages ("tenantId", "connectionId", "providerPageId", "pageName", "pageCategory", status,
              "selectedForInbox", "selectedForPublishing", "selectedForModeration", "aiActionMode", "autoSendConfidenceThreshold",
              metadata, "createdAt", "updatedAt")
            VALUES (:tenant_id, :connection_id, :provider_user_id, :page_name, 'Threads', 'active', false, true, false,
              'off', 0.95, :metadata, NOW(), NOW()) RETURNING id
        """).bindparams(bindparam("metadata", type_=JSON)), {
            "tenant_id": request.tenant_id, "connection_id": connection_id, "provider_user_id": provider_user_id,
            "page_name": f"@{username}", "metadata": page_metadata,
        })
        page_id = int(page_result.scalar_one())
    await db.commit()
    return {"status": "connected", "account": {"pageId": page_id, "id": provider_user_id, "username": username}}


@router.get("/authorize")
async def authorize(
    tenant_id: str = Query(..., min_length=1),
    user_id: int = Query(..., ge=1),
    db: AsyncSession = Depends(get_db),
    _auth: None = Depends(_verify_internal_token),
    meta_app_config_id: UUID | None = None,
):
    cfg = await _resolve_connection_config(db, tenant_id, user_id, meta_app_config_id)
    state = secrets.token_urlsafe(32)
    payload = {
        "tenant_id": tenant_id,
        "user_id": user_id,
        "created_at": datetime.now(UTC).isoformat(),
        "redirect_uri": cfg["metaRedirectUri"],
        "meta_app_id": cfg["metaAppId"],
        "meta_app_config_id": str(meta_app_config_id) if meta_app_config_id else None,
    }
    await put_value("meta_oauth_state", state, payload, 600)
    return {
        "authorization_url": _build_auth_url(cfg, state),
        "state": state,
        "expires_in": 600,
    }


async def _exchange_code_for_token(
    cfg: dict[str, str],
    code: str,
) -> dict[str, str]:
    token_url = f"https://graph.facebook.com/{cfg['metaGraphApiVersion'].strip('/')}/oauth/access_token"
    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.get(
            token_url,
            params={
                "client_id": cfg["metaAppId"],
                "client_secret": cfg["metaAppSecret"],
                "redirect_uri": cfg["metaRedirectUri"],
                "code": code,
            },
        )
        response.raise_for_status()
        short = response.json()
        short_token = str(short.get("access_token") or "")
        if not short_token:
            raise HTTPException(status_code=502, detail="Meta token exchange failed")
        response = await client.get(
            token_url,
            params={
                "grant_type": "fb_exchange_token",
                "client_id": cfg["metaAppId"],
                "client_secret": cfg["metaAppSecret"],
                "fb_exchange_token": short_token,
            },
        )
        response.raise_for_status()
        long_lived = response.json()
        token = str(long_lived.get("access_token") or short_token)
        expires_in = int(long_lived.get("expires_in") or short.get("expires_in") or 0)
        return {"access_token": token, "expires_in": str(expires_in)}


async def _fetch_meta_profile(cfg: dict[str, str], access_token: str) -> dict[str, str]:
    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.get(
            f"https://graph.facebook.com/{cfg['metaGraphApiVersion'].strip('/')}/me",
            params={"fields": "id,name", "access_token": access_token},
        )
        response.raise_for_status()
        data = response.json()
        return {
            "id": str(data.get("id") or ""),
            "name": str(data.get("name") or ""),
        }


async def _fetch_meta_permissions(cfg: dict[str, str], access_token: str) -> list[str]:
    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.get(
            f"https://graph.facebook.com/{cfg['metaGraphApiVersion'].strip('/')}/me/permissions",
            params={"access_token": access_token},
        )
        response.raise_for_status()
        payload = response.json()
        return sorted({
            str(item.get("permission"))
            for item in payload.get("data", [])
            if isinstance(item, dict) and item.get("status") == "granted" and item.get("permission")
        })


async def _fetch_meta_pages(cfg: dict[str, str], access_token: str) -> list[dict[str, Any]]:
    async with httpx.AsyncClient(timeout=20.0) as client:
        endpoint = f"https://graph.facebook.com/{cfg['metaGraphApiVersion'].strip('/')}/me/accounts"
        pages: list[dict[str, Any]] = []
        seen_page_ids: set[str] = set()
        cursor: str | None = None
        for _ in range(META_PAGE_LIST_MAX_BATCHES):
            params = {
                "fields": "id,name,category,access_token,tasks,instagram_business_account{id,username}",
                "access_token": access_token,
                "limit": str(META_PAGE_LIST_PAGE_SIZE),
            }
            if cursor:
                params["after"] = cursor
            response = await client.get(
                endpoint,
                params=params,
            )
            try:
                response.raise_for_status()
            except httpx.HTTPStatusError:
                # Keep Facebook Page connections working when an existing Meta app
                # has not yet enabled Instagram permissions in its Login config.
                fallback_params = {**params, "fields": "id,name,category,access_token,tasks"}
                response = await client.get(endpoint, params=fallback_params)
                response.raise_for_status()
            payload = response.json()
            for item in payload.get("data", []):
                if not isinstance(item, dict):
                    continue
                page_id = str(item.get("id") or "")
                if page_id and page_id not in seen_page_ids:
                    seen_page_ids.add(page_id)
                    pages.append(item)

            paging = payload.get("paging")
            if not isinstance(paging, dict) or not paging.get("next"):
                return pages
            cursors = paging.get("cursors")
            next_cursor = cursors.get("after") if isinstance(cursors, dict) else None
            if not isinstance(next_cursor, str) or not next_cursor or next_cursor == cursor:
                raise ValueError("Meta Page pagination did not advance")
            cursor = next_cursor

        raise ValueError("Meta Page list exceeded the supported pagination limit")


async def _upsert_meta_pages(
    db: AsyncSession,
    *,
    tenant_id: str,
    config_id: UUID | None,
    connection_id: int,
    pages: list[dict[str, Any]],
    granted_scopes: list[str],
) -> list[dict[str, object]]:
    page_results: list[dict[str, object]] = []
    for page in pages:
        page_id = str(page.get("id") or "")
        if not page_id:
            continue
        encrypted_page_token = encrypt_smartspecweb(str(page.get("access_token") or ""))
        page_name = str(page.get("name") or "")
        page_category = str(page.get("category") or "")
        page_tasks = sorted({str(task) for task in page.get("tasks", []) if isinstance(task, str)})
        page_can_create_content = "CREATE_CONTENT" in page_tasks
        page_metadata = {
            "providerPage": {"id": page_id, "tasks": page_tasks},
            "instagramBusinessAccount": page.get("instagram_business_account") if isinstance(page.get("instagram_business_account"), dict) else None,
            "permissionsVerifiedAt": datetime.now(UTC).isoformat(),
            "canCreateContent": page_can_create_content,
        }

        existing_page = await db.execute(
            text(
                """
                SELECT sp.id FROM social_pages sp
                JOIN social_provider_connections sc ON sc.id = sp."connectionId"
                WHERE sp."tenantId" = :tenant_id AND sp."providerPageId" = :provider_page_id
                  AND sc."tenantId" = :tenant_id AND sc.provider = 'meta'
                  AND sc."metaAppConfigId" IS NOT DISTINCT FROM :config_id
                ORDER BY sp.id DESC
                LIMIT 1
                """
            ),
            {"tenant_id": tenant_id, "provider_page_id": page_id, "config_id": config_id},
        )
        page_row = existing_page.fetchone()
        if page_row:
            social_page_id = int(page_row[0])
            await db.execute(
                text(
                    """
                    UPDATE social_pages
                    SET "connectionId" = :connection_id,
                        "pageName" = :page_name,
                        "pageCategory" = :page_category,
                        status = 'active',
                        "encryptedPageAccessToken" = :encrypted_page_token,
                        "tokenExpiresAt" = NULL,
                        metadata = :metadata,
                        "updatedAt" = NOW()
                    WHERE id = :id
                    """
                ).bindparams(bindparam("metadata", type_=JSON)),
                {
                    "connection_id": connection_id,
                    "page_name": page_name,
                    "page_category": page_category,
                    "encrypted_page_token": encrypted_page_token,
                    "metadata": page_metadata,
                    "id": social_page_id,
                },
            )
        else:
            inserted_page = await db.execute(
                text(
                    """
                    INSERT INTO social_pages (
                      "tenantId", "connectionId", "providerPageId", "pageName", "pageCategory",
                      status, "encryptedPageAccessToken", "selectedForInbox",
                      "selectedForPublishing", "selectedForModeration",
                      "aiActionMode", "autoSendConfidenceThreshold", metadata, "createdAt", "updatedAt"
                    ) VALUES (
                      :tenant_id, :connection_id, :provider_page_id, :page_name, :page_category,
                      'active', :encrypted_page_token, true, :selected_for_publishing, false,
                      'draft_only', 0.95, :metadata, NOW(), NOW()
                    )
                    RETURNING id
                    """
                ).bindparams(bindparam("metadata", type_=JSON)),
                {
                    "tenant_id": tenant_id,
                    "connection_id": connection_id,
                    "provider_page_id": page_id,
                    "page_name": page_name,
                    "page_category": page_category,
                    "encrypted_page_token": encrypted_page_token,
                    "selected_for_publishing": page_can_create_content,
                    "metadata": page_metadata,
                },
            )
            social_page_id = int(inserted_page.scalar_one())

        page_results.append(
            {
                "pageId": social_page_id,
                "providerPageId": page_id,
                "pageName": page_name,
                "pageCategory": page_category,
                "status": "active",
                "canCreateContent": page_can_create_content,
                "missingRequiredScopes": [scope for scope in META_REELS_REQUIRED_SCOPES if scope not in granted_scopes],
                "instagramBusinessAccount": page_metadata["instagramBusinessAccount"],
                "missingInstagramScopes": [scope for scope in META_INSTAGRAM_REELS_REQUIRED_SCOPES if scope not in granted_scopes],
            }
        )
    return page_results


@router.post("/callback")
async def callback(
    request: MetaOAuthCallbackRequest,
    db: AsyncSession = Depends(get_db),
    _auth: None = Depends(_verify_internal_token),
):
    state_data = await take_value("meta_oauth_state", request.state)
    if not isinstance(state_data, dict):
        raise HTTPException(status_code=403, detail="Invalid or expired OAuth state")

    tenant_id, user_id = request.tenant_id, request.user_id
    if state_data.get("tenant_id") != tenant_id or state_data.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Invalid or expired OAuth state")
    config_id = UUID(state_data["meta_app_config_id"]) if state_data.get("meta_app_config_id") else None
    cfg = await _resolve_connection_config(db, tenant_id, user_id, config_id)
    if (state_data.get("meta_app_id", cfg["metaAppId"]) != cfg["metaAppId"]
            or state_data.get("redirect_uri", cfg["metaRedirectUri"]) != cfg["metaRedirectUri"]):
        raise HTTPException(status_code=409, detail="Meta app settings changed. Start the connection again.")

    try:
        token_data = await _exchange_code_for_token(cfg, request.code)
        access_token = token_data["access_token"]
        expires_in = int(token_data.get("expires_in") or 0)
        profile = await _fetch_meta_profile(cfg, access_token)
        granted_scopes = await _fetch_meta_permissions(cfg, access_token)
        pages = await _fetch_meta_pages(cfg, access_token)
    except (httpx.HTTPError, KeyError, ValueError):
        raise HTTPException(status_code=502, detail="Meta could not complete the connection") from None

    encrypted_token = encrypt_smartspecweb(access_token)
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:scope, 0))"),
        {"scope": f"meta-oauth:{tenant_id}:{user_id}:{config_id or 'platform'}"},
    )

    existing = await db.execute(
        text(
            """
            SELECT id FROM social_provider_connections
            WHERE "tenantId" = :tenant_id AND "userId" = :user_id AND provider = 'meta'
              AND "metaAppConfigId" IS NOT DISTINCT FROM :config_id
            ORDER BY id DESC
            LIMIT 1
            """
        ),
        {"tenant_id": tenant_id, "user_id": user_id, "config_id": config_id},
    )
    row = existing.fetchone()
    if row:
        connection_id = int(row[0])
        token_expires_at = datetime.now(UTC) + timedelta(seconds=expires_in) if expires_in else None
        await db.execute(
            text(
                """
                UPDATE social_provider_connections
                SET "providerUserId" = :provider_user_id,
                    status = 'active',
                    "grantedScopes" = :granted_scopes,
                    "encryptedAccessToken" = :encrypted_access_token,
                    "tokenExpiresAt" = :token_expires_at,
                    metadata = :metadata,
                    "updatedAt" = NOW()
                WHERE id = :id
                """
            ).bindparams(
                bindparam("granted_scopes", type_=JSON),
                bindparam("metadata", type_=JSON),
            ),
            {
                "provider_user_id": profile["id"],
                "granted_scopes": granted_scopes,
                "encrypted_access_token": encrypted_token,
                "token_expires_at": token_expires_at,
                "metadata": {
                    "metaProfile": profile,
                    "oauthStateTenantId": tenant_id,
                    "permissionVerificationStatus": "verified",
                    "permissionsVerifiedAt": datetime.now(UTC).isoformat(),
                },
                "id": connection_id,
            },
        )
    else:
        token_expires_at = datetime.now(UTC) + timedelta(seconds=expires_in) if expires_in else None
        inserted = await db.execute(
            text(
                """
                INSERT INTO social_provider_connections (
                  "tenantId", "userId", provider, "providerUserId", status, "grantedScopes",
                  "encryptedAccessToken", "tokenExpiresAt", metadata, "metaAppConfigId", "createdAt", "updatedAt"
                ) VALUES (
                  :tenant_id, :user_id, 'meta', :provider_user_id, 'active', :granted_scopes,
                  :encrypted_access_token, :token_expires_at, :metadata, :config_id, NOW(), NOW()
                )
                RETURNING id
                """
            ).bindparams(
                bindparam("granted_scopes", type_=JSON),
                bindparam("metadata", type_=JSON),
            ),
            {
                "tenant_id": tenant_id,
                "user_id": user_id,
                "config_id": config_id,
                "provider_user_id": profile["id"],
                "granted_scopes": granted_scopes,
                "encrypted_access_token": encrypted_token,
                "token_expires_at": token_expires_at,
                "metadata": {
                    "metaProfile": profile,
                    "oauthStateTenantId": tenant_id,
                    "permissionVerificationStatus": "verified",
                    "permissionsVerifiedAt": datetime.now(UTC).isoformat(),
                },
            },
        )
        connection_id = int(inserted.scalar_one())

    page_results = await _upsert_meta_pages(
        db,
        tenant_id=tenant_id,
        config_id=config_id,
        connection_id=connection_id,
        pages=pages,
        granted_scopes=granted_scopes,
    )

    await db.commit()

    return {
        "status": "connected",
        "connection": {
            "provider": "meta",
            "providerUserId": profile["id"],
        },
        "pages": page_results,
    }


@router.post("/sync-pages")
async def sync_pages(
    request: MetaOAuthSyncPagesRequest,
    db: AsyncSession = Depends(get_db),
    _auth: None = Depends(_verify_internal_token),
):
    cfg = await _resolve_connection_config(
        db,
        request.tenant_id,
        request.user_id,
        request.meta_app_config_id,
    )
    connection_result = await db.execute(
        text(
            """
            SELECT id, status, "encryptedAccessToken", "grantedScopes"
            FROM social_provider_connections
            WHERE "tenantId" = :tenant_id AND "userId" = :user_id AND provider = 'meta'
              AND "metaAppConfigId" IS NOT DISTINCT FROM :config_id
            ORDER BY id DESC
            LIMIT 1
            """
        ),
        {
            "tenant_id": request.tenant_id,
            "user_id": request.user_id,
            "config_id": request.meta_app_config_id,
        },
    )
    connection = connection_result.fetchone()
    if not connection or connection[1] != "active":
        raise HTTPException(status_code=409, detail="Reconnect Meta before refreshing Pages.")

    granted_scopes = list(connection[3] or [])
    if "pages_show_list" not in granted_scopes:
        raise HTTPException(status_code=409, detail="Reconnect Meta and grant Page list access before refreshing Pages.")
    try:
        access_token = decrypt_smartspecweb(str(connection[2] or ""))
    except Exception:
        raise HTTPException(status_code=409, detail="Reconnect Meta before refreshing Pages.") from None
    if not access_token:
        raise HTTPException(status_code=409, detail="Reconnect Meta before refreshing Pages.")

    try:
        pages = await _fetch_meta_pages(cfg, access_token)
    except (httpx.HTTPError, ValueError):
        raise HTTPException(
            status_code=502,
            detail="Meta could not list Pages. Confirm this Facebook account has Page access, then reconnect Meta and retry.",
        ) from None

    page_results = await _upsert_meta_pages(
        db,
        tenant_id=request.tenant_id,
        config_id=request.meta_app_config_id,
        connection_id=int(connection[0]),
        pages=pages,
        granted_scopes=granted_scopes,
    )
    await db.commit()
    return {"status": "synced", "pageCount": len(page_results), "pages": page_results}


@router.get("/status")
async def status(
    tenant_id: str = Query(..., min_length=1),
    user_id: int = Query(..., ge=1),
    db: AsyncSession = Depends(get_db),
    _auth: None = Depends(_verify_internal_token),
    meta_app_config_id: UUID | None = None,
):
    cfg = (
        await load_owned_meta_app_config(db, str(meta_app_config_id), tenant_id, user_id)
        if meta_app_config_id else await _load_meta_config(db)
    )
    conn = await db.execute(
        text(
            """
            SELECT id, "providerUserId", status, "encryptedAccessToken", "tokenExpiresAt", "grantedScopes"
            FROM social_provider_connections
            WHERE "tenantId" = :tenant_id AND "userId" = :user_id AND provider = 'meta'
              AND "metaAppConfigId" IS NOT DISTINCT FROM :config_id
            ORDER BY id DESC
            LIMIT 1
            """
        ),
        {"tenant_id": tenant_id, "user_id": user_id, "config_id": meta_app_config_id},
    )
    row = conn.fetchone()
    if not row:
        config = cfg if meta_app_config_id or await _can_use_platform_meta_app(db, user_id) else {}
        return {
            "status": "not_connected",
            "configuration": {
                "appIdConfigured": bool(config.get("metaAppId")),
                "appSecretConfigured": bool(config.get("metaAppSecret")),
                "callbackConfigured": bool(config.get("metaRedirectUri", "").startswith("https://")),
                "graphApiVersion": config.get("metaGraphApiVersion"),
            },
        }

    pages = await db.execute(
        text(
            """
            SELECT id, "providerPageId", "pageName", "pageCategory", status, "selectedForInbox", "selectedForPublishing", "selectedForModeration", "aiActionMode", "autoSendConfidenceThreshold", "tokenExpiresAt", metadata, "encryptedPageAccessToken"
            FROM social_pages
            WHERE "connectionId" = :connection_id
            ORDER BY "createdAt" DESC, id DESC
            """
        ),
        {"connection_id": row[0]},
    )
    page_rows = pages.fetchall()
    token_validity = "unknown"
    user_access_token = ""
    try:
        access_token = decrypt_smartspecweb(str(row[3] or ""))
        if access_token:
            user_access_token = access_token
            async with httpx.AsyncClient(timeout=8.0) as client:
                check = await client.get(
                    f"https://graph.facebook.com/{cfg['metaGraphApiVersion'].strip('/')}/me",
                    params={"fields": "id", "access_token": access_token},
                )
            token_validity = "valid" if check.is_success else "invalid"
    except Exception:
        token_validity = "unknown"
    granted_scopes = list(row[5] or [])
    page_summaries: list[dict[str, object]] = []
    page_metadata_changed = False
    for page_row in page_rows:
        page_metadata = page_row[11] if isinstance(page_row[11], dict) else {}
        page_token_validity = "unknown"
        page_name = page_row[2]
        page_category = page_row[3]
        try:
            page_token = decrypt_smartspecweb(str(page_row[12] or ""))
            if page_token:
                async with httpx.AsyncClient(timeout=8.0) as client:
                    page_endpoint = f"https://graph.facebook.com/{cfg['metaGraphApiVersion'].strip('/')}/{page_row[1]}"
                    page_check = await client.get(
                        page_endpoint,
                        params={"fields": "id,name,category", "access_token": page_token},
                    )
                    page_check.raise_for_status()
                    # Meta requires the user token to resolve a Page's linked
                    # Instagram professional account. The Page token remains
                    # the right token for validating publishing access.
                    instagram_check = await client.get(
                        page_endpoint,
                        params={
                            "fields": "id,instagram_business_account{id,username}",
                            "access_token": user_access_token,
                        },
                    ) if user_access_token else None
                if page_check.is_success:
                    page_token_validity = "valid"
                    try:
                        current_page = page_check.json()
                    except Exception:
                        current_page = None
                    if instagram_check is not None and instagram_check.is_success:
                        try:
                            instagram_data = instagram_check.json()
                            if isinstance(instagram_data, dict) and str(instagram_data.get("id") or "") == str(page_row[1]):
                                current_page = {
                                    **(current_page if isinstance(current_page, dict) else {}),
                                    **instagram_data,
                                }
                        except Exception:
                            pass
                    if (
                        isinstance(current_page, dict)
                        and str(current_page.get("id") or "") == str(page_row[1])
                    ):
                        current_name = current_page.get("name")
                        current_category = current_page.get("category")
                        if isinstance(current_name, str) and current_name.strip():
                            page_name = current_name
                        if isinstance(current_category, str) and current_category.strip():
                            page_category = current_category
                        if "instagram_business_account" in current_page:
                            instagram_account = current_page.get("instagram_business_account")
                            page_metadata["instagramBusinessAccount"] = (
                                instagram_account if isinstance(instagram_account, dict) else None
                            )
                else:
                    page_token_validity = "invalid"
        except Exception:
            page_token_validity = "unknown"
        if (
            page_name != page_row[2]
            or page_category != page_row[3]
            or page_metadata != (page_row[11] if isinstance(page_row[11], dict) else {})
        ):
            await db.execute(
                text(
                    """
                    UPDATE social_pages
                    SET "pageName" = :page_name,
                        "pageCategory" = :page_category,
                        metadata = :metadata,
                        "updatedAt" = NOW()
                    WHERE id = :page_id AND "tenantId" = :tenant_id
                    """
                ).bindparams(bindparam("metadata", type_=JSON)),
                {
                    "page_name": page_name,
                    "page_category": page_category,
                    "metadata": page_metadata,
                    "page_id": int(page_row[0]),
                    "tenant_id": tenant_id,
                },
            )
            page_metadata_changed = True
        page_summaries.append({
            "pageId": int(page_row[0]),
            "providerPageId": page_row[1],
            "pageName": page_name,
            "pageCategory": page_category,
            "status": page_row[4],
            "selectedForInbox": bool(page_row[5]),
            "selectedForPublishing": bool(page_row[6]),
            "selectedForModeration": bool(page_row[7]),
            "aiActionMode": page_row[8],
            "autoSendConfidenceThreshold": float(page_row[9] or 0.95),
            "tokenExpiresAt": page_row[10].isoformat() if page_row[10] else None,
            "pageTasks": page_metadata.get("providerPage", {}).get("tasks", []),
            "canCreateContent": bool(page_metadata.get("canCreateContent")),
            "instagramBusinessAccount": page_metadata.get("instagramBusinessAccount"),
            "missingInstagramScopes": [scope for scope in META_INSTAGRAM_REELS_REQUIRED_SCOPES if scope not in granted_scopes],
            "pagePermissionsVerified": bool(page_metadata.get("permissionsVerifiedAt")),
            "pageTokenValidity": page_token_validity,
        })
    if page_metadata_changed:
        await db.commit()
    return {
        "status": "connected",
        "connection": {
            "id": int(row[0]),
            "providerUserId": row[1],
            "connectionStatus": row[2],
            "tokenMasked": "***",
            "tokenExpiresAt": row[4].isoformat() if row[4] else None,
            "tokenValidity": token_validity,
            "grantedScopes": granted_scopes,
            "requiredReelsScopes": META_REELS_REQUIRED_SCOPES,
            "missingReelsScopes": [scope for scope in META_REELS_REQUIRED_SCOPES if scope not in granted_scopes],
            "configuration": {
                "appIdConfigured": bool(cfg.get("metaAppId")),
                "appSecretConfigured": bool(cfg.get("metaAppSecret")),
                "callbackConfigured": bool(cfg.get("metaRedirectUri", "").startswith("https://")),
                "graphApiVersion": cfg.get("metaGraphApiVersion"),
            },
            "pages": page_summaries,
        },
    }
