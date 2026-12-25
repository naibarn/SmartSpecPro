import { createHash } from "node:crypto";

export const SOCIAL_ANALYTICS_CSV_MAX_BYTES = 5 * 1024 * 1024;
export const SOCIAL_ANALYTICS_CSV_MAX_ROWS = 10_000;
const MAX_COLUMNS = 200;
const MAX_CELL_LENGTH = 10_000;

export type CsvMetric = {
  canonicalName:
    | "eligible_starts"
    | "starts_reached_3_seconds"
    | "views"
    | "impressions"
    | "reach"
    | "engagements"
    | "reactions"
    | "comments"
    | "shares"
    | "saves"
    | "watch_time"
    | "average_watch_time"
    | "follows"
    | "revenue"
    | "content_monetization_revenue"
    | "duration";
  rawHeader: string;
  rawValue: string;
  value: number | null;
  unit: string;
  period: string;
  status: "available" | "missing" | "invalid";
};

export type ParsedSocialAnalyticsCsvRow = {
  rowNumber: number;
  duplicateOfRowNumber: number | null;
  postId: string | null;
  pageId: string | null;
  pageName: string | null;
  videoId: string | null;
  permalink: string | null;
  publishedAtRaw: string | null;
  publishedAt: string | null;
  contentText: string | null;
  observedAtRaw: string | null;
  observedAt: string | null;
  contentType: string | null;
  metrics: Record<string, CsvMetric>;
  rawValues: Record<string, string>;
  invalidFields: string[];
};

export type ParsedSocialAnalyticsCsv = {
  fileDigest: string;
  headers: string[];
  rows: ParsedSocialAnalyticsCsvRow[];
  rejectedRows: Array<{ rowNumber: number; reason: string }>;
};

type CsvColumnKind =
  | "postId"
  | "pageId"
  | "pageName"
  | "videoId"
  | "permalink"
  | "publishedAt"
  | "publishedDate"
  | "publishedTime"
  | "contentText"
  | "observedAt"
  | "contentType"
  | "metric";

type CsvColumn = {
  header: string;
  normalized: string;
  key: string;
  kind: CsvColumnKind;
  metricName?: CsvMetric["canonicalName"];
};

function parseCsvRecords(csvText: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let afterQuote = false;
  const text = csvText.replace(/^\uFEFF/, "");

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"') {
      if (field.length > 0 || afterQuote) {
        throw new Error("SOCIAL_ANALYTICS_CSV_MALFORMED_QUOTE");
      }
      quoted = true;
      continue;
    }
    if (
      afterQuote &&
      character !== "," &&
      character !== "\r" &&
      character !== "\n"
    ) {
      if (!/\s/u.test(character)) {
        throw new Error("SOCIAL_ANALYTICS_CSV_TRAILING_QUOTE_DATA");
      }
      continue;
    }
    afterQuote = false;

    if (character === ",") {
      row.push(field);
      field = "";
      if (row.length >= MAX_COLUMNS) {
        throw new Error("SOCIAL_ANALYTICS_CSV_TOO_MANY_COLUMNS");
      }
      continue;
    }
    if (character === "\r" || character === "\n") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      field = "";
      if (row.some(value => value.length > MAX_CELL_LENGTH)) {
        throw new Error("SOCIAL_ANALYTICS_CSV_CELL_TOO_LARGE");
      }
      if (row.some(value => value.trim().length > 0)) records.push(row);
      row = [];
      if (records.length > SOCIAL_ANALYTICS_CSV_MAX_ROWS + 1) {
        throw new Error("SOCIAL_ANALYTICS_CSV_TOO_MANY_ROWS");
      }
      continue;
    }
    field += character;
  }

  if (quoted) throw new Error("SOCIAL_ANALYTICS_CSV_UNCLOSED_QUOTE");
  if (
    field.length > MAX_CELL_LENGTH ||
    row.some(value => value.length > MAX_CELL_LENGTH)
  ) {
    throw new Error("SOCIAL_ANALYTICS_CSV_CELL_TOO_LARGE");
  }
  row.push(field);
  if (row.some(value => value.trim().length > 0)) records.push(row);
  if (records.length > SOCIAL_ANALYTICS_CSV_MAX_ROWS + 1) {
    throw new Error("SOCIAL_ANALYTICS_CSV_TOO_MANY_ROWS");
  }
  return records;
}

function normalizedHeader(header: string): string {
  return header
    .normalize("NFC")
    .replace(/\p{Script=Latin}+/gu, value =>
      value.normalize("NFKD").replace(/[\u0300-\u036f]/gu, "")
    )
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/gu, "");
}

