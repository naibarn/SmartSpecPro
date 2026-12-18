"""Shared OpenRouter submission pacing for Python API requests."""

from __future__ import annotations

import asyncio

from sqlalchemy import text

from app.core.database import AsyncSessionLocal
from app.services.postgres_rate_limit import consume_sliding_window

OPENROUTER_SUBMISSION_NAMESPACE = "openrouter_llm_submission"
OPENROUTER_SUBMISSION_SUBJECT = "openrouter-account"
OPENROUTER_SUBMISSION_DEFAULT_LIMIT = 18
OPENROUTER_SUBMISSION_WINDOW_SECONDS = 60


async def wait_for_openrouter_submission_slot() -> None:
    """Wait for the shared PostgreSQL sliding-window slot before making a request."""
    limit = OPENROUTER_SUBMISSION_DEFAULT_LIMIT
    async with AsyncSessionLocal() as session:
        result = await session.execute(text("""
            SELECT "valueJson" #>> '{openrouter,submissionWindowMax}'
            FROM system_settings
            WHERE category = 'ai' AND key = 'worker_provider_admission_limits_v1'
            LIMIT 1
        """))
        configured = result.scalar_one_or_none()
    if configured is not None:
        limit = max(1, min(OPENROUTER_SUBMISSION_DEFAULT_LIMIT, int(configured)))

    while True:
        decision = await consume_sliding_window(
            OPENROUTER_SUBMISSION_NAMESPACE,
            OPENROUTER_SUBMISSION_SUBJECT,
            limit,
            OPENROUTER_SUBMISSION_WINDOW_SECONDS,
        )
        if decision.allowed:
            return
        await asyncio.sleep(max(1, decision.retry_after_seconds))
