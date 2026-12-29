import { useEffect, useMemo, useRef, useState } from "react";
import { AppButton, AppPage, Banner, DateInput, HStack, Heading, Link, Selector, Table, Text, TextInput, VStack, type ISODateString } from "@/components/AppPage";

interface MetaAdsLibraryAd {
  libraryId: string;
  libraryUrl: string;
  pageName?: string | null;
  bodyTexts?: string[];
  linkTitles?: string[];
  linkCaptions?: string[];
  linkDescriptions?: string[];
  startedOn?: string | null;
}

interface MetaAdsLibrarySearchResponse {
  ads: MetaAdsLibraryAd[];
  nextCursor?: string | null;
  scannedCount?: number;
  coverageMayBePartial?: boolean;
}

interface AdRow extends Record<string, unknown> {
  libraryId: string;
  libraryUrl: string;
  pageName: string;
  body: string;
  linkCaption: string;
  startedOn: string;
  source: "api" | "manual";
}

const COUNTRIES = [
  { value: "AT", label: "Austria" }, { value: "BE", label: "Belgium" },
  { value: "BG", label: "Bulgaria" }, { value: "HR", label: "Croatia" },
  { value: "CY", label: "Cyprus" }, { value: "CZ", label: "Czechia" },
  { value: "DK", label: "Denmark" }, { value: "EE", label: "Estonia" },
  { value: "FI", label: "Finland" }, { value: "FR", label: "France" },
  { value: "DE", label: "Germany" }, { value: "GR", label: "Greece" },
  { value: "HU", label: "Hungary" }, { value: "IE", label: "Ireland" },
  { value: "IT", label: "Italy" }, { value: "LV", label: "Latvia" },
  { value: "LT", label: "Lithuania" }, { value: "LU", label: "Luxembourg" },
  { value: "MT", label: "Malta" }, { value: "NL", label: "Netherlands" },
  { value: "PL", label: "Poland" }, { value: "PT", label: "Portugal" },
  { value: "RO", label: "Romania" }, { value: "SK", label: "Slovakia" },
  { value: "SI", label: "Slovenia" }, { value: "ES", label: "Spain" },
  { value: "SE", label: "Sweden" },
];

const FACEBOOK_HOST = /(^|\.)facebook\.com$/i;
const SHOPEE_HOST = /(^|\.)shopee\.co\.th$/i;

export function normalizeMetaAdLibraryUrl(raw: string): { libraryId: string; libraryUrl: string } | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" || url.username || url.password || !FACEBOOK_HOST.test(url.hostname.toLowerCase())) return null;
    if (!url.pathname.startsWith("/ads/library/") && !url.pathname.startsWith("/ads/archive/render_ad/")) return null;
    const libraryId = url.searchParams.get("id")
      ?? url.pathname.match(/\/ads\/library\/(\d+)/)?.[1]
      ?? url.pathname.match(/\/ads\/archive\/render_ad\/(\d+)/)?.[1]
      ?? "";
    if (!/^\d{1,40}$/.test(libraryId)) return null;
    return { libraryId, libraryUrl: `https://www.facebook.com/ads/library/?id=${libraryId}` };
  } catch {
    return null;
  }
}

export function normalizeShopeeProductUrl(raw: string, depth = 0): string | null {
  if (depth > 5 || raw.trim().length > 4096) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (FACEBOOK_HOST.test(url.hostname.toLowerCase())) {
    for (const key of ["u", "url", "href", "target"]) {
      const target = url.searchParams.get(key);
      if (!target) continue;
      const resolved = normalizeShopeeProductUrl(target, depth + 1);
      if (resolved) return resolved;
    }
    return null;
  }
  if (!SHOPEE_HOST.test(url.hostname.toLowerCase())) return null;
  const match = url.pathname.match(/\/product\/(\d+)\/(\d+)\/?$/i)
    ?? url.pathname.match(/(?:^|[-/])i\.(\d+)\.(\d+)\/?$/i);
  if (!match) return null;
  return `https://shopee.co.th/product/${match[1]}/${match[2]}`;
}

function isSafeLibraryUrl(raw: string): boolean {
  return normalizeMetaAdLibraryUrl(raw) !== null;
}

function recordText(values: string[] | undefined): string {
  return Array.isArray(values)
    ? values.filter((value) => typeof value === "string" && value.trim()).join(" · ").slice(0, 2_000)
    : "";
}

function errorMessage(payload: any, fallback: string): string {
  const message = payload?.error?.message ?? payload?.detail;
  return typeof message === "string" ? message : fallback;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "ไม่พบวันเริ่มแสดง" : date.toLocaleString("th-TH");
}

