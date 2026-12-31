import { useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { AppPage, HStack, Text, VStack } from "@/components/AppPage";
import { MarketplaceAutoReviewJobNavigator } from "@/components/marketplaceCapture/MarketplaceAutoReviewJobNavigator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID } from "@shared/marketplaceAutoReview/productContext";
import {
  MARKETPLACE_AUTO_REVIEW_CONTENT_MODES,
  MARKETPLACE_AUTO_REVIEW_PRODUCT_CONTENT_MODES,
  type MarketplaceAutoReviewContentMode,
} from "@shared/marketplaceAutoReview/emotionalDirection";

const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"]);
const PAGE_SIZE = 50;
const ALL_PRODUCTS = "__all_products__";
const ALL_SERIES = "__all_series__";
const ALL_CONTENT_MODES = "__all_content_modes__";
const ALL_SOCIAL_CHANNELS = "__all_social_channels__";
const ALL_SOCIAL_PAGES = "__all_social_pages__";
const SOCIAL_CHANNELS = [
  { value: "facebook", label: "Facebook" },
  { value: "instagram", label: "Instagram" },
] as const;
type JobsPageMode = "product-review" | "other-content";
const CONTENT_MODE_LABELS: Record<MarketplaceAutoReviewContentMode, string> = {
  product_review: "รีวิวสินค้า",
  product_inspired: "Content จากสินค้า",
  tips_knowledge_commerce: "Tips & Knowledge",
  visual_entertainment: "Visual Entertainment",
  documentary_visual_explainer: "Documentary & Visual Explainer",
  product_showcase: "Product Showcase",
};

export default function MarketplaceAutoReviewJobsPage({
  mode = "product-review",
}: {
  mode?: JobsPageMode;
}) {
  const isProductReviewPage = mode === "product-review";
  const [, setLocation] = useLocation();
  const [selectedProductId, setSelectedProductId] = useState(ALL_PRODUCTS);
  const [productFilterOpen, setProductFilterOpen] = useState(false);
  const [createProductOpen, setCreateProductOpen] = useState(false);
  const [createProductQuery, setCreateProductQuery] = useState("");
  const [selectedSeriesId, setSelectedSeriesId] = useState(ALL_SERIES);
  const [productKeywordInput, setProductKeywordInput] = useState("");
  const [appliedProductKeyword, setAppliedProductKeyword] = useState("");
  const [selectedSocialChannel, setSelectedSocialChannel] = useState<
    typeof ALL_SOCIAL_CHANNELS | (typeof SOCIAL_CHANNELS)[number]["value"]
  >(ALL_SOCIAL_CHANNELS);
  const [selectedSocialPageId, setSelectedSocialPageId] = useState(ALL_SOCIAL_PAGES);
  const [selectedContentMode, setSelectedContentMode] = useState<
    MarketplaceAutoReviewContentMode | typeof ALL_CONTENT_MODES
  >(ALL_CONTENT_MODES);
  const [scheduledOnly, setScheduledOnly] = useState(false);
  const [deletingRunId, setDeletingRunId] = useState<string | null>(null);
  const [markingManualPostKey, setMarkingManualPostKey] = useState<string | null>(null);
  const productsQuery = trpc.marketplaceCapture.listAutoReviewRunProducts.useQuery(
    undefined,
    { staleTime: 60_000 }
  );
  const seriesQuery = trpc.marketplaceCapture.listAutoReviewRunSeries.useQuery(
    undefined,
    { staleTime: 60_000 }
  );
  const socialPagesQuery = trpc.marketplaceCapture.listAutoReviewRunPages.useQuery(
    undefined,
    { staleTime: 60_000 }
  );
  const createProductsQuery = trpc.marketplaceCapture.listProducts.useQuery(
    {
      limit: 30,
      cursor: null,
      ownerOnly: false,
      platform: "all",
      sortMode: "updated",
      ...(createProductQuery.trim() ? { query: createProductQuery.trim() } : {}),
    },
    { enabled: createProductOpen, staleTime: 30_000 }
  );
  const jobsQuery = trpc.marketplaceCapture.listAutoReviewRuns.useInfiniteQuery(
    {
      limit: PAGE_SIZE,
      cursor: 0,
      productId: isProductReviewPage && selectedProductId !== ALL_PRODUCTS
        ? selectedProductId
        : undefined,
      productKeyword: isProductReviewPage && appliedProductKeyword
        ? appliedProductKeyword
        : undefined,
      seriesId: selectedSeriesId !== ALL_SERIES
        ? selectedSeriesId
        : undefined,
      pageId: selectedSocialPageId === ALL_SOCIAL_PAGES
        ? undefined
        : Number(selectedSocialPageId),
      socialChannel: selectedSocialChannel === ALL_SOCIAL_CHANNELS
        ? undefined
        : selectedSocialChannel,
      contentMode: isProductReviewPage
        ? "product_review"
        : selectedContentMode === ALL_CONTENT_MODES || selectedContentMode === "product_review"
          ? undefined
          : selectedContentMode,
      // Keep all product-focused modes in the product-content results page.
      includeProductShowcase: isProductReviewPage,
      excludeProductReview: !isProductReviewPage,
      scheduledOnly: scheduledOnly || undefined,
      summary: true,
    },
    {
      initialCursor: 0,
      getNextPageParam: (lastPage, allPages) =>
        lastPage.length === PAGE_SIZE ? allPages.length * PAGE_SIZE : undefined,
      refetchOnWindowFocus: true,
      staleTime: 15_000,
      refetchInterval: query => {
        const runs =
          (query.state.data as { pages?: any[][] } | undefined)?.pages?.flat() ?? [];
        return runs.some(run => !TERMINAL_STATUSES.has(String(run?.status)))
          ? 30_000
          : 60_000;
      },
    }
  );
  const runs = jobsQuery.data?.pages.flat() ?? [];
  const selectedProduct = (productsQuery.data ?? []).find(
    product => product.productId === selectedProductId
  );
  const deleteRunMutation =
    trpc.marketplaceCapture.deleteAutoReviewRun.useMutation({
      onSuccess: async () => {
        toast.success("ลบ Job แล้ว");
        void jobsQuery.refetch();
        void productsQuery.refetch();
        const refreshedSeries = await seriesQuery.refetch();
        if (
          refreshedSeries.data &&
          selectedSeriesId !== ALL_SERIES &&
          !refreshedSeries.data.some(
            series => series.seriesId === selectedSeriesId
          )
        ) {
          setSelectedSeriesId(ALL_SERIES);
        }
      },
      onError: error => toast.error(`ลบ Job ไม่สำเร็จ: ${error.message}`),
      onSettled: () => setDeletingRunId(null),
    });
  const markManualPostMutation =
    trpc.marketplaceAutoReviewReels.markCombinedVideoManuallyPosted.useMutation({
      onSuccess: async (result, variables) => {
        const videoLabel = variables.videoKind === "split_screen" ? "วิดีโอแบ่งจอ" : "วิดีโอรวม";
        toast.success(
          result.alreadyMarked
            ? `${videoLabel}นี้ทำเครื่องหมายว่าโพสต์เองแล้ว`
            : `ทำเครื่องหมายว่า${videoLabel}โพสต์เองแล้ว ${result.markedCount} รายการ`
        );
        await jobsQuery.refetch();
      },
      onError: error => toast.error(`ทำเครื่องหมายไม่สำเร็จ: ${error.message}`),
      onSettled: () => setMarkingManualPostKey(null),
    });
  const handleDeleteRun = (runId: string) => {
    setDeletingRunId(runId);
    deleteRunMutation.mutate({ runId });
  };
  const handleMarkVideoManuallyPosted = (
    runId: string,
    videoKind: "combined" | "split_screen"
  ) => {
    setMarkingManualPostKey(`${runId}:${videoKind}`);
    markManualPostMutation.mutate({ runId, videoKind });
  };

  return (
    <AppPage
      title={isProductReviewPage ? "งานรีวิวสินค้า" : "งานคอนเทนต์อื่น"}
      description={isProductReviewPage
        ? "รวมงานคอนเทนต์สินค้า: รีวิวสินค้า, Product Showcase, Content จากสินค้า และ Tips & Knowledge เรียงจากงานที่สร้างล่าสุด"
        : "รวมงานคอนเทนต์อื่น เช่น Visual Entertainment และ Documentary & Visual Explainer โดยไม่รวมกลุ่มคอนเทนต์สินค้า เรียงจากงานที่สร้างล่าสุด"}
      breadcrumbs={[
        { label: "Dashboard", href: "/dashboard" },
        { label: isProductReviewPage ? "งานรีวิวสินค้า" : "งานคอนเทนต์อื่น" },
      ]}
      actions={
        <HStack gap={2}>
          <Popover
            open={createProductOpen}
            onOpenChange={open => {
              setCreateProductOpen(open);
              if (!open) setCreateProductQuery("");
            }}
          >
            <PopoverTrigger asChild>
              <Button variant="default">เลือกสินค้า / N/A</Button>
            </PopoverTrigger>
            <PopoverContent className="w-96 p-0" align="end">
              <Command shouldFilter={false}>
                <CommandInput
                  placeholder="ค้นหาชื่อสินค้าหรือ Product ID..."
                  value={createProductQuery}
                  onValueChange={setCreateProductQuery}
                />
                <CommandList>
                  <CommandGroup heading="เนื้อหาไม่มีสินค้าใน Marketplace">
                    <CommandItem
                      value="Visual Entertainment ไม่มีสินค้า N/A"
                      onSelect={() => {
                        setCreateProductOpen(false);
                        setLocation(
                          `/marketplace/auto-review/new/${encodeURIComponent(MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID)}`
                        );
                      }}
                    >
                      <VStack gap={0.5} align="start" className="min-w-0">
                        <Text type="label" maxLines={1} display="block">
                          Visual Entertainment · ไม่มีสินค้า
                        </Text>
                        <Text type="supporting" maxLines={1} display="block">
                          Product ID: {MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID}
                        </Text>
                      </VStack>
                    </CommandItem>
                    <CommandItem
                      value="Documentary Visual Explainer ไม่มีสินค้า N/A"
                      onSelect={() => {
                        setCreateProductOpen(false);
                        setLocation(
                          `/marketplace/auto-review/new/${encodeURIComponent(MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID)}?contentMode=documentary_visual_explainer`
                        );
                      }}
                    >
                      <VStack gap={0.5} align="start" className="min-w-0">
                        <Text type="label" maxLines={1} display="block">
                          Documentary & Visual Explainer · ไม่มีสินค้า
                        </Text>
                        <Text type="supporting" maxLines={1} display="block">
                          Product ID: {MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID}
                        </Text>
                      </VStack>
                    </CommandItem>
                  </CommandGroup>
                  <CommandEmpty>
                    {createProductsQuery.isFetching
                      ? "กำลังค้นหาสินค้า..."
                      : "ไม่พบสินค้าใน Marketplace ของคุณ"}
                  </CommandEmpty>
                  <CommandGroup heading="เลือกสินค้าเพื่อสร้าง Auto Review">
                    {(createProductsQuery.data?.items ?? []).map(product => (
                      <CommandItem
                        key={product.id}
                        value={product.id}
                        onSelect={() => {
                          setCreateProductOpen(false);
                          setLocation(
                            `/marketplace/auto-review/new/${encodeURIComponent(product.id)}`
                          );
                        }}
                      >
                        <VStack gap={0.5} align="start" className="min-w-0">
                          <Text type="label" maxLines={1} display="block">
                            {product.productName || "สินค้าไม่มีชื่อ"}
                          </Text>
                          <Text type="supporting" maxLines={1} display="block">
                            Product ID: {product.id}
                          </Text>
                        </VStack>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
              {createProductQuery.trim() && createProductsQuery.isFetching ? (
                <p className="border-t px-3 py-2 text-xs text-muted-foreground" role="status" aria-live="polite">
                  กำลังค้นหาสินค้า...
                </p>
              ) : null}
              {createProductQuery.trim() &&
              !createProductsQuery.isFetching &&
              (createProductsQuery.data?.items ?? []).length === 0 ? (
                <p className="border-t px-3 py-2 text-xs text-muted-foreground" role="status">
                  ไม่พบสินค้าที่ค้นหา · เลือก Visual Entertainment หรือ Documentary & Visual Explainer · N/A ด้านบนเพื่อสร้างงานแบบไม่มีสินค้า
                </p>
              ) : null}
              {createProductsQuery.data?.nextCursor ? (
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                  แสดงสินค้าล่าสุด 30 รายการ · พิมพ์เพื่อค้นหาสินค้าอื่น
                </p>
              ) : null}
            </PopoverContent>
          </Popover>
        </HStack>
      }
      toolbar={
        <section className="flex flex-wrap items-center gap-3">
          {isProductReviewPage ? (
            <section className="flex flex-col gap-1">
            <Label htmlFor="auto-review-product-filter">กรองตามสินค้า</Label>
            <Popover open={productFilterOpen} onOpenChange={setProductFilterOpen}>
              <PopoverTrigger asChild>
                <Button
                  id="auto-review-product-filter"
                  variant="outline"
                  role="combobox"
                  aria-label="กรองตามสินค้า"
                  aria-expanded={productFilterOpen}
                  className="w-full justify-between font-normal sm:w-80"
                >
                  <span className="truncate">
                    {selectedProduct
                      ? selectedProduct.productName
                        ? `${selectedProduct.productName} · ${selectedProduct.productId}`
                        : selectedProduct.productId
                      : "ทุกสินค้า"}
                  </span>
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 p-0" align="start">
                <Command>
                  <CommandInput placeholder="พิมพ์ชื่อสินค้าหรือรหัสสินค้า..." />
                  <CommandList>
                    <CommandEmpty>ไม่พบสินค้า</CommandEmpty>
                    <CommandGroup>
                      <CommandItem
                        value="ทุกสินค้า"
                        onSelect={() => {
                          setSelectedProductId(ALL_PRODUCTS);
                          setProductFilterOpen(false);
                        }}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            selectedProductId === ALL_PRODUCTS
                              ? "opacity-100"
                              : "opacity-0"
                          )}
                        />
                        ทุกสินค้า
                      </CommandItem>
                      {(productsQuery.data ?? []).map(product => {
                        const productLabel = product.productName
                          ? `${product.productName} · ${product.productId}`
                          : product.productId;
                        return (
                          <CommandItem
                            key={product.productId}
                            value={`${productLabel} ${product.productId}`}
                            onSelect={() => {
                              setSelectedProductId(product.productId);
                              setProductFilterOpen(false);
                            }}
                          >
                            <Check
                              className={cn(
                                "mr-2 h-4 w-4",
                                selectedProductId === product.productId
                                  ? "opacity-100"
                                  : "opacity-0"
                              )}
                            />
                            {productLabel}
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </section>
          ) : null}
          {isProductReviewPage ? (
            <section className="flex flex-col gap-1">
              <Label htmlFor="auto-review-product-keyword-filter">
                กรองจาก Keywords ในชื่อสินค้า
              </Label>
              <form
                className="flex w-full gap-2 sm:w-96"
                onSubmit={event => {
                  event.preventDefault();
                  setAppliedProductKeyword(productKeywordInput.trim());
                }}
              >
                <Input
                  id="auto-review-product-keyword-filter"
                  value={productKeywordInput}
                  onChange={event => setProductKeywordInput(event.target.value)}
                  placeholder="พิมพ์คำค้น คั่นหลายคำด้วยจุลภาค"
                  maxLength={120}
                />
                <Button type="submit" variant="outline">
                  ค้นหา
                </Button>
              </form>
            </section>
          ) : null}
          <section className="flex flex-col gap-1">
            <Label htmlFor="auto-review-series-filter">กรองตามชื่อซีรีส์</Label>
            <Select
              value={selectedSeriesId}
              onValueChange={setSelectedSeriesId}
            >
              <SelectTrigger
                id="auto-review-series-filter"
                className="w-full sm:w-80"
              >
                <SelectValue placeholder="ทุกซีรีส์" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SERIES}>ทุกซีรีส์</SelectItem>
                {(seriesQuery.data ?? []).map(series => (
                  <SelectItem key={series.seriesId} value={series.seriesId}>
                    {series.seriesName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </section>
          <section className="flex flex-col gap-1">
            <Label htmlFor="auto-review-social-channel-filter">กรองตามช่องทาง Social</Label>
            <Select
              value={selectedSocialChannel}
              onValueChange={value =>
                setSelectedSocialChannel(
                  value as typeof ALL_SOCIAL_CHANNELS | (typeof SOCIAL_CHANNELS)[number]["value"]
                )
              }
            >
              <SelectTrigger
                id="auto-review-social-channel-filter"
                className="w-full sm:w-80"
              >
                <SelectValue placeholder="ทุกช่องทาง Social" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SOCIAL_CHANNELS}>ทุกช่องทาง Social</SelectItem>
                {SOCIAL_CHANNELS.map(channel => (
                  <SelectItem key={channel.value} value={channel.value}>
                    {channel.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </section>
          <section className="flex flex-col gap-1">
            <Label htmlFor="auto-review-social-page-filter">กรองตามชื่อ Page</Label>
            <Select
              value={selectedSocialPageId}
              onValueChange={setSelectedSocialPageId}
            >
              <SelectTrigger
                id="auto-review-social-page-filter"
                className="w-full sm:w-80"
              >
                <SelectValue placeholder="ทุก Page" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SOCIAL_PAGES}>ทุก Page</SelectItem>
                {(socialPagesQuery.data ?? []).map(page => (
                  <SelectItem key={page.pageId} value={String(page.pageId)}>
                    {page.pageName || `Page ${page.pageId}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </section>
          {!isProductReviewPage ? (
            <>
              <section className="flex flex-col gap-1">
                <Label htmlFor="auto-review-content-mode-filter">
                  กรองตามประเภทคอนเทนต์
                </Label>
                <Select
                  value={selectedContentMode}
                  onValueChange={value =>
                    setSelectedContentMode(
                      value as MarketplaceAutoReviewContentMode | typeof ALL_CONTENT_MODES
                    )
                  }
                >
                  <SelectTrigger
                    id="auto-review-content-mode-filter"
                    className="w-full sm:w-80"
                  >
                    <SelectValue placeholder="ทุกประเภทคอนเทนต์" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_CONTENT_MODES}>
                      ทุกประเภทคอนเทนต์
                    </SelectItem>
                    {MARKETPLACE_AUTO_REVIEW_CONTENT_MODES.filter(
                      contentMode =>
                        !MARKETPLACE_AUTO_REVIEW_PRODUCT_CONTENT_MODES.some(
                          productContentMode => productContentMode === contentMode
                        )
                    ).map(contentMode => (
                      <SelectItem key={contentMode} value={contentMode}>
                        {CONTENT_MODE_LABELS[contentMode]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>
            </>
          ) : null}
        </section>
      }
      state="ready"
    >
      <section className="mb-4 rounded-xl border border-violet-200 bg-violet-50/50 p-4 text-sm text-slate-700 shadow-sm">
        <h2 className="font-semibold text-violet-950">
          หน้านี้ใช้ค้นหาและเลือกงาน
        </h2>
        <p className="mt-1 leading-6">
          {isProductReviewPage
            ? "หน้านี้แสดงงานคอนเทนต์สินค้า ได้แก่ รีวิวสินค้า, Product Showcase, Content จากสินค้า และ Tips & Knowledge เลือกกรองตามสินค้า ชื่อซีรีส์ และช่องทาง Social ได้ กดการ์ดงานเพื่อเปิด Job Workbench และใช้ปุ่มถังขยะเพื่อลบ Job ที่มีปัญหา"
            : "หน้านี้แสดงงานคอนเทนต์อื่น เช่น Visual Entertainment และ Documentary & Visual Explainer โดยไม่รวมกลุ่มคอนเทนต์สินค้า เลือกกรองตามชื่อซีรีส์ ช่องทาง Social และประเภทคอนเทนต์ได้ กดการ์ดงานเพื่อเปิด Job Workbench และใช้ปุ่มถังขยะเพื่อลบ Job ที่มีปัญหา"}
        </p>
      </section>
      <MarketplaceAutoReviewJobNavigator
        runs={runs}
        loading={jobsQuery.isLoading}
        error={jobsQuery.error?.message ?? null}
        allProducts
        appearance="light"
        largeProductThumbnails
        openRunsInNewTab
        productOptions={productsQuery.data ?? []}
        onScheduledOnlyChange={setScheduledOnly}
        hasMore={jobsQuery.hasNextPage}
        loadingMore={jobsQuery.isFetchingNextPage}
        onLoadMore={() => void jobsQuery.fetchNextPage()}
        onMediaLoadError={() => void jobsQuery.refetch()}
        onDeleteRun={handleDeleteRun}
        deletingRunId={deletingRunId}
        onMarkVideoManuallyPosted={handleMarkVideoManuallyPosted}
        markingManualPostKey={markingManualPostKey}
        onOpenRun={runId =>
          setLocation(`/marketplace/auto-review/${encodeURIComponent(runId)}`)
        }
        onCreateNew={() => setLocation("/marketplace-capture")}
        className="min-h-[32rem] w-full"
      />
    </AppPage>
  );
}
