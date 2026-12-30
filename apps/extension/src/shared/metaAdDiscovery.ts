import { parseShopeeProductUrl } from "../content/utils/number";
import type {
  AdDiscoveryMetadata,
  CategoryProductCandidate,
  MetaAdDiscoveryConditions,
  MetaAdDiscoveryRecord,
} from "./types";

export const META_REGULAR_AD_COUNTRIES = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR",
  "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
] as const;

export interface MetaAdsLibraryAd {
  libraryId: string;
  libraryUrl: string;
  pageName?: string | null;
  bodyTexts?: string[];
  linkTitles?: string[];
  linkCaptions?: string[];
  linkDescriptions?: string[];
  startedOn?: string | null;
  stoppedOn?: string | null;
  destinationUrls?: string[];
  imageUrls?: string[];
}

export interface MetaAdCandidateInput {
  ads: MetaAdsLibraryAd[];
  conditions: MetaAdDiscoveryConditions;
  scannedAt: string;
}

export interface ManualMetaAdCandidateInput {
  libraryUrl: string;
  productUrl?: string;
  title?: string;
  startedOn?: string;
  conditions: MetaAdDiscoveryConditions;
  scannedAt: string;
}

const SHOPEE_HOST = /(^|\.)shopee\.co\.th$/i;
const FACEBOOK_HOST = /(^|\.)facebook\.com$/i;
const REDIRECT_KEYS = ["u", "url", "href", "target"];
const MAX_REDIRECT_DEPTH = 5;
const MAX_ADS_PER_PRODUCT = 200;

function parseHttpsUrl(raw: string): URL | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

function getValidatedShopeeProduct(raw: string): ReturnType<typeof parseShopeeProductUrl> | null {
  const url = parseHttpsUrl(raw);
  if (!url || !SHOPEE_HOST.test(url.hostname.toLowerCase())) return null;
  const parsed = parseShopeeProductUrl(url.toString());
  if (!parsed.shopId || !parsed.itemId || !parsed.canonicalUrl) return null;
  return parsed;
}

function getValidatedLibraryUrl(raw: string): string | null {
  const url = parseHttpsUrl(raw);
  if (!url || !FACEBOOK_HOST.test(url.hostname.toLowerCase())
    || (!url.pathname.startsWith("/ads/library/") && !url.pathname.startsWith("/ads/archive/render_ad/"))) return null;
  const libraryId = url.searchParams.get("id")
    ?? url.pathname.match(/\/ads\/library\/(\d+)/)?.[1]
    ?? url.pathname.match(/\/ads\/archive\/render_ad\/(\d+)/)?.[1]
    ?? "";
  return /^\d{1,40}$/.test(libraryId)
    ? `https://www.facebook.com/ads/library/?id=${libraryId}`
    : null;
}

function getLibraryId(raw: string): string | null {
  const libraryUrl = getValidatedLibraryUrl(raw);
  if (!libraryUrl) return null;
  const url = new URL(libraryUrl);
  const queryId = url.searchParams.get("id");
  const pathId = url.pathname.match(/\/ads\/library\/(\d+)/)?.[1]
    ?? url.pathname.match(/\/ads\/archive\/render_ad\/(\d+)/)?.[1];
  const libraryId = queryId || pathId || "";
  return /^\d{1,40}$/.test(libraryId) ? libraryId : null;
}

/** Unwraps only known Facebook redirect parameters and returns a validated Shopee product URL. */
export function unwrapShopeeProductUrl(raw: string, depth = 0): string | null {
  if (depth > MAX_REDIRECT_DEPTH || raw.trim().length > 4096) return null;
  const directProduct = getValidatedShopeeProduct(raw);
  if (directProduct?.canonicalUrl) return directProduct.canonicalUrl;

  const redirect = parseHttpsUrl(raw);
  if (!redirect || !FACEBOOK_HOST.test(redirect.hostname.toLowerCase())) return null;
  for (const key of REDIRECT_KEYS) {
    const target = redirect.searchParams.get(key);
    if (!target) continue;
    const nested = unwrapShopeeProductUrl(target, depth + 1);
    if (nested) return nested;
  }
  return null;
}

function firstText(...values: Array<string | null | undefined>): string {
  return values.find((value) => typeof value === "string" && value.trim())?.trim().slice(0, 500) ?? "";
}

function firstListText(values: string[] | undefined): string {
  return Array.isArray(values) ? firstText(...values) : "";
}

