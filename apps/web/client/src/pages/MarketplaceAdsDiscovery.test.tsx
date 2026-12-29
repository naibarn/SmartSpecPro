import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/AppPage", () => ({
  AppPage: ({ title, actions, toolbar, children }: any) => <main><h1>{title}</h1>{actions}{toolbar}{children}</main>,
  AppButton: ({ label, onClick, type, isLoading, isDisabled }: any) => <button type={type ?? "button"} onClick={onClick} disabled={isDisabled || isLoading}>{label}</button>,
  HStack: ({ children }: any) => <section>{children}</section>,
  VStack: ({ children }: any) => <section>{children}</section>,
  Heading: ({ children }: any) => <h2>{children}</h2>,
  DateInput: ({ label, value, onChange }: any) => <label>{label}<input aria-label={label} value={value ?? ""} onChange={(event) => onChange(event.target.value || undefined)} /></label>,
  Link: ({ href, children, ...props }: any) => <a href={href} {...props}>{children}</a>,
  Selector: ({ label, options, value, onChange }: any) => <label>{label}<select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option: any) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>,
  Text: ({ children }: any) => <p>{children}</p>,
  TextInput: ({ label, value, onChange, placeholder, type }: any) => <label>{label}<input type={type ?? "text"} aria-label={label} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></label>,
  Table: ({ data, columns, idKey }: any) => <ul>{data.map((row: any) => <li key={row[idKey]}>{columns.map((column: any) => <section key={column.key}>{column.renderCell ? column.renderCell(row) : row[column.key]}</section>)}</li>)}</ul>,
}));

import MarketplaceAdsDiscovery, { normalizeMetaAdLibraryUrl, normalizeShopeeProductUrl } from "./MarketplaceAdsDiscovery";

describe("Marketplace Ads discovery page", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("validates Shopee product IDs and rejects unrelated hosts", () => {
    expect(normalizeShopeeProductUrl("https://shopee.co.th/product/12/34?utm_source=meta")).toBe("https://shopee.co.th/product/12/34");
    expect(normalizeShopeeProductUrl("https://shopee.co.th.attacker.example/product/12/34")).toBeNull();
    expect(normalizeShopeeProductUrl("https://shopee.co.th/search?keyword=lamp")).toBeNull();
  });

  it("accepts Meta Ads Library IDs only on the official HTTPS host", () => {
    expect(normalizeMetaAdLibraryUrl("https://www.facebook.com/ads/library/?id=98765&access_token=must-not-be-kept")).toEqual({
      libraryId: "98765",
      libraryUrl: "https://www.facebook.com/ads/library/?id=98765",
    });
    expect(normalizeMetaAdLibraryUrl("https://facebook.com.attacker.example/ads/library/?id=98765")).toBeNull();
    expect(normalizeMetaAdLibraryUrl("https://www.facebook.com/ads/library/")).toBeNull();
  });

  it("searches with the signed-in web session and permits validated manual product attachment", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ads: [{
        libraryId: "98765",
        libraryUrl: "https://www.facebook.com/ads/library/?id=98765",
        pageName: "Example shop",
        bodyTexts: ["โคมไฟอ่านหนังสือ"],
        startedOn: "2026-12-01T00:00:00+0000",
      }],
      scannedCount: 1,
      coverageMayBePartial: true,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    render(<MarketplaceAdsDiscovery />);
    fireEvent.click(screen.getByRole("button", { name: "ค้นหาโฆษณา" }));

    await waitFor(() => expect(screen.getByText("Example shop")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith("/api/marketplace-captures/ads-discovery/meta/search", expect.objectContaining({
      credentials: "include",
      method: "POST",
    }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ searchTerms: "shopee.co.th", country: "FR", limit: 50 });

    fireEvent.change(screen.getByLabelText("URL สินค้า Shopee สำหรับโฆษณา 98765"), {
      target: { value: "https://shopee.co.th/product/12/34?utm_campaign=meta" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ผูก URL และเปิดสินค้า" }));
    expect(await screen.findByRole("link", { name: "เปิดสินค้า Shopee" })).toHaveAttribute("href", "https://shopee.co.th/product/12/34");
  });

  it("imports a Thai Meta ad URL and attaches a validated Shopee product without API scraping", async () => {
    render(<MarketplaceAdsDiscovery />);
    fireEvent.change(screen.getByLabelText("URL โฆษณา Meta Ads Library"), {
      target: { value: "https://www.facebook.com/ads/library/?id=12345" },
    });
    fireEvent.change(screen.getByLabelText("ข้อความโฆษณา (ถ้ามี)"), { target: { value: "โคมไฟอ่านหนังสือ" } });
    fireEvent.change(screen.getByLabelText("URL สินค้า Shopee (ถ้าระบุได้)"), {
      target: { value: "https://shopee.co.th/product/12/34?utm_source=meta" },
    });
    fireEvent.click(screen.getByRole("button", { name: "เพิ่มโฆษณาในรายการ" }));

    expect(await screen.findByText("โคมไฟอ่านหนังสือ")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "เปิดสินค้า Shopee" })).toHaveAttribute("href", "https://shopee.co.th/product/12/34");
    expect(screen.getByRole("link", { name: "เปิดโฆษณาใน Meta Ads Library" })).toHaveAttribute("href", "https://www.facebook.com/ads/library/?id=12345");
  });
});
