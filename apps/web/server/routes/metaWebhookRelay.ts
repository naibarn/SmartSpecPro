import express, { Router } from "express";

import { getAppRuntimeConfig } from "../services/appRuntimeConfig";

const META_CONFIG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_HEADERS = new Set(["content-type", "x-hub-signature-256", "x-hub-delivery"]);

function upstreamPath(configId?: string): string {
  return configId ? `/api/webhooks/meta/${encodeURIComponent(configId)}` : "/api/webhooks/meta";
}

function allowedHeaders(headers: Record<string, string | string[] | undefined>): Record<string, string> {
  const forwarded: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const normalized = key.toLowerCase();
    if (!ALLOWED_HEADERS.has(normalized) || Array.isArray(value) || typeof value !== "string") continue;
    forwarded[normalized] = value;
  }
  return forwarded;
}

function allowedQuery(query: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const key of ["hub.mode", "hub.verify_token", "hub.challenge"]) {
    const value = query[key];
    if (typeof value === "string") params.set(key, value);
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

/**
 * Public ingress intentionally performs no Meta verification. It preserves the
 * signed raw bytes and relays them to the private Python owner of the secrets.
 */
export function createMetaWebhookRelayRouter() {
  const router = Router();
  router.use(express.raw({ type: "*/*", limit: "1mb", inflate: false }));
  router.all(["/", "/:configId"], async (req, res) => {
    const configId = typeof req.params.configId === "string" ? req.params.configId : undefined;
    if (configId && !META_CONFIG_ID.test(configId)) {
      return res.status(404).json({ error: "Not found" });
    }
    if (req.method !== "GET" && req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    try {
      const runtime = await getAppRuntimeConfig();
      const url = `${runtime.pythonBackendUrl}${upstreamPath(configId?.toLowerCase())}${allowedQuery(req.query)}`;
      const init: RequestInit = {
        method: req.method,
        headers: allowedHeaders(req.headers),
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      };
      if (req.method === "POST" && Buffer.isBuffer(req.body)) init.body = new Uint8Array(req.body);
      const upstream = await fetch(url, init);
      res.setHeader("cache-control", "no-store");
      if (upstream.status >= 500) return res.status(upstream.status).json({ error: "Webhook unavailable" });
      const contentType = upstream.headers.get("content-type");
      if (contentType) res.setHeader("content-type", contentType);
      return res.status(upstream.status).send(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      return res.status(502).json({ error: "Webhook relay unavailable" });
    }
  });
  return router;
}
