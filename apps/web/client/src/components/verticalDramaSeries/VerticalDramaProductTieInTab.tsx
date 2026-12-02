/**
 * VerticalDramaProductTieInTab (spec feature 131, section-10/11 — Series
 * detail "Product tie-in" tab).
 *
 * Reads/edits the series' `productTieIn` JSON blob. Field names/shape mirror
 * the Create-Series Wizard's product-tie-in step (`CreateSeriesWizard.tsx`,
 * step "product"): `enabled`, `productName`, `productId`, `productImageUrl`,
 * `forbiddenClaims` (string[]). Saves via `updateSeries({ productTieIn })`,
 * merging edits into the existing object so unrelated keys (e.g.
 * `productSource`) are preserved rather than dropped.
 */

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, ImageIcon, Link2, Loader2, Save, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { trpc } from "@/lib/trpc";
import { Link } from "wouter";
import { AuthenticatedMediaImage } from "@/components/media/AuthenticatedMediaImage";
import { pickCopy, verticalDramaCopy } from "@/components/verticalDramaSeries/verticalDramaCopy";
import {
  VERTICAL_DRAMA_PRODUCT_CATEGORIES,
  VERTICAL_DRAMA_PRODUCT_CATEGORY_LABELS_TH,
  VERTICAL_DRAMA_PRODUCT_CATEGORY_LABELS_EN,
  type VerticalDramaProductCategory,
} from "@shared/verticalDramaSeries/thaiAdCompliance";
/**
 * Ad Banner Overlay (F131W, #30-A) — series-level banner design studio,
 * rendered below the existing tie-in config behind its own tenant flag. Own
 * import block (new feature, keeps this tab's diff scoped) — see
 * `VerticalDramaAdBannerStudio.tsx`'s own header doc comment.
 */
import { useTenantFeatureFlag } from "@/hooks/useTenantFeatureFlag";
import { ProductComplianceRiskNotice } from "@/components/marketplaceCapture/ProductComplianceRiskNotice";
import { VerticalDramaAdBannerStudio } from "@/components/verticalDramaSeries/VerticalDramaAdBannerStudio";
import {
  VerticalDramaComplianceRecoveryComposer,
  type ProductTieInRecoveryAction,
} from "@/components/verticalDramaSeries/VerticalDramaComplianceRecoveryComposer";

/**
 * Loose shape for the `productTieIn` JSON column — wider than the parent
 * page's narrow `{ enabled?: boolean }` typing so we can read/edit the extra
 * fields the wizard already writes (productName/productId/productImageUrl/
 * forbiddenClaims) without unsafe casts at every access site.
 *
 * `marketplaceCaptureId` and `videoNarrationCaption` are ADDITIVE fields for
 * linking this series' product tie-in to an existing Marketplace-capture
 * session (`marketplaceCapture` router/tables) and for a free-text narration
 * caption used when writing the video's story/genre tie-in — both are
 * merge-patched the same way as the existing fields, so no backend/schema
 * change is required.
 */
export interface VerticalDramaProductTieIn {
  enabled?: boolean;
  productName?: string;
  /** Physical product dimensions supplied by the user for visual scale grounding. */
  productDimensions?: string;
  productId?: string;
  productImageUrl?: string;
  productSource?: string;
  forbiddenClaims?: string[];
  /** Links to an existing `marketplace_capture_sessions.id` (see marketplaceCapture router). */
  marketplaceCaptureId?: string;
  /** Free-text caption describing how the product ties into the story/genre, for video narration. */
  videoNarrationCaption?: string;
  /**
   * Additive (2026-07-06 Thai ad-compliance upgrade) — broad product category
   * driving the mandatory disclosure line applied to tie-in dialogue. See
   * `@shared/verticalDramaSeries/thaiAdCompliance.ts`.
   */
  productCategory?: VerticalDramaProductCategory;
  /** Bounded user-authored copy recovery history; entries never confer clearance. */
  complianceRecoveryHistory?: unknown[];
  [key: string]: unknown;
}

type PendingComplianceRecovery = {
  action: ProductTieInRecoveryAction;
  sourceCaption: string;
  candidateCaption: string;
};
export interface VerticalDramaProductTieInTabProps {
  lang: "th" | "en";
  seriesId: string;
  productTieIn: VerticalDramaProductTieIn | null | undefined;
  readOnly: boolean;
  onSaved?: () => void;
}

