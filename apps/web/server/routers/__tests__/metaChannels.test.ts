import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetTenantFeatureFlag,
  mockVerifyPageAccess,
  mockGetDb,
  mockCreateRateLimitMiddleware,
  mockGetAppRuntimeConfig,
  mockGetPreferredInternalToken,
  mockEncrypt,
} = vi.hoisted(() => {
  process.env.SMARTSPEC_WEB_GATEWAY_TOKEN = "test-internal-token";
  return {
    mockGetTenantFeatureFlag: vi.fn(),
    mockVerifyPageAccess: vi.fn(),
    mockGetDb: vi.fn(),
    mockGetAppRuntimeConfig: vi.fn(),
    mockGetPreferredInternalToken: vi.fn(),
    mockEncrypt: vi.fn((value: string) => `encrypted:${value}`),
    mockCreateRateLimitMiddleware: vi.fn(
      () =>
        async ({ next }: { next: () => Promise<unknown> }) =>
          next()
    ),
  };
});

vi.mock("../../services/featureFlags", () => ({
  getTenantFeatureFlag: mockGetTenantFeatureFlag,
}));

vi.mock("../../services/socialAccessService", () => ({
  verifyPageAccess: mockVerifyPageAccess,
}));

vi.mock("../../db", () => ({
  getDb: mockGetDb,
}));

vi.mock("../../services/appRuntimeConfig", () => ({
  getAppRuntimeConfig: mockGetAppRuntimeConfig,
  getPreferredInternalToken: mockGetPreferredInternalToken,
}));

vi.mock("../../services/crypto", () => ({
  encrypt: mockEncrypt,
}));

vi.mock("../../_core/rateLimitedProcedure", () => ({
  createRateLimitMiddleware: mockCreateRateLimitMiddleware,
}));

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

import { metaChannelsRouter } from "../metaChannels";
import { socialPages, verticalDramaSeries } from "../../../drizzle/schema";

function createCaller(overrides: { email?: string; role?: string } = {}) {
  return metaChannelsRouter.createCaller({
    user: {
      id: 42,
      openId: "user-open-id",
      email: overrides.email ?? "user@example.com",
      name: "Meta User",
      role: overrides.role ?? "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
      currentTenantId: "tenant-1",
    } as any,
    tenantId: "tenant-1",
    userToken: null,
    privateVaultToken: null,
    publicUrl: "https://example.com",
    req: {
      ip: "127.0.0.1",
      headers: {},
      protocol: "https",
    } as any,
    res: {} as any,
  });
}

