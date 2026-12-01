import { useEffect, useState } from "react";
import { getAuthenticatedMediaUrl } from "@/components/media/AuthenticatedMediaImage";

type AutoVideoPosterState = { cacheKey: string; posterUrl: string };
const autoVideoPosterCache = new Map<string, string>();
const AUTO_VIDEO_POSTER_CACHE_LIMIT = 80;

function rememberAutoVideoPoster(cacheKey: string, posterUrl: string) {
  autoVideoPosterCache.delete(cacheKey);
  autoVideoPosterCache.set(cacheKey, posterUrl);
  if (autoVideoPosterCache.size > AUTO_VIDEO_POSTER_CACHE_LIMIT) {
    const oldestKey = autoVideoPosterCache.keys().next().value;
    if (oldestKey) autoVideoPosterCache.delete(oldestKey);
  }
}

/** Create a small poster from the uploaded/generated video without forcing
 *  the visible player to preload or download the full clip. */
export function useMarketplaceAutoReviewVideoPoster(
  cacheKey: string,
  src: string,
  existingPosterUrl = ""
) {
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(
    null
  );
  const [nearViewport, setNearViewport] = useState(false);
  const [generatedPoster, setGeneratedPoster] =
    useState<AutoVideoPosterState | null>(null);

  useEffect(() => {
    setNearViewport(false);
    if (!videoElement || !src || existingPosterUrl) return;

    const cachedPoster = autoVideoPosterCache.get(cacheKey);
    if (cachedPoster) {
      setGeneratedPoster({ cacheKey, posterUrl: cachedPoster });
      setNearViewport(true);
      return;
    }

    if (typeof IntersectionObserver === "undefined") {
      setNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "240px" }
    );
    observer.observe(videoElement);
    return () => observer.disconnect();
  }, [cacheKey, existingPosterUrl, src, videoElement]);

  useEffect(() => {
    if (!nearViewport || !src || existingPosterUrl) return;
    const cachedPoster = autoVideoPosterCache.get(cacheKey);
    if (cachedPoster) {
      setGeneratedPoster({ cacheKey, posterUrl: cachedPoster });
      return;
    }

    const resolvedSrc = getAuthenticatedMediaUrl(src);
    if (!resolvedSrc) return;

    let cancelled = false;
    let captured = false;
    let targetTime = 0.5;
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    const releaseVideo = () => {
      video.removeAttribute("src");
      video.load();
    };
    const captureFrame = () => {
      if (
        cancelled ||
        captured ||
        video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
        video.videoWidth <= 0 ||
        video.videoHeight <= 0
      ) {
        return;
      }
      captured = true;
      const scale = Math.min(
        1,
        240 / video.videoWidth,
        432 / video.videoHeight
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      try {
        const context = canvas.getContext("2d");
        if (!context) return;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const posterUrl = canvas.toDataURL("image/webp", 0.75);
        if (posterUrl.startsWith("data:image/")) {
          rememberAutoVideoPoster(cacheKey, posterUrl);
          setGeneratedPoster({ cacheKey, posterUrl });
        }
      } catch {
        // External video hosts may disallow canvas extraction; playback still
        // remains available even when a generated poster cannot be captured.
      } finally {
        releaseVideo();
      }
    };
    const captureLoadedFrameIfAtTarget = () => {
      if (video.currentTime + 0.01 >= targetTime) captureFrame();
    };
    const seekToPosterFrame = () => {
      targetTime = Number.isFinite(video.duration)
        ? Math.min(0.5, Math.max(0, video.duration / 2))
        : 0.5;
      try {
        video.currentTime = targetTime;
      } catch {
        captureFrame();
      }
    };
    video.addEventListener("loadedmetadata", seekToPosterFrame, { once: true });
    video.addEventListener("loadeddata", captureLoadedFrameIfAtTarget, {
      once: true,
    });
    video.addEventListener("seeked", captureFrame, { once: true });
    video.addEventListener("error", releaseVideo, { once: true });
    video.src = resolvedSrc;
    video.load();

    return () => {
      cancelled = true;
      video.removeEventListener("loadedmetadata", seekToPosterFrame);
      video.removeEventListener("loadeddata", captureLoadedFrameIfAtTarget);
      video.removeEventListener("seeked", captureFrame);
      video.removeEventListener("error", releaseVideo);
      releaseVideo();
    };
  }, [cacheKey, existingPosterUrl, nearViewport, src]);

  const generatedPosterUrl =
    generatedPoster?.cacheKey === cacheKey ? generatedPoster.posterUrl : "";
  return {
    ref: setVideoElement,
    posterUrl: existingPosterUrl || generatedPosterUrl || undefined,
  };
}
