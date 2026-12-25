import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetDb = vi.hoisted(() => {
  process.env.JWT_SECRET = "test-jwt-secret-for-marketplace-auto-review-preferences";
  return vi.fn();
});

vi.mock("../../db", () => ({ getDb: mockGetDb }));

import { usersRouter } from "../users";

describe("usersRouter Auto Review preferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("stores the selected post ratio and preserves other user preferences", async () => {
    const selectQuery: Record<string, any> = {
      from: vi.fn(() => selectQuery),
      where: vi.fn(() => selectQuery),
      limit: vi.fn(() => Promise.resolve([
        { userPreferences: { keepExistingSetting: true } },
      ])),
    };
    const updateWhere = vi.fn().mockResolvedValue(undefined);
    const updateSet = vi.fn(() => ({ where: updateWhere }));
    mockGetDb.mockResolvedValue({
      select: vi.fn(() => selectQuery),
      update: vi.fn(() => ({ set: updateSet })),
    });

    const result = await usersRouter.createCaller({
      user: { id: 42 },
    } as any).updatePreferences({
      marketplaceAutoReviewSocialPostAspectRatio: "1:1",
      marketplaceAutoReviewHookIntensity: "wow",
    });

    expect(updateSet).toHaveBeenCalledWith({
      userPreferences: {
        keepExistingSetting: true,
        marketplaceAutoReviewSocialPostAspectRatio: "1:1",
        marketplaceAutoReviewHookIntensity: "wow",
      },
    });
    expect(result.marketplaceAutoReviewHookIntensity).toBe("wow");
    expect(result.marketplaceAutoReviewSocialPostAspectRatio).toBe("1:1");
  });
});
