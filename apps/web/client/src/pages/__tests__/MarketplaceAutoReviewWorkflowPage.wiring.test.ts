import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const appSource = readFileSync(
  resolve(process.cwd(), "client/src/App.tsx"),
  "utf8"
);
const workflowSource = readFileSync(
  resolve(
    process.cwd(),
    "client/src/pages/MarketplaceAutoReviewWorkflowPage.tsx"
  ),
  "utf8"
);
const surfaceSource = readFileSync(
  resolve(
    process.cwd(),
    "client/src/components/marketplaceCapture/StagedCheckpointReviewSurface.tsx"
  ),
  "utf8"
);
const panelSource = readFileSync(
  resolve(
    process.cwd(),
    "client/src/components/marketplaceCapture/StagedCheckpointReviewPanel.tsx"
  ),
  "utf8"
);
const productSource = readFileSync(
  resolve(
    process.cwd(),
    "client/src/pages/MarketplaceCaptureProductDetail.tsx"
  ),
  "utf8"
);
const jobsPageSource = readFileSync(
  resolve(process.cwd(), "client/src/pages/MarketplaceAutoReviewJobsPage.tsx"),
  "utf8"
);
const marketplaceCaptureRouterSource = readFileSync(
  resolve(process.cwd(), "server/routers/marketplaceCapture.ts"),
  "utf8"
);
const marketplaceAutoReviewServiceSource = readFileSync(
  resolve(process.cwd(), "server/services/marketplaceAutoReviewService.ts"),
  "utf8"
);
const storyboardSource = readFileSync(
  resolve(process.cwd(), "client/src/pages/StoryboardReviewPage.tsx"),
  "utf8"
);

