import { useEffect, useMemo, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Heading } from "@astryxdesign/core/Heading";
import { Link } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { trpc } from "@/lib/trpc";

type Props = {
  lang: "th" | "en";
  mediaItems: readonly { mediaRef: string; shotNumber: number }[];
  reviewHref: string;
};

export function VerticalDramaGeneratedMediaComplianceScan({
  lang,
  mediaItems,
  reviewHref,
}: Props) {
  const thai = lang === "th";
  const mediaRefs = useMemo(
    () => mediaItems.map(item => item.mediaRef),
    [mediaItems]
  );
  const productShotLabel = mediaItems.map(item => item.shotNumber).join(", ");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const mediaRefsKey = mediaRefs.join("\u0000");
  const utils = trpc.useUtils();
  const scansQuery = trpc.marketplaceCapture.listComplianceMediaScans.useQuery(
    { mediaRefs: [...mediaRefs] },
    {
      enabled: mediaRefs.length > 0,
      refetchOnWindowFocus: false,
      refetchInterval: query =>
        query.state.data?.scans.some(
          scan => scan.status === "QUEUED" || scan.status === "RUNNING"
        )
          ? 3_000
          : false,
    }
  );
  const requestScansMutation =
    trpc.marketplaceCapture.requestComplianceMediaScans.useMutation({
      onSuccess: async () => {
        setConsentAccepted(false);
        await utils.marketplaceCapture.listComplianceMediaScans.invalidate();
      },
    });

  useEffect(() => {
    setConsentAccepted(false);
    requestScansMutation.reset();
  }, [mediaRefsKey]);

  const scans = scansQuery.data?.scans ?? [];
  const candidateCount = useMemo(
    () => scans.reduce((total, scan) => total + scan.candidates.length, 0),
    [scans]
  );
  const active = scans.some(
    scan => scan.status === "QUEUED" || scan.status === "RUNNING"
  );
  const incomplete = scans.some(
    scan => scan.status === "INCOMPLETE" || scan.status === "FAILED"
  );
  const complete =
    mediaRefs.length > 0 &&
    scans.length === mediaRefs.length &&
    scans.every(scan => scan.status === "COMPLETE");
  const unresolvedRefCount = scansQuery.data?.unresolvedRefCount ?? 0;
  const unavailable = scansQuery.isError || Boolean(requestScansMutation.error);
  const candidateShotSummary = scans
    .filter(scan => scan.candidates.length > 0)
    .map(scan => {
      const shotNumber = mediaItems.find(
        item => Number(item.mediaRef) === scan.assetId
      )?.shotNumber;
      const shotLabel =
        shotNumber === undefined
          ? thai
            ? "ไม่ทราบช็อต"
            : "Unknown shot"
          : thai
            ? `ช็อต ${shotNumber}`
            : `Shot ${shotNumber}`;
      return `${shotLabel}: ${scan.candidates.length}`;
    })
    .join(" · ");

  const status =
    !mediaRefs.length || active || scansQuery.isLoading || complete
      ? "info"
      : unavailable ||
          unresolvedRefCount > 0 ||
          incomplete ||
          candidateCount > 0
        ? "warning"
        : "info";
  const title = !mediaRefs.length
    ? thai
      ? "ยังไม่มีภาพสินค้าผูกเรื่องให้ตรวจ"
      : "No linked product frame is ready to scan"
    : unavailable
      ? thai
        ? "เริ่มหรือตรวจสถานะสแกนภาพไม่ได้"
        : "Could not start or load the media scan"
      : unresolvedRefCount > 0
        ? thai
          ? "มีภาพบางส่วนที่ยังตรวจไม่ได้"
          : "Some selected frames could not be scanned"
        : active
          ? thai
            ? "กำลังตรวจภาพสินค้าผูกเรื่อง"
            : "Scanning linked product frames"
          : incomplete
            ? thai
              ? "การตรวจภาพยังไม่ครบหรือข้อมูลภาพเปลี่ยนแล้ว"
              : "The scan is incomplete or the frame has changed"
            : complete && candidateCount > 0
              ? thai
                ? "พบจุดที่ควรตรวจเพิ่มเติมในภาพ"
                : "Possible content issue found"
              : complete
                ? thai
                  ? "ตรวจภาพเสร็จแล้ว แต่ยังไม่ใช่การอนุมัติ"
                  : "Scan complete; this is not publishing clearance"
                : thai
                  ? "ตรวจภาพก่อนสร้างวิดีโอหรือเผยแพร่"
                  : "Scan product frames before video generation or publishing";
  const description = !mediaRefs.length
    ? thai
      ? "สร้างหรืออนุมัติภาพของช็อตที่ผูกสินค้า แล้วระบบจะแสดงตัวเลือกตรวจภาพที่นี่"
      : "Generate or approve a product frame to scan it here. Story generation remains available."
    : unavailable
      ? thai
        ? "ผลตรวจยังไม่พร้อม ภาพและเรื่องเดิมยังอยู่ และทำงานสร้างเรื่องต่อได้ การเผยแพร่เชิงพาณิชย์ยังต้องผ่านการตรวจปลายทาง"
        : "The scan result is unavailable. Existing media and story drafts are preserved, and story work can continue. Final commercial publishing validation still applies."
      : unresolvedRefCount > 0
        ? thai
          ? `ตรวจพบภาพ ${unresolvedRefCount} รายการที่ยังไม่พร้อมสำหรับการสแกน ตรวจสอบว่าสินทรัพย์อยู่ใน workspace และบัญชีนี้เป็นเจ้าของ`
          : `${unresolvedRefCount} frame(s) are not available to this account for scanning. Check workspace ownership and keep the work as a draft.`
        : active
          ? thai
            ? `กำลังตรวจ ${scans.filter(scan => scan.status === "COMPLETE").length} จาก ${mediaRefs.length} ภาพ ระบบไม่หยุดการสร้างเนื้อหาส่วนอื่น`
            : `Scanning ${scans.filter(scan => scan.status === "COMPLETE").length} of ${mediaRefs.length} frames. Other content work can continue.`
          : incomplete
            ? thai
              ? "สแกนภาพใหม่อีกครั้งหลังตรวจสอบไฟล์ ผลสแกนอัตโนมัติเป็นคำแนะนำและไม่แทนการตรวจข้อกำหนดปลายทาง"
              : "Retry after checking the media asset. Automated scan findings are advisory and do not replace final policy validation."
            : complete && candidateCount > 0
              ? thai
                ? `ตรวจแล้ว ${scans.length} ภาพ พบ ${candidateCount} จุดที่ควรตรวจ ผลนี้เป็นคำแนะนำ ไม่ใช่คำวินิจฉัยทางกฎหมาย`
                : `Reviewed ${scans.length} frame(s) and found ${candidateCount} candidate(s). Findings are advisory, not a legal determination.`
              : complete
                ? thai
                  ? `ตรวจแล้ว ${scans.length} ภาพ ผลนี้เป็นเพียงคำแนะนำ ไม่ได้ยืนยันว่าเผยแพร่ได้`
                  : `Reviewed ${scans.length} frame(s). This advisory result does not confirm that publishing is allowed.`
                : thai
                  ? `มีภาพสินค้าผูกเรื่อง ${mediaRefs.length} ภาพ เลือกยินยอมก่อนส่งภาพไปวิเคราะห์ OCR/ภาพ ระบบจะไม่ดึงภาพจาก URL ภายนอก`
                  : `${mediaRefs.length} linked product frame(s) are ready. Consent is required before OCR/vision analysis. External URLs are not fetched.`;

  return (
    <Card data-testid="vd-generated-media-compliance-scan">
      <VStack as="section" gap={3}>
        <Heading level={3}>
          {thai ? "ตรวจภาพสินค้าผูกเรื่อง" : "Generated product frame review"}
        </Heading>
        <Text type="supporting">
          {thai
            ? "ตรวจภาพที่อนุมัติแล้วของช็อตซึ่งผูกสินค้า โดยไม่เปลี่ยนหรือลบภาพต้นฉบับ"
            : "Review approved frames from product-linked shots without changing or removing the original assets."}
        </Text>
        {mediaItems.length > 0 ? (
          <Text type="supporting">
            {thai
              ? `ช็อตที่ตรวจ: ${productShotLabel}`
              : `Product-linked shots: ${productShotLabel}`}
          </Text>
        ) : null}
        <Banner
          status={status}
          title={title}
          description={description}
          collapsible={false}
        />
        {mediaRefs.length > 0 ? (
          <>
            {scans.length > 0 ? (
              <Text type="supporting">
                {thai
                  ? `สถานะ: ${scans.filter(scan => scan.status === "COMPLETE").length}/${mediaRefs.length} ภาพตรวจแล้ว · ${candidateCount} จุดที่ควรตรวจ`
                  : `Status: ${scans.filter(scan => scan.status === "COMPLETE").length}/${mediaRefs.length} scanned · ${candidateCount} candidate finding(s)`}
              </Text>
            ) : null}
            {candidateShotSummary ? (
              <Text type="supporting">
                {thai
                  ? `จุดที่ควรตรวจแยกตามช็อต: ${candidateShotSummary}`
                  : `Candidate findings by shot: ${candidateShotSummary}`}
              </Text>
            ) : null}
            <CheckboxInput
              label={
                thai
                  ? "ยินยอมให้วิเคราะห์ภาพสินค้าผูกเรื่องที่เลือก"
                  : "Consent to analyze the selected product frames"
              }
              description={
                thai
                  ? "ระบบจะส่งภาพที่เป็นของ workspace ไปตรวจข้อความและภาพประกอบผ่านเส้นทางวิเคราะห์ที่เปิดใช้งาน"
                  : "Workspace-owned frames are sent through the enabled analysis route for text and visual review."
              }
              value={consentAccepted}
              onChange={setConsentAccepted}
              isDisabled={active || complete || requestScansMutation.isPending}
              isRequired
            />
            <Button
              label={
                incomplete
                  ? thai
                    ? "ตรวจภาพอีกครั้ง"
                    : "Scan frames again"
                  : thai
                    ? "เริ่มตรวจภาพ"
                    : "Scan generated frames"
              }
              variant="secondary"
              isLoading={requestScansMutation.isPending}
              isDisabled={
                !consentAccepted ||
                active ||
                complete ||
                requestScansMutation.isPending
              }
              clickAction={async () => {
                if (!consentAccepted) return;
                try {
                  await requestScansMutation.mutateAsync({
                    mediaRefs: [...mediaRefs],
                    processingConsentAccepted: true,
                  });
                } catch {
                  // The persistent banner reflects the mutation error; drafts stay intact.
                }
              }}
            />
          </>
        ) : null}
        <Link href={reviewHref} hasUnderline>
          {thai
            ? "ตรวจการตั้งค่าสินค้าผูกเรื่อง"
            : "Review product tie-in settings"}
        </Link>
      </VStack>
    </Card>
  );
}
