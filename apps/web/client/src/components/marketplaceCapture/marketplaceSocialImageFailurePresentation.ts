const SOCIAL_IMAGE_FAILURE_MESSAGES: Record<string, string> = {
  staged_social_caption_source_changed:
    "ภาพหรือข้อมูลต้นทางเปลี่ยนจากตอนสร้าง Caption แล้ว กรุณาสร้าง Caption และ Hashtag ใหม่ก่อนสร้างภาพโพสต์",
  MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_UNAVAILABLE:
    "โมเดลภาพไม่พร้อมใช้งานแล้ว กรุณาเลือกโมเดลที่ยังเปิดใช้งาน",
  MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_NEEDS_REFERENCE_SUPPORT:
    "โมเดลนี้ไม่รองรับการใช้ภาพอ้างอิง กรุณาเลือกโมเดลที่รองรับ",
  MARKETPLACE_SOCIAL_POST_IMAGE_REFERENCE_LIMIT:
    "โมเดลนี้รองรับภาพอ้างอิงไม่ครบตามที่งานต้องใช้ กรุณาเลือกโมเดลอื่น",
  MARKETPLACE_SOCIAL_POST_IMAGE_ASPECT_RATIO_UNSUPPORTED:
    "โมเดลนี้ไม่รองรับสัดส่วนภาพที่เลือก กรุณาเลือกโมเดลหรือสัดส่วนใหม่",
  MARKETPLACE_SOCIAL_POST_IMAGE_TRANSPARENCY_UNSUPPORTED:
    "โมเดลนี้ไม่รองรับพื้นหลังโปร่งใส กรุณาเลือกโมเดลจากรายการ PNG โปร่งใส",
  MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_PRICING_INVALID:
    "ระบบยังไม่มีข้อมูลราคาเครดิตของโมเดลนี้ กรุณาเลือกโมเดลอื่น",
  MARKETPLACE_SOCIAL_POST_IMAGE_INSUFFICIENT_CREDITS:
    "เครดิตไม่เพียงพอสำหรับสร้างภาพนี้",
  MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_TIMEOUT:
    "ผู้ให้บริการสร้างภาพใช้เวลานานเกินกำหนด ภาพใหม่ยังไม่เสร็จ",
  MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED:
    "ผู้ให้บริการสร้างภาพไม่สำเร็จ ลองสร้างภาพนี้ใหม่ได้",
  MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE:
    "สร้างภาพแล้วแต่ระบบบันทึกไฟล์ภาพไว้ใช้งานไม่ได้",
  VIDEO_AD_OVERLAY_ALPHA_MISSING:
    "ภาพไม่มีช่อง Alpha ที่ยืนยันได้ ยังเลือก Render ได้ แต่อาจบังวิดีโอด้านหลัง หากต้องการภาพโปร่งใสให้ลองสร้างภาพนี้ใหม่",
  VIDEO_AD_OVERLAY_BACKGROUND_NOT_TRANSPARENT:
    "ภาพยังมีพื้นหลังทึบ ยังเลือก Render ได้ แต่อาจบังวิดีโอด้านหลัง หากต้องการภาพโปร่งใสให้ลองสร้างภาพนี้ใหม่",
  VIDEO_AD_OVERLAY_ARTWORK_EMPTY:
    "ระบบหาอาร์ตเวิร์กในภาพไม่พบ ภาพยังเลือก Render และตรวจพรีวิวได้ หรือลองสร้างภาพนี้ใหม่",
  MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE:
    "ภาพสร้างเสร็จแล้ว แต่ระบบตรวจโลโก้และแบรนด์ไม่สำเร็จ ภาพยังนำไปเรนเดอร์ไม่ได้ กดตรวจซ้ำได้โดยไม่สร้างภาพใหม่",
  MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_REJECTED:
    "ภาพสร้างเสร็จแล้ว แต่พบเครื่องหมายแบรนด์นอกผลิตภัณฑ์หรือบรรจุภัณฑ์ กรุณาสร้างภาพนี้ใหม่ก่อนนำไปเรนเดอร์",
  MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN:
    "ภาพสร้างเสร็จแล้ว แต่ระบบยังตรวจโลโก้และแบรนด์ได้ไม่ชัด กดตรวจซ้ำได้โดยไม่สร้างภาพใหม่",
  SOCIAL_POST_IMAGE_STORAGE_KEY_INVALID:
    "ชื่อหรือตำแหน่งไฟล์ภาพไม่ตรงกับชนิดภาพหรือรหัสงาน จึงยังใช้โพสต์ไม่ได้ กรุณาสร้างภาพนี้ใหม่",
  SOCIAL_POST_IMAGE_GENERATION_FAILED:
    "ระบบสร้างภาพไม่สำเร็จ ลองสร้างภาพนี้ใหม่ได้",
};

export function marketplaceSocialImageFailureMessage(
  errorCode: string | null | undefined
) {
  if (!errorCode) return "ไม่พบรหัสสาเหตุจากระบบสร้างภาพ";
  return (
    SOCIAL_IMAGE_FAILURE_MESSAGES[errorCode] ??
    `ระบบสร้างภาพรายงานข้อผิดพลาดรหัส ${errorCode}`
  );
}
