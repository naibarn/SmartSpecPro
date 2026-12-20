import { useRef } from "react";
import { toast } from "sonner";
import { Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";

async function readVideoDuration(file: File): Promise<number> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => resolve(video.duration);
      video.onerror = () => reject(new Error("อ่านความยาววิดีโอไม่ได้"));
      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

const MAX_PRODUCT_PREVIEW_VIDEOS = 12;

export function MarketplaceProductPreviewVideos({ productId }: { productId: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const utils = trpc.useUtils();
  const videos = trpc.marketplaceCapture.listProductPreviewVideos.useQuery(
    { productId }, { enabled: Boolean(productId), staleTime: 30_000 },
  );
  const beginUpload = trpc.marketplaceCapture.beginProductPreviewVideoUpload.useMutation();
  const completeUpload = trpc.marketplaceCapture.completeProductPreviewVideoUpload.useMutation();
  const removeVideo = trpc.marketplaceCapture.deleteProductPreviewVideo.useMutation({
    onSuccess: () => utils.marketplaceCapture.listProductPreviewVideos.invalidate({ productId }),
    onError: error => toast.error(error.message),
  });

  async function upload(file?: File) {
    if (!file) return;
    if (file.type !== "video/mp4" || !file.name.toLowerCase().endsWith(".mp4")) {
      toast.error("อัปโหลดได้เฉพาะไฟล์ MP4");
      return;
    }
    try {
      const duration = await readVideoDuration(file);
      if (!Number.isFinite(duration) || duration <= 0 || duration > 30) {
        toast.error("วิดีโอต้องมีความยาวไม่เกิน 30 วินาที");
        return;
      }
      const ticket = await beginUpload.mutateAsync({
        productId, fileName: file.name, fileSizeBytes: file.size,
        durationMs: Math.ceil(duration * 1000),
      });
      const response = await fetch(ticket.uploadUrl, {
        method: "PUT", headers: ticket.requiredHeaders, body: file,
      });
      if (!response.ok) throw new Error("ส่งไฟล์วิดีโอไม่สำเร็จ");
      await completeUpload.mutateAsync({ uploadToken: ticket.uploadToken });
      await utils.marketplaceCapture.listProductPreviewVideos.invalidate({ productId });
      toast.success("บันทึกวิดีโอตัวอย่างแล้ว เฉพาะบัญชีของคุณที่มองเห็นได้");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "อัปโหลดวิดีโอไม่สำเร็จ");
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <section className="space-y-2" aria-label="วิดีโอตัวอย่างสินค้า">
      <section className="flex flex-wrap items-center justify-between gap-2">
        <section>
          <p className="text-sm font-medium text-slate-500">วิดีโอตัวอย่างสินค้า ({videos.data?.length ?? 0}/{MAX_PRODUCT_PREVIEW_VIDEOS})</p>
          <p className="text-xs text-slate-500">ไฟล์ MP4 ไม่เกิน 30 วินาทีต่อคลิป · ส่วนตัวสำหรับบัญชีของคุณ</p>
        </section>
        <input
          ref={inputRef} type="file" accept="video/mp4,.mp4" className="hidden"
          onChange={event => void upload(event.target.files?.[0])}
        />
        <Button
          type="button" size="sm" variant="outline"
          disabled={beginUpload.isPending || completeUpload.isPending || (videos.data?.length ?? 0) >= MAX_PRODUCT_PREVIEW_VIDEOS}
          onClick={() => inputRef.current?.click()}
        >
          {beginUpload.isPending || completeUpload.isPending
            ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            : <Upload className="mr-2 h-4 w-4" />}
          เพิ่มวิดีโอ
        </Button>
      </section>
      {videos.data?.length ? (
        <ul className="flex flex-wrap gap-3">
          {videos.data.map(video => (
            <li key={video.id} className="w-40 space-y-1 rounded-md border p-2">
              {video.url ? <video className="aspect-video w-full rounded object-cover" src={video.url} controls playsInline /> : null}
              <p className="truncate text-xs" title={video.fileName}>{video.fileName}</p>
              <section className="flex items-center justify-between text-xs text-slate-500">
                <p>{(video.durationMs / 1000).toFixed(1)} วินาที</p>
                <button
                  type="button" aria-label={`ลบ ${video.fileName}`}
                  disabled={removeVideo.isPending}
                  onClick={() => removeVideo.mutate({ videoId: video.id })}
                  className="rounded p-1 text-red-600 hover:bg-red-50"
                ><Trash2 className="h-3.5 w-3.5" /></button>
              </section>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-slate-400">ยังไม่มีวิดีโอตัวอย่างของคุณ</p>}
    </section>
  );
}
