/**
 * `chat_conversation` — a frame-driven messaging story overlay. Each message
 * enters on its own beat; typing dots and read receipts are optional.
 */
import { z } from "zod";

import type { RemotionLayer } from "../../../shared/remotion/layerTemplateSchemas";
import type { TemplateBuildContext } from "../../services/videoProjectCompiler";
import { MOTION_TEMPLATE_META } from "../../../shared/videoIntelligence/motionTemplates";

const META = MOTION_TEMPLATE_META.chat_conversation;

export const chatConversationParamsSchema = z
  .object({
    platform: z.enum(["imessage", "whatsapp"]),
    messages: z
      .array(
        z
          .object({
            side: z.enum(["left", "right"]),
            text: z.string().trim().min(1).max(120),
          })
          .strict()
      )
      .min(2)
      .max(6),
    showTypingIndicator: z.boolean(),
    showReadReceipt: z.boolean(),
    arrivalMotion: z.enum(["fade", "pop"]),
  })
  .strict();

function msToFrames(ms: number, fps: number): number {
  return Math.max(1, Math.round((ms / 1000) * fps));
}

function clampDurationMs(durationMs: number): number {
  return Math.min(META.maxDurationMs, Math.max(META.minDurationMs, durationMs));
}

function bubbleMarkup(fill: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 1000 180" preserveAspectRatio="none"><rect x="2" y="2" width="996" height="176" rx="72" fill="${fill}"/></svg>`;
}

export function buildChatConversation(
  params: unknown,
  ctx: TemplateBuildContext
): RemotionLayer[] {
  const p = chatConversationParamsSchema.parse(params);
  const totalFrames = msToFrames(
    clampDurationMs(ctx.format.durationMs),
    ctx.format.fps
  );
  const popIn = p.arrivalMotion === "pop";
  const received = p.platform === "imessage" ? "#2f82f6" : "#1b8f65";
  const sent = p.platform === "imessage" ? "#1d2938" : "#243139";
  const layers: RemotionLayer[] = [
    {
      id: "chat_conversation_panel",
      type: "svg",
      startFrame: 0,
      durationFrames: totalFrames,
      x: 7,
      y: 12,
      width: 86,
      height: 76,
      rotationDeg: 0,
      opacity: 0.97,
      zIndex: 0,
      animation: "fadeIn",
      markup:
        '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 1000 900" preserveAspectRatio="none"><rect width="1000" height="900" rx="54" fill="#101d2a" fill-opacity=".97" stroke="#ffffff" stroke-opacity=".1" stroke-width="3"/></svg>',
    },
    {
      id: "chat_conversation_header",
      type: "text",
      startFrame: 0,
      durationFrames: totalFrames,
      x: 12,
      y: 15,
      width: 76,
      height: 7,
      rotationDeg: 0,
      opacity: 1,
      zIndex: 1,
      content: p.platform === "imessage" ? "Messages" : "WhatsApp",
      fontFamily: "Inter",
      fontSizePx: 30,
      color: "#f8fafc",
      textAlign: "center",
      fontWeight: "bold",
    },
  ];

  const rows = p.messages.length;
  const rowStep = rows > 4 ? 9 : 10;
  const messageStartY = 24;
  const messageGapFrames = Math.max(5, Math.floor(totalFrames / (rows + 2)));
  p.messages.forEach((message, index) => {
    const startFrame = Math.min(totalFrames - 1, index * messageGapFrames);
    const durationFrames = Math.max(1, totalFrames - startFrame);
    const right = message.side === "right";
    const x = right ? 38 : 12;
    const width = 50;
    const y = messageStartY + index * rowStep;
    const bubbleId = `chat_message_${index + 1}`;
    layers.push({
      id: `${bubbleId}_bubble`,
      type: "svg",
      startFrame,
      durationFrames,
      x,
      y,
      width,
      height: 8,
      rotationDeg: 0,
      opacity: 1,
      zIndex: 2 + index * 2,
      animation: popIn ? "popIn" : "fadeIn",
      markup: bubbleMarkup(right ? received : sent),
    });
    layers.push({
      id: `${bubbleId}_text`,
      type: "text",
      startFrame,
      durationFrames,
      x: x + 3,
      y: y + 1,
      width: width - 6,
      height: 6,
      rotationDeg: 0,
      opacity: 1,
      zIndex: 3 + index * 2,
      content: message.text,
      fontFamily: "Inter",
      fontSizePx: 24,
      color: "#ffffff",
      textAlign: right ? "right" : "left",
      fontWeight: "normal",
    });
  });

  const finalRowY = messageStartY + rows * rowStep;
  if (p.showTypingIndicator && finalRowY < 84) {
    const startFrame = Math.max(
      0,
      totalFrames - Math.max(12, Math.floor(totalFrames * 0.24))
    );
    const durationFrames = Math.max(1, totalFrames - startFrame);
    layers.push({
      id: "chat_typing_bubble",
      type: "svg",
      startFrame,
      durationFrames,
      x: 12,
      y: finalRowY,
      width: 24,
      height: 7,
      rotationDeg: 0,
      opacity: 1,
      zIndex: 16,
      animation: "fadeIn",
      markup: bubbleMarkup(sent),
    });
    for (let index = 0; index < 3; index += 1) {
      layers.push({
        id: `chat_typing_dot_${index + 1}`,
        type: "motionGraphic",
        startFrame,
        durationFrames,
        x: 17 + index * 5,
        y: finalRowY + 2,
        width: 2.5,
        height: 2.5,
        rotationDeg: 0,
        opacity: 0.9,
        zIndex: 17 + index,
        shape: "circle",
        color: "#b6c5d4",
        loopAnimation: "pulse",
      });
    }
  }
  if (p.showReadReceipt) {
    layers.push({
      id: "chat_read_receipt",
      type: "text",
      startFrame: Math.max(
        0,
        totalFrames - Math.max(8, Math.floor(totalFrames * 0.18))
      ),
      durationFrames: Math.max(1, Math.floor(totalFrames * 0.18)),
      x: 48,
      y: Math.min(86, finalRowY),
      width: 40,
      height: 4,
      rotationDeg: 0,
      opacity: 0.85,
      zIndex: 20,
      content: p.platform === "imessage" ? "Read" : "อ่านแล้ว",
      fontFamily: "Inter",
      fontSizePx: 18,
      color: "#a9bac8",
      textAlign: "right",
      fontWeight: "normal",
    });
  }
  return layers;
}