const HEADER_ALIASES: Record<Exclude<CsvColumnKind, "metric">, Set<string>> = {
  postId: new Set([
    "post_id",
    "postid",
    "facebook_post_id",
    "content_id",
    "content_post_id",
    "id_โพสต์",
    "รหัสโพสต์",
  ]),
  pageId: new Set([
    "page_id",
    "pageid",
    "facebook_page_id",
    "id_เพจ",
    "รหัสเพจ",
  ]),
  pageName: new Set(["page_name", "pagename", "ชื่อเพจ"]),
  videoId: new Set(["video_id", "videoid", "facebook_video_id"]),
  permalink: new Set([
    "permalink",
    "permalink_url",
    "post_permalink",
    "post_url",
    "post_link",
    "link",
    "ลิงก์ถาวร",
    "ลิงค์ถาวร",
  ]),
  publishedAt: new Set([
    "published_at",
    "publish_datetime",
    "post_publish_time",
    "creation_time",
    "เวลาที่เผยแพร่",
  ]),
  publishedDate: new Set([
    "publish_date",
    "published_date",
    "date_published",
    "วันที่เผยแพร่",
  ]),
  publishedTime: new Set(["publish_time", "published_time", "time_published"]),
  contentText: new Set([
    "caption",
    "post_caption",
    "post_text",
    "post_message",
    "message",
    "description",
    "title",
    "ชื่อ",
  ]),
  observedAt: new Set([
    "report_date",
    "reporting_date",
    "snapshot_date",
    "data_as_of",
    "period_end",
    "date",
    "วันที่",
  ]),
  contentType: new Set([
    "content_type",
    "post_type",
    "media_type",
    "type",
    "ประเภทโพสต์",
  ]),
};

const METRIC_ALIASES: Array<{
  metricName: CsvMetric["canonicalName"];
  headers: Set<string>;
}> = [
  { metricName: "eligible_starts", headers: new Set(["eligible_starts"]) },
  { metricName: "starts_reached_3_seconds", headers: new Set(["starts_reached_3_seconds"]) },
  {
    metricName: "average_watch_time",
    headers: new Set([
      "average_watch_time",
      "avg_watch_time",
      "avg_time_watched",
      "จำนวนวินาทีที่รับชมโดยเฉลี่ย",
    ]),
  },
  {
    metricName: "watch_time",
    headers: new Set([
      "watch_time",
      "total_watch_time",
      "video_watch_time",
      "minutes_watched",
      "จำนวนวินาทีที่รับชม",
    ]),
  },
  {
    metricName: "reactions",
    headers: new Set([
      "reactions",
      "reactions_total",
      "total_reactions",
      "likes",
      "ถูกใจ",
    ]),
  },
  {
    metricName: "comments",
    headers: new Set([
      "comments",
      "comments_count",
      "comment_count",
      "ความคิดเห็น",
    ]),
  },
  {
    metricName: "shares",
    headers: new Set(["shares", "shares_count", "share_count", "การแชร์"]),
  },
  {
    metricName: "saves",
    headers: new Set([
      "saves",
      "saves_count",
      "saved",
      "saved_count",
      "รายการที่บันทึก",
    ]),
  },
  {
    metricName: "reach",
    headers: new Set([
      "reach",
      "viewers",
      "unique_viewers",
      "unique_reach",
      "accounts_reached",
      "ผู้ชม",
    ]),
  },
  {
    metricName: "impressions",
    headers: new Set([
      "impressions",
      "impression_count",
      "อิมเพรสชั่น",
      "การแสดงผล",
    ]),
  },
  {
    metricName: "engagements",
    headers: new Set([
      "engagements",
      "interactions",
      "การโต้ตอบ",
      "การมีส่วนร่วม",
    ]),
  },
  {
    metricName: "views",
    headers: new Set([
      "views",
      "video_views",
      "media_views",
      "reel_plays",
      "video_plays",
      "plays",
      "view_count",
      "ยอดดู",
    ]),
  },
  {
    metricName: "follows",
    headers: new Set([
      "follows",
      "follows_attributed",
      "new_follows",
      "followers_gained",
      "จำนวนผู้ติดตามสุทธิ",
    ]),
  },
  {
    metricName: "revenue",
    headers: new Set([
      "revenue",
      "estimated_revenue",
      "estimated_earnings",
      "total_revenue",
      "รายได้โดยประมาณ_usd",
    ]),
  },
  {
    metricName: "content_monetization_revenue",
    headers: new Set([
      "content_monetization_revenue",
      "content_monetization",
      "monetization_revenue",
      "การสร้างรายได้จากเนื้อหา_usd",
    ]),
  },
  {
    metricName: "duration",
    headers: new Set([
      "duration",
      "video_duration",
      "video_length",
      "length",
      "ระยะเวลา_วินาที",
    ]),
  },
];

