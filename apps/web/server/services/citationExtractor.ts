/**
 * Citation Extractor — Spec 038 Section 03
 *
 * Extracts citations from LLM responses with web search grounding.
 * Supports OpenAI-compatible (including OpenRouter), Gemini, Anthropic, and Kimi response formats.
 */

import crypto from "crypto";

export interface ExtractedCitation {
  citation_id: string;
  title: string;
  url_or_id: string;
  retrieved_at: string;
  snippet?: string;
}

/**
 * Generate a deterministic citation ID from a URL.
 */
function citationId(url: string): string {
  return "cite_" + crypto.createHash("sha256").update(url).digest("hex").slice(0, 12);
}

/**
 * Extract citations from an OpenAI Responses API web_search tool result.
 * Looks for output items with type "web_search_call" containing sources.
 */
function extractFromOpenAI(response: Record<string, unknown>): ExtractedCitation[] {
  const citations: ExtractedCitation[] = [];
  const output = (Array.isArray(response.output)
    ? response.output
    : response.webSearchOutput) as unknown[];
  for (const item of Array.isArray(output) ? output : []) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;

    // Responses API web_search_call results
    if (obj.type === "web_search_call") {
      const action = obj.action && typeof obj.action === "object"
        ? obj.action as Record<string, unknown>
        : undefined;
      const sources = Array.isArray(obj.sources)
        ? obj.sources
        : Array.isArray(action?.sources)
          ? action.sources
          : [];
      for (const src of sources as Record<string, unknown>[]) {
        if (src.url && typeof src.url === "string") {
          citations.push({
            citation_id: citationId(src.url),
            title: String(src.title || ""),
            url_or_id: src.url,
            retrieved_at: new Date().toISOString(),
            snippet: src.snippet ? String(src.snippet) : undefined,
          });
        }
      }
    }

    // Responses API also returns URL citations as annotations on message text.
    if (obj.type === "message" && Array.isArray(obj.content)) {
      for (const contentPart of obj.content) {
        if (!contentPart || typeof contentPart !== "object") continue;
        const annotations = (contentPart as Record<string, unknown>).annotations;
        if (!Array.isArray(annotations)) continue;
        for (const value of annotations) {
          if (!value || typeof value !== "object") continue;
          const annotation = value as Record<string, unknown>;
          const citation = (annotation.url_citation && typeof annotation.url_citation === "object"
            ? annotation.url_citation
            : annotation) as Record<string, unknown>;
          if (typeof citation.url !== "string") continue;
          citations.push({
            citation_id: citationId(citation.url),
            title: String(citation.title || ""),
            url_or_id: citation.url,
            retrieved_at: new Date().toISOString(),
          });
        }
      }
    }
  }

  // Some OpenAI-compatible chat endpoints attach source URLs as message
  // annotations rather than Responses API web_search_call items.
  const choices = response.choices as unknown[];
  if (Array.isArray(choices)) {
    for (const choice of choices) {
      if (!choice || typeof choice !== "object") continue;
      const message = (choice as Record<string, unknown>).message as
        | Record<string, unknown>
        | undefined;
      const annotations = message?.annotations;
      if (!Array.isArray(annotations)) continue;
      for (const value of annotations) {
        if (!value || typeof value !== "object") continue;
        const annotation = value as Record<string, unknown>;
        const citation = (annotation.url_citation && typeof annotation.url_citation === "object"
          ? annotation.url_citation
          : annotation) as Record<string, unknown>;
        const url = typeof citation.url === "string" ? citation.url : "";
        if (!url) continue;
        citations.push({
          citation_id: citationId(url),
          title: String(citation.title || ""),
          url_or_id: url,
          retrieved_at: new Date().toISOString(),
        });
      }
    }
  }

  return citations;
}

/**
 * Extract citations from Gemini grounding metadata.
 */