describe("Marketplace staged auto-review workflow page wiring", () => {
  it("registers an authenticated dedicated run route", () => {
    expect(appSource).toContain("MarketplaceAutoReviewWorkflowPage");
    expect(appSource).toContain("/marketplace/auto-review/new/:productId");
    expect(appSource).toContain("/marketplace/auto-review/:runId");
    expect(workflowSource).toContain("StagedCheckpointReviewSurface");
    expect(workflowSource).toContain("MarketplaceAutoReviewLegacyDetails");
    expect(workflowSource).toContain("onCreateStaged");
    expect(workflowSource).toContain("Job Workbench");
    expect(surfaceSource).toContain("StagedCheckpointReviewPanel");
    expect(panelSource).toContain("Checkpoint progress");
    expect(workflowSource).toContain("ไป Storyboard Review");
  });

  it("routes N/A through the existing Auto Review setup and product picker", () => {
    expect(appSource).toContain('path="/marketplace/auto-review/new/:productId"');
    expect(appSource).not.toContain('path="/marketplace/auto-review/new/N/A"');
    expect(appSource).not.toContain("MarketplaceAutoReviewNoProductPage");
    expect(jobsPageSource).toContain("MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID");
    expect(jobsPageSource).toContain("Visual Entertainment · ไม่มีสินค้า");
    expect(productSource).toContain("isMarketplaceAutoReviewNoProductId(productId)");
    expect(productSource).toContain(
      "decodeMarketplaceAutoReviewProductIdPathSegment(encodedProductId)"
    );
    expect(productSource).toMatch(
      /if \(!isProductlessAutoReview\)\s*\{\s*if \(product\.isLoading\)/
    );
    expect(productSource).toContain(
      'isProductlessAutoReview ? "visual_entertainment" : "product_review"'
    );
    expect(productSource).toContain("!isProductlessAutoReview && !resolvedProductAnchorImageUrl");
  });

  it("keeps product and storyboard pages as entry points to the workbench", () => {
    expect(productSource).toContain("isAutoReviewJobSetupRoute");
    expect(productSource).toContain("ตั้งค่า Job Review");
    expect(productSource).toContain("/marketplace/auto-review/new/");
    expect(productSource).toMatch(
      /const autoStoryboardReviewSurface\s*=\s*\n\s*isAutoReviewJobSetupRoute &&/
    );
    expect(productSource).toContain(
      "isAutoReviewJobSetupRoute && showAutoReviewRuns"
    );
    expect(productSource).toContain(
      'isAutoReviewJobSetupRoute ? "" : "hidden"'
    );
    expect(productSource).toContain(
      "/marketplace/auto-review/${encodeURIComponent(stagedAutoReviewRunId)}"
    );
    expect(productSource).toContain(
      '"เปิด Job Workbench แล้ว กรุณาตรวจ Prompt และผลลัพธ์รายช็อตก่อนใช้เครดิต"'
    );
    expect(storyboardSource).toContain(
      "/marketplace/auto-review/${encodeURIComponent(stagedWorkflowRunId)}"
    );
    expect(storyboardSource).toContain(
      "Storyboard Review คือขั้นแก้ละเอียดหลังผ่าน Job Workbench"
    );
    expect(productSource).not.toContain("<StagedCheckpointReviewPanel");
    expect(storyboardSource).not.toContain("<StagedCheckpointReviewPanel");
  });

  it("filters Auto Review jobs by content mode across server-side pages", () => {
    expect(jobsPageSource).toContain('id="auto-review-content-mode-filter"');
    expect(jobsPageSource).toContain("MARKETPLACE_AUTO_REVIEW_CONTENT_MODES.map");
    expect(jobsPageSource).toContain('product_review: "รีวิวสินค้า"');
    expect(jobsPageSource).toContain('product_inspired: "Content จากสินค้า"');
    expect(jobsPageSource).toContain('visual_entertainment: "Visual Entertainment"');
    expect(jobsPageSource).toContain(
      'documentary_visual_explainer: "Documentary & Visual Explainer"'
    );
    expect(jobsPageSource).toContain("contentMode:");
    expect(marketplaceCaptureRouterSource).toContain(
      "contentMode: z.enum(MARKETPLACE_AUTO_REVIEW_CONTENT_MODES).optional()"
    );
    expect(marketplaceAutoReviewServiceSource).toContain(
      "contentMode?: MarketplaceAutoReviewContentMode;"
    );
    expect(marketplaceAutoReviewServiceSource).toContain(
      "includeProductShowcase?: boolean;"
    );
    expect(marketplaceAutoReviewServiceSource).toContain(
      "metadataJson}->'referenceAnchors'->>'contentMode'"
    );
    expect(marketplaceAutoReviewServiceSource).toContain(
      "metadataJson}->'referenceAnchors'->'emotionalDirection'->>'contentMode'"
    );
    expect(marketplaceAutoReviewServiceSource).toContain("'product_review'");
  });

  it("pairs educational product-review choices and sends the resolved structure with run anchors", () => {
    expect(productSource).toContain('id: "product_education"');
    expect(productSource).toContain(
      'id: "product_problem_feature_solution_proof_fit"'
    );
    expect(productSource).toContain(
      "resolveMarketplaceAutoReviewStorytellingStructure({"
    );
    expect(productSource).toContain(
      "storytellingStructure: effectiveAutoReviewStorytellingStructure"
    );
    expect(productSource).toContain('value !== "product_review"');
  });

  it("groups Product Showcase under product review jobs", () => {
    expect(jobsPageSource).toContain('includeProductShowcase: isProductReviewPage');
    expect(jobsPageSource).toContain('contentMode !== "product_showcase"');
    expect(dashboardSource).toContain('id: "product-review-jobs"');
    expect(dashboardSource).toContain('href: "/marketplace/auto-review"');
  });

  it("keeps workbench context compact and opens the related product in a new tab", () => {
    expect(workflowSource).toContain('aria-label="ข้อมูล Job Workbench"');
    expect(workflowSource).toContain("href={productDetailHref}");
    expect(workflowSource).toContain('target="_blank"');
    expect(workflowSource).toContain('rel="noopener noreferrer"');
    expect(workflowSource).not.toContain(
      "พื้นที่ทำงานสำหรับตรวจและยืนยันทีละ checkpoint"
    );
    expect(workflowSource).not.toContain(
      "หน้านี้คือรายละเอียดของงานที่เลือก: ใช้ตรวจ Prompt และผลลัพธ์"
    );
  });

  it("does not load marketplace product data for an N/A workbench run", () => {
    expect(workflowSource).toContain(
      "isMarketplaceAutoReviewNoProductId(productId)"
    );
    expect(
      workflowSource.match(/enabled: hasMarketplaceProduct/g)
    ).toHaveLength(2);
    expect(workflowSource).toContain('"ไม่มีสินค้า (N/A)"');
  });
});
