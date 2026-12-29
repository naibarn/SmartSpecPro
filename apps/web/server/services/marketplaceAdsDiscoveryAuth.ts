import type { Request } from "express";
import { authorizeRequest } from "../_core/authz";
import { marketplaceCaptureError } from "./marketplaceCaptureConfig";
import { requireMarketplaceAuth } from "./marketplaceExtensionAuthService";
import { resolveTenantIdVarchar } from "./tenantContext";

export interface MarketplaceAdsDiscoveryAuth {
  userId: number;
  tenantId: string;
}

/** Authenticate the same search API for a bound Extension or a signed-in web user. */
export async function requireMarketplaceAdsDiscoveryAuth(req: Request): Promise<MarketplaceAdsDiscoveryAuth> {
  const authorization = String(req.headers.authorization ?? "").trim();
  const apiKey = String(req.headers["x-api-key"] ?? "").trim();
  if (authorization || apiKey) {
    const extensionAuth = await requireMarketplaceAuth(req, "marketplace:read");
    if (!extensionAuth.tenantId) {
      throw marketplaceCaptureError("tenant_mismatch", "Extension tenant is not available", 403);
    }
    return { userId: extensionAuth.userId, tenantId: extensionAuth.tenantId };
  }

  const sessionAuth = await authorizeRequest(req, { allowBearer: false, allowSession: true });
  if (!sessionAuth.ok || sessionAuth.mode !== "session" || !sessionAuth.userId) {
    throw marketplaceCaptureError("unauthorized", "Sign in to SmartAIHub to search Meta ads", 401);
  }
  const requestTenantId = resolveTenantIdVarchar(
    (req as any).tenantId || (req as any).tenant?.id,
    sessionAuth.tenantId,
  );
  if (!requestTenantId || (sessionAuth.tenantId && requestTenantId !== sessionAuth.tenantId)) {
    throw marketplaceCaptureError("tenant_mismatch", "Your SmartAIHub tenant is not available", 403);
  }
  return { userId: sessionAuth.userId, tenantId: requestTenantId };
}
