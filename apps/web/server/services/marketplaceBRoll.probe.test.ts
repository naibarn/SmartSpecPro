import { execFileSync, spawnSync } from "node:child_process";
import { expect, it, vi } from "vitest";
import { validateBRoll } from "./marketplaceBRoll";
vi.mock("../storage", () => ({}));
vi.mock("./mediaAssetService", () => ({}));
const installed = ["ffmpeg", "ffprobe"].every(
  tool => spawnSync(tool, ["-version"]).status === 0
);
it.skipIf(!installed)(
  "accepts real MP4 through 30 seconds and rejects longer video and audio-only containers",
  async () => {
    const sample = (seconds: number, audio = false) =>
      execFileSync("ffmpeg", [
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        audio ? "anullsrc" : "color=size=64x64:rate=1",
        "-t",
        String(seconds),
        ...(audio ? ["-c:a", "aac"] : ["-c:v", "libx264", "-threads", "1"]),
        "-movflags",
        "frag_keyframe+empty_moov",
        "-f",
        "mp4",
        "pipe:1",
      ]);
    expect((await validateBRoll(sample(30), "video/mp4")).extension).toBe(
      "mp4"
    );
    await expect(validateBRoll(sample(31), "video/mp4")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      validateBRoll(sample(1, true), "video/mp4")
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
);
