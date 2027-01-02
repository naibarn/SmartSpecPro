import assert from "node:assert/strict";
import test from "node:test";

import { normalizeShopeeAffiliateCommissionResponse, normalizeShopeeAffiliateDomCandidate, parseShopeeAffiliateOfferDetailCommissionText, shouldInspectExactShopeeAffiliateOffer } from "./shopeeAffiliateCommission";
import { parseShopeeProductUrl } from "../content/utils/number";

const identity = { shopId: "95051440", itemId: "9521478594", checkedAt: "2026-12-30T03:00:00.000Z" };

test("parses the product URL shown in the Shopee screenshot and supported meta links", () => {
  const directProduct = parseShopeeProductUrl("https://shopee.co.th/product/29668843/1759171698?channel_type=fb&content_type=REELS");
  assert.equal(directProduct.shopId, "29668843");
  assert.equal(directProduct.itemId, "1759171698");

  const colonSeoProduct = parseShopeeProductUrl("https://shopee.co.th/MAYBELLINE-FIT-ME-CONCEALER-i:29668843.1678917115?extraParams=%7B%7D");
  assert.equal(colonSeoProduct.shopId, "29668843");
  assert.equal(colonSeoProduct.itemId, "1678917115");
  assert.equal(colonSeoProduct.canonicalUrl, "https://shopee.co.th/product/29668843/1678917115");

  const screenshotUrl = "https://shopee.co.th/เกลดเซ็นท์เต็ด-เจลหอมปรับอากาศ-180กรัม-แพ็คคู่-Glade-Scented-Gel-2x180g-Twinpack-i.95051440.9521478594?extraParams=%7B%7D";
  const screenshotProduct = parseShopeeProductUrl(screenshotUrl);
  assert.equal(screenshotProduct.shopId, identity.shopId);
  assert.equal(screenshotProduct.itemId, identity.itemId);
  assert.equal(screenshotProduct.canonicalUrl, "https://shopee.co.th/product/95051440/9521478594");
  assert.equal(parseShopeeProductUrl("https://shopee.co.th/lp/meta/95051440/9521478594").itemId, identity.itemId);
  assert.equal(parseShopeeProductUrl("https://shopee.co.th/universal-link/product/95051440/9521478594?utm_source=meta").shopId, identity.shopId);
  assert.equal(parseShopeeProductUrl("https://attacker.example/product/95051440/9521478594").itemId, null);
  assert.equal(parseShopeeProductUrl("untrusted-i.95051440.9521478594").itemId, null);
});

test("parses the exact ARCA product URL and the channel-specific ExtraComm table", () => {
  const parsed = parseShopeeProductUrl("https://shopee.co.th/product/57198184/1001859208?fbclid=tracking");
  assert.equal(parsed.shopId, "57198184");
  assert.equal(parsed.itemId, "1001859208");

  const commission = parseShopeeAffiliateOfferDetailCommissionText(
    "ค่าคอมมิชชัน ประเภทช่องทาง EXTRA COMM ค่าคอมช้อปปี้ ค่าคอมมิชชันโดยประมาณ "
      + "ช้อปปี้วิดีโอ 10% (฿19.30) 0% (฿0.00) ฿19.30 "
      + "โซเชียลมีเดีย 10% (฿19.30) 2% (฿3.86) ฿23.16 "
      + "ช้อปปี้ไลฟ์ 10% (฿19.30) 0% (฿0.00) ฿19.30",
  );
  assert.deepEqual(commission, {
    commissionRatePercent: 12,
    sellerCommissionPercent: 10,
    shopeeCommissionPercent: 2,
    isExtraCommission: true,
  });
});

test("verifies only the exact Shopee item and normalizes commission evidence", () => {
  const result = normalizeShopeeAffiliateCommissionResponse({
    httpStatus: 200,
    payload: {
      code: 0,
      data: {
        list: [
          { item_id: "9521478593", shop_id: "95051440", default_commission_rate: 12 },
          {
            item_id: "9521478594",
            shop_id: "95051440",
            name: "Glade Scented Gel Twinpack",
            price: "125.00",
            seller_commission_rate: "8",
            shopee_commission_rate: "2",
            is_ams_offer: true,
          },
        ],
      },
    },
  }, identity);

  assert.equal(result.status, "verified_exact_match");
  assert.equal(result.commissionRatePercent, 10);
  assert.equal(result.sellerCommissionPercent, 8);
  assert.equal(result.shopeeCommissionPercent, 2);
  assert.equal(result.isExtraCommission, true);
  assert.equal(result.estimatedCommissionAmount, 12.5);
  assert.equal(result.productName, "Glade Scented Gel Twinpack");
});

