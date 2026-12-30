import assert from "node:assert/strict";
import test from "node:test";

import {
  attachShopeeProductUrl,
  createManualMetaAdCandidate,
  isResolvedShopeeAdCandidate,
  mergeAdDiscoveryMetadata,
  normalizeMetaAdsToCandidates,
  unwrapShopeeProductUrl,
} from "./metaAdDiscovery";

const CONDITIONS = { searchTerms: "shopee.co.th", country: "TH", activeStatus: "ACTIVE" as const };
const SCANNED_AT = "2026-12-29T00:00:00.000Z";

test("unwraps bounded Facebook redirects only to valid HTTPS Shopee product URLs", () => {
  const target = "https://shopee.co.th/product/123/456?utm_source=meta";
  const once = `https://l.facebook.com/l.php?u=${encodeURIComponent(target)}`;
  const twice = `https://www.facebook.com/l.php?url=${encodeURIComponent(once)}`;
  assert.equal(unwrapShopeeProductUrl(twice), "https://shopee.co.th/product/123/456");
  assert.equal(unwrapShopeeProductUrl("http://shopee.co.th/product/123/456"), null);
  assert.equal(unwrapShopeeProductUrl("https://shopee.co.th.attacker.example/product/123/456"), null);
  assert.equal(unwrapShopeeProductUrl("https://attacker.example/?u=https%3A%2F%2Fshopee.co.th%2Fproduct%2F123%2F456"), null);
  assert.equal(unwrapShopeeProductUrl("https://shopee.co.th/search?keyword=lamp"), null);
  assert.equal(unwrapShopeeProductUrl(`https://l.facebook.com/l.php?u=${encodeURIComponent(`https://l.facebook.com/l.php?u=${encodeURIComponent(target)}`)}`, 5), null);
});

test("deduplicates ads by Shopee product key and unresolved ads by Library ID", () => {
  const products = normalizeMetaAdsToCandidates({
    conditions: CONDITIONS,
    scannedAt: SCANNED_AT,
    ads: [
      { libraryId: "100", libraryUrl: "https://www.facebook.com/ads/library/?id=100", bodyTexts: ["First copy"], destinationUrls: ["https://shopee.co.th/product/1/2"], startedOn: "2026-12-20T00:00:00Z" },
      { libraryId: "101", libraryUrl: "https://www.facebook.com/ads/library/?id=101", bodyTexts: ["Second copy"], destinationUrls: ["https://l.facebook.com/l.php?u=https%3A%2F%2Fshopee.co.th%2Fproduct%2F1%2F2"] },
      { libraryId: "102", libraryUrl: "https://www.facebook.com/ads/library/?id=102", bodyTexts: ["Same unknown title"] },
      { libraryId: "103", libraryUrl: "https://www.facebook.com/ads/library/?id=103", bodyTexts: ["Same unknown title"] },
    ],
  });

  assert.equal(products.length, 3);
  const resolved = products.find((candidate) => candidate.externalProductId === "2");
  assert.equal(resolved?.externalShopId, "1");
  assert.equal(resolved?.adDiscovery?.adCount, 2);
  assert.deepEqual(resolved?.adDiscovery?.ads.map((ad) => ad.libraryId), ["100", "101"]);
  assert.deepEqual(resolved?.adDiscovery?.ads[0]?.destinationUrls, ["https://shopee.co.th/product/1/2"]);
  assert.ok((resolved?.adDiscovery?.ads[0]?.daysRunning ?? 0) > 0);
  assert.equal(products.filter((candidate) => !candidate.externalProductId).length, 2);
  assert.equal(products.filter(isResolvedShopeeAdCandidate).length, 1);
});

test("keeps per-ad caption, page name, and validated preview images", () => {
  const [candidate] = normalizeMetaAdsToCandidates({
    conditions: CONDITIONS,
    scannedAt: SCANNED_AT,
    ads: [{
      libraryId: "150",
      libraryUrl: "https://www.facebook.com/ads/library/?id=150",
      pageName: "Shopee Store",
      bodyTexts: ["Compact ad caption"],
      imageUrls: ["https://cdn.example/ad.jpg", "http://invalid.example/ad.jpg"],
    }],
  });
  assert.equal(candidate?.adDiscovery?.ads[0]?.pageName, "Shopee Store");
  assert.equal(candidate?.adDiscovery?.ads[0]?.caption, "Compact ad caption");
  assert.deepEqual(candidate?.adDiscovery?.ads[0]?.imageUrls, ["https://cdn.example/ad.jpg"]);
});

test("splits a carousel into selectable candidates for each exact Shopee product", () => {
  const candidates = normalizeMetaAdsToCandidates({
    conditions: CONDITIONS,
    scannedAt: SCANNED_AT,
    ads: [{
      libraryId: "151",
      libraryUrl: "https://www.facebook.com/ads/library/?id=151",
      bodyTexts: ["Carousel caption"],
      destinationUrls: ["https://shopee.co.th/product/11/101", "https://shopee.co.th/product/11/102"],
    }],
  });
  assert.deepEqual(candidates.map((candidate) => candidate.externalProductId), ["101", "102"]);
  assert.ok(candidates.every(isResolvedShopeeAdCandidate));
});

test("resolves Meta redirects to Shopee universal product links and rejects non-Shopee destinations", () => {
  const candidates = normalizeMetaAdsToCandidates({
    conditions: CONDITIONS,
    scannedAt: SCANNED_AT,
    ads: [
      {
        libraryId: "152",
        libraryUrl: "https://www.facebook.com/ads/library/?id=152",
        destinationUrls: ["https://l.facebook.com/l.php?u=https%3A%2F%2Fshopee.co.th%2Funiversal-link%2Fproduct%2F95051440%2F9521478594%3Futm_source%3Dmeta"],
      },
      {
        libraryId: "153",
        libraryUrl: "https://www.facebook.com/ads/library/?id=153",
        destinationUrls: ["https://example.com/product/1/2"],
      },
    ],
  });
  assert.equal(candidates.length, 2);
  assert.equal(candidates.filter(isResolvedShopeeAdCandidate).length, 1);
  assert.equal(candidates.find(isResolvedShopeeAdCandidate)?.externalProductId, "9521478594");
});

test("manual attachment validates product identity and merging preserves checked affiliate state", () => {
  const [unresolved] = normalizeMetaAdsToCandidates({
    conditions: CONDITIONS,
    scannedAt: SCANNED_AT,
    ads: [{ libraryId: "200", libraryUrl: "https://www.facebook.com/ads/library/?id=200", bodyTexts: ["Lamp"] }],
  });
  assert.ok(unresolved);
  assert.equal(attachShopeeProductUrl(unresolved, "https://example.com/product/4/5"), null);
  const attached = attachShopeeProductUrl(unresolved, "https://shopee.co.th/product/4/5?utm_campaign=test");
  assert.equal(attached?.externalShopId, "4");
  assert.equal(attached?.externalProductId, "5");
  assert.equal(attached?.adDiscovery?.destinationResolution, "resolved");

  const checked = { ...attached!.adDiscovery!, affiliateCheckStatus: "checked" as const };
  const merged = mergeAdDiscoveryMetadata(checked, { ...checked, ads: [{ libraryId: "201", libraryUrl: "https://www.facebook.com/ads/library/?id=201" }] });
  assert.equal(merged?.affiliateCheckStatus, "checked");
  assert.equal(merged?.adCount, 2);
});

test("manual imports validate the Meta Library ID and resolve an explicitly supplied Shopee product", () => {
  const candidate = createManualMetaAdCandidate({
    libraryUrl: "https://www.facebook.com/ads/library/?id=300&access_token=should-not-be-kept",
    productUrl: "https://shopee.co.th/product/7/8?utm_source=meta",
    title: "Thai lamp ad",
    startedOn: "2026-12-20",
    conditions: { sourceMode: "manual" },
    scannedAt: SCANNED_AT,
  });
  assert.equal(candidate?.adDiscovery?.conditions.sourceMode, "manual");
  assert.equal(candidate?.externalShopId, "7");
  assert.equal(candidate?.externalProductId, "8");
  assert.equal(candidate?.adDiscovery?.ads[0]?.libraryId, "300");
  assert.equal(candidate?.adDiscovery?.ads[0]?.libraryUrl, "https://www.facebook.com/ads/library/?id=300");
  assert.equal(candidate?.adDiscovery?.destinationResolution, "resolved");
  assert.equal(createManualMetaAdCandidate({
    libraryUrl: "https://facebook.com.attacker.example/ads/library/?id=300",
    conditions: { sourceMode: "manual" },
    scannedAt: SCANNED_AT,
  }), null);
});
