"""Read user-owned Meta app credentials at the OAuth and webhook boundaries."""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.smartspecweb_crypto import decrypt_smartspecweb


async def _load_config(
    db: AsyncSession, config_id: str, owner: tuple[str, int] | None,
) -> dict[str, str]:
    try:
        identifier = UUID(config_id)
    except (TypeError, ValueError, AttributeError):
        raise HTTPException(status_code=404, detail="Meta app not found") from None

    query = """
        SELECT "appId", "encryptedAppSecret", "encryptedWebhookVerifyToken",
               "redirectUri", "graphApiVersion", "loginConfigId",
               "threadsAppId", "encryptedThreadsAppSecret"
          FROM meta_app_configurations WHERE id = :config_id
    """
    args: dict[str, object] = {"config_id": identifier}
    if owner is not None:
        query += ' AND "tenantId" = :tenant_id AND "userId" = :user_id'
        args.update(zip(("tenant_id", "user_id"), owner))
    row = (await db.execute(text(query), args)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Meta app not found")

    try:
        app_secret = decrypt_smartspecweb(row[1])
        webhook_verify_token = decrypt_smartspecweb(row[2])
        threads_app_secret = decrypt_smartspecweb(row[7]) if row[7] else ""
    except Exception:
        raise HTTPException(status_code=503, detail="Meta app credentials are unavailable") from None
    if not app_secret or not webhook_verify_token:
        raise HTTPException(status_code=503, detail="Meta app credentials are unavailable")
    return {
        "metaAppId": row[0],
        "metaAppSecret": app_secret,
        "metaWebhookVerifyToken": webhook_verify_token,
        "metaRedirectUri": row[3],
        "metaGraphApiVersion": row[4],
        "metaLoginConfigId": row[5] or "",
        "threadsAppId": row[6] or "",
        "threadsAppSecret": threads_app_secret,
    }


async def load_owned_meta_app_config(
    db: AsyncSession, config_id: str, tenant_id: str, user_id: int,
) -> dict[str, str]:
    return await _load_config(db, config_id, (tenant_id, user_id))


async def load_webhook_meta_app_config(db: AsyncSession, config_id: str) -> dict[str, str]:
    return await _load_config(db, config_id, None)
