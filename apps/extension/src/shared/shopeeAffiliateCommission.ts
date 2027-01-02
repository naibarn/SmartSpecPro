import type { ShopeeAffiliateCommissionEvidence } from "./types";

export interface ShopeeAffiliateCommissionLookupInput {
  shopId: string;
  itemId: string;
  checkedAt?: string;
  expectedPriceValue?: number | null;
}

export interface ShopeeAffiliateDomCandidate {
  externalShopId?: string | null;
  externalProductId?: string | null;
  title?: string | null;
  priceText?: string | null;
  commissionRatePercent?: number | null;
  sellerCommissionPercent?: number | null;
  shopeeCommissionPercent?: number | null;
  badges?: string[];
}

export interface ShopeeAffiliateOfferDetailCommission {
  commissionRatePercent: number | null;
  sellerCommissionPercent: number | null;
  shopeeCommissionPercent: number | null;
  isExtraCommission: boolean;
}

export function shouldInspectExactShopeeAffiliateOffer(input: {
  xhrEvidence?: Pick<ShopeeAffiliateCommissionEvidence, "status" | "commissionRatePercent"> | null;
  domEvidence?: Pick<ShopeeAffiliateCommissionEvidence, "status" | "commissionRatePercent"> | null;
  includeAffiliateLink?: boolean;
  hasAffiliateLink?: boolean;
}): boolean {
  const hasVerifiedCommission = [input.xhrEvidence, input.domEvidence].some((evidence) =>
    (evidence?.status === "verified_exact_match" || evidence?.status === "verified_dom_match")
    && evidence.commissionRatePercent != null,
  );
  return !hasVerifiedCommission || Boolean(input.includeAffiliateLink && !input.hasAffiliateLink);
}

type AffiliateLookupEnvelope = {
  httpStatus?: number;
  pageUrl?: string;
  payload?: unknown;
  errorCode?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function asText(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function parsePercent(value: unknown): number | null {
  const text = asText(value);
  if (!text) return null;
  const parsed = Number(text.replace(/[%\s,]/g, ""));
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? parsed : null;
}

function parsePrice(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  const text = asText(value);
  if (!text) return null;
  const parsed = Number(text.replace(/[^\d.]/g, ""));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function readFirst(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null && record[key] !== "") return record[key];
  }
  return undefined;
}

function nestedRecords(row: Record<string, unknown>): Record<string, unknown>[] {
  return [row, row.product, row.item, row.item_info, row.product_info, row.commission_info]
    .map(asRecord)
    .filter((entry): entry is Record<string, unknown> => Boolean(entry));
}

function readNested(row: Record<string, unknown>, keys: string[]) {
  for (const nested of nestedRecords(row)) {
    const value = readFirst(nested, keys);
    if (value !== undefined) return value;
  }
  return undefined;
}

function readBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1 ? true : value === 0 ? false : null;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(normalized)) return true;
    if (["0", "false", "no", "off"].includes(normalized)) return false;
  }
  return null;
}

function responseCode(payload: Record<string, unknown> | null): string | null {
  const value = payload ? readFirst(payload, ["error_code", "errorCode", "code", "message_code"]) : undefined;
  return asText(value);
}

function isSuccessfulCode(code: string | null) {
  return !code || ["0", "200", "success", "ok"].includes(code.toLowerCase());
}

export function normalizeShopeeAffiliateCommissionResponse(
  envelope: AffiliateLookupEnvelope,
  input: ShopeeAffiliateCommissionLookupInput,
): ShopeeAffiliateCommissionEvidence {
  const checkedAt = input.checkedAt ?? new Date().toISOString();
  const base = {
    source: "affiliate_xhr" as const,
    shopId: input.shopId,
    itemId: input.itemId,
    checkedAt,
  };
  const payload = asRecord(envelope.payload);
  const code = responseCode(payload) ?? envelope.errorCode ?? null;
  const message = payload ? asText(readFirst(payload, ["message", "error", "msg"])) ?? "" : "";
  const currentUrl = envelope.pageUrl ?? "";

  if (/\/login(?:\/|$)|\/sign[-_]?in(?:\/|$)/i.test(currentUrl) || envelope.httpStatus === 401) {
    return { ...base, status: "login_required", errorCode: code ?? "login_required" };
  }
  if (envelope.httpStatus === 429 || code === "429") {
    return { ...base, status: "rate_limited", errorCode: code ?? "429" };
  }
  if (envelope.httpStatus === 403 || code === "403" || code === "90309999") {
    return { ...base, status: "request_error", errorCode: code ?? String(envelope.httpStatus) };
  }
  if ((envelope.httpStatus != null && (envelope.httpStatus < 200 || envelope.httpStatus >= 300)) || !payload) {
    return { ...base, status: "request_error", errorCode: code ?? `http_${envelope.httpStatus ?? "unknown"}` };
  }
  if (!isSuccessfulCode(code)) {
    const status = /login|auth|session/i.test(`${code} ${message}`) ? "login_required" : "request_error";
    return { ...base, status, errorCode: code ?? "affiliate_api_error" };
  }

  const data = asRecord(payload.data);
  const list = data && Array.isArray(data.list)
    ? data.list
    : Array.isArray(payload.list)
      ? payload.list
      : [];
  const exact = list
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => Boolean(row))
    .find((row) => {
      const itemId = asText(readNested(row, ["item_id", "itemId", "product_id", "productId"]));
      const shopId = asText(readNested(row, ["shop_id", "shopId", "shopid"]));
      return itemId === input.itemId && shopId === input.shopId;
    });

  if (!exact) return { ...base, status: "not_found", ...(list.length ? { errorCode: "exact_item_not_found" } : {}) };

  const defaultRate = parsePercent(readNested(exact, ["default_commission_rate", "defaultCommissionRate"]));
  const commissionRate = parsePercent(readNested(exact, ["commission_rate", "commissionRate"]));
  const sellerCommission = parsePercent(readNested(exact, ["seller_commission_rate", "sellerCommissionRate"]));
  const shopeeCommission = parsePercent(readNested(exact, ["shopee_commission_rate", "shopeeCommissionRate"]));
  const totalRate = defaultRate ?? commissionRate ?? (
    sellerCommission != null || shopeeCommission != null
      ? (sellerCommission ?? 0) + (shopeeCommission ?? 0)
      : null
  );
  const priceValue = parsePrice(readNested(exact, ["price", "price_min", "priceMin", "item_price", "itemPrice"]))
    ?? input.expectedPriceValue
    ?? null;
  const isAmsOffer = readBoolean(readNested(exact, ["is_ams_offer", "isAmsOffer", "is_extra_commission"]));
  const isExtraCommission = isAmsOffer != null
    ? isAmsOffer
    : sellerCommission != null
      ? sellerCommission > 0
      : null;
  const productName = asText(readNested(exact, ["name", "title", "product_name", "productName"]));

  if (totalRate == null) {
    return {
      ...base,
      status: "offer_unavailable",
      productName,
      priceValue,
      sellerCommissionPercent: sellerCommission,
      shopeeCommissionPercent: shopeeCommission,
      isExtraCommission,
    };
  }

  return {
    ...base,
    status: "verified_exact_match",
    productName,
    priceValue,
    commissionRatePercent: totalRate,
    sellerCommissionPercent: sellerCommission,
    shopeeCommissionPercent: shopeeCommission,
    isExtraCommission,
    estimatedCommissionAmount: priceValue == null ? null : Number((priceValue * totalRate / 100).toFixed(2)),
  };
}

