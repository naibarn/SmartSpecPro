import { useEffect, useState, useRef } from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { OpeningHook } from "@shared/marketplaceAutoReview/visualHooks";
import {
  assessHookQuality,
  hookClipSampleTimes,
  isMostlyBlackFrame,
  type HookQualityEvidence,
} from "@shared/marketplaceAutoReview/hookQuality";

const labels = {
  clarity: "เข้าใจทันที / Immediate clarity",
  curiosity: "อยากรู้ต่อ / Curiosity",
  relevance: "ผูกกับเรื่อง / Relevance",
  payoff: "จังหวะและการเฉลย / Timing and payoff",
  feasibility: "ความสดใหม่และทำได้จริง / Novelty and feasibility",
} as const;
const statusLabels = {
  ready: "พร้อมใช้ / Ready",
  improve: "แนะนำปรับ / Improvement suggested",
  replace: "แนะนำเปลี่ยนภาพเปิด / Consider a new opening",
  unavailable: "ยังประเมินไม่ได้ / Not enough evidence",
} as const;

export function HookQuality({
  openingHook,
  evidence = {},
  videoElementId,
  inspectionOnly = false,
}: {
  openingHook?: OpeningHook | null;
  evidence?: HookQualityEvidence;
  videoElementId?: string;
  inspectionOnly?: boolean;
}) {
  const [duration, setDuration] = useState(0);
  const [frameStatus, setFrameStatus] = useState<
    "unchecked" | "checking" | "black" | "visible" | "unavailable"
  >("unchecked");
  const inspectTime = useRef<((time: number) => void) | null>(null);
  useEffect(() => {
    if (!videoElementId) return;
    const video = document.getElementById(
      videoElementId
    ) as HTMLVideoElement | null;
    if (!video) return;
    const updateDuration = () => setDuration(video.duration);
    let target: number | null = null;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const inspect = () => {
      if (target === null || video.seeking) return;
      const requested = target;
      target = null;
      clearTimeout(timeout);
      if (
        Math.abs(video.currentTime - requested) > 0.05 ||
        video.readyState < 2
      ) {
        setFrameStatus("unavailable");
        return;
      }
      try {
        if (!video.videoWidth || !video.videoHeight) {
          setFrameStatus("unavailable");
          return;
        }
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 64;
        const context = canvas.getContext("2d");
        if (!context) {
          setFrameStatus("unavailable");
          return;
        }
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const black = isMostlyBlackFrame(
          context.getImageData(0, 0, canvas.width, canvas.height).data
        );
        setFrameStatus(
          black === null ? "unavailable" : black ? "black" : "visible"
        );
      } catch {
        setFrameStatus("unavailable");
      }
    };
    inspectTime.current = time => {
      clearTimeout(timeout);
      video.muted = true;
      video.pause();
      target = time;
      setFrameStatus("checking");
      if (
        Math.abs(video.currentTime - time) < 0.001 &&
        video.readyState >= 2 &&
        !video.seeking
      ) {
        inspect();
        return;
      }
      timeout = setTimeout(() => {
        target = null;
        setFrameStatus("unavailable");
      }, 5000);
      try {
        video.currentTime = time;
      } catch {
        clearTimeout(timeout);
        target = null;
        setFrameStatus("unavailable");
      }
    };
    updateDuration();
    video.addEventListener("loadedmetadata", updateDuration);
    video.addEventListener("seeked", inspect);
    return () => {
      clearTimeout(timeout);
      inspectTime.current = null;
      video.removeEventListener("loadedmetadata", updateDuration);
      video.removeEventListener("seeked", inspect);
    };
  }, [videoElementId]);
  const report = assessHookQuality(evidence);
  const times = hookClipSampleTimes(duration);
  const sampleLabels = [
    "เฟรมแรก / First frame",
    "ใกล้ 1 วินาที / Near 1s",
    "ใกล้ 2 วินาที / Near 2s",
    "ก่อน 3 วินาทีหรือจบคลิป / Before 3s or clip end",
  ];
  return (
    <VStack gap={2}>
      {!inspectionOnly && (
        <>
          <Text>
            คุณภาพภาพเปิด / Opening quality: {statusLabels[report.status]}
            {report.score !== null ? ` (${report.score}/100)` : ""}
          </Text>
          {report.dimensions.map(row => (
            <Text key={row.id}>
              {labels[row.id]}:{" "}
              {row.evidence
                ? `${row.score}/${row.max} — ${row.evidence.reason} ${row.evidence.suggestion}`
                : "ยังประเมินไม่ได้ / Not assessed"}
            </Text>
          ))}
          <Text>
            คำแนะนำนี้ไม่ระงับการสร้าง และไม่แทนการตรวจข้อกำหนด / Advisory only;
            compliance checks still apply.
          </Text>
        </>
      )}
      {openingHook && (
        <Text>
          แผนภาพเปิด / Opening plan: {openingHook.firstFrame} →{" "}
          {openingHook.tension} → {openingHook.firstClue} → {openingHook.payoff}
        </Text>
      )}
      {videoElementId && (
        <VStack gap={2}>
          <Text>ตรวจคลิปแบบปิดเสียง / Inspect the muted clip</Text>
          <HStack gap={1} wrap="wrap">
            {times.map((time, index) => (
              <Button
                key={sampleLabels[index]}
                size="sm"
                label={`${sampleLabels[index]} (${time.toFixed(2)}s)`}
                onClick={() => {
                  if (inspectTime.current) inspectTime.current(time);
                  else setFrameStatus("unavailable");
                }}
              />
            ))}
          </HStack>
          <Text aria-live="polite">
            {
              {
                unchecked:
                  "เลือกจุดเวลาเพื่อตรวจจอดำ / Select a frame to check for black",
                checking: "กำลังตรวจ / Checking",
                black:
                  "เฟรมเกือบดำ โปรดตรวจด้วยตนเอง / Nearly black; review manually",
                visible: "เฟรมไม่ดำทั้งภาพ / Frame is not mostly black",
                unavailable:
                  "ตรวจเฟรมไม่ได้ (เบราว์เซอร์หรือสิทธิ์ไฟล์) / Frame check unavailable",
              }[frameStatus]
            }
          </Text>
          <Text>
            ตรวจด้วยตนเอง: จอดำ การบังสินค้า การตัดต้นคลิป
            และจังหวะเฉลยเทียบกับแผน / Manually check black frames, product
            obstruction, opening cuts and the payoff against the plan.
          </Text>
          <Text>
            การตรวจจอดำเป็นเพียงเบาะแส
            ไม่ตรวจการบังสินค้าหรือจังหวะเฉลยอัตโนมัติ / Black-frame detection
            is advisory; obstruction and timing require manual review.
          </Text>
        </VStack>
      )}
    </VStack>
  );
}
