import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StagedStoryConceptPicker } from "../StagedStoryConceptPicker";

describe("StagedStoryConceptPicker", () => {
  it("labels product-inspired ideas as content rather than review", () => {
    render(
      <StagedStoryConceptPicker
        options={[
          {
            conceptId: "idea-1",
            title: "กลิ่นกับความทรงจำ",
            angle: "เล่าเรื่องความทรงจำที่เชื่อมกับกลิ่น",
            storySummary: "คุยเรื่องกลิ่นที่พาให้นึกถึงคนสำคัญ",
            dialoguePreview: "มิน: กลิ่นนี้ทำให้นึกถึงบ้านเก่าเลย\nพลอย: เพราะกลิ่นกับความทรงจำเชื่อมกันเหรอ",
          },
        ]}
        planRevision={1}
        contentMode="product_inspired"
        onApply={vi.fn()}
      />
    );

    expect(
      screen.getByRole("radiogroup", { name: "เลือกหนึ่งไอเดียคอนเทนต์" })
    ).toBeTruthy();
  });

  it("labels the concept angle as the product-link sentence for curiosity stories", () => {
    render(
      <StagedStoryConceptPicker
        options={[
          {
            conceptId: "idea-1",
            title: "เงาสะท้อนชวนสงสัย",
            angle: "คำถามเรื่องของที่พกเชื่อมกับความจุที่ระบุบนขวด",
            storySummary: "ตัวละครสงสัยกับเงา ก่อนคุยถึงของที่พกในแต่ละวัน",
            dialoguePreview: "มิน: เงานั่นดูแปลกจัง\nพลอย: หรือเป็นของที่เราพกอยู่?",
          },
        ]}
        planRevision={1}
        contentMode="tips_knowledge_commerce"
        contentSubTone="curiosity_product_story"
        onApply={vi.fn()}
      />
    );

    expect(screen.getByText("ความเชื่อมโยงกับสินค้า:")).toBeTruthy();
    expect(
      screen.getByText("คำถามเรื่องของที่พกเชื่อมกับความจุที่ระบุบนขวด")
    ).toBeTruthy();
    expect(
      screen.getByRole("radiogroup", { name: "เลือกหนึ่งเรื่องชวนรู้" })
    ).toBeTruthy();
  });

  it("shows full story and dialogue drafts before starting automatic storyboard production", () => {
    const onApply = vi.fn();
    render(
      <StagedStoryConceptPicker
        options={[
          {
            conceptId: "idea-1",
            title: "ใช้ระหว่างเดินทาง",
            angle: "เล่าจากกิจวัตรจริง",
            storySummary:
              "เปิดด้วยปัญหาของที่พกประจำวัน แล้วติดตามการหยิบขวดไปทำงานและการใช้งานระหว่างวัน ปิดด้วยข้อมูลความจุและข้อสังเกตว่าเหมาะกับกิจวัตรแบบใด",
            dialoguePreview: "พิมพ์ชนก: เช้านี้ฉันพกขวดมาเอง\nธีร์: ใส่กระเป๋าแล้วสะดวกไหม?",
            storyDraft: "เพื่อนสองคนกำลังรีบออกจากบ้าน คนหนึ่งพบว่าลืมน้ำไว้บนโต๊ะจึงถามอีกคนที่พกขวดมา ทั้งคู่ดูข้อมูลความจุบนสินค้าแล้วเดินทางต่อ ปิดด้วยมุกว่าคนที่บอกว่าไม่หิวน้ำกลับเป็นคนขอจิบก่อน",
            dialogueDraft: "พิมพ์ชนก: เช้านี้ฉันพกขวดมาเอง\nธีร์: ใส่กระเป๋าแล้วสะดวกไหม?\nพิมพ์ชนก: รายละเอียดระบุไว้ 500 มิลลิลิตร\nธีร์: งั้นไปกันต่อได้เลย\nพิมพ์ชนก: เดี๋ยว คนที่บอกว่าไม่หิวน้ำเมื่อกี้ขอจิบก่อนแล้วนะ",
          },
          {
            conceptId: "idea-2",
            title: "ตรวจรายละเอียดสินค้า",
            angle: "ยึดข้อมูลสินค้าเป็นหลัก",
            storySummary: "ชวนกันตรวจวัสดุและความจุ",
            dialoguePreview: "ธีร์: ความจุตามข้อมูลเท่าไรนะ?\nพิมพ์ชนก: ระบุไว้ 500 มิลลิลิตร",
          },
          {
            conceptId: "idea-3",
            title: "ลองใช้จริง",
            angle: "สาธิตตามการใช้งาน",
            storySummary: "ติดตามตั้งแต่หยิบใช้จนเก็บ",
            dialoguePreview: "พิมพ์ชนก: ลองเปิดฝาดูได้เลย\nธีร์: เปิดง่ายกว่าที่คิดนะ",
          },
        ]}
        planRevision={1}
        onApply={onApply}
      />
    );

    expect(screen.getByText(/เช้านี้ฉันพกขวดมาเอง/)).toBeTruthy();
    expect(screen.getByText(/เพื่อนสองคนกำลังรีบออกจากบ้าน/)).toBeTruthy();
    expect(screen.getByText(/ความจุตามข้อมูลเท่าไรนะ/)).toBeTruthy();
    expect(screen.getByText(/ลองเปิดฝาดูได้เลย/)).toBeTruthy();
    expect(
      screen.getByText(
        "เปิดด้วยปัญหาของที่พกประจำวัน แล้วติดตามการหยิบขวดไปทำงานและการใช้งานระหว่างวัน ปิดด้วยข้อมูลความจุและข้อสังเกตว่าเหมาะกับกิจวัตรแบบใด"
      )
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("radio", { name: /เลือกแนวคิด 1:/i })
    );
    const autoContinueButton = screen.getByRole("button", {
      name: "ยืนยันแนวคิดและทำต่ออัตโนมัติ",
    });
    expect(autoContinueButton).toBeTruthy();
    fireEvent.click(autoContinueButton);
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({
        conceptId: "idea-1",
        storyDraft: expect.any(String),
      }),
      true
    );
  });
  it("shows and edits a structured opening without changing other fields", () => {
    const onApply = vi.fn();
    const openingHook = { version: 1 as const, resolvedIntensity: "attention" as const,
      mechanism: "macro_reveal" as const, firstFrame: "A close-up of a bottle",
      tension: "The camera pulls back", firstClue: "A spray nozzle appears",
      payoff: "The bottle is revealed", subjectLink: "The bottle shape", reason: "Uses its design" };
    render(<StagedStoryConceptPicker locale="en" planRevision={1} onApply={onApply} options={[
      { conceptId: "one", title: "Bottle", angle: "Close up", storySummary: "A reveal", dialoguePreview: "A bottle", openingHook },
    ]} />);
    expect(screen.getByText(/The bottle is revealed/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Edit the first-frame description"), { target: { value: "A glint on the cap" } });
    fireEvent.click(screen.getByRole("button", { name: "ยืนยันแนวคิดและทำต่ออัตโนมัติ" }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ openingHook: { ...openingHook, firstFrame: "A glint on the cap" } }), true);
  });

});