export default function MarketplaceAdsDiscovery() {
  const [searchTerms, setSearchTerms] = useState("shopee.co.th");
  const [country, setCountry] = useState("FR");
  const [rows, setRows] = useState<AdRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [scannedCount, setScannedCount] = useState(0);
  const [scannedAt, setScannedAt] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [error, setError] = useState("");
  const [resultQuery, setResultQuery] = useState("");
  const [attachDrafts, setAttachDrafts] = useState<Record<string, string>>({});
  const [attachedProducts, setAttachedProducts] = useState<Record<string, string>>({});
  const [manualLibraryUrl, setManualLibraryUrl] = useState("");
  const [manualProductUrl, setManualProductUrl] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [manualStartedOn, setManualStartedOn] = useState<ISODateString | "">("");
  const abortRef = useRef<AbortController | null>(null);
  const conditionsRef = useRef({ searchTerms: "shopee.co.th", country: "FR" });

  const visibleRows = useMemo(() => {
    const needle = resultQuery.trim().toLocaleLowerCase();
    return rows.filter((row) => !needle || `${row.pageName} ${row.body} ${row.linkCaption}`.toLocaleLowerCase().includes(needle));
  }, [resultQuery, rows]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function searchAds(cursor?: string, append = false) {
    const terms = append ? conditionsRef.current.searchTerms : searchTerms.trim();
    const selectedCountry = append ? conditionsRef.current.country : country;
    if (!terms) {
      setError("กรุณาใส่คำค้นโฆษณา");
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setSearchLoading(true);
    setError("");
    if (!append) setNextCursor(null);
    try {
      const response = await fetch("/api/marketplace-captures/ads-discovery/meta/search", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ searchTerms: terms, country: selectedCountry, cursor, limit: 50 }),
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorMessage(payload, "ค้นหาโฆษณาไม่สำเร็จ"));
      const result = payload as MetaAdsLibrarySearchResponse;
      if (!append) conditionsRef.current = { searchTerms: terms, country: selectedCountry };
      const pageRows = (Array.isArray(result.ads) ? result.ads : [])
        .filter((ad) => /^\d{1,40}$/.test(ad.libraryId)
          && isSafeLibraryUrl(ad.libraryUrl)
          && normalizeMetaAdLibraryUrl(ad.libraryUrl)?.libraryId === ad.libraryId)
        .map((ad): AdRow => ({
          libraryId: ad.libraryId,
          libraryUrl: normalizeMetaAdLibraryUrl(ad.libraryUrl)!.libraryUrl,
          pageName: ad.pageName?.trim() || "ไม่พบชื่อเพจ",
          body: recordText(ad.linkTitles) || recordText(ad.bodyTexts) || recordText(ad.linkDescriptions) || "ไม่พบข้อความโฆษณา",
          linkCaption: recordText(ad.linkCaptions),
          startedOn: ad.startedOn ?? "",
          source: "api",
        }));
      setRows((current) => {
        const existingRows = append ? current : current.filter((row) => row.source === "manual");
        const merged = new Map(existingRows.map((row) => [row.libraryId, row]));
        pageRows.forEach((row) => merged.set(row.libraryId, row));
        return Array.from(merged.values());
      });
      setNextCursor(typeof result.nextCursor === "string" ? result.nextCursor : null);
      setScannedCount((current) => append ? current + (Number(result.scannedCount) || pageRows.length) : Number(result.scannedCount) || pageRows.length);
      setScannedAt(new Date().toISOString());
    } catch (requestError) {
      if (requestError instanceof DOMException && requestError.name === "AbortError") return;
      setError(requestError instanceof Error ? requestError.message : "ค้นหาโฆษณาไม่สำเร็จ");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setSearchLoading(false);
      }
    }
  }

  function attachProduct(libraryId: string) {
    const productUrl = normalizeShopeeProductUrl(attachDrafts[libraryId] ?? "");
    if (!productUrl) {
      setError("กรุณาใส่ URL HTTPS ของสินค้า Shopee ประเทศไทยที่มีรหัสร้านและรหัสสินค้า");
      return;
    }
    setError("");
    setAttachedProducts((current) => ({ ...current, [libraryId]: productUrl }));
  }

  function importManualAd() {
    const ad = normalizeMetaAdLibraryUrl(manualLibraryUrl);
    if (!ad) {
      setError("กรุณาใส่ URL HTTPS ของ Meta Ads Library ที่มี Ad Library ID");
      return;
    }
    const productUrl = manualProductUrl.trim() ? normalizeShopeeProductUrl(manualProductUrl) : null;
    if (manualProductUrl.trim() && !productUrl) {
      setError("URL สินค้าต้องเป็นสินค้า Shopee ประเทศไทยที่มีรหัสร้านและรหัสสินค้า");
      return;
    }
    const row: AdRow = {
      ...ad,
      pageName: "นำเข้าโดยผู้ใช้",
      body: manualTitle.trim().slice(0, 2_000) || "โฆษณาที่นำเข้าด้วยตนเอง",
      linkCaption: "",
      startedOn: manualStartedOn,
      source: "manual",
    };
    setRows((current) => {
      const merged = new Map(current.map((item) => [item.libraryId, item]));
      merged.set(ad.libraryId, row);
      return Array.from(merged.values());
    });
    if (productUrl) setAttachedProducts((current) => ({ ...current, [ad.libraryId]: productUrl }));
    setError("");
    setManualLibraryUrl("");
    setManualProductUrl("");
    setManualTitle("");
    setManualStartedOn("");
  }

  const columns = [
    {
      key: "ad",
      header: "โฆษณา",
      renderCell: (row: AdRow) => (
        <VStack gap={1}>
          <Text weight="semibold">{row.pageName}</Text>
          {row.source === "manual" ? <Text type="supporting">นำเข้าโดยผู้ใช้</Text> : null}
          <Text type="supporting">{row.body}</Text>
          {row.linkCaption ? <Text type="supporting">ข้อความปลายทาง: {row.linkCaption}</Text> : null}
        </VStack>
      ),
    },
    {
      key: "startedOn",
      header: "ข้อมูลโฆษณา",
      renderCell: (row: AdRow) => (
        <VStack gap={1}>
          <Text type="supporting">Ad Library ID: {row.libraryId}</Text>
          <Text type="supporting">เริ่มแสดง: {row.startedOn ? formatDate(row.startedOn) : "ไม่พบข้อมูล"}</Text>
          <Link href={row.libraryUrl} target="_blank" isExternalLink>เปิดโฆษณาใน Meta Ads Library</Link>
        </VStack>
      ),
    },
    {
      key: "productUrl",
      header: "ผูกสินค้า Shopee",
      renderCell: (row: AdRow) => {
        const attached = attachedProducts[row.libraryId];
        return attached ? (
          <VStack gap={1}>
            <Text type="supporting">ผูก URL สินค้าแล้ว</Text>
            <Link href={attached} target="_blank" isExternalLink>เปิดสินค้า Shopee</Link>
          </VStack>
        ) : (
          <VStack gap={2}>
            <TextInput
              label={`URL สินค้า Shopee สำหรับโฆษณา ${row.libraryId}`}
              type="url"
              value={attachDrafts[row.libraryId] ?? ""}
              onChange={(value) => setAttachDrafts((current) => ({ ...current, [row.libraryId]: value }))}
              placeholder="https://shopee.co.th/.../i.shop_id.item_id"
            />
            <AppButton label="ผูก URL และเปิดสินค้า" variant="secondary" onClick={() => attachProduct(row.libraryId)} />
          </VStack>
        );
      },
    },
  ];

  return (
    <AppPage
      title="ค้นหาสินค้าจากโฆษณา"
      description="ค้นหาโฆษณาทั่วไปผ่าน API ในประเทศ EU ที่ Meta รองรับ หรือเพิ่มลิงก์โฆษณาไทยด้วยตนเอง แล้วผูก URL สินค้า Shopee"
      breadcrumbs={[{ label: "Marketplace Capture", href: "/marketplace-capture" }, { label: "สินค้าที่มีโฆษณา" }]}
      actions={<Link href="/settings?section=integrations">ตั้งค่าการเชื่อมต่อ Meta</Link>}
      toolbar={(
        <VStack gap={3}>
          <form onSubmit={(event) => { event.preventDefault(); void searchAds(); }}>
            <HStack gap={3} wrap="wrap" vAlign="end">
              <TextInput
                label="คำค้นโฆษณา"
                value={searchTerms}
                onChange={(value) => { setSearchTerms(value); setNextCursor(null); }}
                onEnter={() => void searchAds()}
                placeholder="shopee.co.th"
                width="100%"
              />
              <Selector
                label="ประเทศ"
                options={COUNTRIES}
                value={country}
                onChange={(value) => { setCountry(value); setNextCursor(null); }}
                width="100%"
              />
              <TextInput label="สถานะโฆษณา" value="Active" onChange={() => undefined} isReadOnly />
              <AppButton label="ค้นหาโฆษณา" type="submit" variant="primary" isLoading={searchLoading} />
              {searchLoading ? <AppButton label="ยกเลิก" variant="secondary" onClick={() => abortRef.current?.abort()} /> : null}
              {nextCursor ? <AppButton label="โหลดผลเพิ่ม" variant="secondary" isDisabled={searchLoading} onClick={() => void searchAds(nextCursor, true)} /> : null}
            </HStack>
          </form>
          <Text type="supporting">API ค้นหาโฆษณา Active ได้เฉพาะประเทศ EU; การอ่านผลไม่เปิดโฆษณาเอง</Text>
        </VStack>
      )}
    >
      <VStack gap={4}>
        {error ? <Banner status="error" container="section" title={error} /> : null}
        <VStack gap={2}>
          <Heading level={2}>นำเข้าโฆษณาไทยด้วยตนเอง</Heading>
          <Text type="supporting">เปิด Meta Ads Library, คัดลอก URL ของโฆษณาที่ต้องการ แล้ววางด้านล่าง หน้านี้ไม่อ่านหรือเก็บ session ของ Meta</Text>
          <Link href="https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=TH&q=shopee.co.th" target="_blank" isExternalLink>เปิด Meta Ads Library ประเทศไทย</Link>
          <form onSubmit={(event) => { event.preventDefault(); importManualAd(); }}>
            <HStack gap={3} wrap="wrap" vAlign="end">
              <TextInput label="URL โฆษณา Meta Ads Library" type="url" value={manualLibraryUrl} onChange={setManualLibraryUrl} placeholder="https://www.facebook.com/ads/library/?id=..." width="100%" />
              <TextInput label="ข้อความโฆษณา (ถ้ามี)" value={manualTitle} onChange={setManualTitle} placeholder="ชื่อหรือข้อความจากโฆษณา" width="100%" />
              <TextInput label="URL สินค้า Shopee (ถ้าระบุได้)" type="url" value={manualProductUrl} onChange={setManualProductUrl} placeholder="https://shopee.co.th/.../i.shop_id.item_id" width="100%" />
              <DateInput label="วันที่เริ่มแสดง (ถ้ามี)" value={manualStartedOn || undefined} onChange={(value) => setManualStartedOn(value ?? "")} hasClear format="date" width="100%" />
              <AppButton label="เพิ่มโฆษณาในรายการ" type="submit" variant="secondary" />
            </HStack>
          </form>
        </VStack>
        {scannedAt ? (
          <Text type="supporting">
            สแกนล่าสุด {formatDate(scannedAt)} · คำค้น “{conditionsRef.current.searchTerms}” · {conditionsRef.current.country} · Active · อ่านได้ {scannedCount} รายการในผลค้นหานี้
          </Text>
        ) : null}
        <Text type="supporting">
          API ของ Meta ให้ค้นหาโฆษณาทั่วไปใน EU; สำหรับประเทศไทยให้นำเข้าลิงก์เอง จำนวนโฆษณาที่พบไม่ใช่ยอดขายหรือหลักฐานประสิทธิภาพสินค้า
        </Text>
        {!searchLoading && scannedAt && rows.length === 0 ? (
          <Text>ไม่พบโฆษณาในผลที่ API ส่งกลับสำหรับเงื่อนไขนี้ การครอบคลุมของ Meta อาจไม่ครบ</Text>
        ) : null}
        {rows.length > 0 ? (
          <VStack gap={3}>
            <HStack gap={3} wrap="wrap" vAlign="end">
              <TextInput label="ค้นในผลโฆษณา" value={resultQuery} onChange={setResultQuery} hasClear />
              <Text type="supporting">แสดง {visibleRows.length} จาก {rows.length} รายการที่อ่านได้</Text>
            </HStack>
            <Table<AdRow> data={visibleRows} columns={columns} idKey="libraryId" density="compact" dividers="rows" textOverflow="wrap" />
          </VStack>
        ) : null}
        {!searchLoading && !scannedAt ? (
          <Text>เริ่มค้นหาเพื่อดูโฆษณาที่ Meta Ads Library ส่งกลับ</Text>
        ) : null}
        <Text type="supporting">
          การตรวจราคา ยอดขาย ค่าคอมมิชชัน และการสร้าง Affiliate link ใช้กลไก Shopee เดิมใน Chrome Extension หลังเปิดหน้าสินค้า หากไม่ติดตั้ง Extension หน้านี้จะแสดงและเปิด URL ได้ แต่ไม่อ่าน session Shopee ของเบราว์เซอร์
        </Text>
      </VStack>
    </AppPage>
  );
}