function extractFromGemini(response: Record<string, unknown>): ExtractedCitation[] {
  const citations: ExtractedCitation[] = [];
  const candidates = response.candidates as unknown[];
  if (!Array.isArray(candidates)) return citations;

  for (const cand of candidates) {
    if (!cand || typeof cand !== "object") continue;
    const candidate = cand as Record<string, unknown>;
    const grounding = candidate.groundingMetadata as Record<string, unknown>;
    if (!grounding) continue;

    const chunks = grounding.groundingChunks as unknown[];
    if (Array.isArray(chunks)) {
      for (const chunk of chunks) {
        if (!chunk || typeof chunk !== "object") continue;
        const web = (chunk as Record<string, unknown>).web as Record<string, unknown>;
        if (web && typeof web.uri === "string") {
          citations.push({
            citation_id: citationId(web.uri),
            title: String(web.title || ""),
            url_or_id: web.uri,
            retrieved_at: new Date().toISOString(),
            snippet: undefined,
          });
        }
      }
    }
  }

  return citations;
}

/**
 * Extract citations from Anthropic Claude web_search tool use results.
 */
function extractFromAnthropic(response: Record<string, unknown>): ExtractedCitation[] {
  const citations: ExtractedCitation[] = [];
  const content = response.content as unknown[];
  if (!Array.isArray(content)) return citations;

  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const obj = block as Record<string, unknown>;
    if (obj.type === "tool_result" && obj.tool_use_id) {
      const toolContent = obj.content as unknown[];
      if (Array.isArray(toolContent)) {
        for (const item of toolContent) {
          if (!item || typeof item !== "object") continue;
          const tc = item as Record<string, unknown>;
          if (tc.type === "web_search_results" && Array.isArray(tc.results)) {
            for (const result of tc.results as Record<string, unknown>[]) {
              if (result.url && typeof result.url === "string") {
                citations.push({
                  citation_id: citationId(result.url),
                  title: String(result.title || ""),
                  url_or_id: result.url,
                  retrieved_at: new Date().toISOString(),
                  snippet: result.snippet ? String(result.snippet) : undefined,
                });
              }
            }
          }
        }
      }
    }
  }

  return citations;
}

/**
 * Deduplicate citations by URL.
 */
function deduplicateCitations(citations: ExtractedCitation[]): ExtractedCitation[] {
  const seen = new Map<string, ExtractedCitation>();
  for (const c of citations) {
    if (!seen.has(c.url_or_id)) {
      seen.set(c.url_or_id, c);
    }
  }
  return Array.from(seen.values());
}

/**
 * Extract citations from an LLM response based on provider type.
 */
export function extractCitationsFromResponse(
  response: unknown,
  provider: "openai" | "openrouter" | "gemini" | "anthropic" | "kimi"
): ExtractedCitation[] {
  if (!response || typeof response !== "object") return [];

  const resp = response as Record<string, unknown>;
  let citations: ExtractedCitation[];

  switch (provider) {
    case "openai":
    case "openrouter":
    case "kimi": // Kimi uses OpenAI-compatible format
      citations = extractFromOpenAI(resp);
      break;
    case "gemini":
      citations = extractFromGemini(resp);
      break;
    case "anthropic":
      citations = extractFromAnthropic(resp);
      break;
    default:
      citations = [];
  }

  return deduplicateCitations(citations);
}

/**
 * Thai citation instruction to prepend to system prompt when web search is active.
 */
export const CITATION_SYSTEM_PROMPT_TH = `สำคัญ: คุณต้องอ้างอิงแหล่งข้อมูลสำหรับทุก claim ที่สำคัญ
- ใช้เครื่องมือค้นหาเว็บเพื่อตรวจสอบข้อมูลที่ไม่แน่ใจ
- ทุก claim ระดับ critical/major ต้องมีหลักฐานจากแหล่งที่ตรวจสอบได้
- ระบุแหล่งที่มาอย่างชัดเจนในส่วน citations ของ output

`;

/**
 * Get the web search tool definition for a given provider.
 */
export function getWebSearchToolForProvider(provider: string): Record<string, unknown> | null {
  switch (provider) {
    case "openai":
      return { type: "web_search" };
    case "openrouter":
      return { type: "openrouter:web_search" };
    case "gemini":
      return { google_search: {} };
    case "anthropic":
      return { type: "web_search_20250305", name: "web_search" };
    case "kimi":
      return { type: "web_search" };
    default:
      return null;
  }
}