function dateRecord(ad: MetaAdsLibraryAd, scannedAt: string): MetaAdDiscoveryRecord {
  const startedOn = typeof ad.startedOn === "string" && Number.isFinite(Date.parse(ad.startedOn))
    ? new Date(ad.startedOn).toISOString()
    : undefined;
  const scanTime = Date.parse(scannedAt);
  const startTime = startedOn ? Date.parse(startedOn) : Number.NaN;
  const daysRunning = Number.isFinite(startTime) && Number.isFinite(scanTime)
    ? Math.max(0, Math.floor((scanTime - startTime) / 86_400_000))
    : undefined;
  const destinationUrls = Array.from(new Set((ad.destinationUrls ?? []).flatMap((raw) => {
    if (typeof raw !== "string" || raw.length > 4096) return [];
    try {
      const url = new URL(raw);
      return url.protocol === "https:" && !url.username && !url.password ? [url.toString()] : [];
    } catch {
      return [];
    }
  }))).slice(0, 20);
  const imageUrls = Array.from(new Set((ad.imageUrls ?? []).flatMap((raw) => {
    if (typeof raw !== "string" || raw.length > 4096) return [];
    try {
      const url = new URL(raw);
      return url.protocol === "https:" && !url.username && !url.password ? [url.toString()] : [];
    } catch {
      return [];
    }
  }))).slice(0, 4);
  const caption = [ad.linkTitles?.[0], ad.bodyTexts?.[0], ad.linkDescriptions?.[0]]
    .find((value) => typeof value === "string" && value.trim())?.trim().slice(0, 2_000);
  return {
    libraryId: ad.libraryId,
    libraryUrl: ad.libraryUrl,
    ...(ad.pageName ? { pageName: ad.pageName.slice(0, 100) } : {}),
    ...(caption ? { caption } : {}),
    ...(destinationUrls.length ? { destinationUrls } : {}),
    ...(imageUrls.length ? { imageUrls } : {}),
    ...(startedOn ? { startedOn } : {}),
    ...(daysRunning !== undefined ? { daysRunning } : {}),
  };
}

function candidateForAd(ad: MetaAdsLibraryAd, conditions: MetaAdDiscoveryConditions, scannedAt: string): CategoryProductCandidate {
  const titleFromAd = firstListText(ad.linkTitles)
    || firstListText(ad.bodyTexts)
    || firstListText(ad.linkDescriptions)
    || firstText(ad.pageName)
    || `Meta ad ${ad.libraryId}`;
  const productUrls = Array.from(new Set((ad.destinationUrls ?? []).map(unwrapShopeeProductUrl).filter((url): url is string => Boolean(url))));
  const productUrl = productUrls.length === 1 ? productUrls[0] : null;
  const product = productUrl ? getValidatedShopeeProduct(productUrl) : null;
  const libraryUrl = ad.libraryUrl;
  const record = dateRecord(ad, scannedAt);
  const productKey = product?.shopId && product.itemId ? `${product.shopId}_${product.itemId}` : undefined;
  const adDiscovery: AdDiscoveryMetadata = {
    source: "meta_ads_library",
    ...(productKey ? { productKey } : {}),
    titleFromAd,
    scannedAt,
    conditions,
    ads: [record],
    adCount: 1,
    affiliateCheckStatus: "not_checked",
    destinationResolution: product ? "resolved" : "manual_needed",
  };
  return {
    platform: "shopee",
    sourceUrl: libraryUrl,
    externalProductId: product?.itemId ?? null,
    externalShopId: product?.shopId ?? null,
    title: `ข้อความโฆษณา: ${titleFromAd}`,
    url: product?.canonicalUrl ?? libraryUrl,
    priceText: null,
    soldCountText: null,
    soldCountValue: null,
    canonicalUrl: product?.canonicalUrl ?? null,
    cleanUrl: product?.cleanUrl,
    originalUrl: product?.originalUrl,
    badges: ["meta_ad"],
    position: 0,
    score: 0,
    scoreReasons: ["พบจาก Meta Ads Library; ไม่ใช่ข้อมูลยอดขาย"],
    adDiscovery,
  };
}

function mergeAdMetadata(previous: AdDiscoveryMetadata, incoming: AdDiscoveryMetadata): AdDiscoveryMetadata {
  const adsById = new Map<string, MetaAdDiscoveryRecord>();
  for (const ad of [...previous.ads, ...incoming.ads]) {
    const existing = adsById.get(ad.libraryId);
    adsById.set(ad.libraryId, {
      ...existing,
      ...ad,
      destinationUrls: Array.from(new Set([...(existing?.destinationUrls ?? []), ...(ad.destinationUrls ?? [])])).slice(0, 20),
      imageUrls: Array.from(new Set([...(existing?.imageUrls ?? []), ...(ad.imageUrls ?? [])])).slice(0, 4),
    });
  }
  const ads = Array.from(adsById.values()).slice(-MAX_ADS_PER_PRODUCT);
  return {
    ...previous,
    ...incoming,
    productKey: incoming.productKey ?? previous.productKey,
    titleFromAd: incoming.titleFromAd || previous.titleFromAd,
    ads,
    adCount: ads.length,
    affiliateCheckStatus: previous.affiliateCheckStatus === "checked"
      ? "checked"
      : incoming.affiliateCheckStatus,
  };
}

