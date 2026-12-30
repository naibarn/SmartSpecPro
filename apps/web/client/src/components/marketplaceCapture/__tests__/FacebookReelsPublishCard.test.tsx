import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  refetch: vi.fn(),
  compositionQueryOptions: null as any,
  advanceRun: vi.fn(),
  readiness: {
    ready: true,
    reason: null,
    finalArtifactId: "artifact-1",
    finalVideoUrl: "/final.mp4",
    pages: [{ id: 12, label: "Test Page", publishingReady: true, firstCommentReady: true, publishingIssue: null }],
    savedCaption: "Saved caption",
    savedHashtags: ["#saved"],
    hasAffiliateLink: true,
    firstCommentReady: true,
  } as any,
  history: [] as any[],
  historyError: false,
  photoMutate: vi.fn(),
  saveReelDraft: vi.fn(),
  savePhotoDraft: vi.fn(),
  reelDraft: null as any,
  photoDraft: null as any,
  confirmPhotoMutate: vi.fn(),
  refetchPhotos: vi.fn(),
  savePagePreference: vi.fn(),
  pagePreference: { pageId: null } as { pageId: number | null; seriesPageId?: number | null; seriesRouting?: string },
  photoReadiness: {
    ready: true,
    featureEnabled: true,
    reason: null,
    pages: [{ id: 12, label: "Test Page", publishingReady: true, firstCommentReady: true, publishingIssue: null }],
    imageVariants: [
      { variant: "caption_source", status: "completed", imageUrl: "/caption.png", sourceLabel: "Caption image" },
      { variant: "character_reference", status: "completed", imageUrl: "/character.png", sourceLabel: "Character image" },
      { variant: "product_reference", status: "completed", imageUrl: "/product.png", sourceLabel: "Product image" },
    ],
    savedCaption: "Saved caption",
    savedHashtags: ["#saved"],
    hasAffiliateLink: true,
  } as any,
  photoHistory: [] as any[],
  photoReadinessIsFetching: false,
  scheduleRefetch: vi.fn(),
  scheduleRecommendationQuery: vi.fn((input: any) => ({
    data: input.pageId > 1 ? {
      pageId: input.pageId,
      requestedAt: input.requestedAt,
      suggestedAt: input.requestedAt,
      latestScheduledAt: null,
      minGapMinutes: 35,
    } : null,
    isFetching: false,
    isError: false,
    refetch: mocks.scheduleRefetch,
  })),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    socialPublishing: {
      recommendFacebookSchedule: { useQuery: mocks.scheduleRecommendationQuery },
    },
    marketplaceCapture: {
      advanceAutoReviewRun: { useMutation: () => ({ mutate: mocks.advanceRun, isPending: false }) },
    },
    marketplaceAutoReviewReels: {
      readiness: { useQuery: () => ({ data: mocks.readiness, isLoading: false, isError: false }) },
      composition: { useQuery: (_input: unknown, options: unknown) => {
        mocks.compositionQueryOptions = options;
        return { data: { state: "idle", artifactId: null }, refetch: mocks.refetch, isLoading: false, isError: false };
      } },
      compose: { useMutation: () => ({ mutate: mocks.mutate, isPending: false }) },
      draft: { useQuery: () => ({ data: mocks.reelDraft, refetch: mocks.refetch }) },
      history: { useQuery: () => ({ data: mocks.history, isLoading: false, isError: mocks.historyError, refetch: mocks.refetch }) },
      publish: { useMutation: () => ({ mutate: mocks.mutate, isPending: false }) },
      saveDraft: { useMutation: () => ({ mutate: mocks.saveReelDraft, isPending: false }) },
      reconcile: { useMutation: () => ({ mutate: mocks.mutate, isPending: false }) },
      resume: { useMutation: () => ({ mutate: mocks.mutate, isPending: false }) },
      postAffiliateComment: { useMutation: () => ({ mutate: mocks.mutate, isPending: false }) },
    },
    marketplaceAutoReviewPhotoPosts: {
      pagePreference: { useQuery: () => ({ data: mocks.pagePreference, refetch: vi.fn() }) },
      savePagePreference: { useMutation: () => ({ mutate: mocks.savePagePreference, isPending: false }) },
      readiness: { useQuery: () => ({ data: mocks.photoReadiness, isLoading: false, isFetching: mocks.photoReadinessIsFetching, isError: false, refetch: mocks.refetchPhotos }) },
      draft: { useQuery: () => ({ data: mocks.photoDraft, refetch: mocks.refetchPhotos }) },
      history: { useQuery: () => ({ data: mocks.photoHistory, isLoading: false, isError: false, refetch: mocks.refetch }) },
      publish: { useMutation: () => ({ mutate: mocks.photoMutate, isPending: false }) },
      saveDraft: { useMutation: () => ({ mutate: mocks.savePhotoDraft, isPending: false }) },
      reconcile: { useMutation: () => ({ mutate: mocks.photoMutate, isPending: false }) },
      confirmAbsentAndAllowRetry: { useMutation: () => ({ mutate: mocks.confirmPhotoMutate, isPending: false }) },
      postAffiliateComment: { useMutation: () => ({ mutate: mocks.photoMutate, isPending: false }) },
    },
  },
}));