describe("metaChannelsRouter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetTenantFeatureFlag.mockResolvedValue(true);
    mockGetAppRuntimeConfig.mockResolvedValue({
      pythonBackendUrl: "http://localhost:8000",
      publicUrl: "https://trusted.smartaihub.test/",
      appPublicUrl: "",
      appUrl: "",
    });
    mockGetPreferredInternalToken.mockResolvedValue("test-internal-token");
    mockVerifyPageAccess.mockResolvedValue({
      id: 77,
      tenantId: "tenant-1",
      connectionId: 11,
      providerPageId: "page_77",
      pageName: "Demo Page",
      status: "active",
      aiActionMode: "draft_only",
      autoSendConfidenceThreshold: 0.95,
      selectedForInbox: true,
      selectedForPublishing: true,
      selectedForModeration: false,
      providerUserId: "meta-user-1",
    });
    mockFetch.mockReset();
    mockGetDb.mockResolvedValue({
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn().mockResolvedValue(undefined),
        })),
      })),
    });
  });

  it("gets the Meta authorization URL from Python", async () => {
    mockFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          authorization_url:
            "https://www.facebook.com/v25.0/dialog/oauth?client_id=app&state=state-1",
          state: "state-1",
          expires_in: 600,
        }),
        { status: 200 }
      )
    );

    const caller = createCaller({
      email: "smartaihubapp@gmail.com",
      role: "admin",
    });
    const result = await caller.getAuthUrl();

    expect(result.authorization_url).toContain("facebook.com");
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining(
        "/api/oauth/meta/authorize?tenant_id=tenant-1&user_id=42"
      ),
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "x-internal-token": "test-internal-token",
        }),
      })
    );
  });

  it("passes an explicitly selected Meta App configuration to OAuth endpoints", async () => {
    mockFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          authorization_url: "https://www.facebook.com/dialog/oauth",
          state: "state-1",
          expires_in: 600,
        }),
        { status: 200 }
      )
    );

    await createCaller().getAuthUrl({
      metaAppConfigId: "7b7a5d6c-8d0d-42cd-9e43-83bca9b34b98",
    });

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining(
        "meta_app_config_id=7b7a5d6c-8d0d-42cd-9e43-83bca9b34b98"
      ),
      expect.objectContaining({ method: "GET" })
    );
  });

  it("does not let a non-platform user authorize with shared platform credentials", async () => {
    await expect(createCaller().getAuthUrl()).rejects.toThrow(
      "Meta App configuration is required"
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("lists only safe fields for the authenticated owner's Meta Apps", async () => {
    const orderBy = vi.fn().mockResolvedValue([
      {
        id: "7b7a5d6c-8d0d-42cd-9e43-83bca9b34b98",
        label: "My Meta App",
        appId: "123456789012345",
        loginConfigId: null,
        graphApiVersion: "v25.0",
        redirectUri: "https://trusted.smartaihub.test/auth/callback/meta",
      },
    ]);
    mockGetDb.mockResolvedValue({
      select: vi.fn(() => ({
        from: vi.fn(() => ({ where: vi.fn(() => ({ orderBy })) })),
      })),
    });

    await expect(createCaller().listMetaApps()).resolves.toEqual({
      apps: [
        {
          id: "7b7a5d6c-8d0d-42cd-9e43-83bca9b34b98",
          label: "My Meta App",
          appId: "123456789012345",
          loginConfigId: null,
          graphApiVersion: "v25.0",
          redirectUri: "https://trusted.smartaihub.test/auth/callback/meta",
          webhookCallbackUrl:
            "https://trusted.smartaihub.test/api/webhooks/meta/7b7a5d6c-8d0d-42cd-9e43-83bca9b34b98",
        },
      ],
      canConnectWithPlatformApp: false,
    });
  });

  it("passes an explicitly selected Meta App configuration to connection status", async () => {
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ connected: true }), { status: 200 })
    );

    await createCaller().getConnectionStatus({
      metaAppConfigId: "7b7a5d6c-8d0d-42cd-9e43-83bca9b34b98",
    });

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining(
        "meta_app_config_id=7b7a5d6c-8d0d-42cd-9e43-83bca9b34b98"
      ),
      expect.objectContaining({ method: "GET" })
    );
  });

  it("saves an owner-scoped Meta App without returning its secrets", async () => {
    const returning = vi.fn().mockResolvedValue([
      {
        id: "7b7a5d6c-8d0d-42cd-9e43-83bca9b34b98",
        label: "My Meta App",
        appId: "123456789012345",
        loginConfigId: "1234567890",
        graphApiVersion: "v25.0",
        redirectUri: "https://trusted.smartaihub.test/auth/callback/meta",
      },
    ]);
    const onConflictDoUpdate = vi.fn(() => ({ returning }));
    const values = vi.fn(() => ({ onConflictDoUpdate }));
    const where = vi.fn(() => ({ limit: vi.fn().mockResolvedValue([]) }));
    mockGetDb.mockResolvedValue({
      select: vi.fn(() => ({ from: vi.fn(() => ({ where })) })),
      insert: vi.fn(() => ({ values })),
    });
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ access_token: "app-token" }), {
        status: 200,
      })
    );

    const result = await createCaller().saveMetaApp({
      label: "My Meta App",
      appId: "123456789012345",
      appSecret: "meta-secret",
      webhookVerifyToken: "verify-token",
      loginConfigId: "1234567890",
      graphApiVersion: "v25.0",
    });

    expect(mockFetch).toHaveBeenCalledWith(
      "https://graph.facebook.com/v25.0/oauth/access_token",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "client_id=123456789012345&client_secret=meta-secret&grant_type=client_credentials",
      })
    );
    expect(mockEncrypt).toHaveBeenCalledWith("meta-secret");
    expect(mockEncrypt).toHaveBeenCalledWith("verify-token");
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        userId: 42,
        redirectUri: "https://trusted.smartaihub.test/auth/callback/meta",
      })
    );
    expect(result).toEqual(
      expect.objectContaining({
        label: "My Meta App",
        appId: "123456789012345",
        webhookCallbackUrl: expect.stringMatching(/\/api\/webhooks\/meta\//),
      })
    );
    expect(result).not.toHaveProperty("appSecret");
    expect(result).not.toHaveProperty("webhookVerifyToken");
  });

  it("does not disclose a duplicate Meta App owned by someone else", async () => {
    const where = vi.fn(() => ({
      limit: vi.fn().mockResolvedValue([]),
    }));
    const returning = vi.fn().mockRejectedValue({ code: "23505" });
    mockGetDb.mockResolvedValue({
      select: vi.fn(() => ({ from: vi.fn(() => ({ where })) })),
      insert: vi.fn(() => ({ values: () => ({ onConflictDoUpdate: () => ({ returning }) }) })),
    });
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ access_token: "app-access-token" })));

    await expect(
      createCaller().saveMetaApp({
        label: "Someone else's app",
        appId: "123456789012345",
        appSecret: "meta-secret",
        webhookVerifyToken: "verify-token",
        graphApiVersion: "v25.0",
      })
    ).rejects.toThrow("Unable to save this Meta App configuration");
  });

  it("completes OAuth without creating a web session", async () => {
    mockFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "connected",
          connection: { provider: "meta", providerUserId: "meta-user-1" },
          pages: [],
        }),
        { status: 200 }
      )
    );

    const caller = createCaller();
    const result = await caller.completeOAuth({
      code: "oauth-code",
      state: "oauth-state",
    });

    expect(result.status).toBe("connected");
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/oauth/meta/callback"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          code: "oauth-code",
          state: "oauth-state",
          tenant_id: "tenant-1",
          user_id: 42,
        }),
      })
    );
  });

  it("connects a page through the internal Python endpoint", async () => {
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ status: "connected", page_id: 77 }), {
        status: 200,
      })
    );

    const caller = createCaller();
    const result = await caller.connectPage({ pageId: 77 });

    expect(result).toMatchObject({ status: "connected", page_id: 77 });
    expect(mockVerifyPageAccess).toHaveBeenCalledWith(
      77,
      42,
      "tenant-1",
      "tenant-1"
    );
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/internal/meta/pages/connect"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ page_id: 77, subscribed_fields: undefined }),
      })
    );
  });

  it("disconnects a page and clears its internal connection", async () => {
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ status: "disconnected", page_id: 77 }), {
        status: 200,
      })
    );

    const caller = createCaller();
    const result = await caller.disconnectPage({ pageId: 77 });

    expect(result).toMatchObject({ status: "disconnected", page_id: 77 });
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/internal/meta/pages/disconnect"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ page_id: 77 }),
      })
    );
  });

  it("updates page settings with tenant-scoped access", async () => {
    const caller = createCaller();
    const result = await caller.updatePageSettings({
      pageId: 77,
      aiActionMode: "auto_send",
      autoSendConfidenceThreshold: 0.87,
      selectedForInbox: false,
      selectedForPublishing: true,
      selectedForModeration: true,
    });

    expect(result).toMatchObject({
      pageId: 77,
      aiActionMode: "auto_send",
      autoSendConfidenceThreshold: 0.87,
      selectedForInbox: false,
      selectedForPublishing: true,
      selectedForModeration: true,
    });
    expect(mockGetDb).toHaveBeenCalled();
  });

  it("rejects an invalid aiActionMode", async () => {
    const caller = createCaller();

    await expect(
      caller.updatePageSettings({
        pageId: 77,
        aiActionMode: "invalid" as any,
      })
    ).rejects.toThrow();
  });

  it.each([
    { pageId: null, expected: [1], error: undefined },
    { pageId: 90, expected: [1], error: "AUTO_REVIEW_SERIES_ALREADY_LINKED" },
    { pageId: null, expected: [], error: "AUTO_REVIEW_PAGE_SERIES_CHANGED" },
  ])(
    "replaces owned series settings only when the assignments agree",
    async ({ pageId, expected, error }) => {
      const where = vi.fn().mockResolvedValue(undefined);
      const set = vi.fn(() => ({ where }));
      const tx = {
        select: () => ({
          from: (table: unknown) =>
            table === socialPages
              ? {
                  innerJoin: () => ({
                    where: () => ({
                      for: async () => [
                        {
                          id: 77,
                          status: "active",
                          selectedForPublishing: true,
                        },
                      ],
                    }),
                  }),
                }
              : {
                  where: () => ({
                    orderBy: () => ({
                      for: async () => [
                        { id: 1, pageId: 77, status: "draft" },
                        { id: 2, pageId, status: "draft" },
                      ],
                    }),
                  }),
                },
        }),
        update: vi.fn(() => ({ set })),
      };
      mockGetDb.mockResolvedValue({
        transaction: (operation: (tx: unknown) => unknown) => operation(tx),
      });
      const outcome = createCaller().updatePageSettings({
        pageId: 77,
        autoReviewSeriesIds: [2],
        expectedAutoReviewSeriesIds: expected,
      });
      if (error) {
        await expect(outcome).rejects.toThrow(error);
        expect(tx.update).not.toHaveBeenCalled();
        return;
      }
      await expect(outcome).resolves.toMatchObject({ pageId: 77 });
      expect(tx.update.mock.calls.slice(0, 2)).toEqual([
        [verticalDramaSeries],
        [verticalDramaSeries],
      ]);
      expect(set).toHaveBeenNthCalledWith(1, {
        autoReviewFacebookPageId: null,
      });
      expect(set).toHaveBeenNthCalledWith(2, { autoReviewFacebookPageId: 77 });
    }
  );

  it("blocks access when the feature flag is disabled", async () => {
    mockGetTenantFeatureFlag.mockResolvedValue(false);
    const caller = createCaller();

    await expect(caller.getConnectionStatus()).rejects.toThrow(
      "Meta Channels are disabled for this tenant"
    );
    await expect(caller.getAuthUrl()).rejects.toThrow(
      "Meta Channels are disabled for this tenant"
    );
    await expect(caller.connectPage({ pageId: 77 })).rejects.toThrow(
      "Meta Channels are disabled for this tenant"
    );
  });
});
