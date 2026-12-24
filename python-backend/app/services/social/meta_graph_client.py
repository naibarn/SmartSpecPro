from __future__ import annotations

import asyncio
import json
import os
import re
from collections.abc import AsyncIterable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx
import structlog

from .base_provider import SocialProviderClient
from .exceptions import (
    MetaApiError,
    PermissionDeniedError,
    RateLimitExceededError,
    TokenExpiredError,
)

logger = structlog.get_logger(__name__)

# Reels is independently pinned: changing the existing feed client's configured
# version would silently change other Meta integrations.
REELS_GRAPH_API_VERSION = "v27.0"
PHOTO_GRAPH_API_VERSION = "v27.0"
PHOTO_MAX_BYTES = 10 * 1024 * 1024
PHOTO_CONTENT_TYPES = {
    "image/jpeg": (b"\xff\xd8\xff", ".jpg"),
    "image/png": (b"\x89PNG\r\n\x1a\n", ".png"),
    "image/bmp": (b"BM", ".bmp"),
    "image/gif": (b"GIF87a", ".gif"),
    "image/tiff": (b"II*\x00", ".tif"),
}


def scrub_access_tokens(value: Any) -> Any:
    """Redact Meta access_token values from strings and URLs."""
    if isinstance(value, str):
        try:
            parsed = urlsplit(value)
            if not parsed.query:
                return value
            params = [(k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=True) if k.lower() != "access_token"]
            return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(params), parsed.fragment))
        except Exception:
            return value.replace("access_token=", "access_token=[REDACTED]")
    if isinstance(value, dict):
        redacted: dict[str, Any] = {}
        for key, item in value.items():
            if key.lower() == "access_token":
                redacted[key] = "[REDACTED]"
            else:
                redacted[key] = scrub_access_tokens(item)
        return redacted
    if isinstance(value, list):
        return [scrub_access_tokens(item) for item in value]
    return value


@dataclass(slots=True)
class _RetryPlan:
    attempts: int
    delay: float