function classifyColumn(header: string, index: number): CsvColumn | null {
  const normalized = normalizedHeader(header);
  if (!normalized) return null;
  for (const [kind, aliases] of Object.entries(HEADER_ALIASES) as Array<
    [Exclude<CsvColumnKind, "metric">, Set<string>]
  >) {
    if (aliases.has(normalized)) {
      return { header, normalized, key: `${normalized}_${index}`, kind };
    }
  }
  if (normalized === "eligible_starts" || normalized === "starts_reached_3_seconds") {
    return { header, normalized, key: `${normalized}_${index}`, kind: "metric", metricName: normalized };
  }
  const metricHeader = normalized
    .replace(/(^|_)(last|past)_\d+_days?(?=_|$)/gu, "_")
    .replace(/(^|_)(lifetime|all_time|total_lifetime)(?=_|$)/gu, "_")
    .replace(/(^|_)(1|6|24|72|7|14|30)_?(?:hours?|days?|h|d)(?=_|$)/gu, "_")
    .replace(
      /(^|_)(milliseconds?|msecs?|minutes?|mins?|seconds?|secs?)(?=_|$)/gu,
      "_"
    )
    .replace(/^_+|_+$/gu, "");
  const variantHeader = metricHeader
    .split("_")
    .filter(
      token =>
        ![
          "organic",
          "paid",
          "unique",
          "accounts",
          "video",
          "reel",
          "post",
          "content",
          "total",
          "count",
          "estimated",
        ].includes(token)
    )
    .join("_");
  const metric = METRIC_ALIASES.find(
    candidate =>
      candidate.headers.has(metricHeader) ||
      candidate.headers.has(variantHeader)
  );
  if (!metric) return null;
  return {
    header,
    normalized,
    key: `${metric.metricName}.${normalized}_${index}`,
    kind: "metric",
    metricName: metric.metricName,
  };
}

function inferPeriod(normalized: string): string {
  if (/(^|_)(lifetime|all_time|total_lifetime)(_|$)/u.test(normalized)) {
    return "lifetime";
  }
  const hours = normalized.match(/(?:^|_)(1|6|24|72)_?(?:h|hours?)(?:_|$)/u);
  if (hours) return `age:${hours[1]}h`;
  const days = normalized.match(/(?:^|_)(1|7|14|30)_?(?:d|days?)(?:_|$)/u);
  if (days) return days[1] === "1" ? "age:24h" : `age:${days[1]}d`;
  const hoursLabel = normalized.match(/(?:^|_)(1|6|24|72)_hours?(?:_|$)/u);
  if (hoursLabel) return `age:${hoursLabel[1]}h`;
  const daysLabel = normalized.match(/(?:^|_)(1|7|14|30)_days?(?:_|$)/u);
  if (daysLabel)
    return daysLabel[1] === "1" ? "age:24h" : `age:${daysLabel[1]}d`;
  if (/(^|_)(last|past)_\d+_days?(?:_|$)/u.test(normalized)) {
    return "reporting_range";
  }
  return "unspecified";
}

function inferPeriodFromValue(value: string | null): string | null {
  if (!value) return null;
  const normalized = normalizedHeader(value);
  if (
    normalized === "lifetime" ||
    normalized === "all_time" ||
    normalized === "อายุการใช้งาน"
  )
    return "lifetime";
  if (normalized === "daily" || normalized === "day") return "day";
  if (normalized === "weekly" || normalized === "week") return "week";
  if (normalized === "monthly" || normalized === "month") return "month";
  return null;
}

