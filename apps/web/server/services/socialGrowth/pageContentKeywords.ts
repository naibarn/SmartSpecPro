import type {
  SocialGrowthCsvHashtagCohort,
  SocialGrowthPerformanceCohort,
} from "../../../shared/socialGrowth";

export type PageContentKeywordPost = {
  socialPostId: number;
  providerPostId: string | null;
  publishedAt: string | null;
  contentText: string | null;
  permalinkUrl?: string | null;
  keywords: Array<{
    value: string;
    provenance: string;
    termType?: "content_topic" | "knowledge_topic";
  }>;
  product: { productId: string; productName: string } | null;
};

export type PageContentKeywordTermType =
  "publishing_hashtag" | "content_topic" | "knowledge_topic";

export type PageContentKeyword = {
  id: string;
  keyword: string;
  normalizedKeyword: string;
  kind: "hashtag" | "keyword";
  termType: PageContentKeywordTermType;
  source:
    | "caption_hashtag"
    | "verified_content_keyword"
    | "hypothesis_knowledge_topic";
  postCount: number;
  products: Array<{
    productId: string;
    productName: string;
    postCount: number;
  }>;
  posts: Array<{
    providerPostId: string;
    publishedAt: string | null;
    caption: string | null;
    permalinkUrl: string | null;
  }>;
  postsCapped: boolean;
  agePerformance: SocialGrowthPerformanceCohort[];
  csvPerformance?: SocialGrowthCsvHashtagCohort;
  agePerformanceByContentType: Array<
    SocialGrowthPerformanceCohort & { contentType: string }
  >;
};

const MAX_RETURNED_TERMS = 500;
const MAX_POST_EXAMPLES_PER_TERM = 10;

function normalizeTerm(value: string) {
  return value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}