class MetaGraphClient(SocialProviderClient):
    def __init__(
        self,
        access_token: str,
        *,
        page_id: str | None = None,
        client: httpx.AsyncClient | None = None,
        api_version: str | None = None,
        base_url: str | None = None,
        timeout: float = 30.0,
    ) -> None:
        self.access_token = access_token
        self.page_id = page_id
        self.api_version = api_version or os.getenv("META_GRAPH_API_VERSION", "v25.0")
        self.base_url = base_url or f"https://graph.facebook.com/{self.api_version}"
        self.timeout = timeout
        self._client = client
        self._owns_client = client is None
        self._limits = httpx.Limits(max_connections=20, max_keepalive_connections=10)
        self._logger = logger.bind(component="meta_graph_client")

    async def __aenter__(self) -> "MetaGraphClient":
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        await self.close()

    async def close(self) -> None:
        if self._client is not None:
            await self._client.aclose()

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=self.timeout, limits=self._limits)
        return self._client

    def _build_url(self, path: str) -> str:
        return f"{self.base_url.rstrip('/')}/{path.lstrip('/')}"

    def _build_params(self, extra: dict[str, Any] | None = None) -> dict[str, Any]:
        params: dict[str, Any] = {"access_token": self.access_token}
        if extra:
            params.update(extra)
        return params

    def _retry_plan(self, status_code: int, attempt: int, response: httpx.Response | None = None) -> _RetryPlan | None:
        graph_error_code = None
        if response is not None:
            try:
                error = response.json().get("error", {})
                graph_error_code = error.get("code") if isinstance(error, dict) else None
            except Exception:
                graph_error_code = None
        if status_code == 429 or graph_error_code in {4, 17, 32, 613, 80001}:
            delay = 2**attempt
            if response is not None:
                retry_after = response.headers.get("Retry-After")
                if retry_after is not None:
                    try:
                        delay = min(float(retry_after), 60.0)
                    except ValueError:
                        delay = min(delay, 60.0)
            return _RetryPlan(attempts=3, delay=delay)
        if status_code in {502, 503}:
            return _RetryPlan(attempts=3, delay=2**attempt)
        return None

    def _parse_error(self, response: httpx.Response) -> MetaApiError:
        payload: dict[str, Any] = {}
        try:
            body = response.json()
            if isinstance(body, dict):
                payload = body
        except Exception:
            body = None

        error = payload.get("error") if isinstance(payload, dict) else None
        code = None
        message = f"Meta API error (HTTP {response.status_code})"
        if isinstance(error, dict):
            code = error.get("code")
            message = error.get("message") or message
        elif isinstance(payload, dict) and "message" in payload:
            message = str(payload["message"])

        if code == 190:
            return TokenExpiredError(message, status_code=response.status_code, payload=payload)
        if code in {10, 200, 283}:
            return PermissionDeniedError(message, status_code=response.status_code, payload=payload)
        if response.status_code == 429 or code in {4, 17, 32, 613, 80001}:
            return RateLimitExceededError(message, status_code=response.status_code, payload=payload)
        return MetaApiError(message, status_code=response.status_code, payload=payload)

    async def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
        form_body: dict[str, str] | None = None,
        retry_transient: bool = True,
        base_url: str | None = None,
    ) -> dict[str, Any]:
        client = self._get_client()
        url = f"{base_url.rstrip('/')}/{path.lstrip('/')}" if base_url else self._build_url(path)
        merged_params = self._build_params(params)

        last_error: Exception | None = None
        for attempt in range(4):
            try:
                self._logger.info(
                    "meta_request",
                    method=method,
                    url=scrub_access_tokens(url),
                    params=scrub_access_tokens(merged_params),
                )
                response = await client.request(
                    method,
                    url,
                    params=merged_params,
                    json=json_body,
                    data=form_body,
                    follow_redirects=False,
                )
            except httpx.RequestError as exc:
                safe_url = scrub_access_tokens(str(exc.request.url)) if getattr(exc, "request", None) else scrub_access_tokens(url)
                self._logger.warning("meta_request_error", method=method, url=safe_url, error=exc.__class__.__name__)
                raise MetaApiError(f"Meta request failed: {exc.__class__.__name__}") from exc

            if response.status_code < 300:
                try:
                    payload = response.json()
                    return payload if isinstance(payload, dict) else {"data": payload}
                except Exception:
                    return {"ok": True}

            retry_plan = self._retry_plan(response.status_code, attempt, response) if retry_transient else None
            if retry_plan is None or attempt >= retry_plan.attempts:
                raise self._parse_error(response)

            self._logger.warning(
                "meta_request_retry",
                method=method,
                url=scrub_access_tokens(url),
                status_code=response.status_code,
                delay=retry_plan.delay,
                attempt=attempt + 1,
            )
            await asyncio.sleep(retry_plan.delay)
            last_error = self._parse_error(response)

        if last_error is not None:
            raise last_error
        raise MetaApiError("Meta request failed")

    async def send_message(self, recipient_id: str, text: str) -> dict[str, Any]:
        return await self._request(
            "POST",
            self._path_for_page("messages"),
            json_body={
                "recipient": {"id": recipient_id},
                "message": {"text": text},
            },
        )

    async def create_post(
        self,
        message: str,
        link: str | None = None,
        scheduled_at: int | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {"message": message}
        if link:
            payload["link"] = link
        if scheduled_at is not None:
            payload["published"] = False
            payload["scheduled_publish_time"] = int(scheduled_at)
        return await self._request("POST", self._path_for_page("feed"), json_body=payload)

    async def publish_page_photo_urls(
        self, *, media_urls: list[str], message: str, link: str | None = None,
    ) -> dict[str, Any]:
        """Publish a Facebook Page photo post from publicly accessible image URLs."""
        if not media_urls or len(media_urls) > 10:
            raise ValueError("Facebook Page posts require between one and ten photos")
        if not self.page_id or not self.page_id.isascii() or not self.page_id.isdigit():
            raise ValueError("Invalid Meta Page ID")
        base_url = f"https://graph.facebook.com/{PHOTO_GRAPH_API_VERSION}"
        photo_ids: list[str] = []
        for media_url in media_urls:
            created = await self._request(
                "POST",
                self._path_for_page("photos"),
                json_body={"url": media_url, "published": False},
                retry_transient=False,
                base_url=base_url,
            )
            photo_id = created.get("id")
            if not isinstance(photo_id, str) or not photo_id.isascii() or not photo_id.isdigit():
                raise MetaApiError("Meta did not return a valid Page photo ID")
            photo_ids.append(photo_id)

        post_data: dict[str, str] = {"message": message}
        if link:
            post_data["link"] = link
        for index, photo_id in enumerate(photo_ids):
            post_data[f"attached_media[{index}]"] = json.dumps({"media_fbid": photo_id})
        return await self._request(
            "POST",
            self._path_for_page("feed"),
            form_body=post_data,
            retry_transient=False,
            base_url=base_url,
        )

    async def publish_page_video_url(
        self, *, media_url: str, message: str, link: str | None = None,
    ) -> dict[str, Any]:
        """Publish a Facebook Page video from a publicly accessible video URL."""
        if not self.page_id or not self.page_id.isascii() or not self.page_id.isdigit():
            raise ValueError("Invalid Meta Page ID")
        description = "\n".join(part for part in (message.strip(), link or "") if part)
        return await self._request(
            "POST",
            self._path_for_page("videos"),
            json_body={"file_url": media_url, "description": description, "published": True},
            retry_transient=False,
            base_url=f"https://graph-video.facebook.com/{self.api_version}",
        )

    async def publish_page_photo(
        self, *, message: str, content: bytes, filename: str, content_type: str,
    ) -> dict[str, Any]:
        """Publish one Page photo from server-held bytes without retrying the side effect."""
        if not self.page_id or not self.page_id.isascii() or not self.page_id.isdigit():
            raise ValueError("Invalid Meta Page ID")
        if content_type not in PHOTO_CONTENT_TYPES:
            raise ValueError("Unsupported Facebook Page photo content type")
        signature, extension = PHOTO_CONTENT_TYPES[content_type]
        if not isinstance(content, bytes) or not 0 < len(content) <= PHOTO_MAX_BYTES:
            raise ValueError("Invalid Facebook Page photo size")
        if not content.startswith(signature):
            raise ValueError("Facebook Page photo content does not match its MIME type")
        if content_type == "image/png":
            if len(content) < 24 or content[12:16] != b"IHDR":
                raise ValueError("Invalid PNG image header")
            width = int.from_bytes(content[16:20], "big")
            height = int.from_bytes(content[20:24], "big")
            if width <= 0 or height <= 0:
                raise ValueError("Invalid PNG dimensions")
        if not isinstance(message, str) or len(message) > 2000:
            raise ValueError("Invalid Facebook Page photo caption")
        if not isinstance(filename, str) or not filename or len(filename) > 255 or any(char in filename for char in "\\/\r\n"):
            raise ValueError("Invalid Facebook Page photo filename")
        safe_filename = f"marketplace-review{extension}"
        url = f"https://graph.facebook.com/{PHOTO_GRAPH_API_VERSION}/{self.page_id}/photos"
        try:
            response = await self._get_client().request(
                "POST",
                url,
                data={"access_token": self.access_token, "caption": message, "published": "true"},
                files={"source": (safe_filename, content, content_type)},
                follow_redirects=False,
            )
        except httpx.RequestError as exc:
            # A timeout may occur after Facebook creates the post. Never retry here.
            raise MetaApiError(f"Meta photo publish outcome is uncertain: {exc.__class__.__name__}") from exc
        if response.status_code >= 300:
            raise self._parse_error(response)
        try:
            payload = response.json()
        except Exception as exc:
            raise MetaApiError("Meta returned an invalid photo publication receipt") from exc
        if not isinstance(payload, dict) or not isinstance(payload.get("id"), str) or not payload["id"].strip():
            raise MetaApiError("Meta did not return a photo publication ID")
        return payload

    async def publish_page_photo_carousel(
        self, *, message: str, photos: list[tuple[str, bytes, str]],
    ) -> dict[str, Any]:
        """Publish a single Page feed story with two to ten uploaded photos."""
        if not self.page_id or not self.page_id.isascii() or not self.page_id.isdigit():
            raise ValueError("Invalid Meta Page ID")
        if not isinstance(message, str) or len(message) > 2000:
            raise ValueError("Invalid Facebook Page photo caption")
        if not 2 <= len(photos) <= 10:
            raise ValueError("Facebook Page carousels require two to ten photos")
        base_url = f"https://graph.facebook.com/{PHOTO_GRAPH_API_VERSION}"
        photo_ids: list[str] = []
        for filename, content, content_type in photos:
            if content_type not in PHOTO_CONTENT_TYPES or not isinstance(content, bytes) or not 0 < len(content) <= PHOTO_MAX_BYTES:
                raise ValueError("Invalid Facebook Page photo")
            signature, extension = PHOTO_CONTENT_TYPES[content_type]
            if not content.startswith(signature) or not filename or any(char in filename for char in "\\/\r\n"):
                raise ValueError("Invalid Facebook Page photo content")
            try:
                response = await self._get_client().request(
                    "POST", f"{base_url}/{self.page_id}/photos",
                    data={"access_token": self.access_token, "published": "false"},
                    files={"source": (f"marketplace-review{extension}", content, content_type)},
                    follow_redirects=False,
                )
            except httpx.RequestError as exc:
                raise MetaApiError(f"Meta carousel upload outcome is uncertain: {exc.__class__.__name__}") from exc
            if response.status_code >= 300:
                raise self._parse_error(response)
            try:
                payload = response.json()
            except Exception as exc:
                raise MetaApiError("Meta returned an invalid photo upload receipt") from exc
            photo_id = payload.get("id") if isinstance(payload, dict) else None
            if not isinstance(photo_id, str) or not photo_id.isascii() or not photo_id.isdigit():
                raise MetaApiError("Meta did not return a valid Page photo ID")
            photo_ids.append(photo_id)

        post_data: dict[str, str] = {"message": message}
        for index, photo_id in enumerate(photo_ids):
            post_data[f"attached_media[{index}]"] = json.dumps({"media_fbid": photo_id})
        try:
            response = await self._get_client().request(
                "POST", f"{base_url}/{self.page_id}/feed",
                data={"access_token": self.access_token, **post_data},
                follow_redirects=False,
            )
        except httpx.RequestError as exc:
            raise MetaApiError(f"Meta carousel publish outcome is uncertain: {exc.__class__.__name__}") from exc
        if response.status_code >= 300:
            raise self._parse_error(response)
        try:
            payload = response.json()
        except Exception as exc:
            raise MetaApiError("Meta returned an invalid carousel publication receipt") from exc
        if not isinstance(payload, dict) or not isinstance(payload.get("id"), str):
            raise MetaApiError("Meta did not return a valid carousel publication ID")
        return {**payload, "photo_ids": photo_ids}

    async def get_page_photo_status(self, photo_id: str) -> dict[str, Any]:
        """Read a saved photo receipt and its published Page story identifier."""
        if not isinstance(photo_id, str) or not photo_id.isascii() or not photo_id.isdigit():
            raise ValueError("Invalid Meta photo ID")
        return await self._request(
            "GET",
            photo_id,
            params={"fields": "id,page_story_id,link,created_time"},
            base_url=f"https://graph.facebook.com/{PHOTO_GRAPH_API_VERSION}",
        )

    @staticmethod
    def _reels_video_id(video_id: str) -> str:
        # Provider identifiers are numeric; reject paths and query strings before
        # building a token-bearing URL.
        if not isinstance(video_id, str) or not video_id.isascii() or not video_id.isdigit():
            raise ValueError("Invalid Meta Reels video ID")
        return video_id

    @property
    def _reels_base_url(self) -> str:
        return f"https://graph.facebook.com/{REELS_GRAPH_API_VERSION}"

    async def start_reel_upload(self) -> dict[str, Any]:
        """Create an upload session. Persist the response before uploading.

        A timeout may mean Meta created a session; the caller must treat it as
        uncertain rather than automatically creating another one.
        """
        result = await self._request(
            "POST", self._path_for_page("video_reels"),
            json_body={"upload_phase": "start"}, retry_transient=False,
            base_url=self._reels_base_url,
        )
        video_id = result.get("video_id")
        upload_url = result.get("upload_url")
        if not isinstance(video_id, str) or not isinstance(upload_url, str):
            raise MetaApiError("Meta did not return a valid Reels upload session")
        self._validate_reel_upload_url(upload_url, video_id)
        return result

    @classmethod
    def _validate_reel_upload_url(cls, upload_url: str, video_id: str) -> None:
        cls._reels_video_id(video_id)
        parsed = urlsplit(upload_url)
        valid_paths = {f"/video-upload/{video_id}", f"/video-upload/{REELS_GRAPH_API_VERSION}/{video_id}"}
        if (parsed.scheme != "https" or parsed.netloc != "rupload.facebook.com"
                or parsed.path not in valid_paths or parsed.query or parsed.fragment):
            raise ValueError("Invalid Meta Reels upload URL")

    async def upload_reel_binary(
        self, *, video_id: str, upload_url: str, content: AsyncIterable[bytes],
        file_size: int, offset: int = 0,
    ) -> dict[str, Any]:
        """Stream bytes starting at offset; resume only from Meta's status offset."""
        self._validate_reel_upload_url(upload_url, video_id)
        if (not isinstance(file_size, int) or isinstance(file_size, bool)
                or not isinstance(offset, int) or isinstance(offset, bool)
                or file_size <= 0 or not 0 <= offset < file_size):
            raise ValueError("Invalid Reels upload size or offset")
        try:
            response = await self._get_client().request(
                "POST", upload_url,
                headers={"Authorization": f"OAuth {self.access_token}", "offset": str(offset),
                         "file_size": str(file_size), "Content-Type": "application/octet-stream",
                         "Content-Length": str(file_size - offset)},
                content=content, follow_redirects=False,
            )
        except httpx.RequestError as exc:
            # Do not log request headers or response bodies: they may contain credentials.
            raise MetaApiError(f"Meta upload failed: {exc.__class__.__name__}") from exc
        if response.status_code >= 300:
            raise self._parse_error(response)
        try:
            payload = response.json()
        except ValueError as exc:
            raise MetaApiError("Meta returned an invalid upload response") from exc
        if not isinstance(payload, dict) or payload.get("success") is not True:
            raise MetaApiError("Meta did not confirm the Reels upload")
        return payload

    async def get_reel_status(self, video_id: str) -> dict[str, Any]:
        """Fetch provider status, including bytes_transfered for safe resumption."""
        return await self._request(
            "GET", self._reels_video_id(video_id), params={"fields": "status"},
            base_url=self._reels_base_url,
        )

    async def finish_reel_upload(
        self, *, video_id: str, description: str, is_ai_generated: bool,
        scheduled_publish_time: int | None = None,
    ) -> dict[str, Any]:
        """Publish now or ask Meta to publish the Reel at the requested time."""
        payload: dict[str, Any] = {
            "upload_phase": "finish",
            "video_id": self._reels_video_id(video_id),
            "video_state": "SCHEDULED" if scheduled_publish_time is not None else "PUBLISHED",
            "description": description,
            "is_ai_generated": is_ai_generated,
        }
        if scheduled_publish_time is not None:
            now = int(datetime.now(timezone.utc).timestamp())
            if scheduled_publish_time < now + 10 * 60 or scheduled_publish_time > now + 180 * 24 * 60 * 60:
                raise ValueError("Scheduled Reels time is outside Meta's supported window")
            payload["scheduled_publish_time"] = scheduled_publish_time
        result = await self._request(
            "POST", self._path_for_page("video_reels"),
            json_body=payload,
            retry_transient=False, base_url=self._reels_base_url,
        )
        if result.get("success") is not True:
            raise MetaApiError("Meta did not confirm the Reels publication request")
        return result

    @staticmethod
    def _instagram_id(value: str) -> str:
        if not isinstance(value, str) or not value.isascii() or not value.isdigit():
            raise ValueError("Invalid Instagram media ID")
        return value

    @property
    def _instagram_base_url(self) -> str:
        return f"https://graph.facebook.com/{REELS_GRAPH_API_VERSION}"

    async def create_instagram_reel_container(
        self, *, instagram_user_id: str, caption: str, is_ai_generated: bool,
    ) -> dict[str, Any]:
        """Create an Instagram Reels container for a resumable local-file upload."""
        user_id = self._instagram_id(instagram_user_id)
        result = await self._request(
            "POST", f"{user_id}/media",
            json_body={
                "media_type": "REELS",
                "upload_type": "resumable",
                "caption": caption,
                "is_ai_generated": is_ai_generated,
            },
            retry_transient=False,
            base_url=self._instagram_base_url,
        )
        container_id = result.get("id")
        if not isinstance(container_id, str) or not container_id.isascii() or not container_id.isdigit():
            raise MetaApiError("Meta did not return a valid Instagram Reels container")
        return {**result, "upload_url": f"https://rupload.facebook.com/ig-api-upload/{REELS_GRAPH_API_VERSION}/{container_id}"}

    @classmethod
    def _validate_instagram_upload_url(cls, upload_url: str, container_id: str) -> None:
        cls._instagram_id(container_id)
        parsed = urlsplit(upload_url)
        valid_paths = {
            f"/ig-api-upload/{REELS_GRAPH_API_VERSION}/{container_id}",
            f"/ig-api-upload/{container_id}",
        }
        if (parsed.scheme != "https" or parsed.netloc != "rupload.facebook.com"
                or parsed.path not in valid_paths or parsed.query or parsed.fragment):
            raise ValueError("Invalid Instagram Reels upload URL")

    async def upload_instagram_reel_binary(
        self, *, container_id: str, upload_url: str, content: AsyncIterable[bytes],
        file_size: int, offset: int = 0,
    ) -> dict[str, Any]:
        self._validate_instagram_upload_url(upload_url, container_id)
        if (not isinstance(file_size, int) or isinstance(file_size, bool)
                or not isinstance(offset, int) or isinstance(offset, bool)
                or file_size <= 0 or not 0 <= offset < file_size):
            raise ValueError("Invalid Instagram Reels upload size or offset")
        try:
            response = await self._get_client().request(
                "POST", upload_url,
                headers={"Authorization": f"OAuth {self.access_token}", "offset": str(offset),
                         "file_size": str(file_size), "Content-Type": "application/octet-stream",
                         "Content-Length": str(file_size - offset)},
                content=content, follow_redirects=False,
            )
        except httpx.RequestError as exc:
            raise MetaApiError(f"Meta upload failed: {exc.__class__.__name__}") from exc
        if response.status_code >= 300:
            raise self._parse_error(response)
        try:
            payload = response.json()
        except ValueError as exc:
            raise MetaApiError("Meta returned an invalid upload response") from exc
        if not isinstance(payload, dict) or payload.get("success") is not True:
            raise MetaApiError("Meta did not confirm the Instagram Reels upload")
        return payload

    async def get_instagram_reel_container_status(self, container_id: str) -> dict[str, Any]:
        return await self._request(
            "GET", self._instagram_id(container_id), params={"fields": "status_code,status"},
            base_url=self._instagram_base_url,
        )

    async def publish_instagram_media(
        self, *, instagram_user_id: str, media_urls: list[str], caption: str,
    ) -> dict[str, Any]:
        """Publish Instagram feed media or a Reel using Facebook Login Graph API."""
        user_id = self._instagram_id(instagram_user_id)
        if not media_urls:
            raise ValueError("Instagram publishing requires media")

        containers: list[str] = []
        for media_url in media_urls:
            parsed = urlsplit(media_url)
            suffix = parsed.path.lower().rsplit(".", 1)[-1] if "." in parsed.path else ""
            is_video = suffix in {"mp4", "mov", "m4v"}
            payload: dict[str, Any] = {"is_carousel_item": len(media_urls) > 1}
            if is_video:
                payload.update({"media_type": "VIDEO" if len(media_urls) > 1 else "REELS", "video_url": media_url})
            else:
                payload["image_url"] = media_url
            if len(media_urls) == 1:
                payload["caption"] = caption
            container = await self._request(
                "POST", f"{user_id}/media", json_body=payload,
                retry_transient=False, base_url=self._instagram_base_url,
            )
            container_id = container.get("id")
            if not isinstance(container_id, str) or not container_id.isascii() or not container_id.isdigit():
                raise MetaApiError("Meta did not return a valid Instagram media container")
            containers.append(container_id)

        publish_container_id = containers[0]
        if len(containers) > 1:
            parent = await self._request(
                "POST", f"{user_id}/media",
                json_body={"media_type": "CAROUSEL", "children": ",".join(containers), "caption": caption},
                retry_transient=False, base_url=self._instagram_base_url,
            )
            publish_container_id = self._instagram_id(str(parent.get("id") or ""))

        for _ in range(45):
            status = await self.get_instagram_reel_container_status(publish_container_id)
            status_code = str(status.get("status_code") or "").upper()
            if status_code == "FINISHED":
                break
            if status_code in {"ERROR", "EXPIRED"}:
                raise MetaApiError(str(status.get("status") or f"Instagram media processing failed: {status_code}"))
            await asyncio.sleep(2)
        else:
            raise MetaApiError("Instagram media is still processing; try publishing again later")

        return await self.publish_instagram_reel_container(
            instagram_user_id=user_id,
            container_id=publish_container_id,
        )

    async def publish_instagram_reel_container(
        self, *, instagram_user_id: str, container_id: str,
    ) -> dict[str, Any]:
        result = await self._request(
            "POST", f"{self._instagram_id(instagram_user_id)}/media_publish",
            json_body={"creation_id": self._instagram_id(container_id)},
            retry_transient=False,
            base_url=self._instagram_base_url,
        )
        media_id = result.get("id")
        if not isinstance(media_id, str) or not media_id.isascii() or not media_id.isdigit():
            raise MetaApiError("Meta did not confirm the Instagram Reels publication")
        return result

    async def get_comments(self, object_id: str, limit: int = 25, after: str | None = None) -> dict[str, Any]:
        params: dict[str, Any] = {"limit": limit}
        if after:
            params["after"] = after
        return await self._request("GET", f"{object_id}/comments", params=params)

    @staticmethod
    def _validate_insight_metrics(metrics: list[str]) -> str:
        if not metrics or len(metrics) > 20 or any(not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,100}", metric) for metric in metrics):
            raise ValueError("Invalid Meta insight metrics")
        return ",".join(dict.fromkeys(metrics))

    @staticmethod
    def _validate_post_id(post_id: str) -> str:
        if not re.fullmatch(r"[0-9_]{1,255}", post_id):
            raise ValueError("Invalid Meta post ID")
        return post_id

    async def get_page_insights(
        self,
        metrics: list[str],
        *,
        period: str = "day",
        since: str | None = None,
        until: str | None = None,
    ) -> dict[str, Any]:
        if period not in {"day", "week", "days_28", "lifetime"}:
            raise ValueError("Invalid Meta insight period")
        params: dict[str, Any] = {
            "metric": self._validate_insight_metrics(metrics),
            "period": period,
        }
        if since:
            params["since"] = since
        if until:
            params["until"] = until
        return await self._request("GET", self._path_for_page("insights"), params=params)

    async def get_post_insights(self, post_id: str, metrics: list[str]) -> dict[str, Any]:
        safe_post_id = self._validate_post_id(post_id)
        return await self._request(
            "GET",
            f"{safe_post_id}/insights",
            params={"metric": self._validate_insight_metrics(metrics)},
        )

    async def get_post_details(self, post_id: str) -> dict[str, Any]:
        safe_post_id = self._validate_post_id(post_id)
        return await self._request(
            "GET",
            safe_post_id,
            params={
                "fields": (
                    "id,message,created_time,permalink_url,shares,"
                    "reactions.limit(0).summary(true),comments.limit(0).summary(true),"
                    "attachments{media_type,target{id},media{id}}"
                )
            },
        )

    async def get_video_insights(self, video_id: str, metrics: list[str]) -> dict[str, Any]:
        safe_video_id = self._validate_post_id(video_id)
        return await self._request(
            "GET",
            f"{safe_video_id}/video_insights",
            params={"metric": self._validate_insight_metrics(metrics)},
        )

    async def reply_to_comment(self, object_id: str, message: str) -> dict[str, Any]:
        return await self._request(
            "POST",
            f"{object_id}/comments",
            json_body={"message": message},
        )

    async def publish_comment(self, object_id: str, message: str) -> dict[str, Any]:
        """Publish a Page comment once; never retry an ambiguous write."""
        return await self._request(
            "POST",
            f"{object_id}/comments",
            json_body={"message": message},
            retry_transient=False,
        )

    async def hide_comment(self, comment_id: str) -> dict[str, Any]:
        return await self._request("POST", comment_id, json_body={"is_hidden": True})

    async def delete_comment(self, comment_id: str) -> dict[str, Any]:
        return await self._request("DELETE", comment_id)

    async def subscribe_webhooks(self, fields: list[str]) -> dict[str, Any]:
        return await self._request(
            "POST",
            self._path_for_page("subscribed_apps"),
            json_body={"subscribed_fields": ",".join(fields)},
        )

    async def unsubscribe_webhooks(self) -> dict[str, Any]:
        return await self._request("DELETE", self._path_for_page("subscribed_apps"))

    async def get_page_feed(
        self,
        limit: int = 25,
        after: str | None = None,
        *,
        since: str | None = None,
        until: str | None = None,
        fields: str | None = None,
    ) -> dict[str, Any]:
        if limit < 1 or limit > 100:
            raise ValueError("Meta page feed limit must be between 1 and 100")
        params: dict[str, Any] = {"limit": limit}
        if after:
            params["after"] = after
        if since:
            params["since"] = since
        if until:
            params["until"] = until
        if fields:
            params["fields"] = fields
        return await self._request("GET", self._path_for_page("feed"), params=params)

    async def get_page_feed_next_page(self, next_url: str) -> dict[str, Any]:
        """Follow a Meta paging link without trusting its host or its access token."""
        expected = urlsplit(self._build_url(self._path_for_page("feed")))
        candidate = urlsplit(next_url)
        if (
            candidate.scheme != "https"
            or candidate.hostname != expected.hostname
            or candidate.port != expected.port
            or candidate.path != expected.path
        ):
            raise MetaApiError("Meta returned an unexpected Page feed pagination URL")

        allowed = {"after", "before", "since", "until", "limit", "fields", "__paging_token"}
        params = {
            key: value
            for key, value in parse_qsl(candidate.query, keep_blank_values=False)
            if key in allowed
        }
        if not any(key in params for key in ("after", "before", "until", "__paging_token")):
            raise MetaApiError("Meta Page feed pagination URL had no safe cursor")
        return await self._request("GET", self._path_for_page("feed"), params=params)

    def _path_for_page(self, suffix: str) -> str:
        if not self.page_id:
            raise MetaApiError("page_id is required for page-scoped Meta Graph calls")
        return f"{self.page_id}/{suffix.lstrip('/')}"
