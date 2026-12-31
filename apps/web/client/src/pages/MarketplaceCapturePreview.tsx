import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { CaptureEvidenceViewer } from "@/components/marketplace/CaptureEvidenceViewer";
import { MarketplaceInsightsSection } from "@/components/marketplace/MarketplaceInsightsSection";
import {
  ProductExtractedForm,
  productConfirmPayload,
  productFormFromExtraction,
  type ProductFormValue,
} from "@/components/marketplace/ProductExtractedForm";
import { ProductImagePicker, type ProductImageSelection } from "@/components/marketplace/ProductImagePicker";
import { LocaleToggle } from "@/components/LocaleToggle";
import { trpc } from "@/lib/trpc";
import { CheckCircle2 } from "lucide-react";

function getCaptureId(pathname: string) {
  return pathname.match(/\/marketplace-capture\/captures\/([^/]+)\/preview/)?.[1] ?? "";
}

function isProductImageAsset(asset: any) {
  return ["main_image", "description_image", "review_image"].includes(String(asset?.kind ?? ""));
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function mutationErrorMessage(error: unknown) {
  if (!error) return null;
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message ?? "Unknown error");
  }
  return String(error);
}

export default function MarketplaceCapturePreview() {
  const [location] = useLocation();
  const captureId = getCaptureId(location);
  const utils = trpc.useUtils();
  const captureQuery = trpc.marketplaceCapture.getCapture.useQuery({ captureId }, {
    enabled: Boolean(captureId),
    refetchInterval: (query) => {
      const data = query.state.data as any;
      const mirrorStatus = data?.capture?.rawPayloadJson?.marketplaceImageMirror?.status;
      const jobStatus = data?.imageMirrorJob?.status;
      const terminalJob = ["completed", "failed", "succeeded", "canceled", "cancelled", "expired"].includes(String(jobStatus ?? ""));
      return ["queued", "processing"].includes(String(mirrorStatus ?? "")) && !terminalJob ? 3_000 : false;
    },
  });
  const insightsQuery = trpc.marketplaceCapture.listInsightsByCapture.useQuery({ captureId }, { enabled: Boolean(captureId) });
  const analyzeMutation = trpc.marketplaceCapture.analyzeCapture.useMutation({
    onSuccess: () => utils.marketplaceCapture.getCapture.invalidate({ captureId }),
  });
  const retryImageMirrorMutation = trpc.marketplaceCapture.retryImageMirror.useMutation({
    onSuccess: () => utils.marketplaceCapture.getCapture.invalidate({ captureId }),
  });
  const saveDraftMutation = trpc.marketplaceCapture.saveDraftEdits.useMutation({
    onSuccess: () => utils.marketplaceCapture.getCapture.invalidate({ captureId }),
  });
  const discardMutation = trpc.marketplaceCapture.discardCapture.useMutation({
    onSuccess: () => utils.marketplaceCapture.getCapture.invalidate({ captureId }),
  });
  const confirmMutation = trpc.marketplaceCapture.confirmCapture.useMutation({
    onSuccess: () => {
      utils.marketplaceCapture.getCapture.invalidate({ captureId });
      utils.marketplaceCapture.listInsightsByCapture.invalidate({ captureId });
    },
  });
  const capture = captureQuery.data?.capture as any;
  const assets = (captureQuery.data?.assets as any[] | undefined) ?? [];
  const imageMirror = capture?.rawPayloadJson?.marketplaceImageMirror as {
    status?: string;
    requested?: number;
    attempted?: number;
    mirrored?: number;
    errors?: Array<{ message?: string }>;
  } | undefined;
  const imageMirrorJob = captureQuery.data?.imageMirrorJob as {
    status?: string;
    errorCode?: string;
    failureReason?: string;
  } | null | undefined;
  const imageMirrorJobFailed = ["failed", "canceled", "cancelled", "expired"].includes(String(imageMirrorJob?.status ?? ""));
  const imageMirrorPending = (imageMirror?.status === "queued" || imageMirror?.status === "processing") && !imageMirrorJobFailed;
  const imageMirrorIncomplete = imageMirrorJobFailed || imageMirror?.status === "partial" || imageMirror?.status === "failed" || imageMirror?.status === "queue_failed";
  const imageMirrorErrorCode = imageMirrorJob?.errorCode ?? imageMirror?.errors?.[0]?.code;
  const imageMirrorCanRetry = (imageMirrorJobFailed || ["queue_failed", "partial", "failed"].includes(String(imageMirror?.status ?? "")))
    && Array.isArray(capture?.imageCandidatesJson)
    && capture.imageCandidatesJson.length > 0;
  const extraction = useMemo(() => (capture?.normalizedResultJson ?? capture?.llmResultJson ?? {}) as any, [capture]);
  const [form, setForm] = useState<ProductFormValue>(() => productFormFromExtraction({}));
  const [images, setImages] = useState<ProductImageSelection>({ main: [], description: [], review: [], relatedExcluded: [], coverAssetId: null });
  const [highlightedEvidence, setHighlightedEvidence] = useState<string | null>(null);
  const initializedCaptureId = useRef<string | null>(null);
  const knownImageAssetIds = useRef(new Set<string>());
  const manuallySelectedCoverAssetId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!capture) return;
    const imageAssets = assets
      .filter((asset) => isProductImageAsset(asset) && String(asset.contentType ?? "").startsWith("image/"));
    const mainAssetImageIds = imageAssets
      .filter((asset) => asset.kind === "main_image")
      .map((asset) => asset.id);
    const descriptionAssetImageIds = assets
      .filter((asset) => asset.kind === "description_image" && String(asset.contentType ?? "").startsWith("image/"))
      .map((asset) => asset.id);
    const reviewAssetImageIds = assets
      .filter((asset) => asset.kind === "review_image" && String(asset.contentType ?? "").startsWith("image/"))
      .map((asset) => asset.id);
    const extractedMain = Array.isArray(extraction?.images?.main) ? extraction.images.main.filter(Boolean) : [];
    const extractedDescription = Array.isArray(extraction?.images?.description) ? extraction.images.description.filter(Boolean) : [];
    const extractedReview = Array.isArray(extraction?.images?.review) ? extraction.images.review.filter(Boolean) : [];
    const rawPayload = (capture.rawPayloadJson ?? {}) as Record<string, unknown>;
    const heroImageUrl = firstString(rawPayload.heroImageUrl, extraction?.images?.heroImageUrl, extraction?.heroImageUrl);
    const requestedHeroes = [
      heroImageUrl,
      extraction?.images?.coverAssetId,
      assets.find((asset) => asset?.metadataJson?.role === "hero")?.id,
    ].filter((value): value is string => typeof value === "string" && Boolean(value.trim()));
    const heroAssetId = requestedHeroes
      .map((requestedHero) => imageAssets.find((asset) =>
        asset.id === requestedHero ||
        asset.url === requestedHero ||
        asset.sourceUrl === requestedHero ||
        asset.metadataJson?.originalImageUrl === requestedHero
      )?.id)
      .find(Boolean);
    const isHeroReference = (value: string) => value === heroAssetId || value === heroImageUrl;
    const assetIds = imageAssets.map((asset) => String(asset.id));
    if (initializedCaptureId.current !== captureId) {
      const next = productFormFromExtraction({
        ...extraction,
        platformRawJson: {
          ...((capture.rawPayloadJson ?? {}) as Record<string, unknown>),
          ...((extraction.platformRawJson ?? {}) as Record<string, unknown>),
        },
      });
      setForm(next);
      setImages({
        main: Array.from(new Set([...(heroAssetId ? [heroAssetId] : []), ...mainAssetImageIds, ...extractedMain])).slice(0, 20),
        description: Array.from(new Set([...descriptionAssetImageIds, ...extractedDescription])).filter((id) => !isHeroReference(id)).slice(0, 20),
        review: Array.from(new Set([...reviewAssetImageIds, ...extractedReview])).filter((id) => !isHeroReference(id)).slice(0, 30),
        relatedExcluded: Array.isArray(extraction?.images?.excludedRelated) ? extraction.images.excludedRelated.filter(Boolean) : [],
        coverAssetId: heroAssetId || mainAssetImageIds[0] || imageAssets[0]?.id || null,
      });
      manuallySelectedCoverAssetId.current = undefined;
      initializedCaptureId.current = captureId;
      knownImageAssetIds.current = new Set(assetIds);
      return;
    }

    const newlyAvailable = imageAssets.filter((asset) => !knownImageAssetIds.current.has(String(asset.id)));
    if (newlyAvailable.length === 0) return;
    newlyAvailable.forEach((asset) => knownImageAssetIds.current.add(String(asset.id)));
    const newlyAvailableMain = newlyAvailable.filter((asset) => asset.kind === "main_image").map((asset) => asset.id);
    const newlyAvailableDescription = newlyAvailable.filter((asset) => asset.kind === "description_image").map((asset) => asset.id);
    const newlyAvailableReview = newlyAvailable.filter((asset) => asset.kind === "review_image").map((asset) => asset.id);
    const sourceReplacementMap = (kind: string) => new Map(
      newlyAvailable
        .filter((asset) => asset.kind === kind && typeof asset.sourceUrl === "string")
        .map((asset) => [asset.sourceUrl, asset.id] as const),
    );
    const mainReplacement = sourceReplacementMap("main_image");
    const descriptionReplacement = sourceReplacementMap("description_image");
    const reviewReplacement = sourceReplacementMap("review_image");
    setImages((current) => ({
      ...current,
      main: Array.from(new Set([
        ...(heroAssetId ? [heroAssetId] : []),
        ...current.main.map((value) => mainReplacement.get(value) ?? value),
        ...newlyAvailableMain,
      ])).slice(0, 20),
      description: Array.from(new Set([
        ...current.description.map((value) => descriptionReplacement.get(value) ?? value),
        ...newlyAvailableDescription,
      ])).filter((id) => !isHeroReference(id)).slice(0, 20),
      review: Array.from(new Set([
        ...current.review.map((value) => reviewReplacement.get(value) ?? value),
        ...newlyAvailableReview,
      ])).filter((id) => !isHeroReference(id)).slice(0, 30),
      coverAssetId: manuallySelectedCoverAssetId.current === undefined
        ? heroAssetId || current.coverAssetId || newlyAvailableMain[0] || newlyAvailable[0]?.id || null
        : manuallySelectedCoverAssetId.current,
    }));
  }, [assets, capture, captureId, extraction]);

  if (captureQuery.isLoading) return <main className="p-8">Loading capture...</main>;
  if (captureQuery.error) {
    const errorCode = String((captureQuery.error as any)?.data?.code ?? "capture_load_failed");
    return (
      <main className="p-8">
        <section className="rounded-md border border-red-200 bg-red-50 p-4 text-red-800" role="alert">
          <h1 className="text-lg font-semibold">โหลดข้อมูล capture ไม่สำเร็จ</h1>
          <p>รหัสข้อผิดพลาด: {errorCode} กรุณาลองโหลดหน้าใหม่</p>
          <button
            type="button"
            className="rounded-md border border-red-300 bg-white px-3 py-2 font-medium"
            onClick={() => void captureQuery.refetch()}
          >
            ลองอีกครั้ง
          </button>
        </section>
      </main>
    );
  }
  if (!capture) return <main className="p-8">Capture not found</main>;

  const isConfirmed = capture.status === "confirmed" || Boolean(confirmMutation.data);
  const savedProductId = confirmMutation.data?.productId ?? null;
  const savedProductUrl = confirmMutation.data?.productUrl ?? null;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-5 text-slate-900 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-7xl space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-500">{capture.platform} | {capture.status}</p>
            <h1 className="text-2xl font-semibold">Marketplace Capture Preview</h1>
            <a className="text-sm text-blue-700 underline" href={capture.sourceUrl} target="_blank" rel="noreferrer">
              {capture.sourceUrl}
            </a>
            {form.affiliateUrl ? (
              <div className="mt-1 flex max-w-3xl flex-wrap items-start gap-2 text-sm">
                <a className="min-w-0 flex-1 break-all text-blue-700 underline" href={form.affiliateUrl} target="_blank" rel="noreferrer">
                  {form.affiliateUrl}
                </a>
                <button className="rounded border bg-white px-2 py-1 text-xs" type="button" onClick={() => navigator.clipboard?.writeText(form.affiliateUrl)}>
                  Copy
                </button>
              </div>
            ) : null}
          </div>
          <div className="grid w-full grid-cols-1 gap-2 sm:w-auto sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center lg:justify-end">
            <LocaleToggle className="shrink-0" />
            <button className="rounded-md border bg-white px-3 py-2 text-sm" onClick={() => analyzeMutation.mutate({ captureId, analyze: { forceRerun: true } })}>
              Re-run LLM
            </button>
            <button
              className="rounded-md border bg-white px-3 py-2 text-sm disabled:opacity-60"
              disabled={!form.productName || saveDraftMutation.isPending || capture.status === "discarded"}
              onClick={() => saveDraftMutation.mutate({ captureId, data: productConfirmPayload(form, images, extraction) })}
            >
              Save Draft
            </button>
            <button
              className="rounded-md border bg-white px-3 py-2 text-sm"
              onClick={() => utils.marketplaceCapture.getCapture.invalidate({ captureId })}
            >
              Refresh
            </button>
            <button
              className="rounded-md border border-red-200 bg-white px-3 py-2 text-sm text-red-700 disabled:opacity-60"
              disabled={discardMutation.isPending || capture.status === "confirmed" || capture.status === "discarded"}
              onClick={() => discardMutation.mutate({ captureId })}
            >
              Discard
            </button>
            <button
              className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
              disabled={!form.productName || confirmMutation.isPending || capture.status === "discarded" || isConfirmed}
              onClick={() => confirmMutation.mutate({
                captureId,
                data: productConfirmPayload(form, images, extraction),
              })}
            >
              {confirmMutation.isPending ? "Saving..." : isConfirmed ? "Product Saved" : "Confirm & Save Product"}
            </button>
          </div>
        </header>

        {imageMirrorPending ? (
          <p className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
            กำลัง sync รูปสินค้าในเบื้องหลัง ({imageMirror.attempted ?? imageMirror.mirrored ?? 0}/{imageMirror.requested ?? 0} ตรวจแล้ว, เก็บได้ {imageMirror.mirrored ?? 0}) รูปจะทยอยปรากฏในรายการนี้โดยอัตโนมัติ
          </p>
        ) : null}
        {imageMirrorIncomplete ? (
          <section className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
            <p className="m-0 break-words">
              {imageMirror?.status === "queue_failed" ? "จัดคิว sync รูปไม่สำเร็จ" : "sync รูปได้ไม่ครบ"} ({imageMirror?.mirrored ?? 0}/{imageMirror?.requested ?? 0}) — {imageMirrorJob?.failureReason ?? imageMirror?.errors?.[0]?.message ?? "ไม่สามารถ sync รูปได้ กรุณาลองอีกครั้งหรือตรวจสอบ log"}
            </p>
            {imageMirrorErrorCode ? <p className="mt-1 break-words font-mono text-xs">รหัสข้อผิดพลาด: {imageMirrorErrorCode}</p> : null}
            {imageMirrorCanRetry ? (
              <button
                type="button"
                className="mt-2 rounded-md border border-amber-300 bg-white px-3 py-2 font-medium disabled:opacity-60"
                disabled={retryImageMirrorMutation.isPending}
                onClick={() => retryImageMirrorMutation.mutate({ captureId })}
              >
                {retryImageMirrorMutation.isPending ? "กำลังจัดคิว sync รูป..." : "ลอง sync รูปอีกครั้ง"}
              </button>
            ) : null}
            {retryImageMirrorMutation.error ? (
              <p className="mt-2 break-words text-red-800" role="alert">
                จัดคิว sync รูปไม่สำเร็จ: {mutationErrorMessage(retryImageMirrorMutation.error)}
              </p>
            ) : null}
          </section>
        ) : null}

        {confirmMutation.isPending ? (
          <p className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
            Saving product. Please wait...
          </p>
        ) : null}

        {confirmMutation.error ? (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <div className="font-medium">Confirm failed</div>
            <div className="mt-1 break-words">{mutationErrorMessage(confirmMutation.error)}</div>
            <div className="mt-2 text-xs text-red-700">
              Check that the latest marketplace capture migration has been applied, then try again.
            </div>
          </div>
        ) : null}

        {isConfirmed ? (
          <div
            className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-emerald-900 shadow-sm"
            role="status"
            aria-live="polite"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 gap-3">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-base font-semibold">Product saved successfully</div>
                  <p className="mt-1 text-sm text-emerald-800">
                    This capture has been confirmed and the product record is saved.
                  </p>
                  {savedProductId ? (
                    <p className="mt-1 break-all font-mono text-xs text-emerald-700">
                      Product ID: {savedProductId}
                    </p>
                  ) : null}
                </div>
              </div>
              {savedProductUrl ? (
                <a
                  className="w-full shrink-0 rounded-md bg-emerald-700 px-3 py-2 text-center text-sm font-medium text-white hover:bg-emerald-800 sm:w-auto"
                  href={savedProductUrl}
                >
                  View saved product
                </a>
              ) : null}
            </div>
          </div>
        ) : null}

        {saveDraftMutation.error ? (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <div className="font-medium">Save draft failed</div>
            <div className="mt-1 break-words">{mutationErrorMessage(saveDraftMutation.error)}</div>
          </div>
        ) : null}

        {analyzeMutation.error ? (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <div className="font-medium">Re-run LLM failed</div>
            <div className="mt-1 break-words">{mutationErrorMessage(analyzeMutation.error)}</div>
          </div>
        ) : null}

        {discardMutation.error ? (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <div className="font-medium">Discard failed</div>
            <div className="mt-1 break-words">{mutationErrorMessage(discardMutation.error)}</div>
          </div>
        ) : null}

        {saveDraftMutation.data ? (
          <p className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
            Draft saved at {saveDraftMutation.data.savedAt}
          </p>
        ) : null}

        {capture.status === "discarded" ? (
          <p className="rounded-md border border-slate-200 bg-white p-3 text-sm text-slate-600">
            This capture is discarded. Evidence remains viewable for audit until retention cleanup.
          </p>
        ) : null}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_460px]">
          <CaptureEvidenceViewer
            assets={assets}
            rawDomText={capture.rawDomText}
            rawJson={{ capture, extraction }}
            highlightedSource={highlightedEvidence}
          />
          <div className="space-y-5">
            <ProductExtractedForm
              value={form}
              onChange={setForm}
              confidence={extraction.confidence ?? capture.confidenceJson}
              warnings={extraction.warnings ?? capture.validationWarningsJson ?? []}
              evidence={extraction.evidence ?? {}}
              onEvidenceSelect={setHighlightedEvidence}
            />
            <ProductImagePicker
              assets={assets.filter(isProductImageAsset)}
              extraction={extraction}
              value={images}
              onChange={(next) => {
                if (next.coverAssetId !== images.coverAssetId) {
                  manuallySelectedCoverAssetId.current = next.coverAssetId ?? null;
                }
                setImages(next);
              }}
            />
          </div>
        </div>
        <MarketplaceInsightsSection
          insights={(insightsQuery.data as any[] | undefined) ?? []}
          isLoading={insightsQuery.isLoading}
          title="AI Insights From This Capture"
          emptyText="No structured AI insights have been synced for this capture yet."
        />
      </div>
    </main>
  );
}