vi.mock("@astryxdesign/core/Banner", () => ({ Banner: ({ title, children }: any) => <section><strong>{title}</strong>{children}</section> }));
vi.mock("@astryxdesign/core/Button", () => ({ Button: ({ label, isDisabled, isLoading, onClick }: any) => <button disabled={isDisabled || isLoading} onClick={onClick}>{label}</button> }));
vi.mock("@astryxdesign/core/Card", () => ({ Card: ({ children }: any) => <section>{children}</section> }));
vi.mock("@astryxdesign/core/Collapsible", async () => {
  const React = await import("react");
  return { Collapsible: ({ trigger, children }: any) => {
    const [open, setOpen] = React.useState(true);
    return <section><button aria-expanded={open} onClick={() => setOpen(!open)}>{trigger}</button>{open ? children : null}</section>;
  } };
});
vi.mock("@astryxdesign/core/CheckboxInput", () => ({ CheckboxInput: ({ label, value, onChange, isDisabled }: any) => <label><input type="checkbox" checked={value} disabled={isDisabled} onChange={event => onChange(event.target.checked)} />{label}</label> }));
vi.mock("@astryxdesign/core/DateTimeInput", () => ({ DateTimeInput: ({ label, value, min, onChange }: any) => <label>{label}<input type="datetime-local" value={value ?? ""} min={min} onChange={event => onChange(event.target.value)} /></label> }));
vi.mock("@astryxdesign/core/Heading", () => ({ Heading: ({ children }: any) => <h3>{children}</h3> }));
vi.mock("@astryxdesign/core/HStack", () => ({ HStack: ({ children }: any) => <section>{children}</section> }));
vi.mock("@astryxdesign/core/Link", () => ({ Link: ({ children, href }: any) => <a href={href}>{children}</a> }));
vi.mock("@astryxdesign/core/RadioList", async () => {
  const React = await import("react");
  const Context = React.createContext({ value: "", onChange: (_value: string) => {} });
  return {
    RadioList: ({ label, value, onChange, children }: any) => <Context.Provider value={{ value, onChange }}><fieldset aria-label={label}>{children}</fieldset></Context.Provider>,
    RadioListItem: ({ value, label, description, isDisabled }: any) => {
      const group = React.useContext(Context);
      return <label><input type="radio" name="photo-variant" value={value} checked={group.value === value} disabled={isDisabled} onChange={() => group.onChange(value)} aria-label={typeof label === "string" ? label : value} />{label}{description}</label>;
    },
  };
});
vi.mock("@astryxdesign/core/Selector", () => ({ Selector: ({ label, options, value, onChange, isDisabled }: any) => <label>{label}<select value={value} onChange={event => onChange(event.target.value)} disabled={isDisabled}><option value="">เลือก</option>{options.map((option: any) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}</select></label> }));
vi.mock("@astryxdesign/core/Text", () => ({ Text: ({ children }: any) => <p>{children}</p> }));
vi.mock("@astryxdesign/core/TextArea", () => ({ TextArea: ({ label, value, onChange }: any) => <label>{label}<textarea value={value} onChange={event => onChange(event.target.value)} /></label> }));
vi.mock("@astryxdesign/core/VStack", () => ({ VStack: ({ children }: any) => <section>{children}</section> }));
vi.mock("@/components/media/AuthenticatedMediaImage", () => ({ AuthenticatedMediaImage: ({ src, alt }: any) => <img src={src} alt={alt} /> }));

import { FacebookReelsPublishCard } from "../FacebookReelsPublishCard";

function toLocalDateTimeValueForTest(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toLocalDateTimeValueCeilingForTest(date: Date): string {
  return toLocalDateTimeValueForTest(new Date(Math.ceil(date.getTime() / 60_000) * 60_000));
}

describe("FacebookReelsPublishCard", () => {
  beforeEach(() => {
    mocks.scheduleRecommendationQuery.mockReset();
    mocks.scheduleRefetch.mockReset();
    mocks.scheduleRecommendationQuery.mockImplementation((input: any) => ({
      data: input.pageId > 1 ? {
        pageId: input.pageId,
        requestedAt: input.requestedAt,
        suggestedAt: input.requestedAt,
        latestScheduledAt: null,
        minGapMinutes: 35,
      } : null,
      isFetching: false,
      isError: false,
      refetch: mocks.scheduleRefetch,
    }));
    mocks.mutate.mockReset();
    mocks.compositionQueryOptions = null;
    mocks.advanceRun.mockReset();
    mocks.history = [];
    mocks.historyError = false;
    mocks.photoMutate.mockReset();
    mocks.saveReelDraft.mockReset();
    mocks.savePhotoDraft.mockReset();
    mocks.reelDraft = null;
    mocks.photoDraft = null;
    mocks.confirmPhotoMutate.mockReset();
    mocks.refetchPhotos.mockReset();
    mocks.savePagePreference.mockReset();
    mocks.pagePreference = { pageId: null };
    mocks.photoHistory = [];
    mocks.photoReadinessIsFetching = false;
    mocks.readiness = {
      ready: true,
      reason: null,
      finalArtifactId: "artifact-1",
      finalVideoUrl: "/final.mp4",
      pages: [{ id: 12, label: "Test Page", publishingReady: true, firstCommentReady: true, publishingIssue: null }],
      savedCaption: "Saved caption",
      savedHashtags: ["#saved"],
      hasProduct: true,
      hasAffiliateLink: true,
      firstCommentReady: true,
    };
    mocks.photoReadiness = {
      ready: true,
      featureEnabled: true,
      reason: null,
      pages: [{ id: 12, label: "Test Page", publishingReady: true, firstCommentReady: true, publishingIssue: null }],
      imageVariants: [
        { variant: "caption_source", status: "completed", imageUrl: "/caption.png", sourceLabel: "Caption image" },
        { variant: "character_reference", status: "completed", imageUrl: "/character.png", sourceLabel: "Character image" },
        { variant: "product_reference", status: "completed", imageUrl: "/product.png", sourceLabel: "Product image" },
      ],
      savedCaption: "Saved caption",
      savedHashtags: ["#saved"],
      hasProduct: true,
      hasAffiliateLink: true,
      firstCommentReady: true,
    };
  });

  it("renders after split-screen consent controls have been removed", () => {
    expect(() => render(<FacebookReelsPublishCard runId="run-1" />)).not.toThrow();
  });

  it("renders a selected transparent PNG into a separate vertical video-with-ad Reel", () => {
    render(<FacebookReelsPublishCard
      runId="run-1"
      initialVideoOverlays={{
        transparentTopFraction: 0.7,
        variants: {
          caption_source: { status: "completed", imageUrl: "/overlay.png", sourceLabel: "Caption overlay", transparentTopFraction: 0.7 },
        },
      }}
    />);

    fireEvent.click(screen.getByRole("radio", { name: "วิดีโอพร้อมโฆษณา" }));
    expect(screen.getByRole("radio", { name: "ภาพจาก Caption" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Render วิดีโอพร้อมโฆษณา" }));

    expect(mocks.mutate).toHaveBeenCalledWith({
      runId: "run-1",
      imageVariant: "caption_source",
      compositionMode: "video_ad_overlay",
      overlayPosition: "bottom_center",
      overlayScalePercent: 100,
    });
  });

  it("lets the user choose and render an existing PNG while brand review is pending", () => {
    render(<FacebookReelsPublishCard
      runId="run-1"
      initialVideoOverlays={{
        transparentTopFraction: 0.7,
        variants: {
          caption_source: {
            status: "review_required",
            imageUrl: "/overlay-review-required.png",
            sourceLabel: "Caption overlay",
            transparentTopFraction: 0.7,
            errorCode: "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN",
          },
        },
      }}
    />);

    fireEvent.click(screen.getByRole("radio", { name: "วิดีโอพร้อมโฆษณา" }));
    expect(screen.getByText(/ภาพที่รอตรวจยังเลือก/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /ภาพจาก Caption/ })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Render วิดีโอพร้อมโฆษณา" }));

    expect(mocks.mutate).toHaveBeenCalledWith({
      runId: "run-1",
      imageVariant: "caption_source",
      compositionMode: "video_ad_overlay",
      overlayPosition: "bottom_center",
      overlayScalePercent: 100,
    });
  });

  it("shows and lets the user select a generated social image while brand review needs judgment", () => {
    mocks.photoReadiness.imageVariants = [
      {
        variant: "caption_source",
        status: "review_required",
        imageUrl: "/brand-review-required.png",
        sourceLabel: "Caption image",
        errorCode: "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN",
      },
    ];
    render(<FacebookReelsPublishCard runId="run-1" />);

    fireEvent.click(screen.getByRole("radio", { name: "วิดีโอแบบแบ่งจอ 1:1" }));

    expect(screen.getByRole("radio", { name: /ภาพจาก Caption/ })).toBeEnabled();
    expect(screen.getByText(/ระบบตรวจโลโก้และแบรนด์ได้ไม่ชัด/)).toBeInTheDocument();
    const renderButton = screen.getByRole("button", { name: "Render Reel แบ่งจอ" });
    expect(renderButton).toBeEnabled();
    fireEvent.click(renderButton);
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({
      runId: "run-1",
      imageVariant: "caption_source",
      compositionMode: "split_screen",
    }));
  });

  it("selects the series Page for both formats and records only a deliberate override", () => {
    const linked = { ...mocks.readiness.pages[0], id: 44, label: "Series Page" };
    mocks.readiness.pages.push(linked);
    mocks.photoReadiness.pages.push(linked);
    mocks.pagePreference = { pageId: null, seriesPageId: 44, seriesRouting: "linked" };
    render(<FacebookReelsPublishCard runId="run-1" initialPhotoCaptions={{
      caption_source: { status: "completed", caption: "Photo caption", hashtags: ["photo"] },
    }} />);

    expect(screen.getByLabelText("Facebook Page")).toHaveValue("44");
    expect(mocks.savePagePreference).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่ Reel" }));
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({ pageId: 44, useSeriesPage: true }));
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    expect(screen.getByLabelText("Facebook Page")).toHaveValue("44");
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่ Photo Post" }));
    expect(mocks.photoMutate).toHaveBeenCalledWith(expect.objectContaining({ pageId: 44, useSeriesPage: true }));

    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    expect(mocks.savePagePreference).toHaveBeenCalledWith({ runId: "run-1", pageId: 12 });
    expect(screen.getByLabelText("Facebook Page")).toHaveValue("12");
  });

  it("leaves the selector blank for a series when its linked Page is unavailable", () => {
    mocks.pagePreference = { pageId: null, seriesPageId: 44, seriesRouting: "linked" };
    render(<FacebookReelsPublishCard runId="run-1" />);
    expect(screen.getByLabelText("Facebook Page")).toHaveValue("");
    expect(screen.getByText("กรุณาเลือก Facebook Page ที่จะเผยแพร่ด้านบน")).toBeVisible();
    expect(screen.getByRole("button", { name: "เผยแพร่ Reel" })).toBeDisabled();
  });

  it("uses the existing Auto Review caption and hashtags without duplicate publishing fields", () => {
    render(<FacebookReelsPublishCard runId="run-1" />);
    expect(screen.queryByLabelText("Caption สำหรับ Reel")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Hashtag")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("ข้อความเปิดเผยความสัมพันธ์เชิงพาณิชย์ (ถ้ามี)"), { target: { value: "Affiliate disclosure" } });
    expect(screen.getByLabelText("วิดีโอนี้สร้างหรือดัดแปลงด้วย AI")).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่ Reel" }));
    expect(mocks.mutate).toHaveBeenCalledWith({
      runId: "run-1", pageId: 12,
      targetPlatform: "facebook",
      snapshot: { caption: "Saved caption", hashtags: ["#saved"], affiliateMode: "first_comment", aiGenerated: true, commercialDisclosure: "Affiliate disclosure" },
    });
  });

  it("saves a Reel snapshot as an unpublished draft without starting publication", () => {
    render(<FacebookReelsPublishCard runId="run-1" />);

    fireEvent.click(screen.getByRole("button", { name: "บันทึกฉบับร่าง Reel" }));

    expect(mocks.saveReelDraft).toHaveBeenCalledWith({
      runId: "run-1",
      snapshot: {
        caption: "Saved caption",
        hashtags: ["#saved"],
        affiliateMode: "first_comment",
        aiGenerated: true,
        commercialDisclosure: "",
      },
    });
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("restores a saved Reel draft into the publishing snapshot for a fresh final check", () => {
    mocks.reelDraft = {
      schemaVersion: 1,
      format: "facebook_reel",
      savedAt: "2026-11-30T12:00:00.000Z",
      contentDigest: "a".repeat(64),
      snapshot: {
        caption: "Saved draft copy",
        hashtags: ["#draft"],
        affiliateMode: "first_comment",
        aiGenerated: true,
        commercialDisclosure: "Draft disclosure",
      },
    };
    render(<FacebookReelsPublishCard runId="run-1" />);

    fireEvent.click(screen.getByRole("button", { name: "โหลดฉบับร่าง" }));
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่ Reel" }));

    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({
      runId: "run-1",
      snapshot: expect.objectContaining({
        caption: "Saved draft copy",
        hashtags: ["#draft"],
        affiliateMode: "first_comment",
        commercialDisclosure: "Draft disclosure",
      }),
    }));
  });

  it("saves a Photo Post snapshot without starting publication", () => {
    render(<FacebookReelsPublishCard runId="run-1" initialPhotoCaptions={{
      caption_source: { status: "completed", caption: "Photo draft", hashtags: ["photo_tag"] },
    }} />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    fireEvent.click(screen.getByRole("button", { name: "บันทึกฉบับร่าง Photo Post" }));

    expect(mocks.savePhotoDraft).toHaveBeenCalledWith({
      runId: "run-1",
      snapshot: expect.objectContaining({
        variant: "caption_source",
        caption: "Photo draft",
        hashtags: ["#photo_tag"],
        affiliateMode: "first_comment",
      }),
    });
    expect(mocks.photoMutate).not.toHaveBeenCalled();
  });

  it("restores a saved Photo Post draft for editing before the final publish check", () => {
    mocks.photoDraft = {
      schemaVersion: 1,
      format: "facebook_photo_post",
      savedAt: "2026-11-30T12:00:00.000Z",
      contentDigest: "b".repeat(64),
      snapshot: {
        variant: "product_reference",
        caption: "Saved photo draft",
        hashtags: ["#product"],
        affiliateMode: "description",
        commercialDisclosure: "Photo disclosure",
      },
    };
    render(<FacebookReelsPublishCard runId="run-1" />);

    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    fireEvent.click(screen.getByRole("button", { name: "โหลดฉบับร่าง" }));
    expect(screen.getByLabelText("Caption สำหรับภาพนี้")).toHaveValue("Saved photo draft");
    expect(screen.getByLabelText("Hashtag สำหรับภาพนี้")).toHaveValue("#product");
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่ Photo Post" }));

    expect(mocks.photoMutate).toHaveBeenCalledWith(expect.objectContaining({
      runId: "run-1",
      snapshot: expect.objectContaining({
        variant: "product_reference",
        caption: "Saved photo draft",
        hashtags: ["#product"],
        commercialDisclosure: "Photo disclosure",
      }),
    }));
  });

  it("uses a separate editable caption and hashtags for each photo while keeping the Reel caption", () => {
    render(
      <FacebookReelsPublishCard
        runId="run-1"
        initialCaption="Reel caption stays the same"
        initialHashtags={["reel_tag"]}
        initialPhotoCaptions={{
          caption_source: { status: "completed", caption: "Photo one story", hashtags: ["photo_one"] },
          product_reference: { status: "completed", caption: "Photo three story", hashtags: ["photo_three"] },
        }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    expect(screen.getByLabelText("Caption สำหรับภาพนี้")).toHaveValue("Photo one story");
    expect(screen.getByLabelText("Hashtag สำหรับภาพนี้")).toHaveValue("#photo_one");
    fireEvent.click(screen.getByRole("checkbox", { name: "ภาพอ้างอิงสินค้า" }));
    expect(screen.getByLabelText("Caption สำหรับภาพนี้")).toHaveValue("Photo three story");
    fireEvent.change(screen.getByLabelText("Caption สำหรับภาพนี้"), { target: { value: "Edited photo three story" } });
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่ Photo Post" }));
    expect(mocks.photoMutate).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({
        variant: "product_reference",
        caption: "Edited photo three story",
        hashtags: ["#photo_three"],
      }),
    }));

    fireEvent.click(screen.getByRole("button", { name: "Facebook Reel" }));
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่ Reel" }));
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({
        caption: "Reel caption stays the same",
        hashtags: ["#reel_tag"],
      }),
    }));
  });

  it("blocks split-screen rendering until a final video exists", () => {
    mocks.readiness = {
      ready: false,
      reason: "FINAL_VIDEO_NOT_READY: ยังไม่มีไฟล์วิดีโอรวมของงานนี้",
      pages: [],
    };

    render(<FacebookReelsPublishCard runId="run-1" />);

    expect(screen.getByText("ยังไม่มีไฟล์วิดีโอรวมของงานนี้")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "เผยแพร่ Reel" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /บันทึกวิดีโอสุดท้ายเข้า Library/ })).not.toBeInTheDocument();
    expect(mocks.advanceRun).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("radio", { name: "วิดีโอแบบแบ่งจอ 1:1" }));
    const renderButton = screen.getByRole("button", { name: "Render Reel แบ่งจอ" });
    expect(screen.getByText(/งานนี้ยังไม่มีไฟล์วิดีโอรวม ต้องสร้างวิดีโอจริง/)).toBeInTheDocument();
    expect(renderButton).toBeDisabled();
    expect(mocks.compositionQueryOptions.enabled).toBe(false);
    fireEvent.click(renderButton);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("blocks video-ad rendering until a final video exists", () => {
    mocks.readiness = { ...mocks.readiness, finalArtifactId: null, finalVideoUrl: null };
    render(<FacebookReelsPublishCard
      runId="run-1"
      initialVideoOverlays={{
        transparentTopFraction: 0.7,
        variants: {
          caption_source: { status: "completed", imageUrl: "/overlay.png", sourceLabel: "Caption overlay", transparentTopFraction: 0.7 },
        },
      }}
    />);

    fireEvent.click(screen.getByRole("radio", { name: "วิดีโอพร้อมโฆษณา" }));
    const renderButton = screen.getByRole("button", { name: "Render วิดีโอพร้อมโฆษณา" });
    expect(screen.getByText(/งานนี้ยังไม่มีไฟล์วิดีโอรวม ต้องสร้างวิดีโอจริง/)).toBeInTheDocument();
    expect(renderButton).toBeDisabled();
    expect(mocks.compositionQueryOptions.enabled).toBe(false);
    fireEvent.click(renderButton);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("sends the selected local schedule instant as an ISO timestamp", () => {
    const localSchedule = "2099-11-26T16:05";
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.click(screen.getByLabelText("ตั้งเวลาโพสต์"));
    fireEvent.change(screen.getByLabelText("วันและเวลาเผยแพร่"), { target: { value: localSchedule } });
    fireEvent.click(screen.getByRole("button", { name: "ตั้งเวลา Reel" }));
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({
      scheduledAt: new Date(localSchedule).toISOString(),
    }));
  });

  it("checks the selected Facebook Page queue and applies its suggested publish time", async () => {
    mocks.scheduleRecommendationQuery.mockImplementation((input: any) => ({
      data: {
        pageId: input.pageId,
        requestedAt: input.requestedAt,
        suggestedAt: new Date(new Date(input.requestedAt).getTime() + 35 * 60_000).toISOString(),
        latestScheduledAt: input.requestedAt,
        minGapMinutes: 35,
      },
      isFetching: false,
      isError: false,
      refetch: mocks.scheduleRefetch,
    }));

    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.click(screen.getByLabelText("ตั้งเวลาโพสต์"));

    await waitFor(() => {
      expect(screen.getByText(/โพสต์ที่ตั้งเวลาไว้ล่าสุด/)).toBeInTheDocument();
      const input = screen.getByLabelText("วันและเวลาเผยแพร่") as HTMLInputElement;
      const request = mocks.scheduleRecommendationQuery.mock.calls
        .map(call => call[0])
        .find((value: any) => value.pageId === 12 && value.requestedAt !== new Date(0).toISOString()) as any;
      expect(request).toBeTruthy();
      expect(input.value).toBe(toLocalDateTimeValueCeilingForTest(new Date(new Date(request.requestedAt).getTime() + 35 * 60_000)));
    });
  });

  it("rechecks the Facebook Page queue after switching from the combined Reel to split-screen", async () => {
    const latestSchedule = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    mocks.scheduleRecommendationQuery.mockImplementation((input: any) => ({
      data: input.pageId > 1 ? {
        pageId: input.pageId,
        requestedAt: input.requestedAt,
        suggestedAt: new Date(Math.max(new Date(input.requestedAt).getTime(), new Date(latestSchedule).getTime() + 35 * 60_000)).toISOString(),
        latestScheduledAt: latestSchedule,
        minGapMinutes: 35,
      } : null,
      isFetching: false,
      isError: false,
      refetch: mocks.scheduleRefetch,
    }));
    mocks.history = [{
      id: 1,
      pageId: 12,
      targetPlatform: "facebook",
      videoSource: "original",
      status: "scheduled",
      scheduledAt: latestSchedule,
    }];

    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.click(screen.getByLabelText("ตั้งเวลาโพสต์"));
    await waitFor(() => expect(screen.getByText(/โพสต์ที่ตั้งเวลาไว้ล่าสุด/)).toBeInTheDocument());

    mocks.scheduleRefetch.mockClear();
    fireEvent.click(screen.getByRole("radio", { name: "วิดีโอแบบแบ่งจอ 1:1" }));

    await waitFor(() => expect(mocks.scheduleRefetch).toHaveBeenCalled());
    const latestLabel = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" }).format(new Date(latestSchedule));
    expect(screen.getByText(content => content.startsWith(`โพสต์ที่ตั้งเวลาไว้ล่าสุดของเพจนี้คือ ${latestLabel}`))).toBeInTheDocument();
  });

  it("blocks a scheduled post less than 35 minutes from current time", () => {
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.click(screen.getByLabelText("ตั้งเวลาโพสต์"));
    fireEvent.change(screen.getByLabelText("วันและเวลาเผยแพร่"), {
      target: { value: toLocalDateTimeValueForTest(new Date(Date.now() + 20 * 60_000)) },
    });
    expect(screen.getByRole("button", { name: "ตั้งเวลา Reel" })).toBeDisabled();
    expect(screen.getByText(/เวลาที่เลือกใกล้หรือผ่านเวลาปัจจุบันเกินไป/)).toBeInTheDocument();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("publishes without an affiliate link when the user selects that option", () => {
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("ตำแหน่ง Affiliate Link เดิม"), { target: { value: "none" } });
    const publish = screen.getByRole("button", { name: "เผยแพร่ Reel" });
    expect(publish).toBeEnabled();
    expect(screen.queryByLabelText("ยืนยันเผยแพร่โดยไม่ใส่ Affiliate link")).not.toBeInTheDocument();
    expect(screen.getByText(/โพสต์นี้จะไม่แนบ URL และไม่สร้างคอมเมนต์ Affiliate/)).toBeInTheDocument();
    fireEvent.click(publish);
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({ snapshot: expect.objectContaining({ affiliateMode: "none" }) }));
    expect(mocks.mutate.mock.calls[0][0].snapshot).not.toHaveProperty("allowNoAffiliate");
  });

  it("defaults productless Reels to no Affiliate link and lets them publish", () => {
    mocks.readiness = { ...mocks.readiness, hasProduct: false, hasAffiliateLink: false };
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });

    expect(screen.getByLabelText("ตำแหน่ง Affiliate Link เดิม")).toHaveValue("none");
    expect(screen.getByText(/งานนี้ไม่มีสินค้า ระบบจึงเลือกโพสต์โดยไม่ใส่ Affiliate link ให้อัตโนมัติ/)).toBeInTheDocument();
    const publish = screen.getByRole("button", { name: "เผยแพร่ Reel" });
    expect(publish).toBeEnabled();
    fireEvent.click(publish);
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({ affiliateMode: "none" }),
    }));
  });

  it("publishes product-inspired Reels without an affiliate link or affiliate comment", () => {
    mocks.readiness = { ...mocks.readiness, contentMode: "product_inspired", hasAffiliateLink: false };
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });

    const publish = screen.getByRole("button", { name: "เผยแพร่ Reel" });
    expect(publish).toBeEnabled();
    expect(screen.queryByLabelText("ยืนยันเผยแพร่โดยไม่ใส่ Affiliate link")).not.toBeInTheDocument();
    expect(screen.getByText(/โพสต์โหมดนี้ได้แม้ไม่มี Affiliate Link/)).toBeInTheDocument();
    fireEvent.click(publish);

    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({ affiliateMode: "none" }),
    }));
    expect(mocks.mutate.mock.calls[0][0].snapshot).not.toHaveProperty("allowNoAffiliate");
  });

  it("publishes product-inspired Photo Posts without affiliate confirmation", () => {
    mocks.photoReadiness = { ...mocks.photoReadiness, contentMode: "product_inspired", hasAffiliateLink: false };
    render(<FacebookReelsPublishCard runId="run-1" initialPhotoCaptions={{
      caption_source: { status: "completed", caption: "Story photo", hashtags: ["story"] },
    }} />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });

    const publish = screen.getByRole("button", { name: "เผยแพร่ Photo Post" });
    expect(publish).toBeEnabled();
    expect(screen.queryByLabelText("ยืนยันเผยแพร่โดยไม่ใส่ Affiliate link")).not.toBeInTheDocument();
    fireEvent.click(publish);

    expect(mocks.photoMutate).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({ affiliateMode: "none" }),
    }));
    expect(mocks.photoMutate.mock.calls[0][0].snapshot).not.toHaveProperty("allowNoAffiliate");
  });

  it("prepares a manual native product tagging handoff without submitting to Meta", () => {
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("ตำแหน่ง Affiliate Link เดิม"), { target: { value: "manual_native" } });
    fireEvent.change(screen.getByLabelText("ข้อความเปิดเผยความสัมพันธ์เชิงพาณิชย์ (ถ้ามี)"), { target: { value: "โฆษณา" } });
    const handoff = screen.getByRole("button", { name: "เตรียมส่งต่อให้ติดแท็กใน Facebook" });
    expect(handoff).toBeEnabled();
    fireEvent.click(handoff);
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({ affiliateMode: "manual_native" }),
    }));
  });

  it("prevents a new publication when the previous result is uncertain", () => {
    mocks.history = [{ id: 7, pageId: 12, status: "needs_user_action", videoSource: "original", affiliateLinkStatus: "pending", commercialDisclosureStatus: "included", attributionVerificationStatus: "unverified", providerPostId: null, permalink: null, errorMessage: null }];
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("ข้อความเปิดเผยความสัมพันธ์เชิงพาณิชย์ (ถ้ามี)"), { target: { value: "Affiliate disclosure" } });
    expect(screen.getByRole("button", { name: "ต้องตรวจสอบก่อนดำเนินการต่อ" })).toBeDisabled();
    expect(screen.getByText(/Facebook อาจได้รับคำขอแล้ว/)).toBeInTheDocument();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("allows retry after an expired publication is reported as failed", () => {
    mocks.history = [{ id: 9, status: "failed", affiliateLinkStatus: "pending", commercialDisclosureStatus: "not_provided", attributionVerificationStatus: "unverified", providerPostId: null, permalink: null, errorMessage: "The queued worker expired before it started." }];
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    expect(screen.getByRole("button", { name: "เผยแพร่ Reel" })).toBeEnabled();
  });

  it("selects a ready Facebook Page automatically and can publish the affiliate URL as the first comment", () => {
    render(<FacebookReelsPublishCard runId="run-1" />);
    expect((screen.getByLabelText("Facebook Page") as HTMLSelectElement).value).toBe("12");
    fireEvent.change(screen.getByLabelText("ตำแหน่ง Affiliate Link เดิม"), { target: { value: "first_comment" } });
    const publish = screen.getByRole("button", { name: "เผยแพร่ Reel" });
    expect(publish).toBeEnabled();
    fireEvent.click(publish);
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({
      pageId: 12,
      snapshot: expect.objectContaining({ affiliateMode: "first_comment" }),
    }));
  });

  it("does not guess a Page when multiple ready Facebook Pages are available", () => {
    mocks.readiness.pages.push({ id: 13, label: "Second Page", publishingReady: true, firstCommentReady: true, publishingIssue: null });
    render(<FacebookReelsPublishCard runId="run-1" />);
    expect((screen.getByLabelText("Facebook Page") as HTMLSelectElement).value).toBe("");
  });

  it("supports placing the Photo Post affiliate URL in the first comment", () => {
    render(<FacebookReelsPublishCard runId="run-1" initialPhotoCaptions={{
      caption_source: { status: "completed", caption: "Photo story", hashtags: ["photo"] },
    }} />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    expect((screen.getByLabelText("Facebook Page") as HTMLSelectElement).value).toBe("12");
    fireEvent.change(screen.getByLabelText("ตำแหน่ง Affiliate Link เดิม"), { target: { value: "first_comment" } });
    const publish = screen.getByRole("button", { name: "เผยแพร่ Photo Post" });
    expect(publish).toBeEnabled();
    fireEvent.click(publish);
    expect(mocks.photoMutate).toHaveBeenCalledWith(expect.objectContaining({
      pageId: 12,
      snapshot: expect.objectContaining({ affiliateMode: "first_comment" }),
    }));
  });

  it("keeps publishing disabled when history cannot be checked", () => {
    mocks.historyError = true;
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("ข้อความเปิดเผยความสัมพันธ์เชิงพาณิชย์ (ถ้ามี)"), { target: { value: "Affiliate disclosure" } });
    expect(screen.getByRole("button", { name: "เผยแพร่ Reel" })).toBeDisabled();
  });

  it("allows the Reel and keeps its first comment pending when the selected Page lacks the permission", () => {
    mocks.readiness.pages[0].firstCommentReady = false;
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.change(screen.getByLabelText("ตำแหน่ง Affiliate Link เดิม"), { target: { value: "first_comment" } });
    expect(screen.getByRole("option", { name: /ความคิดเห็นแรก/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "เผยแพร่ Reel" })).toBeEnabled();
    expect(screen.getByText(/Reel ยังเผยแพร่ได้ และระบบจะแยกสถานะการส่ง Affiliate Link ออกจากสถานะวิดีโอ/)).toBeInTheDocument();
  });

  it("shows that the affiliate comment is waiting for Facebook processing", () => {
    mocks.history = [{ id: 10, pageId: 12, status: "published", targetPlatform: "facebook", videoSource: "original", affiliateLinkStatus: "comment_waiting_for_facebook", affiliateCommentStatus: "waiting_for_facebook", commercialDisclosureStatus: "included", attributionVerificationStatus: "unverified", providerPostId: "123", permalink: null, errorMessage: null }];
    render(<FacebookReelsPublishCard runId="run-1" />);
    expect(screen.getByText("รอ Facebook ประมวลผลก่อนส่ง Affiliate Link")).toBeInTheDocument();
    expect(screen.getByText(/จะส่งลิงก์ในความคิดเห็นแรกเมื่อสถานะพร้อมและคงที่/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ยืนยันส่ง Affiliate Link ในคอมเมนต์" })).not.toBeInTheDocument();
  });

  it("uses the safe Facebook post-ID fallback when the permalink is unavailable", () => {
    mocks.history = [{ id: 8, status: "published", affiliateLinkStatus: "included_unverified", commercialDisclosureStatus: "included", attributionVerificationStatus: "unverified", providerPostId: "123", permalink: "https://attacker.example/video", errorMessage: null }];
    render(<FacebookReelsPublishCard runId="run-1" />);
    expect(screen.getByText(/Facebook ยืนยันเผยแพร่แล้ว/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ดู Reel บน Facebook" })).toHaveAttribute("href", "https://www.facebook.com/123");
  });

  it("requires explicit confirmation that Facebook has no post before unlocking a retry", () => {
    mocks.photoHistory = [{
      id: 42,
      status: "needs_user_action",
      selectedVariant: "caption_source",
      affiliateLinkStatus: "none",
      commercialDisclosureStatus: "not_provided",
      attributionVerificationStatus: "unverified",
      canConfirmNoPhotoExists: true,
      errorMessage: "Facebook may have received this photo.",
    }];
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));

    fireEvent.click(screen.getByRole("button", { name: "ตรวจแล้วไม่พบโพสต์ · อนุญาตให้ส่งใหม่" }));

    expect(mocks.confirmPhotoMutate).toHaveBeenCalledWith({ postId: 42, confirmNoExistingPost: true });
  });

  it("lets the user select exactly one generated image and publishes it as a Photo Post", () => {
    render(<FacebookReelsPublishCard
      runId="run-1"
      initialHashtags={["บํารุงผม", "ออยล์เซรั่ม", "จัดทรงผม"]}
      initialPhotoCaptions={{
        product_reference: { status: "completed", caption: "Product photo story", hashtags: ["กระเป๋า"] },
      }}
    />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    expect(screen.queryByLabelText("Caption สำหรับ Photo Post")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Hashtag")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Character image" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Caption image" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Product image" })).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox", { name: /ภาพ/ })).toHaveLength(3);
    fireEvent.click(screen.getByRole("checkbox", { name: "ภาพอ้างอิงสินค้า" }));
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    const publish = screen.getByRole("button", { name: "เผยแพร่ Photo Post" });
    expect(publish).toBeEnabled();
    fireEvent.click(publish);
    expect(mocks.photoMutate).toHaveBeenCalledWith({
      runId: "run-1", pageId: 12,
      snapshot: { variant: "product_reference", variants: ["product_reference"], caption: "Product photo story", hashtags: ["#กระเป๋า"], affiliateMode: "first_comment", commercialDisclosure: "" },
    });
    expect(screen.getAllByRole("checkbox", { name: /ภาพ/ }).filter((checkbox: HTMLElement) => (checkbox as HTMLInputElement).checked)).toHaveLength(1);
  });

  it("publishes four selected carousel images together in one Photo Post request", () => {
    mocks.photoReadiness.imageVariants.push(
      { variant: "carousel_1", status: "completed", imageUrl: "/slide-1.png", sourceLabel: "Slide 1" },
      { variant: "carousel_2", status: "completed", imageUrl: "/slide-2.png", sourceLabel: "Slide 2" },
      { variant: "carousel_3", status: "completed", imageUrl: "/slide-3.png", sourceLabel: "Slide 3" },
      { variant: "carousel_4", status: "completed", imageUrl: "/slide-4.png", sourceLabel: "Slide 4" },
    );
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    for (const label of ["ภาพชุดที่ 1", "ภาพชุดที่ 2", "ภาพชุดที่ 3", "ภาพชุดที่ 4"]) {
      fireEvent.click(screen.getByRole("checkbox", { name: label }));
    }
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่ Photo Post" }));
    expect(mocks.photoMutate).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({
        variant: "carousel_1",
        variants: ["carousel_1", "carousel_2", "carousel_3", "carousel_4"],
      }),
    }));
  });

  it("preserves the selected carousel slots while generated images are still arriving", async () => {
    const carouselVariants = [
      "carousel_1",
      "carousel_2",
      "carousel_3",
      "carousel_4",
    ] as const;
    mocks.photoReadiness = {
      ...mocks.photoReadiness,
      imageVariants: carouselVariants.slice(0, 2).map((variant, index) => ({
        variant,
        status: "review_required",
        imageUrl: `/slide-${index + 1}.png`,
        sourceLabel: `Slide ${index + 1}`,
      })),
    };
    const props = {
      runId: "run-1",
      initialFormat: "photo" as const,
      initialPhotoVariants: [...carouselVariants],
      isPhotoImageGenerationInProgress: true,
    };
    const { rerender } = render(<FacebookReelsPublishCard {...props} photoImagesRevision="partial" />);

    expect(screen.getByText(/เลือกอยู่ 4 ภาพ/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "ภาพชุดที่ 1" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "ภาพชุดที่ 2" })).toBeChecked();
    expect(screen.getByText(/ระบบจะเก็บรายการภาพที่เลือกไว้/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "เผยแพร่ Photo Post" })).toBeDisabled();

    mocks.photoReadinessIsFetching = true;
    rerender(<FacebookReelsPublishCard {...props} isPhotoImageGenerationInProgress={false} photoImagesRevision="refreshing" />);
    expect(screen.getByText(/เลือกอยู่ 4 ภาพ/)).toBeInTheDocument();

    mocks.photoReadiness = {
      ...mocks.photoReadiness,
      imageVariants: carouselVariants.map((variant, index) => ({
        variant,
        status: "review_required",
        imageUrl: `/slide-${index + 1}.png`,
        sourceLabel: `Slide ${index + 1}`,
      })),
    };
    mocks.photoReadinessIsFetching = false;
    rerender(<FacebookReelsPublishCard {...props} isPhotoImageGenerationInProgress={false} photoImagesRevision="complete" />);

    await waitFor(() => {
      for (const index of [1, 2, 3, 4]) {
        expect(screen.getByRole("checkbox", { name: `ภาพชุดที่ ${index}` })).toBeChecked();
      }
    });
    expect(screen.getByRole("button", { name: "เผยแพร่ Photo Post" })).toBeEnabled();
  });

  it("prevents selecting a previously published image while allowing a different generated image", () => {
    mocks.photoHistory = [{
      id: 41,
      status: "published",
      selectedVariant: "caption_source",
      affiliateLinkStatus: "included_unverified",
      commercialDisclosureStatus: "not_provided",
      attributionVerificationStatus: "unverified",
      providerPostId: "facebook-post-41",
    }];
    render(<FacebookReelsPublishCard runId="run-1" initialPhotoCaptions={{
      character_reference: { status: "completed", caption: "Character photo story", hashtags: ["character"] },
      product_reference: { status: "completed", caption: "Product photo story", hashtags: ["product"] },
    }} />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));

    const previouslyPublished = screen.getByRole("checkbox", { name: "ภาพจาก Caption" });
    expect(previouslyPublished).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "ภาพอ้างอิงตัวละคร" })).toBeChecked();
    const publish = screen.getByRole("button", { name: "เผยแพร่ Photo Post" });
    expect(publish).toBeEnabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "ภาพอ้างอิงสินค้า" }));
    expect(publish).toBeEnabled();
    fireEvent.click(publish);
    expect(mocks.photoMutate).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({ variant: "product_reference" }),
    }));

    expect(previouslyPublished).toBeDisabled();
    expect(previouslyPublished).not.toBeChecked();
  });

  it("keeps the selected image while collapsing the panel and switching formats", () => {
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "ภาพอ้างอิงสินค้า" }));
    const disclosure = screen.getByRole("button", { name: "เผยแพร่บน Facebook · Marketplace Auto Review" });
    fireEvent.click(disclosure);
    expect(screen.queryByLabelText("Caption สำหรับ Photo Post")).not.toBeInTheDocument();
    fireEvent.click(disclosure);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Reel" }));
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    expect(screen.queryByLabelText("Caption สำหรับ Photo Post")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "ภาพอ้างอิงสินค้า" })).toBeChecked();
  });

  it("publishes Photo Post without an affiliate link when the user selects that option", () => {
    render(<FacebookReelsPublishCard
      runId="run-1"
      initialHashtags={["ออยล์เซรั่ม"]}
      initialPhotoCaptions={{
        caption_source: { status: "completed", caption: "Photo story", hashtags: ["ออยล์"] },
      }}
    />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    const publish = screen.getByRole("button", { name: "เผยแพร่ Photo Post" });
    expect(publish).toBeEnabled();

    fireEvent.change(screen.getByLabelText("ตำแหน่ง Affiliate Link เดิม"), { target: { value: "none" } });
    expect(publish).toBeEnabled();
    expect(screen.queryByLabelText("ยืนยันเผยแพร่โดยไม่ใส่ Affiliate link")).not.toBeInTheDocument();
    expect(screen.getByText(/โพสต์นี้จะไม่แนบ URL และไม่สร้างคอมเมนต์ Affiliate/)).toBeInTheDocument();
    fireEvent.click(publish);
    expect(mocks.photoMutate).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({ affiliateMode: "none", commercialDisclosure: "" }),
    }));
    expect(mocks.photoMutate.mock.calls[0][0].snapshot).not.toHaveProperty("allowNoAffiliate");
  });

  it("defaults productless Photo Posts to no Affiliate link and lets them publish", () => {
    mocks.photoReadiness = { ...mocks.photoReadiness, hasProduct: false, hasAffiliateLink: false };
    render(<FacebookReelsPublishCard runId="run-1" initialPhotoCaptions={{
      caption_source: { status: "completed", caption: "Productless story", hashtags: ["story"] },
    }} />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });

    expect(screen.getByLabelText("ตำแหน่ง Affiliate Link เดิม")).toHaveValue("none");
    expect(screen.getByText(/งานนี้ไม่มีสินค้า ระบบจึงเลือกโพสต์โดยไม่ใส่ Affiliate link ให้อัตโนมัติ/)).toBeInTheDocument();
    const publish = screen.getByRole("button", { name: "เผยแพร่ Photo Post" });
    expect(publish).toBeEnabled();
    fireEvent.click(publish);
    expect(mocks.photoMutate).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({ affiliateMode: "none" }),
    }));
  });

  it("refreshes Photo Post choices on tab entry and when the gallery changes", () => {
    const { rerender } = render(<FacebookReelsPublishCard runId="run-1" photoImagesRevision="queued" />);
    expect(mocks.refetchPhotos).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    expect(mocks.refetchPhotos).toHaveBeenCalledTimes(1);

    rerender(<FacebookReelsPublishCard runId="run-1" photoImagesRevision="completed" />);
    expect(mocks.refetchPhotos).toHaveBeenCalledTimes(2);
    rerender(<FacebookReelsPublishCard runId="run-1" photoImagesRevision="completed" />);
    expect(mocks.refetchPhotos).toHaveBeenCalledTimes(2);
  });

  it("refreshes split-screen image choices and render status when the gallery changes", async () => {
    const { rerender } = render(
      <FacebookReelsPublishCard runId="run-1" photoImagesRevision="before" />
    );
    fireEvent.click(screen.getByRole("radio", { name: "วิดีโอแบบแบ่งจอ 1:1" }));
    mocks.refetchPhotos.mockClear();
    mocks.refetch.mockClear();

    rerender(
      <FacebookReelsPublishCard runId="run-1" photoImagesRevision="after" />
    );

    await waitFor(() => {
      expect(mocks.refetchPhotos).toHaveBeenCalledTimes(1);
      expect(mocks.refetch).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps Photo Post disabled when no generated image is completed", () => {
    mocks.photoReadiness.imageVariants = [{ variant: "caption_source", status: "pending", imageUrl: null, sourceLabel: "Caption image" }];
    render(<FacebookReelsPublishCard runId="run-1" />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    expect(screen.getByRole("button", { name: "เผยแพร่ Photo Post" })).toBeDisabled();
  });

  it("uses the image-specific caption when Reel readiness is unavailable", () => {
    mocks.readiness = null;
    mocks.photoReadiness.savedCaption = "Photo saved caption";
    mocks.photoReadiness.savedHashtags = ["#photo", "#review"];
    render(<FacebookReelsPublishCard runId="run-1" initialPhotoCaptions={{
      caption_source: { status: "completed", caption: "Image-specific story", hashtags: ["image", "story"] },
    }} />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook Photo Post" }));
    expect(screen.getByLabelText("Caption สำหรับภาพนี้")).toHaveValue("Image-specific story");
    expect(screen.getByLabelText("Hashtag สำหรับภาพนี้")).toHaveValue("#image #story");
    fireEvent.change(screen.getByLabelText("Facebook Page"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("ข้อความเปิดเผยความสัมพันธ์เชิงพาณิชย์ (ถ้ามี)"), { target: { value: "โฆษณา" } });
    fireEvent.click(screen.getByRole("button", { name: "เผยแพร่ Photo Post" }));
    expect(mocks.photoMutate).toHaveBeenCalledWith(expect.objectContaining({ snapshot: expect.objectContaining({ caption: "Image-specific story", hashtags: ["#image", "#story"] }) }));
  });
});
