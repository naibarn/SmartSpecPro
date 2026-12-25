import type { RemotionLayer } from "../remotion/layerTemplateSchemas";

export const editorialFinishes = {
  champagne: {
    label: "Champagne Noir · ทองแชมเปญ",
    design: "jewel",
    ink: "#493223",
    shade: "#100f14",
    light: "#ffe1a0",
    edge: "#af7335",
  },
  opal: {
    label: "Opal · แสงมุก",
    design: "glass",
    ink: "#164353",
    shade: "#30205b",
    light: "#9efaf1",
    edge: "#f39aff",
  },
  ruby: {
    label: "Ruby · ทับทิม",
    design: "silk",
    ink: "#9e183f",
    shade: "#34061e",
    light: "#ffced5",
    edge: "#ff748e",
  },
  volt: {
    label: "Volt · น้ำเงินนีออน",
    design: "speed",
    ink: "#203798",
    shade: "#09123c",
    light: "#ddff58",
    edge: "#5eeaff",
  },
  emerald: {
    label: "Emerald · มรกต",
    design: "jewel",
    ink: "#12574c",
    shade: "#031c22",
    light: "#b3fff0",
    edge: "#32cda5",
  },
  rose: {
    label: "Rose · ชมพูกุหลาบ",
    design: "glass",
    ink: "#8d385f",
    shade: "#39183d",
    light: "#ffdaee",
    edge: "#ffb875",
  },
  indigo: {
    label: "Indigo · ครามเงิน",
    design: "silk",
    ink: "#4042aa",
    shade: "#151434",
    light: "#dbedff",
    edge: "#98a4ff",
  },
  flame: {
    label: "Flame · ส้มเพลิง",
    design: "speed",
    ink: "#9b330f",
    shade: "#2d101b",
    light: "#ffeb97",
    edge: "#ff7740",
  },
} as const;
export type EditorialFinish = keyof typeof editorialFinishes;
export const editorialFinishIds = Object.keys(editorialFinishes) as [
  EditorialFinish,
  ...EditorialFinish[],
];
type Palette = (typeof editorialFinishes)[EditorialFinish];
export const titleDirection = {
  jewel: "กรอบเจียระไนช่วงล่าง ข้อความกึ่งกลาง เส้นแสงกางออกจากกลางภาพ",
  glass: "แผ่นแก้วช่วงบน ข้อความขยายเข้าและดาวกะพริบเบา ๆ",
  silk: "ริบบิ้นโค้งช่วงล่าง ค่อย ๆ เผยคำตามลำดับ",
  speed: "แถบเฉียงช่วงบน เปิดแนวนอนก่อนเน้นข้อความ",
};

// Work in a 960 x 360 title-safe strip within the portrait frame. Use real
// grapheme boundaries so Thai vowels and tone marks stay with the base letter.
function titleLines(copy: string) {
  const segments = Array.from(
    new Intl.Segmenter("th", { granularity: "grapheme" }).segment(copy),
    item => item.segment
  );
  if (segments.length <= 16) return [copy];
  const rows = Math.ceil(segments.length / 16);
  const breaks = new Set(
    Array.from(new Intl.Segmenter("th").segment(copy), item => item.index)
  );
  const lines: string[] = [];
  let offset = 0;
  for (let row = rows; row > 1; row--) {
    const target = Math.ceil(segments.length / row);
    const count =
      [target, target - 1, target + 1, target - 2, target + 2].find(
        n =>
          n <= 16 &&
          segments.length - n <= (row - 1) * 16 &&
          breaks.has(offset + segments.slice(0, n).join("").length)
      ) ?? target;
    const line = segments.splice(0, count).join("");
    offset += line.length;
    lines.push(line.trim());
  }
  return [...lines, segments.join("").trim()];
}

function escapeText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function titleMarkup(copy: string, palette: Palette) {
  const center = palette.design === "jewel" || palette.design === "silk";
  const lines = titleLines(copy);
  const size = Math.min(
    lines.length === 3 ? 67 : 88,
    Math.floor(
      778 /
        Math.max(
          ...lines.map(line =>
            Array.from(
              line.replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/gu, "")
            ).reduce(
              (units, ch) => units + (/[\u0e00-\u0e7f]/u.test(ch) ? 0.74 : 1),
              0
            )
          )
        )
    )
  );
  return lines
    .map((line, i) => {
      const y = 180 + size * (0.32 + (i - (lines.length - 1) / 2) * 1.36);
      return `<text x="${center ? 480 : 84}" y="${y}" text-anchor="${center ? "middle" : "start"}"
      font-family="Noto Sans Thai, Tahoma, sans-serif" font-size="${size}" font-weight="700"
      fill="${i === 0 ? "#fffdf6" : palette.light}">${escapeText(line)}</text>`;
    })
    .join("");
}