/**
 * Reads the commission columns shown on a product offer detail page. The
 * product offer table can contain a different Shopee rate for each channel,
 * so return the highest channel total while preserving both components.
 */
export function parseShopeeAffiliateOfferDetailCommissionText(rawText: string): ShopeeAffiliateOfferDetailCommission {
  const compact = rawText.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  const extraCommMatches = Array.from(compact.matchAll(/extra\s*comm/gi));
  const extraCommIndex = extraCommMatches.at(-1)?.index ?? -1;
  const commissionIndex = compact.search(/ค่าคอมมิชชัน|ค่าคอมมิชชั่น|commission/i);
  const start = extraCommIndex >= 0 ? extraCommIndex : commissionIndex;
  if (start < 0) {
    return { commissionRatePercent: null, sellerCommissionPercent: null, shopeeCommissionPercent: null, isExtraCommission: false };
  }
  const section = compact.slice(start, start + 2400);
  const values = Array.from(section.matchAll(/(\d{1,2}(?:\.\d+)?)\s*%/g))
    .map((match) => Number(match[1]))
    .filter((value) => Number.isFinite(value) && value >= 0 && value <= 100)
    .slice(0, 12);
  if (values.length === 0) {
    return { commissionRatePercent: null, sellerCommissionPercent: null, shopeeCommissionPercent: null, isExtraCommission: /extra\s*comm/i.test(section) };
  }

  let bestSellerRate = values[0];
  let bestShopeeRate = 0;
  let bestTotalRate = values[0];
  if (values.length >= 2) {
    for (let index = 0; index + 1 < values.length; index += 2) {
      const sellerRate = values[index];
      const shopeeRate = values[index + 1];
      const totalRate = sellerRate + shopeeRate;
      if (totalRate > bestTotalRate) {
        bestSellerRate = sellerRate;
        bestShopeeRate = shopeeRate;
        bestTotalRate = totalRate;
      }
    }
  }

  return {
    commissionRatePercent: bestTotalRate,
    sellerCommissionPercent: bestSellerRate,
    shopeeCommissionPercent: bestShopeeRate,
    isExtraCommission: /extra\s*comm/i.test(section),
  };
}

/** Accept DOM evidence only when the Affiliate card exposes both exact IDs. */
export function normalizeShopeeAffiliateDomCandidate(
  candidate: ShopeeAffiliateDomCandidate,
  input: ShopeeAffiliateCommissionLookupInput,
): ShopeeAffiliateCommissionEvidence | null {
  const shopId = asText(candidate.externalShopId);
  const itemId = asText(candidate.externalProductId);
  if (shopId !== input.shopId || itemId !== input.itemId) return null;

  const checkedAt = input.checkedAt ?? new Date().toISOString();
  const commissionRate = candidate.commissionRatePercent;
  const hasCommissionRate = typeof commissionRate === "number"
    && Number.isFinite(commissionRate)
    && commissionRate >= 0
    && commissionRate <= 100;
  const priceValue = parsePrice(candidate.priceText) ?? input.expectedPriceValue ?? null;
  const isExtraCommission = candidate.badges?.includes("extra_comm") ?? false;
  const sellerCommission = candidate.sellerCommissionPercent ?? null;
  const shopeeCommission = candidate.shopeeCommissionPercent ?? null;
  const base = {
    source: "affiliate_dom" as const,
    shopId,
    itemId,
    checkedAt,
    productName: asText(candidate.title),
    priceValue,
    isExtraCommission,
    sellerCommissionPercent: sellerCommission,
    shopeeCommissionPercent: shopeeCommission,
  };

  if (!hasCommissionRate) return { ...base, status: "offer_unavailable" };
  return {
    ...base,
    status: "verified_dom_match",
    commissionRatePercent: commissionRate,
    sellerCommissionPercent: sellerCommission,
    shopeeCommissionPercent: shopeeCommission,
    estimatedCommissionAmount: priceValue == null ? null : Number((priceValue * commissionRate / 100).toFixed(2)),
  };
}
