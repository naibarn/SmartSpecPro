import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  authorizeRequest: vi.fn(),
  requireMarketplaceAuth: vi.fn(),
}));

vi.mock("../_core/authz", () => ({ authorizeRequest: authMocks.authorizeRequest }));
vi.mock("./marketplaceExtensionAuthService", () => ({ requireMarketplaceAuth: authMocks.requireMarketplaceAuth }));

import { requireMarketplaceAdsDiscoveryAuth } from "./marketplaceAdsDiscoveryAuth";

function fakeRequest(headers: Record<string, string> = {}, tenantId?: string) {
  return { headers, tenantId } as any;
}

describe("Marketplace Ads discovery caller auth", () => {
  beforeEach(() => vi.clearAllMocks());

  it("accepts a bound Extension token through the existing read scope guard", async () => {
    authMocks.requireMarketplaceAuth.mockResolvedValue({ userId: 23, tenantId: "tenant-ext" });
    const request = fakeRequest({ authorization: "Bearer extension-token" });

    await expect(requireMarketplaceAdsDiscoveryAuth(request)).resolves.toEqual({
      userId: 23,
      tenantId: "tenant-ext",
    });
    expect(authMocks.requireMarketplaceAuth).toHaveBeenCalledWith(request, "marketplace:read");
    expect(authMocks.authorizeRequest).not.toHaveBeenCalled();
  });

  it("uses only the signed-in web user's identity and tenant", async () => {
    authMocks.authorizeRequest.mockResolvedValue({
      ok: true,
      mode: "session",
      userId: 41,
      tenantId: "tenant-web",
      scopes: [],
    });

    await expect(requireMarketplaceAdsDiscoveryAuth(fakeRequest())).resolves.toEqual({
      userId: 41,
      tenantId: "tenant-web",
    });
    expect(authMocks.authorizeRequest).toHaveBeenCalledWith(expect.anything(), { allowBearer: false, allowSession: true });
  });

  it("rejects a request tenant that differs from the signed-in tenant", async () => {
    authMocks.authorizeRequest.mockResolvedValue({
      ok: true,
      mode: "session",
      userId: 41,
      tenantId: "tenant-account",
      scopes: [],
    });

    await expect(requireMarketplaceAdsDiscoveryAuth(fakeRequest({}, "tenant-other"))).rejects.toMatchObject({
      status: 403,
      code: "tenant_mismatch",
    });
  });
});