function inferUnit(
  metricName: CsvMetric["canonicalName"],
  normalized: string
): string {
  if (metricName === "eligible_starts" || metricName === "starts_reached_3_seconds") return "count";
  if (
    metricName === "revenue" ||
    metricName === "content_monetization_revenue"
  ) {
    if (normalized.includes("usd") || normalized.includes("dollar"))
      return "USD";
    if (normalized.includes("eur") || normalized.includes("euro")) return "EUR";
    if (normalized.includes("thb") || normalized.includes("baht")) return "THB";
    return "currency_unspecified";
  }
  if (normalized.includes("minute") || normalized.includes("min_"))
    return "minutes";
  if (normalized.includes("millisecond") || normalized.includes("msec"))
    return "milliseconds";
  if (
    normalized.includes("second") ||
    normalized.includes("sec_") ||
    metricName === "duration" ||
    metricName === "watch_time" ||
    metricName === "average_watch_time"
  )
    return "seconds_or_source_unit";
  if (
    metricName === "views" ||
    metricName === "reach" ||
    metricName === "impressions"
  )
    return metricName;
  if (metricName === "reactions") return "reactions";
  return "count";
}

function parseNumeric(
  rawValue: string,
  metricName: CsvMetric["canonicalName"]
): number | null {
  const text = rawValue.trim();
  if (!text || /^(n\/?a|not available|—|-)$/iu.test(text)) return null;
  if (
    ["duration", "watch_time", "average_watch_time"].includes(metricName) &&
    /^\d{1,3}:\d{2}(?::\d{2})?$/u.test(text)
  ) {
    const parts = text.split(":").map(Number);
    return parts.length === 3
      ? parts[0]! * 3600 + parts[1]! * 60 + parts[2]!
      : parts[0]! * 60 + parts[1]!;
  }
  const compact = text
    .replace(/[,$€£¥฿\s]/gu, "")
    .replace(/\(([^)]+)\)/u, "-$1");
  const suffixMatch = compact.match(/^(-?\d+(?:\.\d+)?)([kmb])?$/iu);
  if (!suffixMatch) return null;
  const multiplier =
    { k: 1_000, m: 1_000_000, b: 1_000_000_000 }[
      (suffixMatch[2] ?? "").toLowerCase() as "k" | "m" | "b"
    ] ?? 1;
  const value = Number(suffixMatch[1]) * multiplier;
  return Number.isFinite(value) ? value : null;
}

function getColumnValue(
  row: string[],
  index: number | undefined
): string | null {
  if (index === undefined) return null;
  const value = row[index]?.trim();
  return value ? value.slice(0, MAX_CELL_LENGTH) : null;
}

function zoneParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function parseTimestamp(
  raw: string | null,
  timeZone?: string | null
): string | null {
  if (!raw) return null;
  const explicitZone = /(?:Z|[+-]\d{2}:?\d{2})$/iu.test(raw.trim());
  if (explicitZone) {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  const trimmed = raw.trim();
  const isoMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/iu
  );
  const metaUsMatch = trimmed.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/iu
  );
  if ((!isoMatch && !metaUsMatch) || !timeZone) return null;
  const match = isoMatch ?? metaUsMatch!;
  const isMetaUsDate = !isoMatch;
  const meridiem = match[7]?.toUpperCase();
  const hourValue = Number(match[4] ?? "0");
  if (meridiem && (hourValue < 1 || hourValue > 12)) return null;
  const firstDatePart = Number(match[1]);
  const secondDatePart = Number(match[2]);
  const isDayFirst = isMetaUsDate && firstDatePart > 12 && secondDatePart <= 12;
  const year = Number(isMetaUsDate ? match[3] : match[1]);
  const month = isMetaUsDate
    ? isDayFirst
      ? secondDatePart
      : firstDatePart
    : Number(match[2]);
  const day = isMetaUsDate
    ? isDayFirst
      ? firstDatePart
      : secondDatePart
    : Number(match[3]);
  const monthIndex = month - 1;
  const dateCheck = new Date(Date.UTC(year, monthIndex, day));
  if (
    dateCheck.getUTCFullYear() !== year ||
    dateCheck.getUTCMonth() !== monthIndex ||
    dateCheck.getUTCDate() !== day
  )
    return null;
  const desired = {
    year,
    month,
    day,
    hour: meridiem
      ? (hourValue % 12) + (meridiem === "PM" ? 12 : 0)
      : hourValue,
    minute: Number(match[5] ?? "0"),
    second: Number(match[6] ?? "0"),
  };
  const desiredAsUtc = Date.UTC(
    desired.year,
    desired.month - 1,
    desired.day,
    desired.hour,
    desired.minute,
    desired.second
  );
  let guess = desiredAsUtc;
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const actual = zoneParts(new Date(guess), timeZone);
      const actualAsUtc = Date.UTC(
        actual.year,
        actual.month - 1,
        actual.day,
        actual.hour,
        actual.minute,
        actual.second
      );
      guess += desiredAsUtc - actualAsUtc;
    }
    const roundTrip = zoneParts(new Date(guess), timeZone);
    if (
      Object.keys(desired).some(
        key =>
          roundTrip[key as keyof typeof desired] !==
          desired[key as keyof typeof desired]
      )
    )
      return null;
    return new Date(guess).toISOString();
  } catch {
    return null;
  }
}

