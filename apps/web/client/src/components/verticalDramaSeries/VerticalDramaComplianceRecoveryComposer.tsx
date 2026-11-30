import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { VStack } from "@astryxdesign/core/VStack";
import { useState } from "react";

export type ProductTieInRecoveryAction = "SAFE_REWRITE" | "REMOVE_CLAIM";

type Props = {
  lang: "th" | "en";
  sourceCaption: string;
  allowedActions: readonly string[];
  disabled: boolean;
  onUseDraft: (draft: {
    action: ProductTieInRecoveryAction;
    sourceCaption: string;
    candidateCaption: string;
  }) => void;
};

const MAX_DRAFT_LENGTH = 2_000;

function createNeutralNarration(thai: boolean): string {
  return thai
    ? "ฉากนี้นำเสนอสินค้าที่เลือกเป็นส่วนหนึ่งของเรื่อง โดยไม่กล่าวอ้างสรรพคุณหรือผลลัพธ์"
    : "This scene presents the selected item as part of the story without stating product benefits or outcomes.";
}

export function VerticalDramaComplianceRecoveryComposer({
  lang,
  sourceCaption,
  allowedActions,
  disabled,
  onUseDraft,
}: Props) {
  const thai = lang === "th";
  const canRewrite = allowedActions.includes("SAFE_REWRITE");
  const canRemoveClaim = allowedActions.includes("REMOVE_CLAIM");
  const [action, setAction] = useState<ProductTieInRecoveryAction | null>(null);
  const [candidateCaption, setCandidateCaption] = useState("");

  if (!canRewrite && !canRemoveClaim) return null;

  function startDraft(nextAction: ProductTieInRecoveryAction) {
    setAction(nextAction);
    setCandidateCaption(nextAction === "SAFE_REWRITE" ? createNeutralNarration(thai) : "");
  }

  return (
    <VStack as="section" gap={2} aria-label={thai ? "ตัวช่วยปรับข้อความโฆษณา" : "Commercial copy recovery"}>
      <Heading level={3}>{thai ? "ปรับข้อความโดยเก็บต้นฉบับไว้" : "Revise copy while keeping the source"}</Heading>
      <Text type="supporting">
        {thai
          ? "ข้อความใหม่นี้เป็นฉบับร่าง ไม่ใช่การรับรองทางกฎหมาย ต้องตรวจบท สื่อ และแพลตฟอร์มอีกครั้งก่อนเผยแพร่"
          : "This is an unpublished draft, not legal clearance. Recheck the script, media, and platform before publishing."}
      </Text>
      <HStack gap={2} wrap="wrap">
        {canRewrite ? (
          <Button
            label={thai ? "สร้างข้อความกลาง" : "Create neutral rewrite"}
            variant="secondary"
            isDisabled={disabled}
            onClick={() => startDraft("SAFE_REWRITE")}
          />
        ) : null}
        {canRemoveClaim ? (
          <Button
            label={thai ? "นำคำกล่าวอ้างออก" : "Remove affected claim"}
            variant="secondary"
            isDisabled={disabled}
            onClick={() => startDraft("REMOVE_CLAIM")}
          />
        ) : null}
      </HStack>
      {action ? (
        <VStack gap={2}>
          <TextArea
            label={thai ? "ฉบับร่างคำบรรยายสินค้า" : "Safe rewrite draft"}
            description={thai
              ? "แก้ไขข้อความได้ก่อนนำไปใส่ในคำบรรยายของสินค้าผูกเรื่อง"
              : "Edit the candidate before applying it to the product tie-in caption."}
            value={candidateCaption}
            onChange={(value) => setCandidateCaption(value.slice(0, MAX_DRAFT_LENGTH))}
            maxLength={MAX_DRAFT_LENGTH}
            rows={3}
            isDisabled={disabled}
          />
          <Button
            label={thai ? "ใช้ฉบับร่าง" : "Use this draft"}
            variant="primary"
            isDisabled={disabled}
            onClick={() => {
              onUseDraft({
                action,
                sourceCaption: sourceCaption.slice(0, MAX_DRAFT_LENGTH),
                candidateCaption: candidateCaption.slice(0, MAX_DRAFT_LENGTH),
              });
              setAction(null);
            }}
          />
        </VStack>
      ) : null}
    </VStack>
  );
}
