import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { VStack } from "@astryxdesign/core/VStack";
import { useClipboard } from "@astryxdesign/core/hooks";
import { useLightbox } from "@astryxdesign/core/Lightbox";
import { Captions, Clapperboard, ImageIcon } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { MarketplaceAutoReviewContentModeNotice } from "./MarketplaceAutoReviewContentModeNotice";
import {
  AuthenticatedMediaImage,
  fetchAuthenticatedMedia,
  getAuthenticatedMediaUrl,
} from "@/components/media/AuthenticatedMediaImage";
import type {
  ReferenceManifestItem,
  StagedReviewState,
} from "./StagedCheckpointReviewPanel";
import { marketplaceSocialImageFailureMessage } from "./marketplaceSocialImageFailurePresentation";

type CaptionSourceOption = {
  value: string;
  label: string;
  sourceType: "product" | "shot";
  referenceIndex?: number;
  shotId?: number;
};

type SocialImageVariant =
  | "caption_source" | "character_reference" | "product_reference"
  | "carousel_1" | "carousel_2" | "carousel_3"
  | "carousel_4" | "carousel_5" | "carousel_6";
type SocialPostAspectRatio = "1:1" | "4:5" | "9:16";
type SocialPostAdCopy = {
  headline: string;
  supporting: string;
  points: string[];
  cta: string;
};

const SOCIAL_POST_ASPECT_RATIOS: Array<{
  value: SocialPostAspectRatio;
  label: string;
}> = [
  { value: "1:1", label: "1:1 · สี่เหลี่ยมจัตุรัส" },
  { value: "4:5", label: "4:5 · แนวตั้งสำหรับฟีด" },
  { value: "9:16", label: "9:16 · แนวตั้งเต็มจอ" },
];

function isSocialPostAspectRatio(
  value: unknown
): value is SocialPostAspectRatio {
  return SOCIAL_POST_ASPECT_RATIOS.some(ratio => ratio.value === value);
}

const SOCIAL_IMAGE_VARIANTS: Array<{
  key: SocialImageVariant;
  label: string;
}> = [
  { key: "caption_source", label: "โฆษณาเล่าเรื่องจากภาพต้นทาง" },
  { key: "character_reference", label: "โฆษณาเน้นตัวละครพร้อมสินค้า" },
  { key: "product_reference", label: "โฆษณาเน้นสินค้าพร้อมตัวละคร" },
];
const CAROUSEL_IMAGE_VARIANTS: Array<{ key: SocialImageVariant; label: string }> =
  Array.from({ length: 6 }, (_, index) => ({
    key: `carousel_${index + 1}` as SocialImageVariant,
    label: `ภาพชุดที่ ${index + 1}`,
  }));

function buildStoredZip(entries: Array<{ name: string; bytes: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    crcTable[n] = value >>> 0;
  }
  const crc32 = (bytes: Uint8Array) => {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.bytes);
    const local = new Uint8Array(30 + name.length + entry.bytes.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true); localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true); localView.setUint16(8, 0, true);
    localView.setUint32(14, crc, true); localView.setUint32(18, entry.bytes.length, true); localView.setUint32(22, entry.bytes.length, true);
    localView.setUint16(26, name.length, true); local.set(name, 30); local.set(entry.bytes, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true); centralView.setUint16(4, 20, true); centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true); centralView.setUint16(10, 0, true);
    centralView.setUint32(16, crc, true); centralView.setUint32(20, entry.bytes.length, true); centralView.setUint32(24, entry.bytes.length, true);
    centralView.setUint16(28, name.length, true); centralView.setUint32(42, offset, true); central.set(name, 46);
    locals.push(local); centrals.push(central); offset += local.length;
  }
  const centralSize = centrals.reduce((sum, item) => sum + item.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true); endView.setUint16(8, entries.length, true); endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true); endView.setUint32(16, offset, true);
  const result = new Uint8Array(offset + centralSize + end.length);
  let cursor = 0;
  for (const part of [...locals, ...centrals, end]) { result.set(part, cursor); cursor += part.length; }
  return result;
}

const ACTIVE_JOB_STATUSES = new Set([
  "pending",
  "queued",
  "leased",
  "claimed",
  "preparing",
  "running",
  "waiting_external",
  "retry_scheduled",
]);

function AffiliateLinkRow(props: { url: string; index: number }) {
  const clipboard = useClipboard({ announce: "คัดลอกลิงก์ Affiliate แล้ว" });

  return (
    <HStack hAlign="between" vAlign="center" wrap="wrap">
      <HStack vAlign="center" wrap="wrap" gap={2}>
        <Link
          href={props.url}
          target="_blank"
          color="accent"
          type="supporting"
        >
          Affiliate link {props.index + 1}
        </Link>
        <Text type="supporting" color="secondary" maxLines={1}>
          {props.url}
        </Text>
      </HStack>
      <Button
        label={clipboard.isCopied ? "คัดลอกแล้ว" : "คัดลอก"}
        variant="secondary"
        onClick={() => void clipboard.copy(props.url)}
      />
    </HStack>
  );
}

function GeneratedImagePrompt(props: {
  prompt: string;
  negativePrompt?: string;
}) {
  const clipboard = useClipboard({ announce: "คัดลอก Prompt ภาพแล้ว" });
  const promptForCopy = props.negativePrompt
    ? `${props.prompt}\n\nNegative prompt:\n${props.negativePrompt}`
    : props.prompt;

  return (
    <VStack gap={1}>
      <HStack hAlign="between" vAlign="center" wrap="wrap">
        <Text type="label">Prompt ที่ใช้สร้างภาพ</Text>
        <Button
          label={clipboard.isCopied ? "คัดลอกแล้ว" : "คัดลอก Prompt"}
          variant="secondary"
          onClick={() => void clipboard.copy(promptForCopy)}
        />
      </HStack>
      <TextArea
        label="Prompt ที่ใช้สร้างภาพ"
        isLabelHidden
        isReadOnly
        value={props.prompt}
        rows={5}
        width="100%"
      />
      {props.negativePrompt ? (
        <TextArea
          label="Negative prompt"
          isReadOnly
          value={props.negativePrompt}
          rows={3}
          width="100%"
        />
      ) : null}
    </VStack>
  );
}

function captionSourceOptions(
  state: StagedReviewState | undefined,
  preferStoryImages = false
): CaptionSourceOption[] {
  const productImages = (state?.referenceManifest ?? [])
    .filter(
      (item: ReferenceManifestItem) =>
        item.active && item.role !== "character" && item.url.trim()
    )
    .map(item => ({
      value: `product:${item.index}`,
      label: `รูปสินค้า · ${item.label?.trim() || `รูปที่ ${item.index}`}`,
      sourceType: "product" as const,
      referenceIndex: item.index,
    }));
  const shotImages = (state?.shots ?? [])
    .filter(
      shot => shot.imageArtifactUrl?.trim() && shot.imageArtifactHash?.trim()
    )
    .map(shot => ({
      value: `shot:${shot.shotId}`,
      label: `ภาพเริ่มต้น · Shot ${shot.shotId}${shot.title ? ` · ${shot.title}` : ""}`,
      sourceType: "shot" as const,
      shotId: shot.shotId,
    }));
  return preferStoryImages
    ? [...shotImages, ...productImages]
    : [...productImages, ...shotImages];
}

