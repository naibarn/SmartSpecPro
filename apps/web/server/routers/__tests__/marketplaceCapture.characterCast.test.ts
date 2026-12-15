/**
 * Marketplace Auto Review — creation-time drama casting (planning/
 * marketplace-flexible-shots-and-creation-casting/plan.md, W2). Router input
 * contract for the top-level `characterCast` field on `startAutoReview`
 * (mirrors `marketplaceCapture.motionDirection.test.ts`'s technique).
 */
import { describe, it, expect, vi } from "vitest";
import { MARKETPLACE_CHARACTER_CAST_MAX } from "../../../shared/hyperframes/characterCast";

vi.hoisted(() => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    process.env.JWT_SECRET = "test-jwt-secret-for-marketplace-capture-router";
  }
});

vi.mock("../../db", () => ({ getDb: vi.fn(async () => null) }));

import { marketplaceCaptureRouter } from "../marketplaceCapture";

function startAutoReviewInputSchema() {
  const proc = (
    marketplaceCaptureRouter as unknown as {
      _def: {
        procedures: Record<
          string,
          { _def: { inputs: Array<{ safeParse: (v: unknown) => unknown }> } }
        >;
      };
    }
  )._def.procedures.startAutoReview;
  const schema = proc._def.inputs[0] as {
    safeParse: (v: unknown) => {
      success: boolean;
      data?: {
        characterCast?: Array<{
          characterName: string;
          characterRole?: "host" | "guest";
          portraitAssetId?: string;
          url?: string;
        }>;
        referenceAnchors?: Record<string, unknown> | null;
      };
      error?: unknown;
    };
  };
  return schema;
}

function validStartInput(overrides: Record<string, unknown> = {}) {
  return {
    productId: "prod_1",
    outputMode: "full_video",
    frameStrategy: "auto",
    audioStrategy: "auto",
    shotCount: 7,
    overlayTextMode: "no_text",
    imageModel: "test-image-model",
    ...overrides,
  };
}

describe("startAutoReview characterCast input contract", () => {
  const schema = startAutoReviewInputSchema();

  it("accepts an absent characterCast (optional, byte-compatible)", () => {
    const result = schema.safeParse(validStartInput());
    expect(result.success).toBe(true);
    expect(result.data?.characterCast).toBeUndefined();
  });

  it("accepts a productless Visual Entertainment request without a product image", () => {
    const result = schema.safeParse(validStartInput({
      productId: "N/A",
      frameStrategy: "sequential_shot_storyboard",
      audioStrategy: "silent",
      imageModel: "google-banana-3",
      referenceAnchors: {
        schemaVersion: 2,
        contentMode: "visual_entertainment",
        shotCount: 2,
      },
    }));

    expect(result.success).toBe(true);
    expect(result.data?.referenceAnchors).not.toHaveProperty("productImageUrl");
  });

  it("accepts a single-cast entry resolved via portraitAssetId", () => {
    const result = schema.safeParse(validStartInput({
      characterCast: [
        { characterName: "ไอริณ", portraitAssetId: "42" },
      ],
    }));
    expect(result.success).toBe(true);
    expect(result.data?.characterCast).toHaveLength(1);
    expect(result.data?.characterCast?.[0].characterName).toBe("ไอริณ");
  });

  it("accepts two cast entries (host + guest) resolved via url", () => {
    const result = schema.safeParse(validStartInput({
      characterCast: [
        {
          characterName: "ไอริณ",
          characterRole: "host",
          url: "https://cdn.example.com/irin.png",
        },
        {
          characterName: "ธนกร",
          characterRole: "guest",
          url: "https://cdn.example.com/thanakorn.png",
        },
      ],
    }));
    expect(result.success).toBe(true);
    expect(result.data?.characterCast).toHaveLength(2);
  });

  /* Roster widened 2 -> 4 by `planning/marketplace-four-character-cast/plan.md`
     P1: two speaking leads plus up to two supporting characters, VD-picked and
     self-uploaded counted together. */
  it("accepts a full 4-entry roster", () => {
    const result = schema.safeParse(validStartInput({
      characterCast: [
        { characterName: "A", url: "https://cdn.example.com/a.png" },
        { characterName: "B", url: "https://cdn.example.com/b.png" },
        {
          characterName: "C",
          characterRole: "support",
          url: "https://cdn.example.com/c.png",
        },
        {
          characterName: "น้องปุย",
          characterRole: "support",
          depictsMinor: true,
          url: "https://cdn.example.com/d.png",
        },
      ],
    }));
    expect(result.success).toBe(true);
    expect(result.data?.characterCast).toHaveLength(4);
  });

  it("rejects a cast roster larger than the configured limit", () => {
    const result = schema.safeParse(validStartInput({
      characterCast: Array.from(
        { length: MARKETPLACE_CHARACTER_CAST_MAX + 1 },
        (_, index) => ({
          characterName: `Cast ${index + 1}`,
          url: `https://cdn.example.com/${index + 1}.png`,
        })
      ),
    }));
    expect(result.success).toBe(false);
  });

  it("rejects a cast entry with neither url nor portraitAssetId", () => {
    const result = schema.safeParse(validStartInput({
      characterCast: [{ characterName: "ไม่มีรูป" }],
    }));
    expect(result.success).toBe(false);
  });

  it("rejects a cast entry with an empty characterName", () => {
    const result = schema.safeParse(validStartInput({
      characterCast: [
        { characterName: "", url: "https://cdn.example.com/a.png" },
      ],
    }));
    expect(result.success).toBe(false);
  });
});