function normalizedContentType(raw: string | null): string | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (/reel/u.test(value)) return "reel";
  if (/video/u.test(value)) return "video";
  if (/photo|image/u.test(value)) return "photo";
  if (/link/u.test(value)) return "link";
  if (/text|status/u.test(value)) return "text";
  return value.slice(0, 40);
}

export function assertSocialAnalyticsCsvPageIdentity(
  rows: Array<{ pageId: string | null }>,
  expectedProviderPageId: string
): void {
  if (
    getSocialAnalyticsCsvPageIdentityMismatch(rows, expectedProviderPageId)
      .length > 0
  ) {
    throw new Error("SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH");
  }
}

export function getSocialAnalyticsCsvPageIdentityMismatch(
  rows: Array<{ pageId: string | null }>,
  expectedProviderPageId: string
): string[] {
  const pageIds = new Set(
    rows
      .map(row => row.pageId?.trim())
      .filter((value): value is string => Boolean(value))
  );
  return [...pageIds].filter(pageId => pageId !== expectedProviderPageId);
}

export type SocialCsvPageIdentityResolution = {
  status: "matched" | "unmatched" | "ambiguous";
  candidate: SocialCsvIdentityCandidate | null;
  candidates: SocialCsvIdentityCandidate[];
};

export function reconcileSocialAnalyticsCsvPageIdentity<
  T extends SocialCsvPageIdentityResolution,
>(input: {
  rows: Array<
    Pick<ParsedSocialAnalyticsCsvRow, "pageId"> &
      Partial<
        Pick<
          ParsedSocialAnalyticsCsvRow,
          "pageName" | "postId" | "videoId" | "permalink" | "publishedAt"
        >
      >
  >;
  expectedProviderPageId: string;
  expectedPageName?: string | null;
  resolvedRows: T[];
}): {
  resolvedRows: Array<
    Omit<T, "status" | "candidate" | "candidates"> &
      SocialCsvPageIdentityResolution
  >;
  mismatch: {
    csvPageIds: string[];
    selectedProviderPageId: string;
    verifiedRows: number;
    identitySource: "page_records" | "csv_page_name";
  } | null;
} {
  const csvPageIds = [
    ...new Set(
      input.rows
        .map(row => row.pageId?.trim())
        .filter((value): value is string => Boolean(value))
    ),
  ];
  const mismatchedPageIds = getSocialAnalyticsCsvPageIdentityMismatch(
    input.rows,
    input.expectedProviderPageId
  );

  const useCsvPostIds = (
    resolvedRows: T[],
    identityOrigin: SocialCsvIdentityCandidate["identityOrigin"]
  ) =>
    resolvedRows.map((resolved, index) => {
      const source = input.rows[index];
      if (!source?.postId) return resolved;
      const candidate: SocialCsvIdentityCandidate = {
        providerPostId: source.postId,
        providerVideoIds: source.videoId ? [source.videoId] : [],
        permalinks: source.permalink ? [source.permalink] : [],
        publishedAt: source.publishedAt,
        identityOrigin,
      };
      return {
        ...resolved,
        status: "matched" as const,
        candidate,
        candidates: [candidate],
      };
    });

  if (mismatchedPageIds.length === 0) {
    return {
      resolvedRows: useCsvPostIds(input.resolvedRows, "csv_page_export"),
      mismatch: null,
    };
  }

  const hasOneConsistentExportPage =
    input.rows.length > 0 &&
    csvPageIds.length === 1 &&
    input.rows.every(row => row.pageId?.trim() === csvPageIds[0]);
  const normalizePageName = (value: string | null | undefined) =>
    value?.normalize("NFC").trim().replace(/\s+/gu, " ").toLocaleLowerCase() ??
    "";
  const expectedPageName = normalizePageName(input.expectedPageName);
  const matchesSelectedPageName =
    hasOneConsistentExportPage &&
    expectedPageName.length > 0 &&
    input.rows.every(
      row => normalizePageName(row.pageName) === expectedPageName
    );

  // Use the CSV Post IDs as the selected Page's export identity only when the
  // complete file has one Page ID and every row's Page name matches exactly.
  if (matchesSelectedPageName) {
    const resolvedRows = useCsvPostIds(input.resolvedRows, "csv_page_export");
    const verifiedRows = resolvedRows.filter(
      row => row.status === "matched"
    ).length;
    return {
      resolvedRows,
      mismatch: {
        csvPageIds: mismatchedPageIds,
        selectedProviderPageId: input.expectedProviderPageId,
        verifiedRows,
        identitySource: "csv_page_name",
      },
    };
  }

  const verifiedRows = input.resolvedRows.filter(
    row =>
      row.status === "matched" &&
      row.candidate?.identityOrigin === "page_record"
  ).length;
  if (verifiedRows === 0) {
    throw new Error("SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH");
  }

  // Without a consistent Page-name binding, accept only identities already
  // attached to the selected Page. CSV-only Post IDs are not sufficient proof.
  const resolvedRows: Array<
    Omit<T, "status" | "candidate" | "candidates"> &
      SocialCsvPageIdentityResolution
  > = input.resolvedRows.map(row => {
    if (
      row.status === "matched" &&
      row.candidate?.identityOrigin !== "page_record"
    ) {
      return {
        ...row,
        status: "unmatched" as const,
        candidate: null,
        candidates: [],
      };
    }
    return row;
  });

  return {
    resolvedRows,
    mismatch: {
      csvPageIds: mismatchedPageIds,
      selectedProviderPageId: input.expectedProviderPageId,
      verifiedRows,
      identitySource: "page_records",
    },
  };
}