export function aggregatePageContentKeywords(
  posts: PageContentKeywordPost[],
  options: {
    historyCapped?: boolean;
    performanceCohorts?: SocialGrowthPerformanceCohort[];
    csvHashtagCohorts?: SocialGrowthCsvHashtagCohort[];
  } = {}
) {
  const terms = new Map<
    string,
    {
      keyword: string;
      normalizedKeyword: string;
      kind: PageContentKeyword["kind"];
      termType: PageContentKeywordTermType;
      source: PageContentKeyword["source"];
      postIds: Set<string>;
      products: Map<string, { productName: string; postIds: Set<string> }>;
      posts: Map<
        string,
        {
          providerPostId: string;
          publishedAt: string | null;
          caption: string | null;
          permalinkUrl: string | null;
        }
      >;
    }
  >();
  const uniquePosts = new Map<string, PageContentKeywordPost>();
  let analyzedCaptionPostCount = 0;

  for (const post of posts) {
    if (!post.providerPostId || uniquePosts.has(post.providerPostId)) continue;
    uniquePosts.set(post.providerPostId, post);
    if (post.contentText?.trim()) analyzedCaptionPostCount += 1;

    const postTerms = new Map<
      string,
      {
        keyword: string;
        normalizedKeyword: string;
        kind: PageContentKeyword["kind"];
        termType: PageContentKeywordTermType;
        source: PageContentKeyword["source"];
      }
    >();
    for (const match of (post.contentText ?? "")
      .normalize("NFKC")
      .matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu)) {
      const value = match[1]?.trim();
      const normalizedKeyword = value ? normalizeTerm(value) : "";
      if (!value || !normalizedKeyword) continue;
      const key = `hashtag:${normalizedKeyword}`;
      if (!postTerms.has(key)) {
        postTerms.set(key, {
          keyword: `#${value}`,
          normalizedKeyword,
          kind: "hashtag",
          termType: "publishing_hashtag",
          source: "caption_hashtag",
        });
      }
    }
    for (const keyword of post.keywords) {
      const termType = keyword.termType ?? "content_topic";
      const verified =
        keyword.provenance === "source_fact" ||
        keyword.provenance === "user_override";
      if (
        !verified &&
        !(termType === "knowledge_topic" && keyword.provenance === "hypothesis")
      ) {
        continue;
      }
      const value = keyword.value.normalize("NFKC").trim();
      const normalizedKeyword = normalizeTerm(value);
      if (!value || !normalizedKeyword) continue;
      const key = `${termType}:${normalizedKeyword}`;
      if (!postTerms.has(key)) {
        postTerms.set(key, {
          keyword: value,
          normalizedKeyword,
          kind: "keyword",
          termType,
          source: verified
            ? "verified_content_keyword"
            : "hypothesis_knowledge_topic",
        });
      }
    }

    for (const [key, postTerm] of postTerms) {
      let aggregate = terms.get(key);
      if (!aggregate) {
        aggregate = {
          ...postTerm,
          postIds: new Set(),
          products: new Map(),
          posts: new Map(),
        };
        terms.set(key, aggregate);
      }
      aggregate.postIds.add(post.providerPostId);
      aggregate.posts.set(post.providerPostId, {
        providerPostId: post.providerPostId,
        publishedAt: post.publishedAt,
        caption: post.contentText,
        permalinkUrl: post.permalinkUrl ?? null,
      });
      if (post.product) {
        let product = aggregate.products.get(post.product.productId);
        if (!product) {
          product = {
            productName: post.product.productName,
            postIds: new Set(),
          };
          aggregate.products.set(post.product.productId, product);
        }
        product.postIds.add(post.providerPostId);
      }
    }
  }

  const sortedTerms = Array.from(terms.values())
    .map(term => {
      const csvPerformance =
        term.termType === "publishing_hashtag"
          ? options.csvHashtagCohorts?.find(
              cohort => normalizeTerm(cohort.hashtag) === term.normalizedKeyword
            )
          : undefined;
      return {
        id: `${term.termType}:${term.normalizedKeyword}`,
        keyword: term.keyword,
        normalizedKeyword: term.normalizedKeyword,
        kind: term.kind,
        termType: term.termType,
        source: term.source,
        agePerformance: (options.performanceCohorts ?? []).filter(cohort => {
          const dimension =
            term.termType === "publishing_hashtag"
              ? "publishingHashtag"
              : term.termType === "content_topic"
                ? "contentKeyword"
                : "knowledgeTopic";
          return (
            cohort.dimension === dimension &&
            normalizeTerm(cohort.value) === term.normalizedKeyword
          );
        }),
        ...(csvPerformance ? { csvPerformance } : {}),
        agePerformanceByContentType:
          term.termType === "publishing_hashtag"
            ? (options.performanceCohorts ?? []).flatMap(cohort => {
                if (cohort.dimension !== "publishingHashtagFormat") return [];
                try {
                  const value: unknown = JSON.parse(cohort.value);
                  if (
                    !Array.isArray(value) ||
                    typeof value[0] !== "string" ||
                    typeof value[1] !== "string" ||
                    normalizeTerm(value[0]) !== term.normalizedKeyword
                  ) {
                    return [];
                  }
                  return [{ ...cohort, contentType: value[1] }];
                } catch {
                  return [];
                }
              })
            : [],
        postCount: term.postIds.size,
        posts: Array.from(term.posts.values())
          .sort((left, right) =>
            (right.publishedAt ?? "").localeCompare(left.publishedAt ?? "")
          )
          .slice(0, MAX_POST_EXAMPLES_PER_TERM),
        postsCapped: term.postIds.size > MAX_POST_EXAMPLES_PER_TERM,
        products: Array.from(term.products.entries())
          .map(([productId, product]) => ({
            productId,
            productName: product.productName,
            postCount: product.postIds.size,
          }))
          .sort(
            (left, right) =>
              right.postCount - left.postCount ||
              left.productName.localeCompare(right.productName)
          ),
      };
    })
    .sort(
      (left, right) =>
        right.postCount - left.postCount ||
        left.kind.localeCompare(right.kind) ||
        left.keyword.localeCompare(right.keyword)
    );

  return {
    analyzedPublishedPostCount: uniquePosts.size,
    analyzedCaptionPostCount,
    postsWithoutCaptionCount: uniquePosts.size - analyzedCaptionPostCount,
    historyCapped: options.historyCapped ?? false,
    termsCapped: sortedTerms.length > MAX_RETURNED_TERMS,
    availableTermCount: sortedTerms.length,
    topHashtags: sortedTerms
      .filter(term => term.kind === "hashtag")
      .slice(0, 10)
      .map(({ id, keyword, postCount }) => ({ id, keyword, postCount })),
    terms: sortedTerms.slice(0, MAX_RETURNED_TERMS),
  };
}
