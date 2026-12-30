import assert from "node:assert/strict";
import test from "node:test";
import {
  collectMetaAdsLibraryPageCards,
  isMetaAdsLibraryUrl,
  normalizeMetaAdsLibraryPageCards,
} from "./metaAdsPageCapture";

test("recognizes Meta Ads Library pages and rejects unrelated Facebook pages", () => {
  assert.equal(isMetaAdsLibraryUrl("https://www.facebook.com/ads/library/?country=TH&q=shopee.co.th"), true);
  assert.equal(isMetaAdsLibraryUrl("https://facebook.com/ads/library/"), true);
  assert.equal(isMetaAdsLibraryUrl("https://www.facebook.com/marketplace/"), false);
  assert.equal(isMetaAdsLibraryUrl("https://evil-facebook.com/ads/library/"), false);
});

test("normalizes rendered Thai ad cards, start dates, and Shopee destinations", () => {
  const ads = normalizeMetaAdsLibraryPageCards([{
    text: "Shopee ได้รับการสนับสนุน สายคีบแบตเตอรี่อเนกประสงค์ ID คลัง: 1786519876059255 ได้เริ่มเผยแพร่เมื่อ 17 มิ.ย. 2026 Shop Now",
    links: [
      { href: "https://www.facebook.com/shopee.th/", text: "Shopee" },
      { href: "https://l.facebook.com/l.php?u=https%3A%2F%2Fshopee.co.th%2Fproduct-name%2Fi.12345.67890", text: "Shop Now" },
      { href: "https://bit.ly/sample-product", text: "Learn more" },
    ],
    imageUrls: ["https://scontent.example-cdn.com/ad-image.jpg", "http://invalid.example/image.jpg"],
  }]);

  assert.equal(ads.length, 1);
  assert.equal(ads[0].libraryId, "1786519876059255");
  assert.equal(ads[0].libraryUrl, "https://www.facebook.com/ads/library/?id=1786519876059255");
  assert.equal(ads[0].pageName, "Shopee");
  assert.equal(ads[0].startedOn, "2026-06-17T00:00:00.000Z");
  assert.equal(ads[0].destinationUrls.length, 2);
  assert.deepEqual(ads[0].bodyTexts, ["สายคีบแบตเตอรี่อเนกประสงค์"]);
  assert.deepEqual(ads[0].imageUrls, ["https://scontent.example-cdn.com/ad-image.jpg"]);
});

test("extracts the ad caption when Meta places status and Library ID before the sponsored content", () => {
  const [ad] = normalizeMetaAdsLibraryPageCards([{
    text: "กำลังใช้งาน ID คลัง: 1838564030709074 ได้เริ่มเผยแพร่เมื่อ 23 ธ.ค. 2026 แพลตฟอร์ม Facebook ดูรายละเอียดโฆษณา Huawei Mobile ได้รับการสนับสนุน โดดเด่นตั้งแต่แรกเห็น จอพับกว้างกับ Wide-Fold",
    links: [{ href: "https://www.facebook.com/huaweimobile/", text: "Huawei Mobile" }],
  }]);
  assert.equal(ad?.bodyTexts[0], "โดดเด่นตั้งแต่แรกเห็น จอพับกว้างกับ Wide-Fold");
});

test("deduplicates ads by library ID and keeps distinct external destination URLs", () => {
  const ads = normalizeMetaAdsLibraryPageCards([
    { text: "Ad Library ID 1786519876059255 Example ad text", links: [{ href: "https://example.com/product", text: "Visit" }] },
    { text: "Ad Library ID 1786519876059255 Example ad text with more words", links: [{ href: "https://shopee.co.th/product/i.12345.67890", text: "Shop Now" }] },
    { text: "A product card with no library identifier", links: [] },
  ]);
  assert.equal(ads.length, 1);
  assert.deepEqual(ads[0].destinationUrls.sort(), [
    "https://example.com/product",
    "https://shopee.co.th/product/i.12345.67890",
  ]);
});

test("collects a rendered Meta ad card from the active page DOM", () => {
  const anchor = { href: "https://shopee.co.th/product-name/i.12345.67890", innerText: "Shop Now" };
  const card = {
    innerText: "Shopee ได้รับการสนับสนุน สินค้าตัวอย่างที่น่าสนใจ รายละเอียดโปรโมชันจัดส่งฟรีและส่วนลดพิเศษ ID คลัง: 1786519876059255",
    getBoundingClientRect: () => ({ width: 800, height: 600 }),
    getClientRects: () => [{}],
    querySelectorAll: (selector: string) => selector === "a[href]" ? [anchor] : [],
  };
  const originalDocument = globalThis.document;
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { querySelectorAll: () => [card] },
  });

  try {
    const cards = collectMetaAdsLibraryPageCards();
    assert.equal(cards.length, 1);
    assert.match(cards[0].text, /1786519876059255/);
    assert.equal(cards[0].links[0]?.href, anchor.href);
  } finally {
    Object.defineProperty(globalThis, "document", { configurable: true, value: originalDocument });
  }
});
