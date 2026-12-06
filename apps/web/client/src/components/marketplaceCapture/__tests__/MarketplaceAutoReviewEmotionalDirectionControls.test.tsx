/** @vitest-environment jsdom */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@astryxdesign/core/Selector", () => ({
  Selector: ({ label, value, options, onChange }: any) => {
    const flattened = options.flatMap((option: any) => option.type === "section" ? option.options : [option]);
    return <label>{label}<select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>{flattened.map((option: any) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
  },
}));
vi.mock("@astryxdesign/core/Button", () => ({ Button: ({ label, onClick, isDisabled }: any) => <button type="button" disabled={isDisabled} onClick={onClick}>{label}</button> }));
vi.mock("@astryxdesign/core/Collapsible", () => ({ Collapsible: ({ trigger, children }: any) => <section><button type="button">{trigger}</button>{children}</section> }));
vi.mock("@astryxdesign/core/Slider", () => ({ Slider: ({ label, value }: any) => <label>{label}<input type="range" value={value} readOnly /></label> }));
vi.mock("@astryxdesign/core/Text", () => ({ Text: ({ children }: any) => <p>{children}</p> }));
vi.mock("@astryxdesign/core/VStack", () => ({ VStack: ({ children }: any) => <section>{children}</section> }));

import { MarketplaceAutoReviewEmotionalDirectionControls } from "../MarketplaceAutoReviewEmotionalDirectionControls";
import { MarketplaceAutoReviewSceneEmotionOverride } from "../MarketplaceAutoReviewSceneEmotionOverride";

describe("MarketplaceAutoReviewEmotionalDirectionControls", () => {
  it("keeps Auto and legacy tones alongside searchable new options", () => {
    const onPrimaryChange = vi.fn();
    render(
      <MarketplaceAutoReviewEmotionalDirectionControls
        primaryValue="irritated_problem"
        onPrimaryChange={onPrimaryChange}
        onConfigChange={vi.fn()}
      />,
    );

    const primary = screen.getByLabelText("อารมณ์ / โทนการพูด (ใช้ได้ทั้งสองโหมด)");
    expect(primary.querySelector('option[value="auto"]')).toBeTruthy();
    expect(primary.querySelector('option[value="irritated_problem"]')).toBeTruthy();
    expect(primary.querySelector('option[value="curiosity"]')).toBeTruthy();
    fireEvent.change(primary, { target: { value: "curiosity" } });
    expect(onPrimaryChange).toHaveBeenCalledWith("curiosity");
  });

  it("exposes advanced values as optional controls without marking a required field", () => {
    const onConfigChange = vi.fn();
    render(
      <MarketplaceAutoReviewEmotionalDirectionControls
        primaryValue="auto"
        onPrimaryChange={vi.fn()}
        onConfigChange={onConfigChange}
      />,
    );

    expect(screen.getByText("ปรับทิศทางอารมณ์เพิ่มเติม (ไม่บังคับ)")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("ความเข้มข้น"), { target: { value: "custom" } });
    expect(onConfigChange).toHaveBeenCalledWith(expect.objectContaining({ intensity: 50 }));
  });

  it("offers product-inspired content as a separate optional content mode", () => {
    const onConfigChange = vi.fn();
    const onContentModeChange = vi.fn();
    const { rerender } = render(
      <MarketplaceAutoReviewEmotionalDirectionControls
        primaryValue="auto"
        contentMode="product_review"
        onPrimaryChange={vi.fn()}
        onContentModeChange={onContentModeChange}
        onConfigChange={onConfigChange}
      />,
    );

    const contentMode = screen.getByLabelText("โหมดเนื้อหา (แยกจากอารมณ์/โทนการพูด)");
    expect(screen.getByLabelText("อารมณ์ / โทนการพูด (ใช้ได้ทั้งสองโหมด)")).toBeTruthy();
    expect(screen.getByText(/โหมดเนื้อหากำหนดว่าเล่ารีวิวสินค้า/)).toBeTruthy();
    expect(contentMode.querySelector('option[value="product_review"]')?.textContent).toContain("Product Review");
    expect(contentMode.querySelector('option[value="product_inspired"]')?.textContent).toContain("Product-Inspired");
    fireEvent.change(contentMode, { target: { value: "product_inspired" } });
    expect(onContentModeChange).toHaveBeenCalledWith("product_inspired");
    expect(onConfigChange).not.toHaveBeenCalled();
    rerender(
      <MarketplaceAutoReviewEmotionalDirectionControls
        primaryValue="auto"
        contentMode="product_inspired"
        onPrimaryChange={vi.fn()}
        onContentModeChange={onContentModeChange}
        onConfigChange={onConfigChange}
      />,
    );
    expect(screen.getByText(/โหมด Content จากสินค้า:/)).toBeTruthy();
  });

  it("saves a per-scene override without changing the clip-level controls", () => {
    const onSave = vi.fn();
    render(
      <MarketplaceAutoReviewSceneEmotionOverride
        currentEmotion="curiosity"
        onSave={onSave}
      />,
    );

    fireEvent.change(screen.getByLabelText("อารมณ์ฉาก (ไม่บังคับ)"), { target: { value: "playful" } });
    fireEvent.click(screen.getByText("บันทึกทิศทางฉาก"));
    expect(onSave).toHaveBeenCalledWith({ primaryEmotion: "playful" });
  });
});