function backdrop(finish: EditorialFinish) {
  const { design, ink, shade, light, edge } = editorialFinishes[finish];
  const base = `<defs>
    <linearGradient id="${finish}Ink" x2="1" y2=".65">
      <stop stop-color="${ink}"/><stop offset=".58" stop-color="${shade}"/><stop offset="1" stop-color="${ink}"/>
    </linearGradient>
    <linearGradient id="${finish}Edge">
      <stop stop-color="${edge}"/><stop offset=".27" stop-color="${light}"/><stop offset=".45" stop-color="${edge}"/><stop offset=".72" stop-color="#fff7e5"/><stop offset="1" stop-color="${edge}"/>
    </linearGradient>
  </defs>`;
  const surface = `fill="url(#${finish}Ink)" fill-opacity=".94" stroke="url(#${finish}Edge)" stroke-width="4"`;
  const shapes = {
    jewel: `
      <path d="M60 20H900L944 64V296L900 340H60L16 296V64Z" ${surface}/>
      <path d="M68 32H892L932 72V288L892 328H68L28 288V72Z" stroke="${light}" stroke-opacity=".54" stroke-width="2" fill="none"/>
      <path d="M4 180L42 142L80 180L42 218ZM880 180L918 142L956 180L918 218Z" stroke="${light}" fill="${shade}" stroke-width="3"/>
      <path d="M42 162L51 180L42 198L33 180ZM918 162L927 180L918 198L909 180Z" fill="${light}"/>`,
    glass: `
      <rect x="14" y="20" width="932" height="320" rx="66" ${surface}/>
      <path d="M16 86Q16 22 80 22H722Q432 40 16 193Z" fill="#ffffff" opacity=".09"/>
      <path d="M668 338Q838 314 944 138V272Q944 338 878 338Z" fill="${edge}" opacity=".14"/>
      <rect x="40" y="109" width="9" height="142" rx="5" fill="${light}"/>
      <path d="M778 338Q889 279 944 182M704 338Q874 303 944 116" fill="none" stroke="${edge}" stroke-opacity=".58" stroke-width="3"/>`,
    silk: `
      <path d="M12 48C300 -40 658 102 948 16V312C640 410 302 244 12 344Z" fill="${edge}"/>
      <path d="M12 12C284 105 676 -38 948 52V348C670 255 292 400 12 308Z" ${surface}/>
      <path d="M14 17Q150 53 346 45Q124 59 14 154ZM946 344Q832 304 608 316Q820 300 946 212Z" fill="${light}" opacity=".24"/>`,
    speed: `
      <path d="M62 46H958L878 338H4Z" fill="${edge}"/>
      <path d="M80 20H952L880 320H8Z" ${surface}/>
      <path d="M84 24H710L64 106Z" fill="white" opacity=".13"/>
      <path d="M65 36L6 276M42 52L10 182" stroke="${light}" stroke-width="10"/>`,
  };
  return base + shapes[design];
}

function accent(palette: Palette) {
  const { design, light } = palette;
  const ornaments = {
    jewel:
      '<path fill="currentColor" d="M116 20L444 17L462 20L444 23ZM844 20L516 17L498 20L516 23ZM480 0L485 15L504 20L485 25L480 40L475 25L456 20L475 15Z M306 340L480 336L654 340L480 344Z"/>',
    glass:
      '<path fill="#fcf5ff" d="M859 0Q862 43 905 46Q862 49 859 92Q856 49 813 46Q856 43 859 0ZM914 58L919 73L934 78L919 83L914 98L909 83L894 78L909 73Z"/><circle cx="789" cy="42" r="7" fill="currentColor"/>',
    silk: '<path d="M20 288C270 390 662 244 940 332M20 28C272 118 682 -24 940 74" stroke="currentColor" stroke-width="4" fill="none"/>',
    speed:
      '<path d="M620 12H818L810 42H612ZM832 12H864L856 42H824ZM876 12H896L888 42H868ZM136 301H362L356 326H130Z" fill="currentColor"/>',
  };
  return `<g color="${light}">${ornaments[design]}</g>`;
}

export function buildEditorialTitles(
  words: string[],
  finish: EditorialFinish,
  totalFrames: number,
  fps: number
): RemotionLayer[] {
  const palette = editorialFinishes[finish];
  const { design } = palette;
  const lower = design === "jewel" || design === "silk";
  const layers: RemotionLayer[] = [];
  // Share the frame and ornament across cues to keep multi-shot renders
  // within the 40-layer budget. Only the headlines change with speech.
  const add = (
    part: string,
    start: number,
    end: number,
    delay: number,
    animation: "popIn" | "fadeIn" | "drawPath" | "pulse",
    markup: string,
    zIndex: number
  ) => {
    const offset = Math.min(
      Math.round(delay * fps),
      Math.floor((end - start) / 4)
    );
    layers.push({
      id: `editorial_${finish}_${part}`,
      type: "svg",
      startFrame: start + offset,
      durationFrames: end - start - offset,
      x: 6,
      y: lower ? 64 : 15,
      width: 88,
      height: 18.5625,
      rotationDeg: 0,
      opacity: 1,
      zIndex,
      animation,
      markup: `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 960 360">${markup}</svg>`,
    });
  };
  add(
    "plate",
    0,
    totalFrames,
    0,
    design === "speed" ? "drawPath" : design === "jewel" ? "popIn" : "fadeIn",
    backdrop(finish),
    7
  );
  words.forEach((word, index) => {
    const start = Math.floor((index * totalFrames) / words.length);
    const end = Math.floor(((index + 1) * totalFrames) / words.length);
    add(
      `copy_${index}`,
      start,
      end,
      index === 0 ? 0.12 : 0,
      lower ? "fadeIn" : "popIn",
      titleMarkup(word, palette),
      8
    );
  });
  add(
    "accent",
    0,
    totalFrames,
    0.26,
    design === "glass" ? "pulse" : "drawPath",
    accent(palette),
    9
  );
  return layers;
}
