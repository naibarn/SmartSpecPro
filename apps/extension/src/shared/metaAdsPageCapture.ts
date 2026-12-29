export interface MetaAdsLibraryPageCard {
  text: string;
  links: Array<{ href: string; text: string }>;
}

function getAdLibraryId(value: string): string | null {
  const textMatch = value.match(/(?:\bID\s*(?:คลัง(?:โฆษณา)?)|\b(?:Ad\s*)?Library\s*ID|รหัส(?:คลัง)?โฆษณา)\s*[:#]?\s*(\d{8,40})/i);
  if (textMatch?.[1]) return textMatch[1];
  try {
    const url = new URL(value);
    if (!/(^|\.)facebook\.com$/i.test(url.hostname)) return null;
    if (!url.pathname.startsWith("/ads/library/") && !url.pathname.startsWith("/ads/archive/render_ad/")) return null;
    const id = url.searchParams.get("id")
      ?? url.pathname.match(/\/ads\/(?:library|archive\/render_ad)\/(\d+)/)?.[1]
      ?? "";
    return /^\d{8,40}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function normalizeStartedOn(text: string): string | undefined {
  const isoDate = text.match(/\b(20\d{2}-\d{2}-\d{2})(?:[T\s][\d:.+-Z]+)?\b/);
  if (isoDate && Number.isFinite(Date.parse(isoDate[1]))) return new Date(isoDate[1]).toISOString();

  const thaiDate = text.match(/\b(\d{1,2})\s+(ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.)\s+(20\d{2})\b/);
  if (thaiDate) {
    const months: Record<string, string> = {
      "ม.ค.": "01", "ก.พ.": "02", "มี.ค.": "03", "เม.ย.": "04", "พ.ค.": "05", "มิ.ย.": "06",
      "ก.ค.": "07", "ส.ค.": "08", "ก.ย.": "09", "ต.ค.": "10", "พ.ย.": "11", "ธ.ค.": "12",
    };
    return `${thaiDate[3]}-${months[thaiDate[2]]}-${thaiDate[1].padStart(2, "0")}T00:00:00.000Z`;
  }

  const englishDate = text.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+20\d{2}\b/i);
  if (englishDate && Number.isFinite(Date.parse(englishDate[0]))) return new Date(englishDate[0]).toISOString();
  return undefined;
}

function isPotentialDestination(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return false;
    if (/(^|\.)shopee\.co\.th$/i.test(url.hostname)) return true;
    return /(^|\.)facebook\.com$/i.test(url.hostname)
      && /\/(?:l|click)\.php$/i.test(url.pathname)
      && ["u", "url", "href", "target"].some((key) => url.searchParams.has(key));
  } catch {
    return false;
  }
}

export function isMetaAdsLibraryUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:"
      && /(^|\.)facebook\.com$/i.test(url.hostname)
      && (url.pathname === "/ads/library" || url.pathname.startsWith("/ads/library/"));
  } catch {
    return false;
  }
}

/** Converts the rendered card text and links into the existing Ads Library record shape. */
export function normalizeMetaAdsLibraryPageCards(cards: MetaAdsLibraryPageCard[]) {
  const byId = new Map<string, {
    libraryId: string;
    libraryUrl: string;
    pageName?: string;
    bodyTexts: string[];
    destinationUrls: string[];
    startedOn?: string;
  }>();

  for (const card of cards) {
    const text = (card.text || "").replace(/\s+/g, " ").trim().slice(0, 6_000);
    const libraryId = getAdLibraryId(text)
      ?? (card.links ?? []).map((link) => getAdLibraryId(link.href)).find(Boolean);
    if (!libraryId) continue;

    const links = Array.isArray(card.links) ? card.links : [];
    const pageName = links.find((link) => {
      try {
        const url = new URL(link.href);
        return /(^|\.)facebook\.com$/i.test(url.hostname)
          && !url.pathname.startsWith("/ads/library/")
          && link.text.trim().length >= 2
          && link.text.trim().length <= 100;
      } catch {
        return false;
      }
    })?.text.trim();
    const destinationUrls = Array.from(new Set(links.map((link) => link.href).filter(isPotentialDestination))).slice(0, 20);
    const bodyText = text
      .split(/\s+/)
      .filter((part) => !/^ID$/i.test(part) && !/^คลัง:?$/i.test(part))
      .join(" ")
      .slice(0, 2_000);
    const existing = byId.get(libraryId);
    byId.set(libraryId, {
      libraryId,
      libraryUrl: `https://www.facebook.com/ads/library/?id=${libraryId}`,
      ...(pageName ? { pageName } : {}),
      bodyTexts: bodyText ? [bodyText] : [],
      destinationUrls: Array.from(new Set([...(existing?.destinationUrls ?? []), ...destinationUrls])).slice(0, 20),
      ...(normalizeStartedOn(text) ? { startedOn: normalizeStartedOn(text) } : existing?.startedOn ? { startedOn: existing.startedOn } : {}),
    });
  }

  return Array.from(byId.values());
}

/** This function is injected into the active Meta Ads Library tab; keep it self-contained. */
export function collectMetaAdsLibraryPageCards(): MetaAdsLibraryPageCard[] {
  const marker = /(?:\bID\s*(?:คลัง(?:โฆษณา)?)|\b(?:Ad\s*)?Library\s*ID|รหัส(?:คลัง)?โฆษณา)\s*[:#]?\s*\d{8,40}/i;
  const nodes = Array.from(document.querySelectorAll("article, [role='article'], div"));
  const cards = new Map<string, { text: string; links: Array<{ href: string; text: string }>; score: number }>();

  for (const element of nodes) {
    const htmlElement = element as HTMLElement;
    const text = (htmlElement.innerText || "").replace(/\s+/g, " ").trim();
    if (!marker.test(text) || text.length < 80 || text.length > 6_000) continue;
    const rect = htmlElement.getBoundingClientRect();
    if (rect.width < 200 || rect.height < 80 || htmlElement.getClientRects().length === 0) continue;
    const links = Array.from(htmlElement.querySelectorAll("a[href]"))
      .map((anchor) => ({ href: (anchor as HTMLAnchorElement).href, text: (anchor as HTMLElement).innerText.trim().slice(0, 150) }))
      .filter((link) => link.href.startsWith("https://"));
    if (links.length === 0 && htmlElement.querySelectorAll("img, video").length === 0) continue;

    const idMatch = text.match(/(?:\bID\s*(?:คลัง(?:โฆษณา)?)|\b(?:Ad\s*)?Library\s*ID|รหัส(?:คลัง)?โฆษณา)\s*[:#]?\s*(\d{8,40})/i);
    if (!idMatch?.[1]) continue;
    const id = idMatch[1];
    const score = Math.min(text.length, 4_000) + Math.min(links.length, 10) * 100;
    const previous = cards.get(id);
    if (!previous || score > previous.score) cards.set(id, { text, links, score });
  }

  return Array.from(cards.values()).slice(0, 200).map(({ text, links }) => ({ text, links }));
}
