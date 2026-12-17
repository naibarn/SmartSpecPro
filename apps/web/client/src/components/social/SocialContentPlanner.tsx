import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Image as ImageIcon, RefreshCcw, Video } from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Table, pixel, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Selector } from "@astryxdesign/core/Selector";

import { trpc } from "@/lib/trpc";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import type { AppRouter } from "@server/routers";
import type { inferRouterOutputs } from "@trpc/server";

type CalendarPost = inferRouterOutputs<AppRouter>["socialPublishing"]["listCalendarPosts"][number];
type CalendarRow = Record<string, unknown> & { slot: string };
type MediaFilter = "all" | "video" | "image";

function startOfDay(value: Date): Date {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function addDays(value: Date, days: number): Date {
  const date = new Date(value);
  date.setDate(date.getDate() + days);
  return date;
}

function localDateKey(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function contentExcerpt(post: CalendarPost): string {
  const content = post.contentText?.trim() || post.contentLink?.trim();
  return content ? content.replace(/\s+/g, " ").slice(0, 180) : "";
}

export function resolvePreviewAspectRatio(width: number, height: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 16 / 9;
  const ratio = width / height;
  return [9 / 16, 4 / 5, 1, 16 / 9].reduce((closest, candidate) =>
    Math.abs(candidate - ratio) < Math.abs(closest - ratio) ? candidate : closest,
  );
}

function CalendarImagePreview({ url }: { url: string }) {
  const { t } = useScopedTranslation("social");
  const [ratio, setRatio] = useState(1);
  return (
    <AspectRatio ratio={ratio} fit="contain">
      <img
        src={url}
        alt={t("publishing.planner.imagePreviewAlt")}
        loading="lazy"
        onLoad={event => setRatio(resolvePreviewAspectRatio(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight))}
      />
    </AspectRatio>
  );
}

function CalendarVideoPreview({ url }: { url: string }) {
  const { t } = useScopedTranslation("social");
  const [isOpen, setIsOpen] = useState(false);
  const [ratio, setRatio] = useState(16 / 9);
  const [hasError, setHasError] = useState(false);

  return (
    <details onToggle={event => setIsOpen(event.currentTarget.open)}>
      <summary>{t("publishing.planner.showVideoPreview")}</summary>
      {isOpen ? hasError ? (
        <Text type="supporting" color="disabled">{t("publishing.planner.videoPreviewError")}</Text>
      ) : (
        <AspectRatio ratio={ratio} fit="contain">
          <video
            aria-label={t("publishing.planner.videoPreviewAlt")}
            controls
            autoPlay
            muted
            playsInline
            preload="metadata"
            src={url}
            onLoadedMetadata={event => setRatio(resolvePreviewAspectRatio(event.currentTarget.videoWidth, event.currentTarget.videoHeight))}
            onError={() => setHasError(true)}
          />
        </AspectRatio>
      ) : null}
    </details>
  );
}

function CalendarPostCard({ post }: { post: CalendarPost }) {
  const { t } = useScopedTranslation("social");
  const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(post.scheduledAt));
  const mediaLabel = post.mediaType === "video"
    ? t("publishing.planner.video")
    : post.mediaType === "image"
      ? t("publishing.planner.image")
      : t("publishing.planner.otherMedia");
  const excerpt = contentExcerpt(post);
  const MediaIcon = post.mediaType === "image" ? ImageIcon : Video;
  const mediaFormatLabel = post.mediaFormat && post.mediaFormat !== "image" && post.mediaFormat !== "video"
    ? t(`publishing.planner.mediaFormat.${post.mediaFormat}`)
    : null;

  return (
    <Card variant="default" padding={1}>
      <VStack gap={1}>
        <HStack gap={1} vAlign="center" wrap="wrap">
          <MediaIcon aria-hidden="true" size={14} />
          <Text type="label" maxLines={1}>{post.channelName}</Text>
          <Text type="supporting" hasTabularNumbers>{time}</Text>
        </HStack>
        <Text type="supporting">{mediaFormatLabel ? `${mediaLabel} · ${mediaFormatLabel}` : mediaLabel}</Text>
        {post.contentType ? (
          <Badge variant="blue" label={t(`publishing.planner.contentType.${post.contentType}`)} />
        ) : null}
        <Text type="supporting" maxLines={1}>
          {post.productName || t("publishing.planner.productNotLinked")}
        </Text>
        {excerpt ? <Text type="supporting" maxLines={2}>{excerpt}</Text> : null}
        {post.mediaType === "image" && post.mediaPreviewUrl ? (
          <CalendarImagePreview url={post.mediaPreviewUrl} />
        ) : null}
        {post.mediaType === "video" && post.mediaPreviewUrl ? (
          <CalendarVideoPreview url={post.mediaPreviewUrl} />
        ) : null}
        {(post.mediaType === "image" || post.mediaType === "video") && !post.mediaPreviewUrl ? (
          <Text type="supporting" color="disabled">{t("publishing.planner.previewUnavailable")}</Text>
        ) : null}
      </VStack>
    </Card>
  );
}

export function SocialContentPlanner() {
  const { t } = useScopedTranslation("social");
  const [weekAnchor, setWeekAnchor] = useState(() => startOfDay(new Date()));
  const [selectedChannel, setSelectedChannel] = useState("all");
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("all");
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(weekAnchor, index)), [weekAnchor]);
  const weekEnd = useMemo(() => addDays(weekAnchor, 7), [weekAnchor]);
  const calendarQuery = trpc.socialPublishing.listCalendarPosts.useQuery({
    from: weekAnchor.toISOString(),
    to: weekEnd.toISOString(),
  }, {
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
  });
  const calendarPagesQuery = trpc.socialPublishing.listCalendarPages.useQuery(undefined, {
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const allPosts = calendarQuery.data ?? [];
  const channelOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const page of calendarPagesQuery.data ?? []) byId.set(`page:${page.id}`, page.label);
    for (const post of allPosts) byId.set(post.channelId, post.channelName);
    return [...byId.entries()].sort((left, right) => left[1].localeCompare(right[1]));
  }, [allPosts, calendarPagesQuery.data]);
  const visiblePosts = useMemo(() => allPosts.filter(post =>
    (selectedChannel === "all" || post.channelId === selectedChannel) &&
    (mediaFilter === "all" || post.mediaType === mediaFilter),
  ), [allPosts, mediaFilter, selectedChannel]);
  const dayCounts = useMemo(() => days.map(day => {
    const key = localDateKey(day);
    return visiblePosts.filter(post => localDateKey(new Date(post.scheduledAt)) === key).length;
  }), [days, visiblePosts]);
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }), []);

  const postsBySlot = useMemo(() => {
    const grouped = new Map<string, CalendarPost[]>();
    for (const post of visiblePosts) {
      const scheduledAt = new Date(post.scheduledAt);
      const dayKey = localDateKey(scheduledAt);
      const slot = scheduledAt.getHours() * 2 + (scheduledAt.getMinutes() >= 30 ? 1 : 0);
      const key = `${dayKey}:${slot}`;
      const current = grouped.get(key);
      if (current) current.push(post);
      else grouped.set(key, [post]);
    }
    return grouped;
  }, [visiblePosts]);

  const rows = useMemo(() => Array.from({ length: 48 }, (_, slot) => {
    const hour = Math.floor(slot / 2);
    const minute = slot % 2 === 0 ? "00" : "30";
    const row: CalendarRow = { slot: `${String(hour).padStart(2, "0")}:${minute}` };
    days.forEach((day, dayIndex) => {
      row[`day${dayIndex}`] = postsBySlot.get(`${localDateKey(day)}:${slot}`) ?? [];
    });
    return row;
  }), [days, postsBySlot]);

  const columns = useMemo<TableColumn<CalendarRow>[]>(() => [
    {
      key: "slot",
      header: t("publishing.planner.time"),
      width: pixel(84),
      renderCell: row => <Text type="label" hasTabularNumbers>{row.slot}</Text>,
    },
    ...days.map((day, dayIndex) => ({
      key: `day${dayIndex}`,
      header: (
        <VStack gap={0.5}>
          <Text type="label">{dateFormatter.format(day)}</Text>
          <Text type="supporting">{t("publishing.planner.dayPostCount", { count: dayCounts[dayIndex] })}</Text>
        </VStack>
      ),
      width: proportional(1, { minWidth: 190 }),
      renderCell: (row: CalendarRow) => {
        const posts = row[`day${dayIndex}`] as CalendarPost[];
        return posts.length ? (
          <VStack gap={1}>
            {posts.map(post => <CalendarPostCard key={`${post.gateway}:${post.id}`} post={post} />)}
          </VStack>
        ) : <Text type="supporting" color="disabled">—</Text>;
      },
    })),
  ], [dateFormatter, dayCounts, days, t]);

  const weekLabel = `${dateFormatter.format(weekAnchor)} – ${dateFormatter.format(addDays(weekAnchor, 6))}`;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  return (
    <VStack as="section" gap={3} aria-label={t("publishing.planner.title")}>
      <VStack gap={1}>
        <HStack gap={2} wrap="wrap" hAlign="between" vAlign="center">
          <VStack gap={0.5}>
            <Heading level={2}>{t("publishing.planner.title")}</Heading>
            <Text type="supporting">{t("publishing.planner.description")}</Text>
          </VStack>
          <Button
            label={t("publishing.planner.refresh")}
            type="button"
            variant="secondary"
            size="sm"
            aria-label={t("publishing.planner.refresh")}
            isDisabled={calendarQuery.isFetching || calendarPagesQuery.isFetching}
            icon={<RefreshCcw aria-hidden="true" size={16} />}
            onClick={() => void Promise.all([calendarQuery.refetch(), calendarPagesQuery.refetch()])}
          />
        </HStack>
        <HStack gap={1} wrap="wrap" vAlign="center">
          <Button label={t("publishing.planner.previousWeek")} type="button" variant="secondary" size="sm" isIconOnly icon={<ArrowLeft aria-hidden="true" size={16} />} isDisabled={weekAnchor <= startOfDay(new Date())} onClick={() => setWeekAnchor(value => addDays(value, -7))} />
          <Button label={t("publishing.planner.today")} type="button" variant="secondary" size="sm" onClick={() => setWeekAnchor(startOfDay(new Date()))} />
          <Button label={t("publishing.planner.nextWeek")} type="button" variant="secondary" size="sm" isIconOnly icon={<ArrowRight aria-hidden="true" size={16} />} onClick={() => setWeekAnchor(value => addDays(value, 7))} />
          <HStack gap={1} vAlign="center">
            <CalendarDays aria-hidden="true" size={16} />
            <Text type="label">{weekLabel}</Text>
            <Text type="supporting">{timezone}</Text>
          </HStack>
        </HStack>
      </VStack>

      <HStack gap={2} wrap="wrap" vAlign="end">
        <Selector
          label={t("publishing.planner.channel")}
          options={[
            { value: "all", label: t("publishing.planner.allChannels") },
            ...channelOptions.map(([channelId, channelName]) => ({ value: channelId, label: channelName })),
          ]}
          value={selectedChannel}
          onChange={value => setSelectedChannel(value ?? "all")}
          variant="secondary"
          width={220}
        />
        <HStack gap={1} wrap="wrap" role="group" aria-label={t("publishing.planner.mediaFilter")}>
          {(["all", "video", "image"] as const).map(filter => (
            <Button
              key={filter}
              label={t(`publishing.planner.filter.${filter}`)}
              type="button"
              size="sm"
              variant={mediaFilter === filter ? "primary" : "secondary"}
              aria-pressed={mediaFilter === filter}
              icon={filter === "image" ? <ImageIcon aria-hidden="true" size={14} /> : filter === "video" ? <Video aria-hidden="true" size={14} /> : undefined}
              onClick={() => setMediaFilter(filter)}
            />
          ))}
        </HStack>
        <Text type="supporting">{t("publishing.planner.scheduledCount", { count: visiblePosts.length })}</Text>
      </HStack>

      {calendarQuery.error || calendarPagesQuery.error ? (
        <Card variant="red" padding={2}>
          <Text>{t("publishing.planner.loadError")}</Text>
        </Card>
      ) : calendarQuery.isLoading || calendarPagesQuery.isLoading ? (
        <Card variant="muted" padding={2}>
          <Text type="supporting">{t("publishing.planner.loading")}</Text>
        </Card>
      ) : visiblePosts.length === 0 ? (
        <Card variant="muted" padding={2}>
          <Text type="supporting">{t("publishing.planner.empty")}</Text>
        </Card>
      ) : (
        <Table data={rows} columns={columns} idKey="slot" density="compact" dividers="grid" />
      )}
      <Text type="supporting">{t("publishing.planner.slotHint")}</Text>
    </VStack>
  );
}
