import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getStaticModelById } from "../modelRegistry";
import { calculateCreditCost } from "../pricingCalculator";

const repoRoot = path.resolve(import.meta.dirname, "../../../../../");
const webRoot = path.join(repoRoot, "apps/web");
const seedPath = path.join(webRoot, "scripts/seed-media-models-kie-ai.ts");
const migrationPath = path.join(
  webRoot,
  "drizzle/0480_google_banana_3_media_model.sql"
);
const journalPath = path.join(webRoot, "drizzle/meta/_journal.json");
const aspectRatios = [
  "auto",
  "1:1",
  "1:4",
  "1:8",
  "2:3",
  "3:2",
  "3:4",
  "4:1",
  "4:3",
  "4:5",
  "5:4",
  "8:1",
  "9:16",
  "16:9",
  "21:9",
];

function getInputField(
  model: NonNullable<ReturnType<typeof getStaticModelById>>,
  key: string
) {
  const fields = (model.configJson?.inputFields ?? []) as Array<
    Record<string, unknown>
  >;
  return fields.find(field => field.key === key);
}

describe("Google Banana 3 Kie media model", () => {
  it("declares the Kie task contract, 14 reference images, and supported output options", () => {
    const model = getStaticModelById("google-banana-3");

    expect(model).toMatchObject({
      id: "google-banana-3",
      name: "Google Banana 3",
      type: "image",
      provider: "kie.ai",
      creditCost: 20,
      aspectRatios,
      sizes: ["1K", "2K", "4K", "8K"],
      configJson: expect.objectContaining({
        apiEndpoint: "/api/v1/jobs/createTask",
        apiPayloadFormat: "market",
        kieModelId: "nano-banana-3",
        maxPromptLength: 20_000,
        supportsReferenceImages: true,
        maxReferenceImages: 14,
        reference_image_input_key: "image_input",
      }),
    });

    expect(getInputField(model!, "image_input")).toMatchObject({
      type: "image_urls",
      maxItems: 14,
    });
    expect(getInputField(model!, "resolution")).toMatchObject({
      type: "select",
      default: "1K",
      affectsPricing: true,
      options: ["1K", "2K", "4K", "8K"].map(value => ({ value, label: value })),
    });
    expect(getInputField(model!, "background")).toMatchObject({
      type: "select",
      default: "auto",
      options: [
        { value: "auto", label: "Auto" },
        { value: "transparent", label: "Transparent" },
        { value: "opaque", label: "Opaque" },
      ],
    });
  });

  it("calculates SmartAIHub prices from Kie.ai's four resolution tiers", () => {
    const model = getStaticModelById("google-banana-3");

    expect(model).toBeDefined();
    expect(calculateCreditCost(model!, { resolution: "1K" })).toBe(20);
    expect(calculateCreditCost(model!, { resolution: "2K" })).toBe(30);
    expect(calculateCreditCost(model!, { resolution: "4K" })).toBe(45);
    expect(calculateCreditCost(model!, { resolution: "8K" })).toBe(90);
    expect(calculateCreditCost(model!, {})).toBe(20);
  });

  it("keeps the seed, migration, and Drizzle journal aligned", () => {
    const seed = fs.readFileSync(seedPath, "utf8");
    const migration = fs.readFileSync(migrationPath, "utf8");
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
      entries: Array<{ idx: number; tag: string }>;
    };

    expect(
      journal.entries.some(
        entry =>
          entry.idx === 480 && entry.tag === "0480_google_banana_3_media_model"
      )
    ).toBe(true);
    expect(seed).toContain('modelId: "google-banana-3"');
    expect(seed).toContain('kieModelId: "nano-banana-3"');
    expect(migration).toContain("'google-banana-3'");
    expect(migration).toContain('"kieModelId": "nano-banana-3"');
    expect(migration).toContain('"maxReferenceImages": 14');
    expect(migration).toContain(
      '"pricingTiers": { "default": 20, "1K": 20, "2K": 30, "4K": 45, "8K": 90 }'
    );
    expect(migration).toContain('ON CONFLICT ("modelId") DO UPDATE');
    expect(migration).not.toMatch(/\bDELETE\s+FROM\s+"media_models"/i);
  });
});
