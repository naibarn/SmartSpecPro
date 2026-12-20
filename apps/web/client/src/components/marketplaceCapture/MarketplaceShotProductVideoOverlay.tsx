import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

export type ProductVideoOverlayLayout = {
  shotId: number;
  videoId: string;
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
};

type ProductVideo = { id: string; fileName: string; url: string | null };

export function MarketplaceShotProductVideoOverlay(props: {
  shotId: number;
  backgroundUrl?: string | null;
  videos: ProductVideo[];
  value?: ProductVideoOverlayLayout | null;
  onSave: (layout: ProductVideoOverlayLayout | null) => Promise<void> | void;
}) {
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
  }, [props.value]);
  const selectedVideo = props.videos.find(video => video.id === draft?.videoId);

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
      : { shotId: props.shotId, videoId, xPercent: 4, yPercent: 4, widthPercent: 36, heightPercent: 36 };
    updateDraft(next);
  }

  const isDirty = JSON.stringify(draft) !== JSON.stringify(props.value ?? null);

  return (
    <section className="mt-3 space-y-2 rounded-lg border border-sky-200 bg-sky-50 p-3" aria-label={`วิดีโอสินค้าในช็อต ${props.shotId}`}>
      <label className="block text-sm font-medium text-slate-700">
        วิดีโอสินค้าซ้อนบนช็อต {props.shotId}
        <select className="mt-1 block w-full rounded-md border bg-white px-2 py-2 text-sm" value={draft?.videoId ?? ""} onChange={event => selectVideo(event.target.value)}>
          <option value="">ไม่แสดงวิดีโอสินค้า</option>
          {props.videos.map(video => <option key={video.id} value={video.id}>{video.fileName}</option>)}
        </select>
      </label>
      {draft && selectedVideo?.url ? (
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
            <video className="h-full w-full object-cover" src={selectedVideo.url} muted playsInline autoPlay loop />
            <button type="button" aria-label="ย่อหรือขยายวิดีโอสินค้า" className="absolute bottom-0 right-0 h-5 w-5 cursor-nwse-resize rounded-tl bg-sky-500 text-white" onPointerDown={event => onPointerDown(event, "resize")} onClick={event => event.stopPropagation()} />
          </section>
          <p className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">ลากเพื่อย้าย · ลากมุมเพื่อปรับขนาด</p>
        </section>
        <label className="block text-xs text-slate-600">ขนาดวิดีโอ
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
      ) : null}
      <section className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="rounded border border-sky-600 bg-sky-600 px-3 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!isDirty || saveStatus === "saving"}
          onClick={() => void saveLayout(draftRef.current)}
        >
          {saveStatus === "saving" ? "กำลังบันทึก…" : "บันทึกวิดีโอสินค้าช็อตนี้"}
        </button>
        {saveStatus === "saved" && !isDirty ? <p className="text-xs text-emerald-700" role="status">บันทึกแล้ว · พร้อมนำไป render</p> : null}
        {saveStatus === "failed" ? <p className="text-xs text-red-700" role="status">บันทึกไม่สำเร็จ กรุณากดบันทึกอีกครั้ง</p> : null}
      </section>
      {draft ? <button type="button" className="inline-flex items-center gap-1 text-xs text-red-700" onClick={() => selectVideo("")}><X className="h-3.5 w-3.5" /> เอาวิดีโอออกจากช็อตนี้</button> : null}
    </section>
  );
}
