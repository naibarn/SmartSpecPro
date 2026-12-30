import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MarketplaceAutoReviewProductImagePicker } from "../MarketplaceAutoReviewProductImagePicker";

const images = [
  {
    id: "hero",
    url: "https://example.com/hero.jpg",
    type: "Hero",
    isHero: true,
  },
  { id: "side", url: "https://example.com/side.jpg", type: "Side" },
];

describe("MarketplaceAutoReviewProductImagePicker", () => {
  it("opens product details from the new job setup image section", () => {
    render(
      <MarketplaceAutoReviewProductImagePicker
        images={images}
        productName="Milk body wash"
        productAiCategory="เครื่องสำอาง (COSMETICS)"
        productDescription="คำอธิบายสินค้าและจุดเด่น"
        productHref="/marketplace-capture/products/product-1"
        primaryImageId="hero"
        selectedSupportingImageIds={new Set()}
        angleLabelsByImageId={{}}
        sequentialEnabled={false}
        capacity={{
          modelCap: 4,
          attachedAngles: 0,
          trimmedAngles: [],
          capacityImpossible: false,
        }}
        modelLabel="test-image-model"
        onPrimaryChange={vi.fn()}
        onToggleSupportingImage={vi.fn()}
        onAngleLabelChange={vi.fn()}
      />
    );

    const summary = screen.getByText(
      "ข้อมูลสินค้า — เปิดดูเพื่อเทียบกับเนื้อหาและบทพูด"
    );
    expect(summary.closest("details")).not.toHaveAttribute("open");

    fireEvent.click(summary);

    expect(summary.closest("details")).toHaveAttribute("open");
    expect(screen.getByText("ชื่อสินค้า:").parentElement).toHaveTextContent(
      "Milk body wash"
    );
    expect(
      screen.getByText("หมวดหมู่ที่วิเคราะห์ด้วย AI และบันทึกไว้:").parentElement
    ).toHaveTextContent("เครื่องสำอาง (COSMETICS)");
    expect(screen.getByText("คำอธิบายสินค้าและจุดเด่น")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "เปิดหน้าสินค้า" })).toHaveAttribute(
      "href",
      "/marketplace-capture/products/product-1"
    );
  });

  it("promotes a clicked image to the product hero and keeps angle selection separate", () => {
    const onToggleSupportingImage = vi.fn();
    const onPrimaryChange = vi.fn();
    render(
      <MarketplaceAutoReviewProductImagePicker
        images={images}
        primaryImageId="hero"
        selectedSupportingImageIds={new Set()}
        angleLabelsByImageId={{}}
        sequentialEnabled
        capacity={{
          modelCap: 4,
          attachedAngles: 1,
          trimmedAngles: [],
          capacityImpossible: false,
        }}
        modelLabel="test-image-model"
        onPrimaryChange={onPrimaryChange}
        onToggleSupportingImage={onToggleSupportingImage}
        onAngleLabelChange={vi.fn()}
      />
    );

    expect(
      screen.getByRole("button", {
        name: "ยกเลิกภาพสินค้า 1 จาก Product Anchor / Hero หลัก",
      })
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByText(/ปุ่มภาพมุมเสริมเพื่อเพิ่ม reference/)
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", {
        name: /เลือกภาพสินค้า 2 เป็น Product Anchor \/ Hero หลัก/i,
      })
    );
    expect(onPrimaryChange).toHaveBeenCalledWith("side");

    fireEvent.click(
      screen.getByRole("button", { name: "เลือกเป็นภาพมุมเสริม" })
    );
    expect(onToggleSupportingImage).toHaveBeenCalledWith("side");
  });
});