export function parseSocialAnalyticsCsv(input: {
  csvText: string;
  originalTimezone?: string | null;
}): ParsedSocialAnalyticsCsv {
  if (
    Buffer.byteLength(input.csvText, "utf8") > SOCIAL_ANALYTICS_CSV_MAX_BYTES
  ) {
    throw new Error("SOCIAL_ANALYTICS_CSV_TOO_LARGE");
  }
  const records = parseCsvRecords(input.csvText);
  if (records.length < 2) throw new Error("SOCIAL_ANALYTICS_CSV_NO_DATA_ROWS");
  const headers = records[0]!.map(value => value.trim().slice(0, 255));
  if (headers.length > MAX_COLUMNS)
    throw new Error("SOCIAL_ANALYTICS_CSV_TOO_MANY_COLUMNS");
  const columns = headers
    .map((header, index) => ({ ...classifyColumn(header, index), index }))
    .filter((column): column is CsvColumn & { index: number } =>
      Boolean(column.kind)
    );
  const recognizedIdentity = columns.some(
    column =>
      column.kind === "postId" ||
      column.kind === "videoId" ||
      column.kind === "permalink"
  );
  if (
    !recognizedIdentity ||
    !columns.some(column => column.kind === "metric")
  ) {
    throw new Error("SOCIAL_ANALYTICS_CSV_UNSUPPORTED_HEADERS");
  }
  const indexFor = (kind: Exclude<CsvColumnKind, "metric">) =>
    columns.find(column => column.kind === kind)?.index;
  const rows: ParsedSocialAnalyticsCsvRow[] = [];
  const rejectedRows: Array<{ rowNumber: number; reason: string }> = [];
  const duplicateRowsByFingerprint = new Map<string, number>();

  for (let recordIndex = 1; recordIndex < records.length; recordIndex += 1) {
    const record = records[recordIndex]!;
    const rowNumber = recordIndex + 1;
    const rawValues: Record<string, string> = {};
    headers.forEach((header, index) => {
      const key = normalizedHeader(header) || `column_${index + 1}`;
      rawValues[`${key}_${index + 1}`] = (record[index] ?? "").slice(
        0,
        MAX_CELL_LENGTH
      );
    });
    const rowFingerprint = createHash("sha256")
      .update(JSON.stringify(rawValues), "utf8")
      .digest("hex");
    const duplicateOfRowNumber =
      duplicateRowsByFingerprint.get(rowFingerprint) ?? null;
    if (duplicateOfRowNumber === null) {
      duplicateRowsByFingerprint.set(rowFingerprint, rowNumber);
    }
    const invalidFields: string[] = [];
    const directPublishedAt = getColumnValue(record, indexFor("publishedAt"));
    const publishDate = getColumnValue(record, indexFor("publishedDate"));
    const publishTime = getColumnValue(record, indexFor("publishedTime"));
    const publishedAtRaw =
      directPublishedAt ??
      (publishDate
        ? [publishDate, publishTime].filter(Boolean).join(" ")
        : null);
    const observedAtRaw = getColumnValue(record, indexFor("observedAt"));
    const contentText = getColumnValue(record, indexFor("contentText"));
    const publishedAt = parseTimestamp(publishedAtRaw, input.originalTimezone);
    const observedAt = parseTimestamp(observedAtRaw, input.originalTimezone);
    const rowLevelPeriod = inferPeriodFromValue(observedAtRaw);
    if (publishedAtRaw && !publishedAt) invalidFields.push("publishedAt");
    if (observedAtRaw && !observedAt && !rowLevelPeriod)
      invalidFields.push("observedAt");

    const metrics: Record<string, CsvMetric> = {};
    for (const column of columns) {
      if (column.kind !== "metric" || !column.metricName) continue;
      const rawValue = record[column.index] ?? "";
      const value = parseNumeric(rawValue, column.metricName);
      const status =
        rawValue.trim().length === 0 ||
        /^(n\/?a|not available|—|-)$/iu.test(rawValue.trim())
          ? "missing"
          : value === null
            ? "invalid"
            : "available";
      if (status === "invalid") invalidFields.push(column.key);
      metrics[column.key] = {
        canonicalName: column.metricName,
        rawHeader: column.header,
        rawValue: rawValue.slice(0, MAX_CELL_LENGTH),
        value,
        unit: inferUnit(column.metricName, column.normalized),
        period:
          column.metricName === "eligible_starts" || column.metricName === "starts_reached_3_seconds"
            ? "lifetime"
            : inferPeriod(column.normalized) === "unspecified" && rowLevelPeriod
            ? rowLevelPeriod
            : inferPeriod(column.normalized),
        status,
      };
    }

    const postId = getColumnValue(record, indexFor("postId"));
    const pageId = getColumnValue(record, indexFor("pageId"));
    const pageName = getColumnValue(record, indexFor("pageName"));
    const videoId = getColumnValue(record, indexFor("videoId"));
    const permalink = getColumnValue(record, indexFor("permalink"));
    if (!postId && !videoId && !permalink) {
      rejectedRows.push({ rowNumber, reason: "identity_missing" });
      continue;
    }
    rows.push({
      rowNumber,
      duplicateOfRowNumber,
      postId,
      pageId,
      pageName,
      videoId,
      permalink,
      publishedAtRaw,
      publishedAt,
      contentText,
      observedAtRaw,
      observedAt,
      contentType: normalizedContentType(
        getColumnValue(record, indexFor("contentType"))
      ),
      metrics,
      rawValues,
      invalidFields,
    });
  }

  return {
    fileDigest: createHash("sha256")
      .update(input.csvText, "utf8")
      .digest("hex"),
    headers,
    rows,
    rejectedRows,
  };
}

