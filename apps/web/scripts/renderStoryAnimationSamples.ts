// Regenerate with pnpm exec tsx scripts/renderStoryAnimationSamples.ts in apps/web.
// Only fixed demonstration copy enters these public thumbnails.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { buildStoryOverlay } from "../server/remotion/templates/story_overlay";
import { buildEditorialTitles, editorialFinishIds } from "../shared/marketplaceAutoReview/editorialTitles";
import type { RemotionLayer } from "../shared/remotion/layerTemplateSchemas";
import { examples } from "./storyOverlayExamples";

const directory = join(import.meta.dirname, "../client/public/images/story-animations");
const frame = (body: string) =>
  `<svg viewBox="0 0 960 360" width="100%" height="100%" font-family="Noto Sans Thai, sans-serif" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
const label = (x: number, y: number, copy: string, size = 62, color = "#fff") =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-size="${size}" font-weight="700" fill="${color}">${copy}</text>`;
const box = (x: number, y: number, w: number, h: number, color: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="30" fill="${color}"/>`;
const chat = (color: string) =>
  box(58, 32, 548, 132, "#27354d") +
  label(332, 118, "มีสีอะไรบ้าง?") +
  box(408, 192, 494, 132, color) +
  label(655, 280, "สีฟ้าค่ะ");

// AI directions can yield different templates. These are illustrations of
// the prompt, including the asset-dependent before/after direction.
const concepts = {
  imessage: chat("#2f82f6"),
  whatsapp: chat("#1b8f65"),
  cards: ["เบา", "พกง่าย", "ล้างง่าย"]
    .map(
      (copy, i) =>
        box(22 + i * 312, 40, 290, 280, "#26354b") +
        label(167 + i * 312, 151, "✦", 88, "#88ffec") +
        label(167 + i * 312, 264, copy)
    )
    .join(""),
  steps:
    `<circle cx="176" cy="180" r="79" fill="#91f4e4"/>` +
    label(176, 212, "1", 94, "#14273a") +
    label(552, 211, "เปิดฝากล่อง", 82),
  compare:
    box(32, 32, 438, 296, "#304057") +
    box(490, 32, 438, 296, "#166763") +
    label(250, 208, "ก่อน", 88) +
    label(710, 208, "หลัง", 88),
  keywords: label(480, 222, "พกง่าย", 132, "#fef08a"),
  review: label(480, 138, "★★★★★", 80, "#fbbf24") + label(480, 265, "“ชอบสีนี้มาก”", 82),
  end: box(126, 96, 708, 168, "#e9d5a5") + label(480, 209, "ดูรายละเอียด", 76, "#2e1d11"),
  flow:
    box(20, 95, 320, 170, "#1b635e") +
    box(620, 95, 320, 170, "#285795") +
    label(180, 205, "ต้นทาง") +
    label(480, 207, "→", 110) +
    label(780, 205, "ปลายทาง"),
  chart: [90, 180, 130, 280, 222]
    .map((h, i) => box(88 + i * 162, 320 - h, 128, h, i === 3 ? "#60efda" : "#6195ef"))
    .join(""),
  particles:
    Array.from(
      { length: 64 },
      (_, i) =>
        `<circle cx="${(i * 107) % 940}" cy="${(i * i * 13) % 354}" r="${3 + (i % 8)}" fill="${i % 2 ? "#afd8ff" : "#ffd396"}"/>`
    ).join("") + label(480, 208, "ประกาย", 80),
  sphere: `<defs><radialGradient id="orb"><stop stop-color="#f0fbff"/><stop offset=".52" stop-color="#56c8ff"/><stop offset="1" stop-color="#3087fe" stop-opacity="0"/></radialGradient></defs><circle cx="480" cy="180" r="180" fill="url(#orb)"/>`,
};

async function renderSamples() {
  await mkdir(directory, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 180 } });
    const write = async (name: string, layers: RemotionLayer[] | string) => {
      const artwork =
        typeof layers === "string"
          ? layers
          : layers
              .map(layer => {
                if (layer.type !== "svg") throw new Error("Expected SVG artwork");
                return layer.markup;
              })
              .join("");
      await page.setContent(
        `<style>body{margin:0;background:linear-gradient(125deg,#11233f,#070915);--remotion-progress:.78}svg{position:absolute;inset:0}</style>${artwork}`
      );
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await sharp(await page.screenshot())
        .webp({ quality: 88 })
        .toFile(join(directory, name + ".webp"));
    };
    for (const [preset, lines] of Object.entries(examples)) {
      await write(
        preset,
        buildStoryOverlay(
          { preset, lines, placement: "lower" },
          {
            format: { width: 1080, height: 1920, durationMs: 4000, fps: 30 },
            brandKit: null,
            assetResolver: {
              url: () => {
                throw new Error("No media in samples");
              },
              sha256: () => undefined,
            },
          }
        )
      );
    }
    for (const finish of editorialFinishIds) {
      await write(finish, buildEditorialTitles(["ช่วงเวลาพิเศษ"], finish, 120, 30));
    }
    for (const [key, art] of Object.entries(concepts)) {
      await write(key, frame(art));
    }
  } finally {
    await browser.close();
  }
}
void renderSamples();
