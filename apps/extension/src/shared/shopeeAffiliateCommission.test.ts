import assert from "node:assert/strict";
import test from "node:test";

import { normalizeShopeeAffiliateCommissionResponse } from "./shopeeAffiliateCommission";
import { parseShopeeProductUrl } from "../content/utils/number";

const identity = { shopId: "95051440", itemId: "9521478594", checkedAt: "2026-12-30T03:00:00.000Z" };

test("parses the product URL shown in the Shopee screenshot and supported meta links", () => {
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