export function normalizeSocialPermalink(
  value: string | null | undefined
): string | null {
  if (!value || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (
      url.protocol !== "https:" ||
      !(
        host === "facebook.com" ||
        host.endsWith(".facebook.com") ||
        host === "fb.watch"
      )
    ) {
      return null;
    }
    const path = url.pathname.replace(/\/+$/u, "") || "/";
    if (path.toLowerCase() === "/permalink.php") {
      const identityParams = ["id", "story_fbid", "fbid"]
        .filter(key => url.searchParams.has(key))
        .map(
          key => `${key}=${encodeURIComponent(url.searchParams.get(key) ?? "")}`
        )
        .join("&");
      return identityParams
        ? `https://facebook.com${path}?${identityParams}`
        : null;
    }
    return `https://facebook.com${path.toLowerCase()}`;
  } catch {
    return null;
  }
}

export type SocialCsvIdentityCandidate = {
  providerPostId: string;
  providerVideoIds: string[];
  permalinks: string[];
  publishedAt?: string | null;
  identityOrigin?: "page_record" | "csv_post_id" | "csv_page_export";
};

export type SocialCsvIdentityIndex = {
  candidates: Map<string, SocialCsvIdentityCandidate>;
  byPostId: Map<string, Set<string>>;
  byVideoId: Map<string, Set<string>>;
  byPermalink: Map<string, Set<string>>;
};

function addIdentity(
  index: Map<string, Set<string>>,
  key: string | null,
  providerPostId: string
) {
  if (!key) return;
  const values = index.get(key) ?? new Set<string>();
  values.add(providerPostId);
  index.set(key, values);
}

