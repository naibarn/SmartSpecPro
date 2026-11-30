import { Banner } from "@astryxdesign/core/Banner";
import { Link } from "@astryxdesign/core/Link";
import type { VerticalDramaWarning } from "@shared/verticalDramaSeries/contracts";
import type { VdLocale } from "./verticalDramaWorkspaceCopy";

type Props = {
  locale: VdLocale;
  warnings: readonly Pick<VerticalDramaWarning, "code" | "message">[];
  reviewHref: string;
};

export function VerticalDramaCommercialComplianceStatus({
  locale,
  warnings,
  reviewHref,
}: Props) {
  if (warnings.length === 0) return null;

  const unavailable = warnings.some(warning =>
    warning.code.endsWith("_UNAVAILABLE")
  );
  const held = warnings.some(warning =>
    warning.code.endsWith("_REVIEW_REQUIRED")
  );
  const thai = locale === "th";
  const title =
    unavailable || held
      ? thai
        ? "พักการเผยแพร่เชิงพาณิชย์ชั่วคราว"
        : "Commercial publishing is on hold"
      : thai
        ? "ควรตรวจการผูกสินค้าก่อนเผยแพร่เชิงพาณิชย์"
        : "Review the product tie-in before commercial publishing";
  const description = unavailable
    ? thai
      ? "บริการตรวจข้อกำหนดยังไม่พร้อม สคริปต์และสตอรี่บอร์ดที่สร้างไว้ยังคงอยู่ และสร้างเรื่องต่อได้ ระบบจะตรวจใหม่ก่อนเผยแพร่เชิงพาณิชย์"
      : "The compliance service is unavailable. Existing scripts and storyboards are preserved, and story generation can continue. The commercial post must be checked again before publishing."
    : held
      ? thai
        ? "ผลตรวจต้องการการจัดประเภทหรือหลักฐานสินค้าเพิ่มเติม สคริปต์และสตอรี่บอร์ดเดิมยังคงอยู่ การพักนี้มีผลเฉพาะการเผยแพร่เชิงพาณิชย์"
        : "The shared review needs product classification or evidence. Existing scripts and storyboards are preserved; this hold applies only to commercial publishing."
      : thai
        ? "ผลตรวจพบคำเตือนที่ควรตรวจสอบในหน้าสินค้าผูกเรื่อง การเผยแพร่ยังต้องผ่านการตรวจปลายทางก่อนเสมอ"
        : "The review returned a policy warning. Check the product tie-in details; final publishing validation is still required.";

  return (
    <Banner
      status="warning"
      title={title}
      description={description}
      endContent={
        <Link href={reviewHref} hasUnderline>
          {thai ? "ตรวจสินค้าผูกเรื่อง" : "Review product tie-in"}
        </Link>
      }
      collapsible={false}
      data-testid="vd-commercial-compliance-status"
    />
  );
}
