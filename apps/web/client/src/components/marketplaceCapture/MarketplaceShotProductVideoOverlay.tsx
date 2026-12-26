import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

import { FileInput } from "@astryxdesign/core/FileInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { trpc } from "@/lib/trpc";
import { putMarketplaceShotMediaToR2 } from "@/lib/marketplaceShotMediaUpload";
import { prepareBRoll } from "@/lib/marketplaceBRoll";
import {
  bRollEffectSchema, bRollIdSchema, bRollMotion, bRollMediaType, resolveBRollEffect,
  type BRollChoice, type BRollLayout,
} from "@shared/marketplaceAutoReview/bRoll";

export type ProductVideoOverlayLayout = BRollLayout;

const effectLabels: Record<BRollChoice, string> = {
  auto: "เลือกอัตโนมัติ", none: "ไม่ใช้เอฟเฟกต์", fade: "ค่อย ๆ ปรากฏ",
  rise: "เลื่อนขึ้น", zoom: "ซูมช้า", wipe: "เปิดจากซ้าย", pop: "เด้งเข้ากรอบ",
};
type ProductVideo = { id: string; fileName: string; url: string | null };

type Props = {
  runId: string;
  disabled?: boolean;
  shotId: number;
  backgroundUrl?: string | null;
  videos: ProductVideo[];
  value?: ProductVideoOverlayLayout | null;
  onSave: (layout: ProductVideoOverlayLayout | null) => Promise<void> | void;
};

export function MarketplaceShotProductVideoOverlay(props: Props) {
  const [open, setOpen] = useState(!!props.value);
  const [started, setStarted] = useState(false);
  return (
    <VStack gap={2} padding={2}>
      <Button variant="secondary" size="sm"
        label={open ? "ย่อ B-Roll" : `เพิ่มหรือแก้ไข B-Roll · ช็อต ${props.shotId}`}
        onClick={() => { setStarted(true); setOpen(!open); }} />
      <section hidden={!open}>
        {started || open || props.value ? <BRollEditor {...props} /> : null}
      </section>
    </VStack>
  );
}

