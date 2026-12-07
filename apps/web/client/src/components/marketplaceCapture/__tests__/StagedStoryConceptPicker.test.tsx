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

  it("shows each natural dialogue preview before asking the user to confirm an idea", () => {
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
        onApply={vi.fn()}
      />
    );

    expect(screen.getByText(/เช้านี้ฉันพกขวดมาเอง/)).toBeTruthy();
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
    expect(
      screen.getByRole("button", { name: /ยืนยันแนวคิดนี้และร่าง/i })
    ).toBeTruthy();
    expect(screen.getByText(/ยังไม่สร้างภาพหรือวิดีโอ/)).toBeTruthy();
  });
});
