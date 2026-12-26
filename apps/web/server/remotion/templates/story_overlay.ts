import { storyOverlayParamsSchema } from "../../../shared/marketplaceAutoReview/storyOverlays";
import type { RemotionLayer } from "../../../shared/remotion/layerTemplateSchemas";
import type { TemplateBuildContext } from "../../services/videoProjectCompiler";

// One transparent, frame-addressable layer per shot. CSS variables are numeric
// functions of Remotion time, never browser timers, script or external assets.
const clock = "var(--remotion-progress, .8)";
const sequence = (count: number, draw: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => draw(index)).join("");

function reveal(at: number, content: string, dx = 0, dy = 24) {
  return `<g style="--t:clamp(0, (${clock} - ${at}) / .17, 1); --r:calc((1 - var(--t)) * (1 - var(--t)) * (1 - var(--t))); opacity:var(--t); transform:translate(calc(${dx}px * var(--r)),calc(${dy}px * var(--r)))">${content}</g>`;
}

function trace(path: string, color: string, at: number, width = 7) {
  return `<path d="${path}" pathLength="1" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-dasharray="1" style="stroke-dashoffset:clamp(0, 1 - (${clock} - ${at}) / .32, 1)"/>`;
}

function text(
  value: string,
  x: number,
  y: number,
  width: number,
  size: number,
  color: string,
  anchor = "middle"
) {
  const units = Array.from(value.replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/gu, "")).reduce(
    (sum, char) => sum + (/[0-9.,%]/.test(char) ? 0.67 : /[\u0e00-\u0e7f]/u.test(char) ? 0.78 : 1.05),
    0
  );
  const fontSize = Math.min(size, Math.floor(width / Math.max(1, units)));
  const copy = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}" font-size="${fontSize}" font-weight="700">${copy}</text>`;
}

