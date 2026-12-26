import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { trpc } from "@/lib/trpc";
import { StagedCheckpointReviewPanel } from "./StagedCheckpointReviewPanel";

export default function LegacyMotionEditor({
  runId,
  productId,
}: {
  runId: string;
  productId?: string;
}) {
  const api = trpc.marketplaceCapture;
  const query = api.legacyMotion.useQuery(
    { runId },
    {
      refetchInterval: q => (q.state.data?.active ? 5000 : false),
    }
  );
  const save = api.saveLegacyMotion.useMutation();
  const submit = api.exportLegacyMotion.useMutation();
  const generate =
    api.generateStagedAutoReviewStoryAnimationOptions.useMutation();
  const suggest = api.suggestStagedAutoReviewAnimationInstruction.useMutation();
  const data = query.data;
  if (!data)
    return (
      <Text>
        {query.isError
          ? "เปิดเลเยอร์ไม่ได้ กรุณาลองอีกครั้ง"
          : "กำลังอ่านช็อต…"}
      </Text>
    );
  const noop = () => undefined;
  return (
    <VStack gap={3}>
      <Text type="supporting">
        บันทึกเลเยอร์แยกตามช็อต เมื่อมีวิดีโอฉบับเต็มในคลังแล้ว
        คุณส่งออกสำเนาใหม่ได้โดยคงเสียงและวิดีโอต้นฉบับไว้ การส่งออกอาจใช้เครดิต
      </Text>
      <StagedCheckpointReviewPanel
        layersOnly
        runId={runId}
        productId={productId}
        state={{
          stateDigest: data.digest,
          planRevision: 1,
          planReview: { status: "approved" },
          checkpoints: [],
          shots: data.shots,
          finalRender: {
            settings: {
              subtitlePresetId: "no_subtitle_style",
              overlayText: null,
              overlayImage: null,
              productVideoOverlays: data.productVideoOverlays,
            },
          },
        }}
        pendingAction={save.isPending ? "save-render-settings" : undefined}
        onSaveRenderSettings={async settings => {
          const change = settings.productVideoOverlayChange;
          const animation = settings.storyAnimationChange;
          if (change)
            await save.mutateAsync({
              runId,
              shotId: change.shotId,
              layers: { bRoll: change.layout },
            });
          else if (animation)
            await save.mutateAsync({
              runId,
              shotId: animation.shotId,
              layers: { animation },
            });
          await query.refetch();
        }}
        onGenerateStoryAnimationOptions={input =>
          generate.mutateAsync({ runId, ...input })
        }
        onSuggestAnimationInstruction={(shotId, styleId) =>
          suggest.mutateAsync({ runId, shotId, styleId })
        }
        onRefresh={() => void query.refetch()}
        onApprove={noop}
        onReject={noop}
        onEdit={noop}
        onGeneratePrompt={noop}
        onGenerateAndDispatch={noop}
        onRetry={noop}
      />
      {data.download ? (
        <a href={data.download} target="_blank" rel="noopener noreferrer">
          เปิดวิดีโอสำเนาพร้อม Animation
        </a>
      ) : (
        <Button
          label={
            data.active
              ? "กำลังส่งออกสำเนา…"
              : data.failed
                ? "ลองส่งออกสำเนาอีกครั้ง"
                : "ส่งออกสำเนาจากเลเยอร์ที่บันทึก"
          }
          isLoading={submit.isPending}
          isDisabled={
            !data.ready ||
            !data.hasLayers ||
            data.active ||
            data.completed ||
            save.isPending
          }
          onClick={() =>
            submit.mutate(
              { runId, digest: data.digest },
              { onSuccess: () => void query.refetch() }
            )
          }
        />
      )}
      {data.completed && !data.download && (
        <Text role="status">ส่งออกแล้ว โปรดตรวจสอบไฟล์ในคลัง</Text>
      )}
      {submit.isError && (
        <Text role="alert">
          ส่งออกไม่ได้ ตรวจช่วงเวลาช็อต ไฟล์ และเครดิต แล้วลองใหม่
        </Text>
      )}
    </VStack>
  );
}
