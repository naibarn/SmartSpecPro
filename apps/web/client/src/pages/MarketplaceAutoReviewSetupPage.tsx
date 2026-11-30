import { useRoute } from "wouter";
import { VStack } from "@astryxdesign/core/VStack";
import { MarketplaceAutoReviewCompliancePanel } from "@/components/marketplaceCapture/MarketplaceAutoReviewCompliancePanel";
import MarketplaceCaptureProductDetail from "./MarketplaceCaptureProductDetail";

export default function MarketplaceAutoReviewSetupPage() {
  const [, params] = useRoute("/marketplace/auto-review/new/:productId");
  const productId = params?.productId ?? "";

  return (
    <>
      {productId ? (
        <VStack as="section" gap={3} padding={4}>
          <MarketplaceAutoReviewCompliancePanel productId={productId} />
        </VStack>
      ) : null}
      <MarketplaceCaptureProductDetail />
    </>
  );
}
