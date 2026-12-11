export type TrackedProductKeyword = {
  id: string;
  keyword: string;
  normalizedKeyword: string;
  kind: "keyword" | "hashtag";
  source: "user_entered" | "selected_evidence";
  status: "active" | "paused";
  createdAt: string;
};

export type ProductContentKeywordPost = {
  socialPostId: number;
  productId: string | null;
  providerPostId: string;
  publishedAt: string | null;
  caption: string | null;
  contentKeywords: string[];
  contentKeywordsVerified: boolean;
  permalinkUrl: string | null;
  views: number | null;
  likes: number | null;
};

export type TrackedProductKeywordMatches = TrackedProductKeyword & {
  postCount: number;
  posts: ProductContentKeywordPost[];
  postsCapped: boolean;
};

function normalizedText(value: string) {
  return value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}

export function normalizeTrackedProductKeyword(
  value: string,
  kind: "keyword" | "hashtag"
) {
  const normalized = value.normalize("NFKC").trim();
  return normalizedText(
    kind === "hashtag" ? normalized.replace(/^#+/u, "") : normalized
  );
}

function hasExactCaptionPhrase(caption: string, keyword: string) {
  if (!keyword) return false;
  const normalizedCaption = normalizedText(caption);
  if (/\p{Script=Thai}/u.test(keyword)) {
    return normalizedCaption.includes(keyword);
  }
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(
    `(^|[^\\p{L}\\p{M}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{M}\\p{N}_])`,
    "u"
  ).test(normalizedCaption);
}

function captionHasHashtag(caption: string, keyword: string) {
  for (const match of caption
    .normalize("NFKC")
    .matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu)) {
    if (normalizedText(match[1] ?? "") === keyword) return true;
  }
  return false;
}

function postMatchesKeyword(
  keyword: TrackedProductKeyword,
  post: ProductContentKeywordPost
) {
  if (!post.caption && !post.contentKeywordsVerified) return false;
  if (keyword.kind === "hashtag") {
    return Boolean(
      post.caption && captionHasHashtag(post.caption, keyword.normalizedKeyword)
    );
  }
  const verifiedMetadataMatch =
    post.contentKeywordsVerified &&
    post.contentKeywords.some(
      value => normalizedText(value) === keyword.normalizedKeyword
    );
  return (
    verifiedMetadataMatch ||
    Boolean(
      post.caption &&
      hasExactCaptionPhrase(post.caption, keyword.normalizedKeyword)
    )
  );
}

export function matchTrackedProductKeywords(
  productId: string,
  keywords: TrackedProductKeyword[],
  posts: ProductContentKeywordPost[]
): TrackedProductKeywordMatches[] {
  const uniquePosts = new Map<string, ProductContentKeywordPost>();
  for (const post of posts) {
    if (post.productId === productId && post.providerPostId) {
      if (!uniquePosts.has(post.providerPostId)) {
        uniquePosts.set(post.providerPostId, post);
      }
    }
  }

  return keywords.map(keyword => {
    const matchingPosts = Array.from(uniquePosts.values())
      .filter(post => postMatchesKeyword(keyword, post))
      .sort((left, right) =>
        (right.publishedAt ?? "").localeCompare(left.publishedAt ?? "")
      );
    return {
      ...keyword,
      postCount: matchingPosts.length,
      posts: matchingPosts.slice(0, 100),
      postsCapped: matchingPosts.length > 100,
    };
  });
}