test("does not accept a matching item id from another shop", () => {
  const result = normalizeShopeeAffiliateCommissionResponse({
    httpStatus: 200,
    payload: { code: 0, data: { list: [{ item_id: "9521478594", shop_id: "1", commission_rate: 10 }] } },
  }, identity);
  assert.equal(result.status, "not_found");
  const missingShop = normalizeShopeeAffiliateCommissionResponse({
    httpStatus: 200,
    payload: { code: 0, data: { list: [{ item_id: identity.itemId, commission_rate: 7 }] } },
  }, identity);
  assert.equal(missingShop.status, "not_found");
});

test("accepts an exact DOM offer card and calculates its commission", () => {
  const target = { shopId: "168932539", itemId: "54706158922", checkedAt: identity.checkedAt };
  const result = normalizeShopeeAffiliateDomCandidate({
    externalShopId: target.shopId,
    externalProductId: target.itemId,
    title: "GQ EVERYDAY Mini Crossbody Puffy Bag",
    priceText: "฿263.00",
    commissionRatePercent: 7,
    sellerCommissionPercent: 7,
    shopeeCommissionPercent: 0,
    badges: ["extra_comm"],
  }, target);
  assert.equal(result?.status, "verified_dom_match");
  assert.equal(result?.source, "affiliate_dom");
  assert.equal(result?.commissionRatePercent, 7);
  assert.equal(result?.sellerCommissionPercent, 7);
  assert.equal(result?.shopeeCommissionPercent, 0);
  assert.equal(result?.estimatedCommissionAmount, 18.41);
  assert.equal(result?.isExtraCommission, true);
});

test("does not accept DOM commission when either exact product ID differs", () => {
  assert.equal(normalizeShopeeAffiliateDomCandidate({
    externalShopId: "1",
    externalProductId: "54706158922",
    commissionRatePercent: 7,
  }, { shopId: "168932539", itemId: "54706158922" }), null);
  assert.equal(normalizeShopeeAffiliateDomCandidate({
    externalShopId: "168932539",
    externalProductId: "2",
    commissionRatePercent: 7,
  }, { shopId: "168932539", itemId: "54706158922" }), null);
});

test("keeps login, rate limit, request error, and no-match statuses distinct", () => {
  assert.equal(normalizeShopeeAffiliateCommissionResponse({ httpStatus: 401, pageUrl: "https://affiliate.shopee.co.th/login" }, identity).status, "login_required");
  assert.equal(normalizeShopeeAffiliateCommissionResponse({ httpStatus: 429 }, identity).status, "rate_limited");
  assert.equal(normalizeShopeeAffiliateCommissionResponse({ httpStatus: 200, payload: { code: 90309999 } }, identity).status, "request_error");
  assert.equal(normalizeShopeeAffiliateCommissionResponse({ httpStatus: 200, payload: { code: 0, data: { list: [] } } }, identity).status, "not_found");
});

test("returns an exact product without a commission as offer unavailable", () => {
  const result = normalizeShopeeAffiliateCommissionResponse({
    httpStatus: 200,
    payload: { code: 0, data: { list: [{ item_id: "9521478594", shop_id: "95051440", name: "Product" }] } },
  }, identity);
  assert.equal(result.status, "offer_unavailable");
});

test("opens the exact offer page when a general offer candidate has no verified commission", () => {
  assert.equal(shouldInspectExactShopeeAffiliateOffer({
    xhrEvidence: { status: "request_error", commissionRatePercent: null },
    domEvidence: { status: "offer_unavailable", commissionRatePercent: null },
    includeAffiliateLink: true,
    hasAffiliateLink: true,
  }), true);
});

test("skips the exact offer page when commission and requested affiliate link are already verified", () => {
  assert.equal(shouldInspectExactShopeeAffiliateOffer({
    xhrEvidence: { status: "verified_exact_match", commissionRatePercent: 0 },
    domEvidence: null,
    includeAffiliateLink: true,
    hasAffiliateLink: true,
  }), false);
});

test("opens the exact offer page when a verified commission still needs an affiliate link", () => {
  assert.equal(shouldInspectExactShopeeAffiliateOffer({
    xhrEvidence: { status: "verified_exact_match", commissionRatePercent: 8 },
    includeAffiliateLink: true,
    hasAffiliateLink: false,
  }), true);
});