function BRollEditor(props: Props) {
  const frameRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ pointerId: number; mode: "move" | "resize"; x: number; y: number; layout: ProductVideoOverlayLayout } | null>(null);
  const [draft, setDraft] = useState<ProductVideoOverlayLayout | null>(props.value ?? null);
  const draftRef = useRef<ProductVideoOverlayLayout | null>(props.value ?? null);
  const saveSequenceRef = useRef(0);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  useEffect(() => {
    const next = props.value ?? null;
    draftRef.current = next;
    setDraft(next);
  }, [JSON.stringify(props.value)]);
  const [upload, setUpload] = useState<{ id: string; name: string }>();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(false);
  const begin = trpc.marketplaceCapture.beginBRollUpload.useMutation();
  const complete = trpc.marketplaceCapture.completeBRollUpload.useMutation();
  const selectedId = draft?.videoId ?? "";
  const isUpload = bRollIdSchema.safeParse(selectedId).success;
  const preview = trpc.marketplaceCapture.previewBRoll.useQuery(
    { runId: props.runId, id: selectedId },
    { enabled: isUpload, staleTime: 1800000, retry: false }
  );
  const image = isUpload && selectedId.startsWith("bri_");
  const mediaUrl = isUpload ? preview.data?.url : props.videos.find(video => video.id === selectedId)?.url;
  const effect = draft ? resolveBRollEffect(draft, image) : "none";
  const [replay, setReplay] = useState(0);
  const mediaRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = mediaRef.current;
    if (!element || !mediaUrl || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches && !replay) return;
    const frames = 90;
    const animation = element.animate?.(Array.from({length: frames}, (_, i) =>
      bRollMotion(effect, i, frames, 30)), { duration: 3000 });
    return () => animation?.cancel();
  }, [mediaUrl, effect, replay]);

  async function uploadFile(file: File) {
    setUploading(true);
    setUploadError(false);
    try {
      const prepared = await prepareBRoll(file);
      const mime = bRollMediaType.parse(prepared.type);
      const ticket = await begin.mutateAsync({ runId: props.runId, mime, bytes: prepared.size });
      await putMarketplaceShotMediaToR2(prepared, ticket.uploadUrl, ticket.requiredHeaders);
      const {id} = await complete.mutateAsync({ runId: props.runId, uploadId: ticket.uploadId });
      setUpload({id, name:file.name});
      selectVideo(id);
    } catch {
      setUploadError(true);
    } finally {
      setUploading(false);
    }
  }

  function updateDraft(next: ProductVideoOverlayLayout | null) {
    draftRef.current = next;
    setDraft(next);
    setSaveStatus("idle");
  }

  async function saveLayout(layout: ProductVideoOverlayLayout | null) {
    const sequence = ++saveSequenceRef.current;
    setSaveStatus("saving");
    try {
      await props.onSave(layout);
      if (sequence === saveSequenceRef.current) setSaveStatus("saved");
    } catch {
      if (sequence === saveSequenceRef.current) setSaveStatus("failed");
    }
  }

  function onPointerDown(event: React.PointerEvent, mode: "move" | "resize") {
    if (!draft) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, mode, x: event.clientX, y: event.clientY, layout: draft };
  }

  function onPointerMove(event: React.PointerEvent) {
    const drag = dragRef.current;
    const frame = frameRef.current?.getBoundingClientRect();
    if (!drag || !frame || drag.pointerId !== event.pointerId) return;
    const dx = (event.clientX - drag.x) / frame.width * 100;
    const dy = (event.clientY - drag.y) / frame.height * 100;
    const next = drag.mode === "move"
      ? { ...drag.layout, xPercent: Math.max(0, Math.min(100 - drag.layout.widthPercent, drag.layout.xPercent + dx)), yPercent: Math.max(0, Math.min(100 - drag.layout.heightPercent, drag.layout.yPercent + dy)) }
      : { ...drag.layout, widthPercent: Math.max(8, Math.min(100 - drag.layout.xPercent, drag.layout.widthPercent + dx)), heightPercent: Math.max(8, Math.min(100 - drag.layout.yPercent, drag.layout.heightPercent + dy)) };
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.layout = next;
    updateDraft(next);
  }

  function onPointerUp(event: React.PointerEvent) {
    if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
    dragRef.current = null;
  }

  function selectVideo(videoId: string) {
    if (!videoId) { updateDraft(null); return; }
    const next = props.value?.videoId === videoId
      ? props.value
      : { shotId: props.shotId, videoId, effect: "auto" as const, xPercent: 4, yPercent: 4, widthPercent: 36, heightPercent: 36 };
    updateDraft(next);
  }

  const isDirty = JSON.stringify(draft) !== JSON.stringify(props.value ?? null);

  return (
    <section className="mt-3 space-y-2 rounded-lg border border-sky-200 bg-sky-50 p-3" aria-label={`B-Roll ในช็อต ${props.shotId}`}>
      <FileInput label="อัปโหลดภาพหรือวิดีโอ B-Roll" value={null}
        description="SVG, PNG, JPG ไม่เกิน 5 MB หรือ MP4 ไม่เกิน 25 MB และ 30 วินาที"
        placeholder="เลือกไฟล์จากเครื่อง" accept=".svg,.png,.jpg,.jpeg,.mp4"
        isLoading={uploading} isDisabled={uploading || props.disabled} maxSize={25000000}
        onChange={files => { if (files instanceof File) void uploadFile(files); }}
      />
      {uploadError ? <Text role="alert">อัปโหลดไม่สำเร็จ ตรวจชนิดไฟล์ ขนาด และความยาว แล้วลองใหม่</Text> : null}
      <label className="block text-sm font-medium text-slate-700">
        ไฟล์ B-Roll หรือวิดีโอพรีวิวสินค้าในช็อต {props.shotId}
        <select className="mt-1 block w-full rounded-md border bg-white px-2 py-2 text-sm" disabled={uploading || props.disabled} value={selectedId} onChange={event => selectVideo(event.target.value)}>
          <option value="">ไม่ใส่ B-Roll</option>
          {upload ? <option value={upload.id}>{upload.name}</option> : null}
          {props.value && props.value.videoId !== upload?.id && bRollIdSchema.safeParse(props.value.videoId).success
            ? <option value={props.value.videoId}>ไฟล์ที่บันทึกไว้ในช็อตนี้</option> : null}
          {props.videos.map(video => <option key={video.id} value={video.id}>{video.fileName}</option>)}
        </select>
      </label>
      {preview.isError && isUpload ? <Text role="alert">เปิดไฟล์ไม่ได้ กรุณาอัปโหลดใหม่</Text> : null}
      {draft && mediaUrl ? (
        <VStack gap={2}>
        <Selector label="เอฟเฟกต์ B-Roll"
          options={bRollEffectSchema.options.map(value => ({value, label:value === "auto"
            ? `อัตโนมัติ · ${effectLabels[resolveBRollEffect({...draft,effect:"auto"},image)]}` : effectLabels[value]}))}
          value={draft.effect ?? "none"}
          onChange={value => updateDraft({...draft, effect:bRollEffectSchema.parse(value)})}
        />
        <Text type="supporting" color="secondary">เริ่มพร้อมช็อต นานไม่เกิน 10 วินาที ปิดเสียง B-Roll และคงเสียงหลัก</Text>
        <section className="mx-auto max-w-56 space-y-1">
        <section
          ref={frameRef}
          className="relative mx-auto aspect-[9/16] w-full max-w-56 touch-none overflow-hidden rounded-md bg-slate-900"
          onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        >
          {props.backgroundUrl ? <video className="absolute inset-0 h-full w-full object-cover" src={props.backgroundUrl} muted playsInline /> : <section className="absolute inset-0 grid place-items-center text-xs text-white">ไม่มีวิดีโอพื้นหลัง</section>}
          <section
            className="absolute cursor-move overflow-hidden rounded border-2 border-sky-400 shadow-lg"
            style={{ left: `${draft.xPercent}%`, top: `${draft.yPercent}%`, width: `${draft.widthPercent}%`, height: `${draft.heightPercent}%` }}
            onPointerDown={event => onPointerDown(event, "move")}
          >
            <section ref={mediaRef} style={{width:"100%",height:"100%"}}>
              {image ? <img alt="ตัวอย่าง B-Roll" src={mediaUrl} draggable={false} style={{width:"100%",height:"100%",objectFit:"contain"}} />
                : <video key={replay} style={{width:"100%",height:"100%",objectFit:"cover"}} src={mediaUrl} muted playsInline autoPlay loop />}
            </section>
            <button type="button" aria-label="ย่อหรือขยายวิดีโอสินค้า" className="absolute bottom-0 right-0 h-5 w-5 cursor-nwse-resize rounded-tl bg-sky-500 text-white" onPointerDown={event => onPointerDown(event, "resize")} onClick={event => event.stopPropagation()} />
          </section>
          <p className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">ลากเพื่อย้าย · ลากมุมเพื่อปรับขนาด</p>
        </section>
        <label className="block text-xs text-slate-600">ขนาด B-Roll
          <input
            aria-label="ปรับขนาดวิดีโอสินค้า"
            className="ml-2 align-middle"
            type="range" min="8" max={100 - draft.xPercent} value={draft.widthPercent}
            onChange={event => {
              const widthPercent = Number(event.target.value);
              const next = { ...draft, widthPercent, heightPercent: Math.min(100 - draft.yPercent, widthPercent) };
              updateDraft(next);
            }}
          />
        </label>
        </section>
        <Button variant="secondary" size="sm" label="เล่นตัวอย่างเอฟเฟกต์ 3 วินาที" onClick={() => setReplay(n => n + 1)} />
        <Button variant="secondary" size="sm" label="ขยายกรอบเต็มช็อต"
          onClick={() => updateDraft({...draft,xPercent:0,yPercent:0,widthPercent:100,heightPercent:100})} />
        </VStack>
      ) : null}
      <section className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="rounded border border-sky-600 bg-sky-600 px-3 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!isDirty || saveStatus === "saving" || uploading || props.disabled || (!!draft && !mediaUrl)}
          onClick={() => void saveLayout(draftRef.current)}
        >
          {saveStatus === "saving" ? "กำลังบันทึก…" : "บันทึก B-Roll ช็อตนี้"}
        </button>
        {saveStatus === "saved" && !isDirty ? <p className="text-xs text-emerald-700" role="status">บันทึกแล้ว · พร้อมนำไป render</p> : null}
        {saveStatus === "failed" ? <p className="text-xs text-red-700" role="status">บันทึกไม่สำเร็จ กรุณากดบันทึกอีกครั้ง</p> : null}
      </section>
      {draft ? <button type="button" className="inline-flex items-center gap-1 text-xs text-red-700" onClick={() => selectVideo("")}><X className="h-3.5 w-3.5" /> เอา B-Roll ออกจากช็อตนี้</button> : null}
    </section>
  );
}