export function VerticalDramaProductTieInTab({
  lang,
  seriesId,
  productTieIn,
  readOnly,
  onSaved,
}: VerticalDramaProductTieInTabProps) {
  const [enabled, setEnabled] = useState(Boolean(productTieIn?.enabled));
  const [productName, setProductName] = useState(productTieIn?.productName ?? "");
  const [productDimensions, setProductDimensions] = useState(
    productTieIn?.productDimensions ?? "",
  );
  const [forbiddenClaims, setForbiddenClaims] = useState(
    (productTieIn?.forbiddenClaims ?? []).join(", "),
  );
  const [marketplaceCaptureId, setMarketplaceCaptureId] = useState(
    productTieIn?.marketplaceCaptureId ?? "",
  );
  const [videoNarrationCaption, setVideoNarrationCaption] = useState(
    productTieIn?.videoNarrationCaption ?? "",
  );
  const [productCategory, setProductCategory] = useState<VerticalDramaProductCategory | "">(
    productTieIn?.productCategory ?? "",
  );
  const [productId, setProductId] = useState(productTieIn?.productId ?? "");
  const [pendingComplianceRecovery, setPendingComplianceRecovery] = useState<PendingComplianceRecovery | null>(null);
  const productSelectTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setEnabled(Boolean(productTieIn?.enabled));
    setProductName(productTieIn?.productName ?? "");
    setProductDimensions(productTieIn?.productDimensions ?? "");
    setForbiddenClaims((productTieIn?.forbiddenClaims ?? []).join(", "));
    setMarketplaceCaptureId(productTieIn?.marketplaceCaptureId ?? "");
    setVideoNarrationCaption(productTieIn?.videoNarrationCaption ?? "");
    setProductCategory(productTieIn?.productCategory ?? "");
    setProductId(productTieIn?.productId ?? "");
  }, [productTieIn]);

  // Populates the "link marketplace capture" picker.
  const capturesQuery = trpc.marketplaceCapture.listCaptures.useQuery({ limit: 50 });
  const productsQuery = trpc.marketplaceCapture.listProducts.useQuery({
    limit: 100,
    ownerOnly: true,
    platform: "all",
    sortMode: "updated",
  });
  const productComplianceQuery = trpc.marketplaceCapture.getProductComplianceProfile.useQuery(
    { productId },
    { enabled: Boolean(productId) },
  );
  const productRows = Array.isArray(productsQuery.data)
    ? productsQuery.data
    : productsQuery.data?.items ?? [];

  // Once linked, fetch the storytelling-ready handoff (product name + curated
  // images) for this capture rather than the raw capture record. The
  // procedure's return type is a loose `Record<string, unknown>` jsonb blob
  // (it may come from either a synced insight row or the basic-handoff
  // builder), so we narrow to the fields this UI actually reads.
  const handoffQuery = trpc.marketplaceCapture.getStorytellingHandoff.useQuery(
    { captureId: marketplaceCaptureId },
    { enabled: Boolean(marketplaceCaptureId) },
  );
  const handoff = handoffQuery.data as
    | { productName?: string; selectedImages?: { url: string; role?: string }[] }
    | undefined;

  const utils = trpc.useUtils();
  const updateMutation = trpc.verticalDramaSeries.updateSeries.useMutation({
    onSuccess: (_result, variables) => {
      toast.success(variables.productTieIn?.enabled === false
        ? lang === "th" ? "นำการเชื่อมโยงเชิงพาณิชย์ออกแล้ว" : "Commercial tie-in removed"
        : lang === "th" ? "บันทึกสินค้าผูกเรื่องแล้ว" : "Product tie-in saved");
      void utils.verticalDramaSeries.get.invalidate();
      setPendingComplianceRecovery(null);
      onSaved?.();
    },
    onError: (err: { message?: string }) => {
      setEnabled(Boolean(productTieIn?.enabled));
      toast.error(
        err?.message || (lang === "th" ? "บันทึกสินค้าผูกเรื่องไม่สำเร็จ" : "Failed to save product tie-in"),
      );
    },
  });

  const handleSave = () => {
    const merged: VerticalDramaProductTieIn = {
      ...(productTieIn ?? {}),
      enabled,
      productName: productName.trim() || undefined,
      productId: productId || undefined,
      productDimensions: productDimensions.trim() || undefined,
      forbiddenClaims: forbiddenClaims
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      marketplaceCaptureId: marketplaceCaptureId || undefined,
      videoNarrationCaption: videoNarrationCaption.trim() || undefined,
      productCategory: productCategory || undefined,
    };
    if (pendingComplianceRecovery) {
      const priorHistory = Array.isArray(productTieIn?.complianceRecoveryHistory)
        ? productTieIn.complianceRecoveryHistory.slice(-9)
        : [];
      merged.complianceRecoveryHistory = [
        ...priorHistory,
        {
          ...pendingComplianceRecovery,
          savedAt: new Date().toISOString(),
        },
      ];
    }
    updateMutation.mutate({ seriesId, productTieIn: merged });
  };

  const dirty =
    enabled !== Boolean(productTieIn?.enabled) ||
    productName !== (productTieIn?.productName ?? "") ||
    productId !== (productTieIn?.productId ?? "") ||
    productDimensions !== (productTieIn?.productDimensions ?? "") ||
    forbiddenClaims !== (productTieIn?.forbiddenClaims ?? []).join(", ") ||
    marketplaceCaptureId !== (productTieIn?.marketplaceCaptureId ?? "") ||
    videoNarrationCaption !== (productTieIn?.videoNarrationCaption ?? "") ||
    productCategory !== (productTieIn?.productCategory ?? "") ||
    pendingComplianceRecovery !== null;

  // Ad Banner Overlay (F131W, #30-A) — series-level banner design studio,
  // rendered as its own section below this tab's existing tie-in config.
  const adBannerOverlayEnabled = useTenantFeatureFlag("verticalDramaSeriesAdBannerOverlay");
  const complianceAssessment = productComplianceQuery.data?.latestAssessment;
  const complianceCleared = complianceAssessment?.checkpoint === "PRODUCT_INTAKE" &&
    complianceAssessment.verificationStatus === "VERIFIED" &&
    ["ALLOW", "WARN"].includes(complianceAssessment.decision);
  const complianceReasonCodes = (complianceAssessment?.findingsSummary ?? []).flatMap((item) =>
    typeof item.reasonCode === "string" ? [item.reasonCode] : [],
  );
  const complianceCopy = lang === "th" ? {
    linkedProduct: "สินค้าใน Marketplace ที่ใช้ตรวจข้อกำหนด",
    chooseProduct: "เลือกสินค้าที่บันทึกไว้เพื่อเชื่อมผลตรวจ",
    noProduct: "ยังไม่ได้เชื่อมสินค้าใน Marketplace การผูกสินค้ากับเรื่องยังไม่มีผลตรวจสินค้าและจะถูกจำกัดสำหรับการเผยแพร่เชิงพาณิชย์",
    loading: "กำลังโหลดผลตรวจสินค้า…",
    unavailable: "โหลดผลตรวจสินค้าไม่ได้ การเผยแพร่เชิงพาณิชย์ยังถูกระงับชั่วคราว แต่ยังบันทึกและสร้างเรื่องต่อได้",
    cleared: "ผลตรวจสินค้าเบื้องต้นผ่าน แต่ยังไม่อนุญาตเผยแพร่ ต้องตรวจบท สื่อ และแพลตฟอร์มก่อน",
    held: "ยังไม่อนุญาตให้เผยแพร่เชิงพาณิชย์",
    unchecked: "ยังไม่มีผลตรวจสินค้า การเผยแพร่เชิงพาณิชย์ยังไม่ผ่านการตรวจสอบ",
    review: "ตรวจหมวดหมู่และหลักฐานสินค้า",
    removeTieInAction: "นำสินค้าผูกเรื่องออก",
    decision: "ผลตรวจ",
    versions: "เวอร์ชันนโยบาย",
    legalScope: "ข้อกำหนดทางกฎหมาย",
    platformScope: "ข้อกำหนดของแพลตฟอร์ม",
    riskScope: "นโยบายความเสี่ยงภายใน",
    recovery: "ทางเลือกที่อนุญาต",
    replaceProduct: "เปลี่ยนสินค้า",
    replaceProductHelp: "เลือกสินค้าอื่นจากรายการ แล้วกดบันทึก ระบบจะตรวจสินค้าที่เปลี่ยนใหม่ก่อนเผยแพร่เชิงพาณิชย์",
    removeTieIn: "นำการเชื่อมโยงเชิงพาณิชย์ออก",
    continueStory: "สร้างเรื่องราวต่อได้",
    continueStoryHelp: "สร้างบทและสตอรี่บอร์ดต่อได้ การระงับนี้มีผลเฉพาะการผูกสินค้าเพื่อเผยแพร่เชิงพาณิชย์",
    saveDraft: "บันทึกฉบับร่างที่ยังไม่เผยแพร่",
    saveDraftHelp: "เก็บงานไว้เป็นฉบับร่างได้ ระบบจะไม่เผยแพร่เชิงพาณิชย์จนกว่าจะผ่านการตรวจครบ",
    safeRewrite: "ปรับข้อความให้ปลอดภัย",
    removeClaim: "นำคำกล่าวอ้างออก",
    source: "เปิดแหล่งนโยบาย",
    retry: "ลองอีกครั้ง",
  } : {
    linkedProduct: "Marketplace product used for compliance review",
    chooseProduct: "Select a saved product to link its compliance assessment",
    noProduct: "No Marketplace product is linked. This tie-in has no product assessment and remains restricted for commercial publishing.",
    loading: "Loading product assessment…",
    unavailable: "Could not load the product assessment. Commercial publishing is temporarily held; saving and story generation can continue.",
    cleared: "Product intake check passed. Commercial publishing is not cleared until script, media, and platform checks pass.",
    held: "Commercial publishing is not cleared",
    unchecked: "No product assessment is available. Commercial publishing has not been cleared.",
    review: "Review product classification and evidence",
    removeTieInAction: "Remove commercial tie-in",
    decision: "Assessment",
    versions: "Policy versions",
    legalScope: "Legal requirement",
    platformScope: "Platform requirement",
    riskScope: "Internal risk policy",
    recovery: "Allowed recovery actions",
    replaceProduct: "Replace product",
    replaceProductHelp: "Choose another saved product and save. The replacement must pass compliance review before commercial publishing.",
    removeTieIn: "Remove commercial tie-in",
    continueStory: "Continue story generation",
    continueStoryHelp: "You can continue the script and storyboard. This hold applies only to the commercial product tie-in.",
    saveDraft: "Save unpublished draft",
    saveDraftHelp: "Keep the work as an unpublished draft. Commercial publishing stays blocked until all required checks pass.",
    safeRewrite: "Use a safe rewrite",
    removeClaim: "Remove affected claim",
    source: "Open policy source",
    retry: "Retry",
  };

  function complianceReasonLabel(reasonCode: unknown): string {
    if (reasonCode === "TH_FDA_HERBAL_AUTHORIZATION_REVIEW_REQUIRED") {
      return lang === "th" ? "ต้องตรวจสอบการอนุญาตผลิตภัณฑ์สมุนไพร" : "Herbal product authorization review required";
    }
    if (reasonCode === "SHOPEE_AFFILIATE_PROHIBITED_PRODUCT") {
      return lang === "th" ? "หมวดหมู่นี้ไม่อนุญาตให้โปรโมตผ่าน Shopee Affiliate" : "This category is prohibited for Shopee affiliate promotion";
    }
    if (typeof reasonCode !== "string") return lang === "th" ? "พบเงื่อนไขที่ต้องตรวจสอบ" : "A policy condition requires review";
    return reasonCode.replaceAll("_", " ").toLowerCase().replace(/^\w/, letter => letter.toUpperCase());
  }

  function complianceScopeLabel(scope: unknown): string {
    if (scope === "LEGAL") return complianceCopy.legalScope;
    if (scope === "PLATFORM") return complianceCopy.platformScope;
    if (scope === "INTERNAL_RISK") return complianceCopy.riskScope;
    return lang === "th" ? "ขอบเขตที่ต้องตรวจสอบ" : "Review scope";
  }

  function recoveryActionLabel(action: string): string {
    const labels: Record<string, string> = {
      REPLACE_PRODUCT: complianceCopy.replaceProduct,
      REMOVE_COMMERCIAL_TIE_IN: complianceCopy.removeTieIn,
      CONTINUE_STORY_GENERATION: complianceCopy.continueStory,
      SAVE_UNPUBLISHED_DRAFT: complianceCopy.saveDraft,
      SAFE_REWRITE: complianceCopy.safeRewrite,
      REMOVE_CLAIM: complianceCopy.removeClaim,
      LIMITED_REVIEW: lang === "th" ? "ใช้โหมดตรวจสอบแบบจำกัด" : "Use limited review mode",
    };
    return labels[action] ?? action.replaceAll("_", " ");
  }

  function policySourceUrl(value: unknown): string | null {
    if (typeof value !== "string") return null;
    try {
      const url = new URL(value);
      return url.protocol === "https:" ? url.toString() : null;
    } catch {
      return null;
    }
  }

  return (
    <div className="grid gap-4">
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{pickCopy(lang, verticalDramaCopy.productTieIn)}</CardTitle>
      </CardHeader>
      <CardContent className="grid w-full max-w-none gap-4">
        {readOnly && (
          <Badge variant="outline" className="w-fit">
            {pickCopy(lang, verticalDramaCopy.readOnly)}
          </Badge>
        )}

        <div className="flex items-start gap-2">
          <Checkbox
            id="product-tie-in-enabled"
            checked={enabled}
            onCheckedChange={(checked) => setEnabled(checked === true)}
            disabled={readOnly || updateMutation.isPending}
          />
          <Label htmlFor="product-tie-in-enabled" className="text-sm font-medium">
            {lang === "th" ? "เปิดใช้สินค้าผูกเรื่อง (Product tie-in)" : "Enable product tie-in"}
          </Label>
        </div>

        {enabled && (
          <>
            {productTieIn?.productImageUrl && (
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted">
                <AuthenticatedMediaImage
                  src={productTieIn.productImageUrl}
                  alt={productName || "Product"}
                  className="h-full w-full object-cover"
                />
              </div>
            )}

            <Label htmlFor="product-tie-in-compliance-product" className="text-xs font-medium text-muted-foreground">
              {complianceCopy.linkedProduct}
            </Label>
            <Select
              value={productId || undefined}
              onValueChange={(nextProductId) => {
                setProductId(nextProductId);
                const selectedProduct = productRows.find((item) => item.id === nextProductId);
                if (selectedProduct) {
                  setProductName(selectedProduct.productName ?? productName);
                  if (selectedProduct.captureId) setMarketplaceCaptureId(selectedProduct.captureId);
                }
              }}
              disabled={readOnly || updateMutation.isPending || productsQuery.isLoading}
            >
              <SelectTrigger ref={productSelectTriggerRef} id="product-tie-in-compliance-product" aria-label={complianceCopy.linkedProduct}>
                <SelectValue placeholder={productsQuery.isLoading ? complianceCopy.loading : complianceCopy.chooseProduct} />
              </SelectTrigger>
              <SelectContent>
                {productRows.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.productName} ({item.platform})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {!productComplianceQuery.isLoading ? (
              <ProductComplianceRiskNotice
                productId={productId || undefined}
                lang={lang}
                productName={productComplianceQuery.data?.product?.productName ?? productName}
                marketplaceCategoryHint={productComplianceQuery.data?.product?.marketplaceCategoryHint}
                categoryId={productComplianceQuery.data?.profile?.categoryId ?? productCategory}
                classificationStatus={productComplianceQuery.data?.profile?.classificationStatus ?? (productCategory ? "UNVERIFIED" : "CLASSIFICATION_REQUIRED")}
                productIdentity={productComplianceQuery.data?.profile?.productIdentity as Record<string, unknown> | undefined}
                classificationSuggestion={productComplianceQuery.data?.classificationSuggestion}
                savedClassificationProposal={productComplianceQuery.data?.savedClassificationProposal}
                classificationInputDigest={productComplianceQuery.data?.product?.classificationInputDigest}
                assessmentReasonCodes={complianceReasonCodes}
                assessmentDecision={complianceAssessment?.decision}
                verificationStatus={complianceAssessment?.verificationStatus}
                compactSavedClassification
              />
            ) : null}

            {productId ? (
              <Alert variant={complianceCleared ? "default" : "destructive"} aria-live="polite">
                <AlertTitle>
                  {productComplianceQuery.isLoading
                    ? complianceCopy.loading
                    : complianceAssessment
                      ? complianceCleared ? complianceCopy.cleared : complianceCopy.held
                      : productComplianceQuery.isError ? complianceCopy.unavailable : complianceCopy.unchecked}
                </AlertTitle>
                <AlertDescription>
                  {productComplianceQuery.isError ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => void productComplianceQuery.refetch()}>
                      {complianceCopy.retry}
                    </Button>
                  ) : complianceAssessment ? (
                    <>
                      {complianceCopy.decision}: {complianceAssessment.decision.replaceAll("_", " ")} · {complianceAssessment.verificationStatus.replaceAll("_", " ")}
                      {complianceAssessment.policyVersions?.length ? ` · ${complianceCopy.versions}: ${complianceAssessment.policyVersions.map((item) => `${item.packId} · ${item.version}`).join(", ")}` : ""}
                      {complianceAssessment.findingsSummary?.length ? ` · ${complianceAssessment.findingsSummary.map((item) => `${complianceScopeLabel(item.scope)}: ${complianceReasonLabel(item.reasonCode)}`).join("; ")}` : ""}
                    </>
                  ) : complianceCopy.unchecked}
                  {complianceAssessment?.findingsSummary?.map((item, index) => {
                    const sourceUrl = policySourceUrl(item.sourceUrl);
                    return sourceUrl ? <a key={`${index}:${sourceUrl}`} href={sourceUrl} target="_blank" rel="noreferrer" className="ml-2 underline">{complianceCopy.source}</a> : null;
                  })}
                  <Link className="ml-2 underline" href={`/marketplace-capture/products/${productId}/compliance`}>
                    {complianceCopy.review}
                  </Link>
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="destructive" aria-live="polite">
                <AlertTitle>{complianceCopy.held}</AlertTitle>
                <AlertDescription>{complianceCopy.noProduct}</AlertDescription>
              </Alert>
            )}
            {complianceAssessment?.allowedActions?.length ? (
              <Card aria-label={complianceCopy.recovery}>
                <CardHeader>
                  <CardTitle className="text-base">{complianceCopy.recovery}</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-2">
                {complianceAssessment.allowedActions.includes("REPLACE_PRODUCT") ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={readOnly || updateMutation.isPending || productsQuery.isLoading || productRows.length < 2}
                      onClick={() => productSelectTriggerRef.current?.focus()}
                    >
                      {recoveryActionLabel("REPLACE_PRODUCT")}
                    </Button>
                    <p className="text-xs text-muted-foreground">{complianceCopy.replaceProductHelp}</p>
                  </>
                ) : null}
                {complianceAssessment.allowedActions.includes("CONTINUE_STORY_GENERATION") ? (
                  <p className="text-sm text-muted-foreground">
                    <strong>{recoveryActionLabel("CONTINUE_STORY_GENERATION")}: </strong>{complianceCopy.continueStoryHelp}
                  </p>
                ) : null}
                {complianceAssessment.allowedActions.includes("SAVE_UNPUBLISHED_DRAFT") ? (
                  <p className="text-sm text-muted-foreground">
                    <strong>{recoveryActionLabel("SAVE_UNPUBLISHED_DRAFT")}: </strong>{complianceCopy.saveDraftHelp}
                  </p>
                ) : null}
                </CardContent>
              </Card>
            ) : null}
            {enabled && complianceAssessment?.allowedActions?.includes("REMOVE_COMMERCIAL_TIE_IN") ? (
              <Button
                type="button"
                variant="outline"
                disabled={readOnly || updateMutation.isPending}
                onClick={() => {
                  const removedTieIn = { ...(productTieIn ?? {}), enabled: false };
                  setEnabled(false);
                  updateMutation.mutate({ seriesId, productTieIn: removedTieIn });
                }}
              >
                {updateMutation.isPending ? lang === "th" ? "กำลังนำออก…" : "Removing…" : complianceCopy.removeTieInAction}
              </Button>
            ) : null}

            <div className="grid gap-1.5">
              <Label htmlFor="product-tie-in-name" className="text-xs font-medium text-muted-foreground">
                {lang === "th" ? "ชื่อสินค้า" : "Product name"}
              </Label>
              <Input
                id="product-tie-in-name"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                disabled={readOnly || updateMutation.isPending}
              />
            </div>

            <div className="grid gap-1.5">
              <Label
                htmlFor="product-tie-in-dimensions"
                className="text-xs font-medium text-muted-foreground"
              >
                {lang === "th" ? "ขนาดสินค้า" : "Product dimensions"}
              </Label>
              <Input
                id="product-tie-in-dimensions"
                value={productDimensions}
                onChange={e => setProductDimensions(e.target.value)}
                disabled={readOnly || updateMutation.isPending}
                maxLength={240}
                placeholder={
                  lang === "th"
                    ? "เช่น กว้าง 21 × ลึก 26 × สูง 29 ซม."
                    : "e.g. 21 cm wide × 26 cm deep × 29 cm tall"
                }
              />
              <p className="text-xs text-muted-foreground">
                {lang === "th"
                  ? "ระบบจะส่งขนาดนี้เป็นข้อมูลอ้างอิงสัดส่วนสินค้าให้ skill สร้าง prompt ภาพเริ่มต้น"
                  : "These measurements are passed to the prompt skill as product scale context for start-frame images."}
              </p>
            </div>

            <div className="grid gap-1.5">
              <Label
                htmlFor="product-tie-in-category"
                className="text-xs font-medium text-muted-foreground"
              >
                {lang === "th" ? "หมวดหมู่สินค้า" : "Product category"}
              </Label>
              <Select
                value={productCategory}
                onValueChange={(v) => setProductCategory(v as VerticalDramaProductCategory)}
                disabled={readOnly || updateMutation.isPending}
              >
                <SelectTrigger
                  id="product-tie-in-category"
                  aria-label={lang === "th" ? "หมวดหมู่สินค้า" : "Product category"}
                >
                  <SelectValue
                    placeholder={lang === "th" ? "เลือกหมวดหมู่" : "Select a category"}
                  />
                </SelectTrigger>
                <SelectContent>
                  {VERTICAL_DRAMA_PRODUCT_CATEGORIES.map((category) => (
                    <SelectItem key={category} value={category}>
                      {lang === "th"
                        ? VERTICAL_DRAMA_PRODUCT_CATEGORY_LABELS_TH[category]
                        : VERTICAL_DRAMA_PRODUCT_CATEGORY_LABELS_EN[category]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {lang === "th"
                  ? "บางหมวดหมู่ต้องมีคำเตือนบังคับตามกฎหมายโฆษณาไทยแนบท้ายคลิปที่มีสินค้านี้"
                  : "Some categories require a mandatory disclosure line at the end of clips featuring this product."}
              </p>
            </div>

            <div className="grid gap-1.5">
              <Label
                htmlFor="product-tie-in-forbidden-claims"
                className="text-xs font-medium text-muted-foreground"
              >
                {lang === "th" ? "ข้อความต้องห้าม (คั่นด้วยจุลภาค)" : "Forbidden claims (comma-separated)"}
              </Label>
              <Input
                id="product-tie-in-forbidden-claims"
                value={forbiddenClaims}
                onChange={(e) => setForbiddenClaims(e.target.value)}
                disabled={readOnly || updateMutation.isPending}
              />
            </div>

            <div className="grid gap-1.5">
              <Label
                htmlFor="product-tie-in-marketplace-capture"
                className="text-xs font-medium text-muted-foreground"
              >
                {lang === "th" ? "เชื่อมกับ Marketplace capture" : "Link marketplace capture"}
              </Label>

              {marketplaceCaptureId ? (
                <div className="flex flex-col gap-2 rounded-md border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm">
                      <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="font-medium">
                        {handoff?.productName ||
                          (lang === "th" ? "กำลังโหลด…" : "Loading…")}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6"
                      disabled={readOnly || updateMutation.isPending}
                      onClick={() => setMarketplaceCaptureId("")}
                      aria-label={lang === "th" ? "ยกเลิกการเชื่อม" : "Unlink"}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>

                  {handoffQuery.isLoading && (
                    <p className="text-xs text-muted-foreground">
                      {lang === "th" ? "กำลังโหลดข้อมูล…" : "Loading capture details…"}
                    </p>
                  )}

                  {Array.isArray(handoff?.selectedImages) &&
                    handoff.selectedImages.length > 0 && (
                      <div className="grid grid-cols-4 gap-1.5">
                        {handoff.selectedImages
                          .slice(0, 4)
                          .map((img, idx: number) => (
                            <div
                              key={`${img.url}-${idx}`}
                              className="flex aspect-square items-center justify-center overflow-hidden rounded border bg-muted"
                            >
                              <AuthenticatedMediaImage
                                src={img.url}
                                alt={img.role || "Product"}
                                className="h-full w-full object-cover"
                              />
                            </div>
                          ))}
                      </div>
                    )}

                  <a
                    href={`/marketplace-capture/captures/${marketplaceCaptureId}/preview`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex w-fit items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
                  >
                    {lang === "th" ? "ดูหน้า Marketplace capture" : "View marketplace capture page"}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              ) : (
                <Select
                  value={marketplaceCaptureId}
                  onValueChange={(v) => setMarketplaceCaptureId(v)}
                  disabled={readOnly || updateMutation.isPending || capturesQuery.isLoading}
                >
                  <SelectTrigger
                    id="product-tie-in-marketplace-capture"
                    aria-label={lang === "th" ? "เชื่อมกับ Marketplace capture" : "Link marketplace capture"}
                  >
                    <SelectValue
                      placeholder={
                        capturesQuery.isLoading
                          ? lang === "th"
                            ? "กำลังโหลด…"
                            : "Loading…"
                          : lang === "th"
                            ? "เลือก capture ที่จับไว้"
                            : "Select a saved capture"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {(capturesQuery.data ?? []).map((capture: { id: string; pageTitle?: string | null; platform?: string }) => (
                      <SelectItem key={capture.id} value={capture.id}>
                        {capture.pageTitle || capture.id}
                        {capture.platform ? ` (${capture.platform})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="grid gap-1.5">
              <Label
                htmlFor="product-tie-in-video-narration-caption"
                className="text-xs font-medium text-muted-foreground"
              >
                {lang === "th"
                  ? "คำบรรยายสำหรับเล่าเรื่องในวิดีโอ"
                  : "Video narration caption"}
              </Label>
              <Textarea
                id="product-tie-in-video-narration-caption"
                value={videoNarrationCaption}
                onChange={(e) => setVideoNarrationCaption(e.target.value)}
                disabled={readOnly || updateMutation.isPending}
                rows={4}
                placeholder={
                  lang === "th"
                    ? "อธิบายว่าสินค้านี้เชื่อมโยงกับเนื้อเรื่อง/แนวเรื่องอย่างไร สำหรับใช้เล่าเรื่องในวิดีโอ"
                    : "Describe how this product ties into the story/genre, for use in video narration"
                }
              />
              <VerticalDramaComplianceRecoveryComposer
                lang={lang}
                sourceCaption={videoNarrationCaption}
                allowedActions={complianceAssessment?.allowedActions ?? []}
                disabled={readOnly || updateMutation.isPending}
                onUseDraft={(draft) => {
                  setPendingComplianceRecovery(draft);
                  setVideoNarrationCaption(draft.candidateCaption);
                }}
              />
            </div>
          </>
        )}

        {!enabled && !productTieIn?.enabled && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {lang === "th"
              ? "ยังไม่ได้ผูกสินค้ากับซีรีย์นี้"
              : "No product is tied to this series yet."}
          </p>
        )}

        {!readOnly && (
          <Button
            onClick={handleSave}
            disabled={updateMutation.isPending || !dirty}
            className="w-fit gap-2"
          >
            {updateMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            {updateMutation.isPending
              ? lang === "th"
                ? "กำลังบันทึก…"
                : "Saving…"
              : lang === "th"
                ? "บันทึก"
                : "Save"}
          </Button>
        )}
      </CardContent>
    </Card>

    {adBannerOverlayEnabled && (
      <VerticalDramaAdBannerStudio
        lang={lang}
        seriesId={seriesId}
        readOnly={readOnly}
        productTieIn={productTieIn ?? null}
        productCategory={productCategory || undefined}
        onSaved={onSaved}
      />
    )}
    </div>
  );
}
