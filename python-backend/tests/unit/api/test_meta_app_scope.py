from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import UUID

import pytest
from fastapi import HTTPException

from app.api import meta_oauth
from app.services.social import meta_app_config


CONFIG_ID = UUID("3432d3e9-e87a-43a8-9223-ecb1defef325")
CONFIG = {
    "metaAppId": "1234567890",
    "metaAppSecret": "test-secret",
    "metaRedirectUri": "https://example.test/auth/callback/meta",
    "metaGraphApiVersion": "v27.0",
    "metaLoginConfigId": "9876543210",
}


@pytest.mark.asyncio
async def test_platform_app_is_unavailable_without_the_authorized_admin(monkeypatch):
    load = AsyncMock()
    monkeypatch.setattr(meta_oauth, "_can_use_platform_meta_app", AsyncMock(return_value=False))
    monkeypatch.setattr(meta_oauth, "_resolve_meta_config", load)

    with pytest.raises(HTTPException) as error:
        await meta_oauth.authorize("workspace-a", 42, db=AsyncMock())

    assert error.value.status_code == 403
    load.assert_not_awaited()


@pytest.mark.asyncio
async def test_authorize_records_the_app_and_owner_for_callback(monkeypatch):
    db = AsyncMock()
    load = AsyncMock(return_value=CONFIG)
    put = AsyncMock()
    monkeypatch.setattr(meta_oauth, "load_owned_meta_app_config", load, raising=False)
    monkeypatch.setattr(meta_oauth, "put_value", put)

    result = await meta_oauth.authorize("workspace-a", 42, db=db, meta_app_config_id=CONFIG_ID)

    load.assert_awaited_once_with(db, str(CONFIG_ID), "workspace-a", 42)
    assert "client_id=1234567890" in result["authorization_url"]
    assert "config_id=9876543210" in result["authorization_url"]
    assert put.await_args.args[2]["meta_app_config_id"] == str(CONFIG_ID)


@pytest.mark.asyncio
async def test_callback_rejects_state_from_another_workspace(monkeypatch):
    monkeypatch.setattr(meta_oauth, "take_value", AsyncMock(return_value={
        "tenant_id": "workspace-a", "user_id": 42, "meta_app_config_id": str(CONFIG_ID),
    }))
    load = AsyncMock(return_value=CONFIG)
    monkeypatch.setattr(meta_oauth, "load_owned_meta_app_config", load, raising=False)
    request = meta_oauth.MetaOAuthCallbackRequest(
        code="code-1", state="state-1", tenant_id="workspace-b", user_id=42,
    )

    with pytest.raises(HTTPException) as error:
        await meta_oauth.callback(request, db=AsyncMock())

    assert error.value.status_code == 403
    load.assert_not_awaited()


@pytest.mark.asyncio
async def test_owned_app_is_scoped_by_app_workspace_and_user():
    db = AsyncMock()
    db.execute.return_value = SimpleNamespace(fetchone=lambda: None)

    with pytest.raises(HTTPException) as error:
        await meta_app_config.load_owned_meta_app_config(db, str(CONFIG_ID), "workspace-b", 18)

    assert error.value.status_code == 404
    stmt, args = db.execute.await_args.args
    assert '"tenantId" = :tenant_id AND "userId" = :user_id' in stmt.text
    assert args == {"config_id": CONFIG_ID, "tenant_id": "workspace-b", "user_id": 18}


@pytest.mark.asyncio
async def test_scoped_callback_updates_only_connection_and_pages_for_the_app(monkeypatch):
    db = AsyncMock()
    db.execute.side_effect = [None, SimpleNamespace(fetchone=lambda: None), SimpleNamespace(scalar_one=lambda: 7)]
    monkeypatch.setattr(meta_oauth, "take_value", AsyncMock(return_value={
        "tenant_id": "workspace-a", "user_id": 42, "meta_app_config_id": str(CONFIG_ID),
    }))
    monkeypatch.setattr(meta_oauth, "load_owned_meta_app_config", AsyncMock(return_value=CONFIG))
    exchange = AsyncMock(return_value={"access_token": "test-user-token", "expires_in": "3600"})
    monkeypatch.setattr(meta_oauth, "_exchange_code_for_token", exchange)
    monkeypatch.setattr(meta_oauth, "_fetch_meta_profile", AsyncMock(return_value={"id": "meta-user"}))
    monkeypatch.setattr(meta_oauth, "_fetch_meta_pages", AsyncMock(return_value=[]))
    monkeypatch.setattr(meta_oauth, "_fetch_meta_permissions", AsyncMock(return_value=[]))
    monkeypatch.setattr(meta_oauth, "encrypt_smartspecweb", lambda _: "ciphertext")

    result = await meta_oauth.callback(meta_oauth.MetaOAuthCallbackRequest(
        code="code-1", state="state-1", tenant_id="workspace-a", user_id=42,
    ), db=db)

    assert result["status"] == "connected"
    exchange.assert_awaited_once_with(CONFIG, "code-1")
    lookup_stmt, lookup_args = db.execute.await_args_list[1].args
    insert_stmt, insert_args = db.execute.await_args_list[2].args
    assert '"metaAppConfigId" IS NOT DISTINCT FROM :config_id' in lookup_stmt.text
    assert lookup_args["config_id"] == CONFIG_ID
    assert '"metaAppConfigId"' in insert_stmt.text
    assert insert_args["config_id"] == CONFIG_ID
    db.commit.assert_awaited_once()