/** Merges ad provenance without replacing successful affiliate data already on the candidate. */
export function mergeAdDiscoveryMetadata(
  previous: AdDiscoveryMetadata | undefined,
  incoming: AdDiscoveryMetadata | undefined,
): AdDiscoveryMetadata | undefined {
  if (!previous) return incoming;
  if (!incoming) return previous;
  return mergeAdMetadata(previous, incoming);
}

export function normalizeMetaAdsToCandidates(input: MetaAdCandidateInput): CategoryProductCandidate[] {
  const byKey = new Map<string, CategoryProductCandidate>();
  for (const ad of input.ads) {
    const libraryUrl = getValidatedLibraryUrl(ad.libraryUrl);
    if (!/^\d{1,40}$/.test(ad.libraryId) || !libraryUrl) continue;
    const productUrls = Array.from(new Set((ad.destinationUrls ?? [])
      .map(unwrapShopeeProductUrl)
      .filter((url): url is string => Boolean(url))));
    const candidates = productUrls.length > 0
      ? productUrls.map((productUrl) => candidateForAd({ ...ad, libraryUrl, destinationUrls: [productUrl] }, input.conditions, input.scannedAt))
      : [candidateForAd({ ...ad, libraryUrl }, input.conditions, input.scannedAt)];
    for (const candidate of candidates) {
      const key = candidate.adDiscovery?.productKey
        ? `product:${candidate.adDiscovery.productKey}`
        : `ad:${ad.libraryId}`;
      const previous = byKey.get(key);
      byKey.set(key, previous
        ? {
          ...previous,
          adDiscovery: mergeAdDiscoveryMetadata(previous.adDiscovery, candidate.adDiscovery),
        }
        : candidate);
    }
  }
  return Array.from(byKey.values());
}

/** A selectable Meta ad candidate must resolve to one exact Shopee TH product. */
export function isResolvedShopeeAdCandidate(candidate: CategoryProductCandidate): boolean {
  if (candidate.platform !== "shopee"
    || candidate.adDiscovery?.destinationResolution !== "resolved"
    || !candidate.externalShopId
    || !candidate.externalProductId) return false;
  const product = getValidatedShopeeProduct(candidate.canonicalUrl || candidate.url);
  return product?.shopId === candidate.externalShopId && product.itemId === candidate.externalProductId;
}

/** Builds a candidate from URLs and text explicitly supplied by the user. */
export function createManualMetaAdCandidate(input: ManualMetaAdCandidateInput): CategoryProductCandidate | null {
  const libraryId = getLibraryId(input.libraryUrl);
  const libraryUrl = libraryId ? getValidatedLibraryUrl(input.libraryUrl) : null;
  if (!libraryId || !libraryUrl) return null;
  const [candidate] = normalizeMetaAdsToCandidates({
    conditions: input.conditions,
    scannedAt: input.scannedAt,
    ads: [{
      libraryId,
      libraryUrl,
      bodyTexts: input.title?.trim() ? [input.title.trim()] : [],
      ...(input.startedOn?.trim() ? { startedOn: input.startedOn.trim() } : {}),
    }],
  });
  if (!candidate) return null;
  if (!input.productUrl?.trim()) return candidate;
  return attachShopeeProductUrl(candidate, input.productUrl);
}

export function attachShopeeProductUrl(
  candidate: CategoryProductCandidate,
  rawUrl: string,
): CategoryProductCandidate | null {
  if (!candidate.adDiscovery || candidate.adDiscovery.source !== "meta_ads_library") return null;
  const productUrl = unwrapShopeeProductUrl(rawUrl);
  if (!productUrl) return null;
  const product = getValidatedShopeeProduct(productUrl);
  if (!product?.shopId || !product.itemId || !product.canonicalUrl) return null;
  const productKey = `${product.shopId}_${product.itemId}`;
  return {
    ...candidate,
    externalProductId: product.itemId,
    externalShopId: product.shopId,
    url: product.canonicalUrl,
    originalUrl: product.originalUrl,
    cleanUrl: product.cleanUrl,
    canonicalUrl: product.canonicalUrl,
    adDiscovery: {
      ...candidate.adDiscovery,
      productKey,
      destinationResolution: "resolved",
    },
  };
}