export function buildSocialCsvIdentityIndex(
  candidates: SocialCsvIdentityCandidate[]
): SocialCsvIdentityIndex {
  const index: SocialCsvIdentityIndex = {
    candidates: new Map(),
    byPostId: new Map(),
    byVideoId: new Map(),
    byPermalink: new Map(),
  };
  for (const candidate of candidates) {
    const existing = index.candidates.get(candidate.providerPostId);
    const merged: SocialCsvIdentityCandidate = existing
      ? {
          ...existing,
          providerVideoIds: [
            ...new Set([
              ...existing.providerVideoIds,
              ...candidate.providerVideoIds,
            ]),
          ],
          permalinks: [
            ...new Set([...existing.permalinks, ...candidate.permalinks]),
          ],
          publishedAt: existing.publishedAt ?? candidate.publishedAt,
          identityOrigin:
            existing.identityOrigin === "page_record" ||
            candidate.identityOrigin === "page_record"
              ? "page_record"
              : (existing.identityOrigin ?? candidate.identityOrigin),
        }
      : {
          ...candidate,
          providerVideoIds: [...new Set(candidate.providerVideoIds)],
          permalinks: [...new Set(candidate.permalinks)],
        };
    index.candidates.set(candidate.providerPostId, merged);
  }
  for (const candidate of index.candidates.values()) {
    addIdentity(
      index.byPostId,
      candidate.providerPostId,
      candidate.providerPostId
    );
    for (const videoId of candidate.providerVideoIds) {
      addIdentity(index.byVideoId, videoId, candidate.providerPostId);
    }
    for (const permalink of candidate.permalinks) {
      addIdentity(
        index.byPermalink,
        normalizeSocialPermalink(permalink),
        candidate.providerPostId
      );
    }
  }
  return index;
}

export function buildSocialCsvImportIdentityIndex(
  pageCandidates: SocialCsvIdentityCandidate[],
  csvRows: Array<
    Pick<
      ParsedSocialAnalyticsCsvRow,
      "postId" | "videoId" | "permalink" | "publishedAt"
    >
  >
): SocialCsvIdentityIndex {
  const csvCandidates = csvRows.flatMap(row =>
    row.postId && row.postId.length <= 255
      ? [
          {
            providerPostId: row.postId,
            providerVideoIds: row.videoId ? [row.videoId] : [],
            permalinks: row.permalink ? [row.permalink] : [],
            publishedAt: row.publishedAt,
            identityOrigin: "csv_post_id" as const,
          },
        ]
      : []
  );
  return buildSocialCsvIdentityIndex([...pageCandidates, ...csvCandidates]);
}

export function reconcileSocialAnalyticsCsvRowWithIndex(
  row: Pick<ParsedSocialAnalyticsCsvRow, "postId" | "videoId" | "permalink">,
  index: SocialCsvIdentityIndex
) {
  const evidenceSets: Set<string>[] = [];
  if (row.postId) {
    const matches = index.byPostId.get(row.postId);
    if (matches?.size) evidenceSets.push(matches);
  }
  if (row.videoId) {
    const matches = index.byVideoId.get(row.videoId);
    if (matches?.size) evidenceSets.push(matches);
  }
  const normalizedPermalink = normalizeSocialPermalink(row.permalink);
  if (normalizedPermalink) {
    const matches = index.byPermalink.get(normalizedPermalink);
    if (matches?.size) evidenceSets.push(matches);
  }
  if (!evidenceSets.length)
    return {
      status: "unmatched" as const,
      candidates: [] as SocialCsvIdentityCandidate[],
    };

  const allMatchedIds = new Set(evidenceSets.flatMap(set => [...set]));
  const intersection = [...allMatchedIds].filter(id =>
    evidenceSets.every(set => set.has(id))
  );
  if (intersection.length === 1 && allMatchedIds.size === 1) {
    const match = index.candidates.get(intersection[0]!);
    return { status: "matched" as const, candidates: match ? [match] : [] };
  }
  return {
    status: "ambiguous" as const,
    candidates: [...allMatchedIds]
      .map(id => index.candidates.get(id))
      .filter(
        (candidate): candidate is SocialCsvIdentityCandidate =>
          candidate !== undefined
      ),
  };
}

export function reconcileSocialAnalyticsCsvRow(
  row: Pick<ParsedSocialAnalyticsCsvRow, "postId" | "videoId" | "permalink">,
  candidates: SocialCsvIdentityCandidate[]
) {
  return reconcileSocialAnalyticsCsvRowWithIndex(
    row,
    buildSocialCsvIdentityIndex(candidates)
  );
}