export function buildStoryOverlay(params: unknown, ctx: TemplateBuildContext): RemotionLayer[] {
  const { preset, lines, placement, side } = storyOverlayParamsSchema.parse(params);
  const lower = placement === "lower";
  const ink = lower ? "#0b172a" : "#24142f";
  const accent = lower ? "#60efda" : "#ffbb71";
  const light = lower ? "#b9d9ff" : "#ffd3ed";
  const white = "#fffdf8";
  const panel = (x: number, y: number, w: number, h: number, radius = 30, color = ink) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${color}" fill-opacity=".96" stroke="${light}" stroke-opacity=".32" stroke-width="2"/>`;
  const dot = (x: number, y: number, r: number, color = accent) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;
  const [first, second] = lines;
  let art = "";
  switch (preset) {
    case "quiz":
      art =
        reveal(
          0,
          panel(32, 38, 896, 128, 64) +
            dot(100, 102, 44) +
            text("?", 100, 124, 70, 66, ink) +
            text(first, 514, 120, 676, 54, white)
        ) +
        trace("M168 164 H800", accent, 0.1, 6) +
        reveal(0.44, panel(100, 188, 760, 132, 30, accent) + text(second, 480, 275, 686, 64, ink), 0, 48);
      break;
    case "countdown":
      // Three beats, not seconds. Keep the result on screen for half the shot.
      art =
        `<g style="opacity:clamp(0, (.46 - ${clock}) * 25, 1)">
        ${dot(480, 180, 143, ink)}
        ${trace("M480 48 A132 132 0 1 1 479.9 48", accent, 0.06, 12)}
        ${sequence(3, i => {
          const t = `(${clock} - ${i * 0.14})`;
          return `<g style="opacity:clamp(0, min(${t}, .14 - ${t}) * 60, 1); transform-origin:center; transform:scale(calc(1.15 - clamp(0, ${t} * 2, .28)))">${text(String(3 - i), 480, 243, 240, 184, white)}</g>`;
        })}
      </g>` + reveal(0.42, panel(40, 86, 880, 188, 94, accent) + text(first, 480, 206, 762, 76, ink), 0, 52);
      break;
    case "pointer": {
      const right = side === "right";
      const x = right ? 820 : 140;
      const y = lower ? 62 : 298;
      const labelY = lower ? 268 : 92;
      const labelX = right ? 302 : 658;
      art =
        dot(x, y, 22, ink) +
        dot(x, y, 13) +
        `<circle cx="${x}" cy="${y}" r="36" stroke="${accent}" fill="none" stroke-width="5" style="transform-origin:${x}px ${y}px; transform:scale(calc(1 + .24 * sin(${clock} * 36rad)))"/>` +
        trace(`M${x} ${y} L${right ? 654 : 306} ${labelY} H${labelX}`, accent, 0.02) +
        reveal(
          0.22,
          panel(labelX - 280, labelY - 66, 560, 132) + text(first, labelX, labelY + 20, 502, 56, white),
          right ? -48 : 48,
          0
        );
      break;
    }
    case "speaker":
      art =
        reveal(0, panel(22, 98, 850, 194, 12) + panel(22, 98, 16, 194, 8, accent), -100, 0) +
        reveal(0.08, text(first, 86, second ? 190 : 218, 748, 72, white, "start"), -50, 0) +
        trace("M40 292 H780 L820 252", accent, 0.09, 4) +
        (second ? reveal(0.22, text(second, 86, 252, 660, 42, accent, "start")) : "");
      break;
    case "timeline":
    case "route": {
      const map = preset === "route";
      const step = lines.length === 2 ? 510 : 310;
      const left = 480 - ((lines.length - 1) * step) / 2;
      art = panel(10, 28, 940, 304);
      if (map) {
        art += `<g fill="none" stroke="${light}" stroke-width="4" opacity=".13">
          <path d="M34 90 L260 160 360 40 M170 314 L400 130 660 250 925 92 M525 40 L850 306 M500 320 L675 40 M60 300 L160 45"/>
          <path d="M26 240 Q190 60 445 173 T933 190" stroke-width="20"/></g>`;
      }
      lines.forEach((line, i) => {
        const x = left + step * i;
        const y = map && i === 1 ? 133 : 190;
        const at = 0.05 + i * 0.23;
        if (i) {
          const prevY = map && i === 2 ? 133 : 190;
          art += trace(
            map
              ? `M${x - step} ${prevY} C${x - step / 2} 36 ${x - step / 2} 240 ${x} ${y}`
              : `M${x - step} 190 H${x}`,
            accent,
            at - 0.19
          );
        }
        art += reveal(
          at,
          map
            ? `<g transform="translate(${x} ${y})"><path d="M0 0 Q-32 -36 -32 -52 A32 32 0 1 1 32 -52 Q32 -36 0 0" fill="${accent}"/>${dot(0, -52, 12, ink)}</g>`
            : dot(x, y, 21) +
                dot(x, y, 10, ink) +
                text(String(i + 1).padStart(2, "0"), x, 146, 140, 68, accent),
          0,
          -38
        );
        art += reveal(at + 0.06, text(line, x, y + 76, Math.min(392, step - 28), 46, white));
      });
      break;
    }
    case "orbit":
    case "bloom": {
      const flower = preset === "bloom";
      const cx = flower ? 192 : 480;
      art = panel(16, 58, 928, 244, 122);
      const petals = sequence(flower ? 18 : 5, i => {
        const angle = flower ? i * 20 : i * 36;
        const color = i % 2 ? accent : light;
        const unfurl = flower
          ? ` style="transform:scaleY(clamp(.04, (${clock} - ${i * 0.012}) * 4, 1))"`
          : "";
        return `<g transform="rotate(${angle})"><g${unfurl}><ellipse cx="0" cy="${flower ? -70 : 0}" rx="${flower ? 34 : 158}" ry="${flower ? 85 : 65}" stroke="${color}" stroke-width="3" fill="${color}" fill-opacity=".04" stroke-opacity=".75"/>${dot(flower ? 0 : 158, flower ? -155 : 0, 6, color)}</g></g>`;
      });
      art += `<g transform="translate(${cx} 180)"><g style="transform:rotate(calc(${clock} * 150deg)) scale(clamp(.1, ${clock} * 3, 1))">${petals}</g></g>`;
      art += flower ? dot(cx, 180, 26, white) : panel(116, 119, 728, 122, 61);
      art += reveal(0.14, text(first, flower ? 636 : 480, 205, flower ? 522 : 674, 68, white));
      break;
    }
    case "equation":
    case "stack":
    case "checklist": {
      const math = preset === "equation";
      const check = preset === "checklist";
      if (math || check) art = panel(32, 10, 896, 340);
      lines.forEach((line, i) => {
        const y = 180 + (i - (lines.length - 1) / 2) * 104;
        const last = i === lines.length - 1;
        const at = i * 0.21;
        if (check) {
          art += reveal(at, panel(80, y - 30, 60, 60, 14) + text(line, 174, y + 18, 700, 50, white, "start"));
          art += trace(`M92 ${y} l14 14 25 -30`, accent, at + 0.05, 9);
        } else if (math) {
          art += reveal(at, text(line, 480, y + 20, 780, 62, last ? accent : white), -32, 0);
          if (last) art += trace(`M205 ${y + 38} h550`, accent, at + 0.03, 4);
        } else {
          const x = 460 + (i % 2 ? 64 : -24);
          art += reveal(
            at,
            panel(x - 392, y - 49, 784, 98, 18, last ? accent : ink) +
              text(line, x, y + 23, 730, 68, last ? ink : white),
            i % 2 ? 124 : -124,
            0
          );
        }
      });
      break;
    }
    case "gauge": {
      const portion = parseFloat(first) / 100;
      art =
        panel(10, 20, 940, 320, 160) +
        `<circle cx="184" cy="180" r="120" stroke="${light}" stroke-opacity=".2" stroke-width="21" fill="none"/>
          <circle cx="184" cy="180" r="120" transform="rotate(-90 184 180)" pathLength="1" stroke="${accent}" stroke-width="21" fill="none" stroke-dasharray="1" style="stroke-dashoffset:calc(1 - ${portion} * clamp(0, ${clock} * 2, 1))"/>` +
        reveal(0.16, text(first, 184, 199, 208, 62, white)) +
        reveal(0.24, text(second, 610, 200, 494, 62, white), 70, 0);
      break;
    }
    case "sms":
      lines.forEach((line, i) => {
        const right = i % 2 === 1;
        const x = right ? 252 : 8;
        const y = 180 + (i - (lines.length - 1) / 2) * 112;
        const fill = right ? accent : ink;
        art += reveal(
          i * 0.25,
          panel(x, y - 49, 700, 98, 46, fill) +
            `<path d="M${x + (right ? 650 : 50)} ${y + 45} l${right ? 48 : -48} 6 12 -30" fill="${fill}"/>` +
            text(line, x + 350, y + 17, 626, 48, right ? ink : white),
          right ? 85 : -85,
          18
        );
      });
      break;
    case "ticket":
      art =
        reveal(0, panel(24, 68, 500, 224, 32) + text(first, 276, 198, 442, 52, white), -80, 0) +
        reveal(0.18, panel(516, 68, 420, 224, 32, accent) + text(second, 727, 206, 368, 74, ink), 110, 0) +
        reveal(0.3, `<path d="M520 90 V270" stroke="${white}" stroke-dasharray="10 10" stroke-width="5"/>`) +
        `<g style="transform:translateX(calc(24px * clamp(0, (${clock} - .48) * 5, 1)))">${sequence(8, i => dot(518, 103 + i * 22, 6, ink))}</g>`;
      break;
    case "measure":
      art =
        panel(10, 16, 940, 328) +
        reveal(
          0,
          panel(90, 62, 418, 164, 14) +
            `<path d="M90 111 H508 M259 63 V128 L299 105 339 128 V63" fill="none" stroke="${light}" stroke-width="4" opacity=".72"/>`
        ) +
        trace(
          "M90 246 V278 M90 262 H508 M508 246 V278 M526 62 H560 M544 62 V226 M526 226 H560",
          accent,
          0.04,
          5
        ) +
        reveal(0.22, text(first, 299, 312, 420, 42, white)) +
        reveal(0.32, text(second, 742, 160, 336, 44, white));
      break;
  }
  const { fps, durationMs } = ctx.format;
  return [
    {
      id: `story_overlay_${preset}`,
      type: "svg",
      animation: "fadeIn",
      startFrame: 0,
      durationFrames: Math.max(1, Math.round((durationMs * fps) / 1000)),
      x: 6,
      y: preset === "pointer" ? (lower ? 54 : 21) : lower ? 63 : 12,
      width: 88,
      height: 18.5625,
      rotationDeg: 0,
      opacity: 1,
      zIndex: 8,
      markup: `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 960 360" font-family="Noto Sans Thai, Tahoma, sans-serif" style="opacity:clamp(0, (1 - ${clock}) * 12, 1)">${art}</svg>`,
    },
  ];
}