export function StagedSocialCaptionComposer(props: {
  runId: string;
  state?: StagedReviewState | null;
  onRefresh: () => void | Promise<unknown>;
}) {
  const [selectedSource, setSelectedSource] = useState("");
  const [selectedImageModel, setSelectedImageModel] = useState("");
  const [postImageMode, setPostImageMode] = useState<"three_variants" | "carousel">("three_variants");
  const [carouselImageCount, setCarouselImageCount] = useState<4 | 5 | 6>(4);
  const [repairInstructions, setRepairInstructions] = useState<
    Partial<Record<SocialImageVariant, string>>
  >({});
  const [editedAdCopy, setEditedAdCopy] = useState<
    Partial<Record<SocialImageVariant, SocialPostAdCopy>>
  >({});
  const [selectedAspectRatio, setSelectedAspectRatio] =
    useState<SocialPostAspectRatio>("4:5");
  const hasChosenAspectRatio = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isDownloadingPostImages, setIsDownloadingPostImages] = useState(false);
  const [activePhotoCaptionVariant, setActivePhotoCaptionVariant] =
    useState<SocialImageVariant | null>(null);
  useEffect(() => {
    setEditedAdCopy({});
  }, [props.runId]);
  const contentMode = props.state?.storyPlan?.contentMode ?? "product_review";
  const storyFocused =
    contentMode === "visual_entertainment" ||
    contentMode === "tips_knowledge_commerce" ||
    contentMode === "documentary_visual_explainer";
  const sourceOptions = useMemo(
    () => captionSourceOptions(props.state ?? undefined, storyFocused),
    [props.state?.referenceManifest, props.state?.shots, storyFocused]
  );
  const selectedOption = sourceOptions.find(
    option => option.value === selectedSource
  );
  const caption = props.state?.socialCaption?.caption ?? "";
  const hasCaption = caption.trim().length > 0;
  const hashtags = (props.state?.socialCaption?.hashtags ?? [])
    .slice(0, 5)
    .map(tag => `#${tag.replace(/^#+/, "")}`)
    .join(" ");
  const affiliateUrls = props.state.affiliateUrls ?? [];
  const postImages = props.state?.socialCaption?.postImages ?? null;
  const restoredPostImageBatch = useRef<string | null>(null);
  useEffect(() => {
    restoredPostImageBatch.current = null;
    setPostImageMode("three_variants");
    setCarouselImageCount(4);
  }, [props.runId]);
  useEffect(() => {
    if (!postImages?.batchId || restoredPostImageBatch.current === postImages.batchId) return;
    const carouselKeys = CAROUSEL_IMAGE_VARIANTS.map(item => item.key);
    const slides = carouselKeys.filter(key => {
      const image = postImages.variants[key];
      return image && (image.status !== "pending" || image.sourceLabel || image.imageUrl);
    });
    const mode = postImages.postImageMode ??
      (postImages.carouselTotal || slides.length ? "carousel" : "three_variants");
    restoredPostImageBatch.current = postImages.batchId;
    setPostImageMode(mode);
    if (mode === "carousel") {
      setCarouselImageCount(postImages.carouselTotal ??
        (slides.includes("carousel_6") ? 6 : slides.includes("carousel_5") ? 5 : 4));
    }
  }, [props.runId, postImages]);
  const videoOverlays = props.state?.socialCaption?.videoOverlays ?? null;
  const videoOverlaysNeedRegeneration = Boolean(
    videoOverlays && (
      videoOverlays.transparentTopFraction !== 0.7 ||
      Object.values(videoOverlays.variants).some(image =>
        (image?.status === "completed" || image?.status === "review_required") &&
        Boolean(image.imageUrl) &&
        image.transparentTopFraction !== 0.7
      )
    )
  );
  const imageModelsQuery = trpc.mediaModels.list.useQuery({ type: "image" });
  const imageModels = imageModelsQuery.data?.models ?? [];
  const userPreferencesQuery = trpc.users.getPreferences.useQuery();
  const updateUserPreferences = trpc.users.updatePreferences.useMutation({
    onError: () => {
      setActionError(
        "บันทึกอัตราส่วนภาพไม่สำเร็จ ระบบจะใช้ค่านี้ในงานปัจจุบันเท่านั้น"
      );
    },
  });
  const availablePostAspectRatios = useMemo(() => {
    const model = imageModels.find(item => item.modelId === selectedImageModel);
    const supported = model?.aspectRatios;
    if (!Array.isArray(supported) || supported.length === 0) {
      return SOCIAL_POST_ASPECT_RATIOS;
    }
    const supportedSet = new Set(supported);
    const compatible = SOCIAL_POST_ASPECT_RATIOS.filter(ratio =>
      supportedSet.has(ratio.value)
    );
    return compatible.length > 0 ? compatible : SOCIAL_POST_ASPECT_RATIOS;
  }, [imageModels, selectedImageModel]);
  const effectivePostAspectRatio = availablePostAspectRatios.some(
    ratio => ratio.value === selectedAspectRatio
  )
    ? selectedAspectRatio
    : (availablePostAspectRatios[0]?.value ?? selectedAspectRatio);
  const selectedOverlayModel = (imageModelsQuery.data?.models ?? []).find(
    model => model.modelId === selectedImageModel
  );
  const selectedOverlayModelSupportsTransparency =
    selectedOverlayModel?.configJson?.supportsTransparentBackground === true;
  const latestPostImagesJob = (props.state?.workerOperations ?? []).find(
    operation => operation.operation === "staged_social_post_images_generation"
  );
  const activePostImageJob =
    (props.state?.workerOperations ?? []).some(
      operation =>
        operation.operation === "staged_social_post_images_generation" &&
        ACTIVE_JOB_STATUSES.has(operation.status)
    ) ||
    (["queued", "running"].includes(postImages?.status ?? "") &&
      (!latestPostImagesJob ||
        ACTIVE_JOB_STATUSES.has(latestPostImagesJob.status)));
  const latestVideoOverlayJob = (props.state?.workerOperations ?? []).find(
    operation => operation.operation === "staged_social_video_overlays_generation"
  );
  const activeVideoOverlayJob =
    (props.state?.workerOperations ?? []).some(
      operation =>
        operation.operation === "staged_social_video_overlays_generation" &&
        ACTIVE_JOB_STATUSES.has(operation.status)
    ) ||
    (["queued", "running"].includes(videoOverlays?.status ?? "") &&
      (!latestVideoOverlayJob || ACTIVE_JOB_STATUSES.has(latestVideoOverlayJob.status)));
  const activeCaptionJob = (props.state?.workerOperations ?? []).some(
    operation =>
      operation.operation === "staged_social_caption_generation" &&
      ACTIVE_JOB_STATUSES.has(operation.status)
  );
  const photoCaptions = props.state?.socialCaption?.photoCaptions ?? null;
  const activePhotoCaptionJob =
    ["queued", "running"].includes(photoCaptions?.status ?? "") ||
    (props.state?.workerOperations ?? []).some(
      operation =>
        operation.operation === "staged_social_photo_captions_generation" &&
        ACTIVE_JOB_STATUSES.has(operation.status)
    );
  const latestCaptionJob = (props.state?.workerOperations ?? []).find(
    operation => operation.operation === "staged_social_caption_generation"
  );
  const captionClipboard = useClipboard({ announce: "คัดลอก Caption แล้ว" });
  const hashtagClipboard = useClipboard({ announce: "คัดลอก Hashtag แล้ว" });
  const activePostImageVariants = useMemo(
    () => postImageMode === "carousel"
      ? CAROUSEL_IMAGE_VARIANTS.slice(0, carouselImageCount)
      : SOCIAL_IMAGE_VARIANTS,
    [postImageMode, carouselImageCount]
  );
  const galleryImages = useMemo(
    () =>
      activePostImageVariants.flatMap(variant => {
        const image = postImages?.variants[variant.key];
        return image?.imageUrl
          ? [
              {
                key: variant.key,
                label: variant.label,
                src: image.imageUrl,
                alt: `${variant.label} · ${image.sourceLabel || ""}`.trim(),
              },
            ]
          : [];
      }),
    [postImages, activePostImageVariants]
  );
  const lightbox = useLightbox({
    media:
      galleryImages.length > 0
        ? galleryImages.map(image => ({
            src: getAuthenticatedMediaUrl(image.src) ?? image.src,
            alt: image.alt,
            caption: image.label,
          }))
        : [{ src: "", alt: "ภาพสำหรับโพสต์" }],
    hasZoom: true,
  });
  const mutation =
    trpc.marketplaceCapture.generateStagedAutoReviewSocialCaption.useMutation({
      onSuccess: async () => {
        setActionError(null);
        await props.onRefresh();
      },
      onError: (error: { message: string }) => {
        const message = error.message;
        if (message === "staged_state_drift") {
          setActionError(
            "ภาพต้นทางเปลี่ยนระหว่างสร้าง Caption แล้ว กำลังโหลดสถานะล่าสุด"
          );
          void Promise.resolve(props.onRefresh()).catch(() => undefined);
          return;
        }
        setActionError(
          message.includes("INSUFFICIENT_CREDITS")
            ? "เครดิตไม่เพียงพอสำหรับสร้าง Caption"
            : message.includes("product_image_unavailable") ||
                message.includes("shot_image_unavailable")
              ? "ภาพต้นทางไม่พร้อมใช้งานแล้ว กรุณาเลือกภาพใหม่"
              : "ส่งงานสร้าง Caption ไม่สำเร็จ กรุณาลองอีกครั้ง"
        );
      },
    });
  const postImagesMutation =
    trpc.marketplaceCapture.generateStagedAutoReviewSocialPostImages.useMutation(
      {
        onSuccess: async () => {
          setActionError(null);
          await props.onRefresh();
        },
        onError: (error: { message: string }) => {
          const message = error.message;
          if (message === "staged_social_caption_source_changed") {
            setActionError(
              "ภาพหรือข้อมูลต้นทางเปลี่ยนจากตอนสร้าง Caption แล้ว กรุณาสร้าง Caption และ Hashtag ใหม่ก่อนสร้างภาพโพสต์"
            );
            void Promise.resolve(props.onRefresh()).catch(() => undefined);
            return;
          }
          if (message === "staged_state_drift") {
            setActionError(
              "ข้อมูล Auto Review เปลี่ยนระหว่างส่งงาน ระบบกำลังโหลดสถานะล่าสุด กรุณาลองอีกครั้ง"
            );
            void Promise.resolve(props.onRefresh()).catch(() => undefined);
            return;
          }
          setActionError(
            message.includes("INSUFFICIENT_CREDITS")
              ? "เครดิตไม่เพียงพอสำหรับสร้างภาพโพสต์"
              : message.includes("too_big")
                ? "ข้อความบนภาพยาวเกินขีดจำกัด กรุณาย่อข้อความแล้วลองอีกครั้ง"
              : message.includes("MODEL_UNAVAILABLE") ||
                  message.includes("ASPECT_RATIO_UNSUPPORTED")
                ? "โมเดลภาพนี้ไม่พร้อมใช้กับอัตราส่วนที่เลือก กรุณาเลือกโมเดลหรืออัตราส่วนใหม่"
                : message.includes("TRANSPARENCY_UNSUPPORTED")
                  ? "โมเดลนี้ไม่รองรับพื้นหลังโปร่งใส กรุณาเลือกโมเดลจากรายการ PNG โปร่งใส"
                : message.includes("REFERENCE_LIMIT")
                  ? "โมเดลที่เลือกไม่รองรับภาพอ้างอิงครบตาม job กรุณาเลือกโมเดลที่รองรับภาพอ้างอิงได้มากขึ้น"
                  : message.includes("in_progress")
                    ? "กำลังสร้างภาพชุดนี้อยู่"
                    : message.includes("staged_social_image_replacement_requires")
                      ? "สถานะภาพเปลี่ยนไปแล้ว กรุณารีเฟรชเพื่อตรวจภาพก่อนสั่งสร้างใหม่"
                      : message.includes("staged_social_image_variant_already_completed")
                        ? "ภาพนี้สร้างเสร็จแล้ว กรุณาใช้ปุ่มสร้างภาพนี้ใหม่เฉพาะใบ"
                        : "ส่งงานสร้างภาพโพสต์ไม่สำเร็จ กรุณาลองอีกครั้ง"
          );
        },
      }
    );
  const preparePostImageAdCopyMutation =
    trpc.marketplaceCapture.prepareStagedAutoReviewSocialPostAdCopy.useMutation({
      onSuccess: async result => {
        setActionError(null);
        setEditedAdCopy(current => ({
          ...current,
          ...result.adCopyByVariant,
        }));
        await props.onRefresh();
      },
      onError: error => {
        const message = error.message;
        setActionError(
          message === "staged_state_drift"
            ? "ข้อมูลต้นทางเปลี่ยนระหว่างเตรียมข้อความ กรุณาโหลดสถานะล่าสุดแล้วลองอีกครั้ง"
            : message.includes("INSUFFICIENT_CREDITS")
              ? "เครดิตไม่เพียงพอสำหรับให้ Skill คิดข้อความโฆษณาบนภาพ"
              : message.includes("AD_COPY_UNSAFE")
                ? "ข้อความที่ได้มีราคา โปรโมชัน หรือคำกล่าวอ้างที่ไม่อนุญาต กรุณาลองสร้างใหม่"
                : "เตรียมข้อความบนภาพไม่สำเร็จ กรุณาลองอีกครั้ง"
        );
      },
    });
  const photoCaptionsMutation =
    trpc.marketplaceCapture.generateStagedAutoReviewSocialPhotoPostCaptions.useMutation(
      {
        onSuccess: async () => {
          setActivePhotoCaptionVariant(null);
          setActionError(null);
          await props.onRefresh();
        },
        onError: (error: { message: string }) => {
          setActivePhotoCaptionVariant(null);
          const message = error.message;
          setActionError(
            message === "staged_state_drift"
              ? "ภาพหรือข้อมูลสินค้าเปลี่ยนระหว่างส่งงาน กรุณารอรีเฟรชแล้วลองใหม่"
              : message.includes("INSUFFICIENT_CREDITS")
                ? "เครดิตไม่เพียงพอสำหรับสร้าง Caption Facebook"
                : message.includes("in_progress")
                  ? "กำลังสร้าง Caption Facebook ของภาพชุดนี้อยู่"
                  : "ส่งงานสร้าง Caption Facebook ไม่สำเร็จ กรุณาลองอีกครั้ง"
          );
        },
      }
    );

  useEffect(() => {
    if (
      selectedSource &&
      sourceOptions.some(option => option.value === selectedSource)
    ) {
      return;
    }
    const saved = props.state?.socialCaption;
    const savedSource = saved
      ? saved.sourceType === "product"
        ? `product:${saved.referenceIndex}`
        : `shot:${saved.shotId}`
      : "";
    const canReuseSavedSource =
      !storyFocused || saved?.sourceType === "shot";
    setSelectedSource(
      canReuseSavedSource &&
        sourceOptions.some(option => option.value === savedSource)
        ? savedSource
        : (sourceOptions[0]?.value ?? "")
    );
  }, [props.state?.socialCaption, selectedSource, sourceOptions, storyFocused]);

  useEffect(() => {
    if (
      selectedImageModel &&
      imageModels.some(model => model.modelId === selectedImageModel)
    ) {
      return;
    }
    setSelectedImageModel(imageModels[0]?.modelId ?? "");
  }, [imageModels, selectedImageModel]);

  useEffect(() => {
    if (hasChosenAspectRatio.current) return;
    const savedRatio = userPreferencesQuery.data
      ?.marketplaceAutoReviewSocialPostAspectRatio;
    if (isSocialPostAspectRatio(savedRatio)) {
      setSelectedAspectRatio(savedRatio);
    }
  }, [userPreferencesQuery.data?.marketplaceAutoReviewSocialPostAspectRatio]);

  if (!props.state) return null;

  const generateCaption = () => {
    if (!selectedOption || !props.state?.stateDigest) return;
    setActionError(null);
    mutation.mutate({
      runId: props.runId,
      sourceType: selectedOption.sourceType,
      ...(selectedOption.sourceType === "product"
        ? { referenceIndex: selectedOption.referenceIndex }
        : { shotId: selectedOption.shotId }),
      idempotencyKey: crypto.randomUUID(),
    });
  };

  const generateSocialPostImages = (options?: {
    imageSet?: "social_post" | "video_overlay";
    batchId?: string;
    expectedRequestHash?: string;
    variants?: SocialImageVariant[];
    modelId?: string;
    aspectRatio?: SocialPostAspectRatio;
    replaceCompletedVariants?: boolean;
    reviewExistingImages?: boolean;
    repairInstructions?: Partial<Record<SocialImageVariant, string>>;
    adCopyOverrides?: Partial<
      Record<
        SocialImageVariant,
        {
          headline: string;
          supporting: string;
          points: string[];
          cta: string;
        }
      >
    >;
  }) => {
    const imageSet = options?.imageSet ?? "social_post";
    const modelId = options?.modelId ?? selectedImageModel;
    if (!hasCaption || !props.state?.stateDigest || !modelId) {
      return;
    }
    setActionError(null);
    postImagesMutation.mutate({
      runId: props.runId,
      batchId: options?.batchId ?? crypto.randomUUID(),
      expectedStateDigest: props.state.stateDigest,
      ...(options?.expectedRequestHash
        ? { expectedRequestHash: options.expectedRequestHash }
        : {}),
      requestIdempotencyKey: crypto.randomUUID(),
      modelId,
      aspectRatio:
        options?.aspectRatio ??
        (imageSet === "video_overlay" ? "9:16" : effectivePostAspectRatio),
      ...(imageSet === "video_overlay" ? { imageSet } : {}),
      ...(imageSet === "social_post" && postImageMode === "carousel"
        ? { carouselTotal: carouselImageCount }
        : {}),
      ...(options?.replaceCompletedVariants
        ? { replaceCompletedVariants: true }
        : {}),
      ...(options?.reviewExistingImages
        ? { reviewExistingImages: true }
        : {}),
      ...(options?.repairInstructions
        ? { repairInstructions: options.repairInstructions }
        : {}),
      ...(options?.adCopyOverrides
        ? { adCopyOverrides: options.adCopyOverrides }
        : {}),
      variants: options?.variants ?? (postImageMode === "carousel"
        ? CAROUSEL_IMAGE_VARIANTS.slice(0, carouselImageCount).map(item => item.key)
        : SOCIAL_IMAGE_VARIANTS.map(item => item.key)),
    });
  };

  const prepareSocialPostAdCopy = (variants: SocialImageVariant[]) => {
    if (
      !hasCaption ||
      !props.state?.stateDigest ||
      !selectedImageModel ||
      preparePostImageAdCopyMutation.isPending
    ) {
      return;
    }
    setActionError(null);
    preparePostImageAdCopyMutation.mutate({
      runId: props.runId,
      expectedStateDigest: props.state.stateDigest,
      modelId: selectedImageModel,
      aspectRatio: effectivePostAspectRatio,
      variants,
    });
  };

  const adCopyForVariant = (
    variant: SocialImageVariant,
    image?: { adCopy?: SocialPostAdCopy | null } | null
  ) =>
    editedAdCopy[variant] ??
    props.state?.socialCaption?.postImageAdCopyByVariant?.[variant] ??
    image?.adCopy ??
    null;

  const readyCaptionVariants = (postImageMode === "carousel" ? [] : activePostImageVariants).filter(variant => {
    const image = postImages?.variants[variant.key];
    return image?.status === "completed" && Boolean(image.imageUrl);
  }).map(variant => variant.key);
  const missingPhotoCaptions = readyCaptionVariants.filter(
    variant => photoCaptions?.variants[variant]?.status !== "completed"
  );
  const readyPostImageCount = activePostImageVariants.filter(variant => {
    const image = postImages?.variants[variant.key];
    return Boolean(image?.imageUrl);
  }).length;
  const availableVideoOverlayCount = SOCIAL_IMAGE_VARIANTS.filter(variant => {
    const image = videoOverlays?.variants[variant.key];
    return (
      (image?.status === "completed" || image?.status === "review_required") &&
      Boolean(image.imageUrl)
    );
  }).length;
  const readyPhotoCaptionCount = readyCaptionVariants.filter(
    variant => photoCaptions?.variants[variant]?.status === "completed"
  ).length;
  const photoCaptionTargets = missingPhotoCaptions.length
    ? missingPhotoCaptions
    : readyCaptionVariants;
  const generateFacebookPhotoCaptions = () => {
    if (!props.state?.stateDigest || !photoCaptionTargets.length) return;
    setActivePhotoCaptionVariant(null);
    setActionError(null);
    photoCaptionsMutation.mutate({
      runId: props.runId,
      variants: photoCaptionTargets,
      expectedStateDigest: props.state.stateDigest,
      requestIdempotencyKey: crypto.randomUUID(),
    });
  };

  const generateFacebookPhotoCaption = (variant: SocialImageVariant) => {
    if (!props.state?.stateDigest) return;
    setActivePhotoCaptionVariant(variant);
    setActionError(null);
    photoCaptionsMutation.mutate({
      runId: props.runId,
      variants: [variant],
      expectedStateDigest: props.state.stateDigest,
      requestIdempotencyKey: crypto.randomUUID(),
    });
  };

  const downloadSocialImage = async (
    imageUrl: string,
    variant: SocialImageVariant,
    imageSet: "social_post" | "video_overlay" = "social_post"
  ) => {
    try {
      const blob = await fetchAuthenticatedMedia(imageUrl);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `smartaihub-${imageSet === "video_overlay" ? "video-overlay" : "social"}-${variant.replaceAll("_", "-")}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch {
      setActionError("ดาวน์โหลดภาพไม่สำเร็จ กรุณาลองอีกครั้ง");
    }
  };

  const downloadPostImageSet = async () => {
    const ready = activePostImageVariants.flatMap(variant => {
      const image = postImages?.variants[variant.key];
      return image?.imageUrl ? [{ key: variant.key, url: image.imageUrl }] : [];
    });
    if (!ready.length) return;
    setIsDownloadingPostImages(true);
    try {
      const entries = await Promise.all(ready.map(async item => ({
        name: `smartaihub-social-${item.key.replaceAll("_", "-")}.png`,
        bytes: new Uint8Array(await (await fetchAuthenticatedMedia(item.url)).arrayBuffer()),
      })));
      const zip = buildStoredZip(entries);
      const objectUrl = URL.createObjectURL(new Blob([zip.slice().buffer as ArrayBuffer], { type: "application/zip" }));
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = "smartaihub-social-images.zip";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch {
      setActionError("ดาวน์โหลดชุดภาพไม่สำเร็จ กรุณาลองอีกครั้ง");
    } finally {
      setIsDownloadingPostImages(false);
    }
  };

  return (
    <Card>
      <VStack gap={3}>
        <MarketplaceAutoReviewContentModeNotice
          contentMode={contentMode}
          tone={props.state.reviewTone}
          storytellingStructure={props.state.storytellingStructure}
          visualStyle={props.state.visualStyle}
          hybridShotPlanning={props.state.hybridShotPlanning}
          shotCount={props.state.shots.length}
          storyPlan={props.state.storyPlan}
          creationInputs={props.state.creationInputs}
          additionalIdeaGuidance={props.state.additionalIdeaGuidance}
        />
        <Heading level={3}>Caption สำหรับโพสต์โซเชียล</Heading>
        <Text type="supporting" color="secondary">
          {contentMode === "product_showcase"
            ? "เน้นความงาม จุดเด่น และบริบทของสินค้าให้ตรงกับภาพที่เลือก โดยไม่แต่งเติมคุณสมบัติ"
            : contentMode === "visual_entertainment"
            ? "ใช้เรื่องย่อ ตัวละคร เหตุการณ์ และภาพฉากที่เลือก เพื่อสร้าง Caption กับ Hashtag ที่เกี่ยวกับเนื้อเรื่อง"
            : contentMode === "documentary_visual_explainer"
              ? "ใช้หัวข้อความรู้และประเด็นที่ผ่านการตรวจใน Storyboard สร้าง Caption ที่เข้าใจง่าย โดยไม่เพิ่มข้อเท็จจริงใหม่"
            : contentMode === "tips_knowledge_commerce"
              ? "ใช้หัวข้อความรู้ ประเด็นสำคัญ และภาพที่เลือก เพื่อสร้าง Caption กับ Hashtag ที่ตรงกับสิ่งที่ผู้ชมจะได้เรียนรู้"
              : "ส่งรายละเอียดสินค้าและภาพที่เลือกให้ Skill สร้าง Caption พร้อม Hashtag ที่เกี่ยวข้อง สูงสุด 5 รายการ"}
        </Text>
        <Selector
          label={
            storyFocused
              ? "ภาพอ้างอิงสำหรับสร้าง Caption"
              : "ภาพต้นทางสำหรับสร้าง Caption"
          }
          options={sourceOptions.map(option => ({
            value: option.value,
            label: option.label,
          }))}
          value={selectedSource}
          onChange={setSelectedSource}
          placeholder={
            storyFocused
              ? "เลือกภาพเริ่มต้นของช็อต หรือภาพอ้างอิง"
              : "เลือกภาพสินค้า หรือภาพเริ่มต้นของช็อต"
          }
          hasSearch={sourceOptions.length > 8}
          searchPlaceholder="ค้นหาภาพอ้างอิงหรือช็อต"
          emptyText="ยังไม่มีภาพอ้างอิง"
          isDisabled={sourceOptions.length === 0 || activeCaptionJob}
          width="100%"
        />
        {sourceOptions.length === 0 ? (
          <Text type="supporting" color="secondary">
            ยังไม่มีภาพอ้างอิงหรือภาพเริ่มต้นของช็อตที่พร้อมใช้
            กรุณาเพิ่มภาพอ้างอิง หรือสร้างภาพของช็อตก่อน
          </Text>
        ) : null}
        <HStack hAlign="end" wrap="wrap">
          <Button
            label="สร้าง Caption และ Hashtag"
            variant="primary"
            isLoading={mutation.isPending || activeCaptionJob}
            isDisabled={!selectedOption || !props.state.stateDigest}
            onClick={generateCaption}
          />
        </HStack>
        {activeCaptionJob ? (
          <Text type="supporting" color="secondary">
            Skill กำลังสร้าง Caption — หน้านี้จะอัปเดตผลให้อัตโนมัติ
          </Text>
        ) : latestCaptionJob?.status === "failed" ? (
          <Text type="supporting" color="secondary">
            งานสร้างครั้งก่อนล้มเหลว สามารถกดสร้างใหม่ได้
          </Text>
        ) : null}
        {actionError ? (
          <Text type="supporting" color="primary">
            {actionError}
          </Text>
        ) : null}
        <Collapsible
          trigger={`Caption และ Hashtag · ${hasCaption ? `Caption ${caption.length.toLocaleString("th-TH")} ตัวอักษร · ${hashtags ? "Hashtag พร้อมแล้ว" : "ยังไม่มี Hashtag"}` : "ยังไม่มีข้อมูล"}`}
          defaultIsOpen={false}
        >
          <VStack gap={2}>
            <VStack gap={2}>
              <HStack hAlign="between" vAlign="center" wrap="wrap">
                <Text type="label">Caption</Text>
                <Button
                  label={
                    captionClipboard.isCopied ? "คัดลอกแล้ว" : "คัดลอก Caption"
                  }
                  variant="secondary"
                  isDisabled={!caption}
                  onClick={() => void captionClipboard.copy(caption)}
                />
              </HStack>
              <TextArea
                label="Caption"
                isLabelHidden
                value={caption}
                rows={4}
                maxLength={2000}
                width="100%"
                isReadOnly
                placeholder="Caption ที่ Skill สร้างจะแสดงที่นี่"
                onChange={() => undefined}
              />
            </VStack>
            <VStack gap={2}>
              <HStack hAlign="between" vAlign="center" wrap="wrap">
                <Text type="label">Hashtag · ไม่เกิน 5 รายการ</Text>
                <Button
                  label={
                    hashtagClipboard.isCopied ? "คัดลอกแล้ว" : "คัดลอก Hashtag"
                  }
                  variant="secondary"
                  isDisabled={!hashtags}
                  onClick={() => void hashtagClipboard.copy(hashtags)}
                />
              </HStack>
              <TextArea
                label="Hashtag ยอดนิยม · ไม่เกิน 5 รายการ"
                isLabelHidden
                value={hashtags}
                rows={2}
                maxLength={309}
                width="100%"
                isReadOnly
                placeholder="Hashtag ที่ Skill สร้างจะแสดงที่นี่"
                onChange={() => undefined}
              />
            </VStack>
          </VStack>
        </Collapsible>
        <VStack gap={2}>
          <Text type="label">Affiliate links</Text>
          {affiliateUrls.length > 0 ? (
            affiliateUrls.map((url, index) => (
              <AffiliateLinkRow
                key={`${url}-${index}`}
                url={url}
                index={index}
              />
            ))
          ) : (
            <Text type="supporting" color="secondary">
              ยังไม่มีลิงก์ Affiliate ที่บันทึกไว้สำหรับสินค้านี้
            </Text>
          )}
        </VStack>
        {props.state.socialCaption?.sourceLabel ? (
          <Text type="supporting" color="secondary">
            สร้างจาก {props.state.socialCaption.sourceLabel}
            {props.state.socialCaption.generatedAt
              ? ` · ${new Date(props.state.socialCaption.generatedAt).toLocaleString("th-TH")}`
              : ""}
          </Text>
        ) : null}
        <Collapsible
          data-testid="facebook-post-images-collapsible"
          className="overflow-hidden rounded-[var(--radius-container)] border border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)]"
          trigger={
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Icon icon={ImageIcon} color="accent" size="md" />
              <Text type="label">ภาพสำหรับโพสต์ Facebook</Text>
              <Text type="supporting" color="secondary">
                {activePostImageJob ? "· กำลังสร้าง · " : "· "}
                {`พร้อมแล้ว ${readyPostImageCount}/${activePostImageVariants.length} ภาพ`}
              </Text>
            </HStack>
          }
          defaultIsOpen={true}
        >
          <VStack gap={3}>
            <Text type="supporting" color="secondary">
              เลือกสร้างภาพโฆษณาสามแนวเดิม หรือสร้างชุดภาพ 4–6 ใบสำหรับโพสต์เดียว
              โดย Skill ใช้ข้อความที่ยืนยันแล้วและจัดมุมภาพกับข้อความให้แตกต่างกัน
              ระบบสร้างภาพตามอัตราส่วนที่เลือก และคิดเครดิต prompt
              ตามการใช้งานจริงพร้อมเครดิตภาพตามโมเดล
            </Text>
            {!hasCaption ? (
              <Banner
                status="warning"
                title="ยังขาด Caption"
                description="กรุณากด “สร้าง Caption และ Hashtag” ด้านบนก่อน แล้วจึงสร้างภาพโพสต์ได้"
                collapsible={false}
              />
            ) : null}
            <Selector
              label="รูปแบบการสร้างภาพ"
              options={[
                { value: "three_variants", label: "3 ภาพโฆษณาคนละแนว" },
                { value: "carousel", label: "ชุดภาพสำหรับโพสต์เดียว · 4–6 ภาพ" },
              ]}
              value={postImageMode}
              onChange={value => {
                if (value !== "three_variants" && value !== "carousel") return;
                setPostImageMode(value);
                setEditedAdCopy({});
                setActionError(null);
              }}
              isDisabled={activePostImageJob}
              width="100%"
            />
            {postImageMode === "carousel" ? (
              <Selector
                label="จำนวนภาพในโพสต์"
                options={[
                  { value: "4", label: "4 ภาพ" },
                  { value: "5", label: "5 ภาพ" },
                  { value: "6", label: "6 ภาพ" },
                ]}
                value={String(carouselImageCount)}
                onChange={value => {
                  if (value !== "4" && value !== "5" && value !== "6") return;
                  setCarouselImageCount(Number(value) as 4 | 5 | 6);
                  setEditedAdCopy({});
                }}
                isDisabled={activePostImageJob}
                width="100%"
              />
            ) : null}
            <Selector
              label="อัตราส่วนภาพโพสต์"
              options={availablePostAspectRatios}
              value={effectivePostAspectRatio}
              onChange={value => {
                if (!isSocialPostAspectRatio(value)) return;
                hasChosenAspectRatio.current = true;
                setEditedAdCopy({});
                setSelectedAspectRatio(value);
                setActionError(null);
                updateUserPreferences.mutate({
                  marketplaceAutoReviewSocialPostAspectRatio: value,
                });
              }}
              isDisabled={activePostImageJob}
              width="100%"
            />
            {effectivePostAspectRatio !== selectedAspectRatio ? (
              <Text type="supporting" color="secondary">
                ค่าที่จำไว้ {selectedAspectRatio} ไม่รองรับโดยโมเดลนี้
                รอบนี้จะใช้ {effectivePostAspectRatio}
              </Text>
            ) : null}
            <Selector
              label="โมเดล AI สร้างภาพโพสต์"
              options={imageModels.map(model => ({
                value: model.modelId,
                label: `${model.name} · ${model.provider}`,
              }))}
              value={selectedImageModel}
              onChange={value => {
                setEditedAdCopy({});
                setSelectedImageModel(value);
              }}
              placeholder="เลือกโมเดลสร้างภาพโพสต์"
              emptyText={
                imageModelsQuery.isLoading
                  ? "กำลังโหลดโมเดลภาพ"
                  : "ไม่มีโมเดลภาพที่เปิดใช้งาน"
              }
              isLoading={imageModelsQuery.isLoading}
              isDisabled={activePostImageJob || imageModels.length === 0}
              hasSearch={imageModels.length > 8}
              searchPlaceholder="ค้นหาโมเดลสร้างภาพ"
              width="100%"
            />
            {imageModelsQuery.isError ? (
              <Text type="supporting" color="primary">
                โหลดรายการโมเดลภาพไม่สำเร็จ กรุณาลองรีเฟรชหน้า
              </Text>
            ) : null}
            <HStack hAlign="end" wrap="wrap">
              <Button
                label={
                  activePostImageVariants.every(variant =>
                    Boolean(adCopyForVariant(variant.key, postImages?.variants[variant.key]))
                  )
                    ? `ยืนยันข้อความและสร้างภาพ ${activePostImageVariants.length} ภาพ`
                    : `เตรียมข้อความบนภาพ ${activePostImageVariants.length} แบบ`
                }
                variant="secondary"
                isLoading={
                  preparePostImageAdCopyMutation.isPending ||
                  postImagesMutation.isPending ||
                  activePostImageJob
                }
                isDisabled={
                  !hasCaption ||
                  !props.state.stateDigest ||
                  !selectedImageModel ||
                  activePostImageJob ||
                  postImagesMutation.isPending ||
                  preparePostImageAdCopyMutation.isPending
                }
                onClick={() => {
                  const allHaveAdCopy = activePostImageVariants.every(variant =>
                    Boolean(adCopyForVariant(variant.key, postImages?.variants[variant.key]))
                  );
                  if (allHaveAdCopy) {
                    generateSocialPostImages({
                      adCopyOverrides: Object.fromEntries(
                        activePostImageVariants.flatMap(variant => {
                          const adCopy = adCopyForVariant(
                            variant.key,
                            postImages?.variants[variant.key]
                          );
                          return adCopy ? [[variant.key, adCopy]] : [];
                        })
                      ),
                    });
                  } else {
                    prepareSocialPostAdCopy(
                      activePostImageVariants.filter(
                        variant =>
                          !adCopyForVariant(
                            variant.key,
                            postImages?.variants[variant.key]
                          )
                      ).map(variant => variant.key)
                    );
                  }
                }}
              />
            </HStack>
            {!postImages ? (
              <Grid columns={{ minWidth: 240, max: 3 }} gap={2}>
                {activePostImageVariants.map(variant => {
                  const adCopy = adCopyForVariant(
                    variant.key,
                    postImages?.variants[variant.key]
                  );
                  const updateAdCopy = (
                    update: (current: SocialPostAdCopy) => SocialPostAdCopy
                  ) => {
                    if (!adCopy) return;
                    setEditedAdCopy(current => ({
                      ...current,
                      [variant.key]: update(current[variant.key] ?? adCopy),
                    }));
                  };
                  return (
                    <Card key={`create-${variant.key}`} variant="muted">
                      <VStack gap={2}>
                      <Heading level={5}>{variant.label}</Heading>
                      {adCopy ? (
                        <VStack gap={1}>
                          <Text type="supporting" color="secondary">
                            ตรวจและแก้ข้อความก่อนยืนยันสร้างภาพ
                          </Text>
                          <TextArea
                            label="หัวข้อบนภาพ"
                            value={adCopy.headline}
                            onChange={value =>
                              updateAdCopy(current => ({ ...current, headline: value }))
                            }
                            rows={2}
                            maxLength={160}
                            width="100%"
                          />
                          <TextArea
                            label="ข้อความรองบนภาพ"
                            value={adCopy.supporting}
                            onChange={value =>
                              updateAdCopy(current => ({ ...current, supporting: value }))
                            }
                            rows={2}
                            maxLength={240}
                            width="100%"
                          />
                          {adCopy.points.map((point, index) => (
                            <TextArea
                              key={`${variant.key}-ad-copy-${index}`}
                              label={`รายละเอียดบนภาพ ${index + 1}`}
                              value={point}
                              onChange={value =>
                                updateAdCopy(current => {
                                  const points = [...current.points];
                                  points[index] = value;
                                  return { ...current, points };
                                })
                              }
                              rows={2}
                              maxLength={180}
                              width="100%"
                            />
                          ))}
                          <TextArea
                            label="ข้อความปิดท้ายบนภาพ"
                            value={adCopy.cta}
                            onChange={value =>
                              updateAdCopy(current => ({ ...current, cta: value }))
                            }
                            rows={2}
                            maxLength={120}
                            width="100%"
                          />
                        </VStack>
                      ) : null}
                      <Button
                        label={
                          adCopyForVariant(variant.key, postImages?.variants[variant.key])
                            ? `ยืนยันข้อความและสร้างภาพ · ${variant.label}`
                            : `เตรียมข้อความ · ${variant.label}`
                        }
                        variant="secondary"
                        isLoading={
                          preparePostImageAdCopyMutation.isPending ||
                          postImagesMutation.isPending ||
                          activePostImageJob
                        }
                        isDisabled={
                          !hasCaption ||
                          !props.state.stateDigest ||
                          !selectedImageModel ||
                          activePostImageJob ||
                          postImagesMutation.isPending ||
                          preparePostImageAdCopyMutation.isPending
                        }
                        onClick={() => {
                          const adCopy = adCopyForVariant(
                            variant.key,
                            postImages?.variants[variant.key]
                          );
                          if (adCopy) {
                            generateSocialPostImages({
                              variants: [variant.key],
                              adCopyOverrides: { [variant.key]: adCopy },
                            });
                          } else {
                            prepareSocialPostAdCopy([variant.key]);
                          }
                        }}
                      />
                      </VStack>
                    </Card>
                  );
                })}
              </Grid>
            ) : null}
            {postImagesMutation.isPending ? (
              <Text type="supporting" color="secondary">
                กำลังตรวจข้อมูลและส่งคำสั่งสร้างภาพโพสต์…
              </Text>
            ) : activePostImageJob ? (
              <Text type="supporting" color="secondary">
                ส่งงานแล้ว — Worker กำลังสร้างภาพโพสต์ ภาพจะแสดงเมื่อสร้างและบันทึกสำเร็จ
              </Text>
            ) : null}
            {postImages ? (
              <VStack gap={2}>
                <Text type="supporting" color="secondary">
                  ระบบแจ้งเหตุขัดข้องด้านการสร้างและไฟล์ภาพได้ หากภาพไม่ผ่านด้านข้อความ สี หรือองค์ประกอบ ให้ระบุจุดที่ต้องแก้ในช่องของภาพนั้น แล้วสร้างใหม่เฉพาะใบนั้น
                </Text>
                {readyPostImageCount > 0 ? (
                  <HStack gap={2}>
                    <Button label="ดาวน์โหลดภาพชุด (.zip)" variant="secondary" isLoading={isDownloadingPostImages} onClick={() => void downloadPostImageSet()} />
                    <Text type="supporting" color="secondary">ดาวน์โหลดได้ {readyPostImageCount} ภาพ</Text>
                  </HStack>
                ) : null}
                <Grid columns={{ minWidth: 240, max: 3 }} gap={3}>
                {activePostImageVariants.map(variant => {
                  const image = postImages.variants[variant.key];
                  const imagePrompt = image?.imagePrompt?.trim() ?? "";
                  const negativePrompt =
                    image?.negativePrompt?.trim() ?? "";
                  const adCopy = adCopyForVariant(variant.key, image);
                  const repairInstruction =
                    repairInstructions[variant.key]?.trim() ?? "";
                  const updateAdCopy = (
                    update: (current: SocialPostAdCopy) => SocialPostAdCopy
                  ) => {
                    if (!adCopy) return;
                    setEditedAdCopy(current => ({
                      ...current,
                      [variant.key]: update(current[variant.key] ?? adCopy),
                    }));
                  };
                  const galleryIndex = galleryImages.findIndex(
                    galleryImage => galleryImage.key === variant.key
                  );
                  const previousPostImageJobIsTerminal = Boolean(
                    latestPostImagesJob &&
                    !ACTIVE_JOB_STATUSES.has(latestPostImagesJob.status)
                  );
                  const canRetry =
                    image?.status === "failed" ||
                    ((image?.status === "pending" ||
                      image?.status === "running") &&
                      previousPostImageJobIsTerminal);
                  const canRetryBrandReview = image?.status === "review_required" &&
                    (image.errorCode === "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE" ||
                      image.errorCode === "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN");
                  const brandReviewInProgress = Boolean(
                    image?.reviewRequested && activePostImageJob
                  );
                  return (
                    <Card key={variant.key} variant="muted">
                      <VStack gap={2}>
                        <Heading level={5}>{variant.label}</Heading>
                        {image?.repairRequested ? (
                          <Text type="supporting" color="secondary">
                            กำลังสร้างภาพทดแทนเฉพาะใบนี้ วิดีโอและภาพใบอื่นทำงานต่อได้
                          </Text>
                        ) : null}
                        {image?.status === "failed" || image?.status === "review_required" || brandReviewInProgress ? (
                          <Text type="supporting" color="secondary">
                            {brandReviewInProgress
                              ? "กำลังตรวจแบรนด์ภาพที่สร้างไว้"
                              : `สาเหตุ: ${marketplaceSocialImageFailureMessage(image?.errorCode)}`}
                          </Text>
                        ) : null}
                        {image?.lastRepairStatus === "failed" ? (
                          <Text type="supporting" color="secondary">
                            สร้างภาพทดแทนไม่สำเร็จ: {marketplaceSocialImageFailureMessage(image.lastRepairErrorCode)} ภาพเดิมยังใช้งานได้
                          </Text>
                        ) : null}
                        {image?.lastRepairStatus === "completed" ? (
                          <Text type="supporting" color="secondary">
                            สร้างภาพทดแทนใบนี้เสร็จแล้ว
                          </Text>
                        ) : null}
                        {image?.imageUrl ? (
                          <>
                            <AuthenticatedMediaImage
                              src={image.imageUrl}
                              alt={`${variant.label} · ${image.sourceLabel}`}
                              {...(galleryIndex >= 0
                                ? lightbox.getTriggerProps(galleryIndex)
                                : {})}
                              style={{
                                aspectRatio:
                                  postImages.aspectRatio === "9:16"
                                    ? "9 / 16"
                                    : postImages.aspectRatio === "1:1"
                                      ? "1 / 1"
                                      : postImages.aspectRatio === "3:4"
                                        ? "3 / 4"
                                        : "4 / 5",
                                borderRadius: "var(--radius-md)",
                                cursor: "zoom-in",
                                objectFit: "contain",
                                width: "100%",
                              }}
                            />
                            <Button
                              label="ขยายภาพ"
                              variant="secondary"
                              onClick={() => lightbox.open(galleryIndex)}
                            />
                            <Button
                              label="ดาวน์โหลดภาพนี้"
                              variant="secondary"
                              onClick={() => void downloadSocialImage(image.imageUrl!, variant.key)}
                            />
                            {imagePrompt ? (
                              <GeneratedImagePrompt
                                prompt={imagePrompt}
                                negativePrompt={negativePrompt}
                              />
                            ) : null}
                          </>
                        ) : (
                          <Text type="supporting" color="secondary">
                            {image?.status === "running" ||
                            image?.status === "pending"
                              ? canRetry
                                ? "งานก่อนหน้าหยุดก่อนสร้างภาพนี้ สามารถลองใหม่ได้"
                                : image.status === "running" &&
                                    image.progress !== null
                                  ? `กำลังสร้างภาพนี้ (${image.progress}%)`
                                  : "กำลังสร้างภาพนี้"
                              : canRetry
                                ? "สร้างภาพนี้ไม่สำเร็จ สามารถลองใหม่ได้"
                                : "รอสร้างภาพ"}
                          </Text>
                        )}
                        {canRetryBrandReview && image?.status === "review_required" && !brandReviewInProgress && !activePostImageJob ? (
                          <Button
                            label="ตรวจแบรนด์ภาพนี้ซ้ำ"
                            variant="secondary"
                            isLoading={postImagesMutation.isPending}
                            isDisabled={!postImages.batchId || !postImages.requestHash || !postImages.modelId || postImagesMutation.isPending}
                            onClick={() => generateSocialPostImages({
                              batchId: postImages.batchId,
                              expectedRequestHash: postImages.requestHash,
                              variants: [variant.key],
                              modelId: postImages.modelId,
                              aspectRatio: postImages.aspectRatio,
                              reviewExistingImages: true,
                            })}
                          />
                        ) : null}
                        {adCopy ? (
                          <VStack gap={1}>
                            <Text type="supporting" color="secondary">
                              ตรวจข้อความบนภาพก่อนยืนยันสร้างภาพ
                            </Text>
                            <TextArea
                              label="หัวข้อบนภาพ"
                              value={adCopy.headline}
                              onChange={value =>
                                updateAdCopy(current => ({ ...current, headline: value }))
                              }
                              rows={2}
                              maxLength={160}
                              width="100%"
                            />
                            <TextArea
                              label="ข้อความรองบนภาพ"
                              value={adCopy.supporting}
                              onChange={value =>
                                updateAdCopy(current => ({ ...current, supporting: value }))
                              }
                              rows={2}
                              maxLength={500}
                              width="100%"
                            />
                            {adCopy.points.map((point, index) => (
                              <TextArea
                                key={`${variant.key}-ad-copy-${index}`}
                                label={`รายละเอียดบนภาพ ${index + 1}`}
                                value={point}
                                onChange={value =>
                                  updateAdCopy(current => {
                                    const points = [...current.points];
                                    points[index] = value;
                                    return { ...current, points };
                                  })
                                }
                                rows={2}
                                maxLength={180}
                                width="100%"
                              />
                            ))}
                            <TextArea
                              label="ข้อความปิดท้ายบนภาพ"
                              value={adCopy.cta}
                              onChange={value =>
                                updateAdCopy(current => ({ ...current, cta: value }))
                              }
                              rows={2}
                              maxLength={120}
                              width="100%"
                            />
                          </VStack>
                        ) : null}
                        <TextArea
                          label="สิ่งที่ไม่ผ่านหรือสิ่งที่ต้องการแก้ในภาพนี้ (ไม่บังคับ)"
                          value={repairInstructions[variant.key] ?? ""}
                          onChange={value =>
                            setRepairInstructions(current => ({
                              ...current,
                              [variant.key]: value,
                            }))
                          }
                          rows={2}
                          maxLength={500}
                          width="100%"
                          placeholder="เช่น ทำให้ฉลากสินค้าอ่านชัดขึ้น และคงสี/รูปทรงสินค้าให้ตรงภาพอ้างอิง"
                        />
                        {image?.imageUrl ? (
                          <VStack gap={1}>
                            <Button
                              label={
                                adCopy
                                  ? "ยืนยันข้อความและสร้างภาพนี้ใหม่เฉพาะใบ"
                                  : repairInstruction
                                    ? "สร้างภาพนี้ใหม่ตามคำสั่งแก้ไข"
                                    : "เตรียมข้อความสำหรับภาพนี้"
                              }
                              variant="secondary"
                              isLoading={
                                preparePostImageAdCopyMutation.isPending ||
                                postImagesMutation.isPending
                              }
                              isDisabled={
                                !hasCaption ||
                                !postImages.requestHash ||
                                !postImages.modelId ||
                                preparePostImageAdCopyMutation.isPending ||
                                postImagesMutation.isPending ||
                                activePostImageJob ||
                                image.repairRequested
                              }
                              onClick={() => {
                                if (adCopy || repairInstruction) {
                                  generateSocialPostImages({
                                    batchId: postImages.batchId,
                                    expectedRequestHash: postImages.requestHash,
                                    variants: [variant.key],
                                    modelId: postImages.modelId,
                                    aspectRatio: postImages.aspectRatio,
                                    replaceCompletedVariants: true,
                                    repairInstructions: {
                                      [variant.key]: repairInstruction,
                                    },
                                    ...(adCopy
                                      ? {
                                          adCopyOverrides: {
                                            [variant.key]: adCopy,
                                          },
                                        }
                                      : {}),
                                  });
                                } else {
                                  prepareSocialPostAdCopy([variant.key]);
                                }
                              }}
                            />
                            {!hasCaption ? (
                              <Text type="supporting" color="secondary">
                                ต้องสร้างหรือบันทึก Caption ก่อน จึงจะสร้างภาพนี้ใหม่ตามคำสั่งแก้ไขได้
                              </Text>
                            ) : !postImages.requestHash || !postImages.modelId ? (
                              <Text type="supporting" color="secondary">
                                ยังสร้างภาพนี้ใหม่ไม่ได้ เพราะข้อมูลชุดภาพหรือโมเดลไม่ครบ กรุณารีเฟรชสถานะก่อนลองอีกครั้ง
                              </Text>
                            ) : activePostImageJob ? (
                              <Text type="supporting" color="secondary">
                                ปุ่มถูกพักไว้ระหว่างที่งานภาพโพสต์กำลังทำงานอยู่ กรุณารอผลหรือตรวจสถานะก่อนลองใหม่
                              </Text>
                            ) : image.repairRequested ? (
                              <Text type="supporting" color="secondary">
                                ระบบรับคำสั่งสร้างภาพทดแทนแล้ว กำลังรอผลภาพใหม่
                              </Text>
                            ) : null}
                          </VStack>
                        ) : canRetry && !activePostImageJob ? (
                          <Button
                            label={
                              adCopy
                                ? "ยืนยันข้อความและสร้างภาพนี้"
                                : "เตรียมข้อความสำหรับภาพนี้"
                            }
                            variant="secondary"
                            isLoading={
                              preparePostImageAdCopyMutation.isPending ||
                              postImagesMutation.isPending
                            }
                            isDisabled={
                              !postImages.requestHash ||
                              !postImages.modelId ||
                              postImagesMutation.isPending ||
                              preparePostImageAdCopyMutation.isPending
                            }
                            onClick={() => {
                              if (adCopy) {
                                generateSocialPostImages({
                                  batchId: postImages.batchId,
                                  expectedRequestHash: postImages.requestHash,
                                  variants: [variant.key],
                                  modelId: postImages.modelId,
                                  aspectRatio: postImages.aspectRatio,
                                  repairInstructions: {
                                    [variant.key]: repairInstructions[variant.key] ?? "",
                                  },
                                  adCopyOverrides: { [variant.key]: adCopy },
                                });
                              } else {
                                prepareSocialPostAdCopy([variant.key]);
                              }
                            }}
                          />
                        ) : null}
                      </VStack>
                    </Card>
                  );
                })}
                </Grid>
              </VStack>
            ) : null}
          </VStack>
        </Collapsible>
        <Collapsible
          data-testid="video-overlay-images-collapsible"
          className="overflow-hidden rounded-[var(--radius-container)] border border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)]"
          trigger={
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Icon icon={Clapperboard} color="purple" size="md" />
              <Text type="label">PNG โปร่งใสสำหรับวิดีโอ</Text>
              <Text type="supporting" color="secondary">
                {activeVideoOverlayJob ? "· กำลังสร้าง · " : "· "}
                {`มีภาพแล้ว ${availableVideoOverlayCount}/3 ภาพ`}
              </Text>
            </HStack>
          }
          defaultIsOpen={false}
        >
          <VStack gap={3}>
            <Text type="supporting" color="secondary">
              สร้างเป็น PNG แนวตั้ง 9:16 พื้นหลังโปร่งใสจริง วางเฉพาะสินค้าและข้อความโฆษณาแบบกราฟิกเตี้ยบริเวณล่างไม่เกิน 30% ของภาพ ไม่มีคนหรือฉากหลัง แล้วซ้อนทับบนวิดีโอเต็มจอที่รวมช็อตแล้ว โดยคงเครื่องหมายแบรนด์ไว้เฉพาะบนผลิตภัณฑ์หรือบรรจุภัณฑ์ตามภาพอ้างอิง
            </Text>
            <Text type="supporting" color="secondary">
              ใช้โมเดลเดียวกับภาพโพสต์ชุดเดิม: {selectedOverlayModel
                ? `${selectedOverlayModel.name} · ${selectedOverlayModel.provider}`
                : "กำลังโหลดโมเดลภาพ"}
            </Text>
            {selectedOverlayModel && !selectedOverlayModelSupportsTransparency ? (
              <Text type="supporting" color="secondary">
                โมเดลที่เลือกอาจไม่คืนพื้นหลังโปร่งใส ระบบจะส่งคำสั่งใน prompt และแสดงภาพที่สร้างได้ให้คุณตรวจหรือสร้างใหม่
              </Text>
            ) : null}
            <HStack hAlign="end" wrap="wrap">
              <Button
                label={videoOverlays ? "สร้าง PNG โปร่งใสชุดใหม่ 3 ภาพ" : "สร้าง PNG โปร่งใส 3 ภาพ"}
                variant="secondary"
                isLoading={postImagesMutation.isPending || activeVideoOverlayJob}
                isDisabled={!hasCaption || !props.state.stateDigest || !selectedImageModel || activeVideoOverlayJob || postImagesMutation.isPending}
                onClick={() => generateSocialPostImages({
                  imageSet: "video_overlay",
                  modelId: selectedImageModel,
                })}
              />
            </HStack>
            {!videoOverlays ? (
              <Grid columns={{ minWidth: 240, max: 3 }} gap={2}>
                {SOCIAL_IMAGE_VARIANTS.map(variant => (
                  <Card key={`create-overlay-${variant.key}`} variant="muted">
                    <VStack gap={2}>
                      <Heading level={5}>{variant.label}</Heading>
                      <Button
                        label={`สร้าง PNG นี้ · ${variant.label}`}
                        variant="secondary"
                        isLoading={postImagesMutation.isPending || activeVideoOverlayJob}
                        isDisabled={!hasCaption || !props.state.stateDigest || !selectedImageModel || activeVideoOverlayJob || postImagesMutation.isPending}
                        onClick={() => generateSocialPostImages({ imageSet: "video_overlay", modelId: selectedImageModel, variants: [variant.key] })}
                      />
                    </VStack>
                  </Card>
                ))}
              </Grid>
            ) : null}
            {activeVideoOverlayJob ? (
              <Text type="supporting" color="secondary">
                กำลังสร้าง PNG โปร่งใส — แต่ละภาพจะแสดงเมื่อสร้างและบันทึกเสร็จ
              </Text>
            ) : latestVideoOverlayJob?.status === "failed" ? (
              <Text type="supporting" color="secondary">
                งานสร้าง PNG โปร่งใสครั้งก่อนล้มเหลว สามารถสร้างใหม่ได้
              </Text>
            ) : null}
            {videoOverlays ? (
              <>
                {videoOverlaysNeedRegeneration ? (
                  <Text type="supporting" color="secondary">
                    PNG ชุดก่อนยังเป็นรูปแบบเดิม ต้องสร้างใหม่ก่อนนำไปซ้อนกับวิดีโอ เพื่อให้พื้นหลังโปร่งใสและกราฟิกสูงไม่เกิน 30% ของภาพ
                  </Text>
                ) : null}
                <Grid columns={{ minWidth: 240, max: 3 }} gap={3}>
                  {SOCIAL_IMAGE_VARIANTS.map(variant => {
                  const image = videoOverlays.variants[variant.key];
                  const canRetry = image?.status === "failed" ||
                    ((image?.status === "pending" || image?.status === "running") &&
                      Boolean(latestVideoOverlayJob && !ACTIVE_JOB_STATUSES.has(latestVideoOverlayJob.status)));
                  const canRetryBrandReview = image?.status === "review_required" &&
                    (image.errorCode === "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE" ||
                      image.errorCode === "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN");
                  const brandReviewInProgress = Boolean(
                    image?.reviewRequested && activeVideoOverlayJob
                  );
                  return (
                    <Card key={`video-overlay-${variant.key}`} variant="muted">
                      <VStack gap={2}>
                        <Heading level={5}>{variant.label}</Heading>
                        {image?.status === "failed" || image?.status === "review_required" ? (
                          <Text type="supporting" color="secondary">
                            {brandReviewInProgress
                              ? "กำลังตรวจแบรนด์ PNG ที่สร้างไว้"
                              : `สาเหตุ: ${marketplaceSocialImageFailureMessage(image.errorCode)}`}
                          </Text>
                        ) : null}
                        {(image?.status === "completed" || image?.status === "review_required") && image.imageUrl ? (
                          <AuthenticatedMediaImage
                            src={image.imageUrl}
                            alt={`PNG โปร่งใส · ${variant.label}`}
                            style={{ aspectRatio: "9 / 16", background: "var(--color-surface-subtle)", borderRadius: "var(--radius-md)", objectFit: "contain", width: "100%" }}
                          />
                        ) : (
                          <Text type="supporting" color="secondary">
                            {image?.status === "running" || image?.status === "pending"
                              ? image.status === "running" && image.progress !== null
                                ? `กำลังสร้างภาพนี้ (${image.progress}%)`
                                : "กำลังสร้างภาพนี้"
                              : canRetry ? "สร้างภาพนี้ไม่สำเร็จ สามารถลองใหม่ได้" : "รอสร้างภาพ"}
                          </Text>
                        )}
                        {image?.status === "completed" && image.imageUrl ? (
                          <VStack gap={1}>
                            <Button
                              label="ดาวน์โหลด PNG โปร่งใส"
                              variant="secondary"
                              onClick={() => void downloadSocialImage(image.imageUrl!, variant.key, "video_overlay")}
                            />
                            <Button
                              label="สร้าง PNG นี้ใหม่เฉพาะใบ"
                              variant="secondary"
                              isLoading={postImagesMutation.isPending}
                              isDisabled={!videoOverlays.requestHash || !videoOverlays.modelId || activeVideoOverlayJob || postImagesMutation.isPending}
                              onClick={() => generateSocialPostImages({
                                imageSet: "video_overlay",
                                batchId: videoOverlays.batchId,
                                expectedRequestHash: videoOverlays.requestHash,
                                variants: [variant.key],
                                modelId: videoOverlays.modelId,
                                aspectRatio: "9:16",
                                replaceCompletedVariants: true,
                              })}
                            />
                          </VStack>
                        ) : image?.status === "pending" && !activeVideoOverlayJob ? (
                          <Button
                            label="สร้าง PNG นี้"
                            variant="secondary"
                            isLoading={postImagesMutation.isPending}
                            isDisabled={!videoOverlays.requestHash || !videoOverlays.modelId || postImagesMutation.isPending}
                            onClick={() => generateSocialPostImages({
                              imageSet: "video_overlay",
                              batchId: videoOverlays.batchId,
                              expectedRequestHash: videoOverlays.requestHash,
                              variants: [variant.key],
                              modelId: videoOverlays.modelId,
                              aspectRatio: "9:16",
                            })}
                          />
                        ) : canRetry && !activeVideoOverlayJob ? (
                          <Button
                            label="ลองสร้าง PNG นี้ใหม่"
                            variant="secondary"
                            isLoading={postImagesMutation.isPending}
                            isDisabled={!videoOverlays.requestHash || !videoOverlays.modelId || postImagesMutation.isPending}
                            onClick={() => generateSocialPostImages({
                              imageSet: "video_overlay",
                              batchId: videoOverlays.batchId,
                              expectedRequestHash: videoOverlays.requestHash,
                              variants: [variant.key],
                              modelId: videoOverlays.modelId,
                              aspectRatio: "9:16",
                            })}
                          />
                        ) : null}
                        {canRetryBrandReview && image?.status === "review_required" && !brandReviewInProgress && !activeVideoOverlayJob ? (
                          <Button
                            label="ตรวจแบรนด์ PNG นี้ซ้ำ"
                            variant="secondary"
                            isLoading={postImagesMutation.isPending}
                            isDisabled={!videoOverlays.requestHash || !videoOverlays.modelId || postImagesMutation.isPending}
                            onClick={() => generateSocialPostImages({
                              imageSet: "video_overlay",
                              batchId: videoOverlays.batchId,
                              expectedRequestHash: videoOverlays.requestHash,
                              variants: [variant.key],
                              modelId: videoOverlays.modelId,
                              aspectRatio: "9:16",
                              reviewExistingImages: true,
                            })}
                          />
                        ) : null}
                        {image?.status === "review_required" && image.imageUrl && !brandReviewInProgress ? (
                          <Button
                            label="สร้าง PNG นี้ใหม่เฉพาะใบ"
                            variant="secondary"
                            isLoading={postImagesMutation.isPending}
                            isDisabled={!videoOverlays.requestHash || !videoOverlays.modelId || activeVideoOverlayJob || postImagesMutation.isPending}
                            onClick={() => generateSocialPostImages({
                              imageSet: "video_overlay",
                              batchId: videoOverlays.batchId,
                              expectedRequestHash: videoOverlays.requestHash,
                              variants: [variant.key],
                              modelId: videoOverlays.modelId,
                            })}
                          />
                        ) : null}
                      </VStack>
                    </Card>
                  );
                  })}
                </Grid>
              </>
            ) : null}
          </VStack>
        </Collapsible>
        {postImages ? (
          <Collapsible
            data-testid="photo-captions-collapsible"
            className="overflow-hidden rounded-[var(--radius-container)] border border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)]"
            trigger={
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Icon icon={Captions} color="cyan" size="md" />
                <Text type="label">Caption Facebook แยกตามภาพ</Text>
                <Text type="supporting" color="secondary">
                  {activePhotoCaptionJob ? "· กำลังสร้าง · " : "· "}
                  {`พร้อมแล้ว ${readyPhotoCaptionCount}/3 ชุด`}
                </Text>
              </HStack>
            }
            defaultIsOpen={false}
          >
            <VStack gap={2}>
              <Text type="supporting" color="secondary">
                ภาพโพสต์จะเล่าเรื่องยาวประมาณ 900–1,600 ตัวอักษร เพราะไม่มีเสียงบรรยาย
                Skill จะเขียนคนละมุมแบบ Conversational Storytelling + Soft Selling
                ส่วน Facebook Reel ยังคงใช้ Caption เดิม
              </Text>
              <HStack hAlign="end" wrap="wrap">
                <Button
                  label={
                    activePhotoCaptionJob
                      ? "กำลังสร้าง Caption Facebook"
                      : missingPhotoCaptions.length
                        ? "สร้าง Caption Facebook ที่ยังขาด"
                        : "สร้าง Caption Facebook ใหม่ทั้งชุด"
                  }
                  variant="secondary"
                  isLoading={photoCaptionsMutation.isPending || activePhotoCaptionJob}
                  isDisabled={
                    !readyCaptionVariants.length ||
                    !props.state?.stateDigest ||
                    activePhotoCaptionJob
                  }
                  onClick={generateFacebookPhotoCaptions}
                />
              </HStack>
              {readyCaptionVariants.length ? (
                <Grid columns={{ minWidth: 240, max: 3 }} gap={3}>
                  {SOCIAL_IMAGE_VARIANTS.filter(variant => readyCaptionVariants.includes(variant.key)).map(variant => {
                    const saved = photoCaptions?.variants[variant.key];
                    const statusLabel = saved?.status === "completed"
                      ? "พร้อมเผยแพร่"
                      : saved?.status === "failed"
                        ? "สร้างไม่สำเร็จ · ลองใหม่ได้"
                        : saved?.status === "queued" || saved?.status === "running"
                          ? "กำลังสร้าง"
                          : "รอสร้างอัตโนมัติ";
                    return (
                      <Card key={`photo-caption-${variant.key}`} variant="muted">
                        <VStack gap={1}>
                          <Text type="label">{variant.label}</Text>
                          <Text type="supporting" color="secondary">
                            {statusLabel}
                            {saved?.caption ? ` · ${saved.caption.length.toLocaleString("th-TH")} ตัวอักษร` : ""}
                          </Text>
                          {saved?.caption ? (
                            <Text type="supporting" color="secondary">
                              {saved.caption}
                            </Text>
                          ) : null}
                          {saved?.hashtags.length ? (
                            <Text type="supporting" color="secondary">
                              {saved.hashtags.map(tag => `#${tag.replace(/^#+/, "")}`).join(" ")}
                            </Text>
                          ) : null}
                          <Button
                            label={
                              saved?.status === "completed"
                                ? "สร้าง Caption และ Hashtag ใหม่สำหรับภาพนี้"
                                : "สร้าง Caption และ Hashtag สำหรับภาพนี้"
                            }
                            variant="secondary"
                            isLoading={
                              photoCaptionsMutation.isPending &&
                              activePhotoCaptionVariant === variant.key
                            }
                            isDisabled={
                              !props.state?.stateDigest ||
                              photoCaptionsMutation.isPending ||
                              saved?.status === "queued" ||
                              saved?.status === "running"
                            }
                            onClick={() =>
                              generateFacebookPhotoCaption(variant.key)
                            }
                          />
                        </VStack>
                      </Card>
                    );
                  })}
                </Grid>
              ) : (
                <Text type="supporting" color="secondary">
                  Caption ของแต่ละภาพจะเริ่มสร้างอัตโนมัติเมื่อภาพนั้นสร้างเสร็จ
                </Text>
              )}
            </VStack>
          </Collapsible>
        ) : null}
        {lightbox.element}
        </VStack>
    </Card>
  );
}
