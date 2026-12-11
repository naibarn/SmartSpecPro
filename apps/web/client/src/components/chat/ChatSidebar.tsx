import { useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  MessageSquarePlus,
  Search,
  MoreVertical,
  Pin,
  Archive,
  Trash2,
  Edit2,
  Loader2,
  CheckSquare,
  X,
  Undo2,
  Trash,
  UsersRound,
  ChevronDown,
  Lock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ConversationScopeBadge } from "./ConversationScopeBadge";
import { ThreadOverviewSidebarPanel } from "./ThreadOverviewSidebarPanel";
import { RunnerPairingLink } from "./RunnerPairingLink";

interface ChatSidebarProps {
  selectedConversationId: number | null;
  selectedThreadId?: string | null;
  onSelectConversation: (id: number) => void;
  onSelectThread?: (conversationId: number, threadId: string | null) => void;
  onNewChat: () => void;
  canManageRunnerPairing?: boolean;
  onNewPersonalChat?: () => void;
  onOpenTeamRoom?: (roomId: string) => void;
}

export function ChatSidebar({
  selectedConversationId,
  selectedThreadId = null,
  onSelectConversation,
  onSelectThread,
  onNewChat,
  canManageRunnerPairing = false,
  onNewPersonalChat,
  onOpenTeamRoom,
}: ChatSidebarProps) {
  const { t } = useScopedTranslation("chat");
  const [search, setSearch] = useState("");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [conversationToDelete, setConversationToDelete] = useState<
    number | null
  >(null);
  const [cleanupDialogOpen, setCleanupDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  // Select mode
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);

  // Trash view
  const [showTrash, setShowTrash] = useState(false);
  // Lead with project-aware work threads; full chat history remains one click away.
  const [sidebarView, setSidebarView] = useState<"sessions" | "threads">("threads");
  const [emptyTrashDialogOpen, setEmptyTrashDialogOpen] = useState(false);
  const createThreadIdempotencyKey = useRef<{ scope: string; key: string } | null>(null);

  const utils = trpc.useUtils();

  const threadsQuery = trpc.chat.listConversationThreads.useQuery(
    { conversationId: selectedConversationId ?? 0 },
    { enabled: Boolean(selectedConversationId), staleTime: 10_000, refetchInterval: 20_000, refetchIntervalInBackground: false },
  );
  const createThreadMutation = trpc.chat.createConversationThread.useMutation({
    onSuccess: async (result, variables) => {
      const storageKey = `chat-thread-create:${variables.conversationId}:${variables.parentThreadId ?? "main"}`;
      if (createThreadIdempotencyKey.current?.scope === storageKey) createThreadIdempotencyKey.current = null;
      try { window.sessionStorage.removeItem(storageKey); } catch { /* Storage may be unavailable in private contexts. */ }
      await utils.chat.listConversationThreads.invalidate({ conversationId: variables.conversationId });
      if (selectedConversationId === variables.conversationId) onSelectThread?.(variables.conversationId, result.thread.threadId);
    },
  });

  const createThread = () => {
    if (!selectedConversationId || createThreadMutation.isPending) return;
    const storageKey = `chat-thread-create:${selectedConversationId}:${selectedThreadId ?? "main"}`;
    let idempotencyKey = createThreadIdempotencyKey.current?.scope === storageKey
      ? createThreadIdempotencyKey.current.key
      : null;
    if (!idempotencyKey) {
      try { idempotencyKey = window.sessionStorage.getItem(storageKey); } catch { /* Storage may be unavailable in private contexts. */ }
    }
    if (!idempotencyKey) idempotencyKey = globalThis.crypto?.randomUUID?.() ?? `thread-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    createThreadIdempotencyKey.current = { scope: storageKey, key: idempotencyKey };
    try { window.sessionStorage.setItem(storageKey, idempotencyKey); } catch { /* The mutation remains protected by its in-memory idempotency key. */ }
    createThreadMutation.mutate({
      conversationId: selectedConversationId,
      idempotencyKey,
      ...(selectedThreadId ? { parentThreadId: selectedThreadId } : {}),
    });
  };

  const {
    data,
    isLoading,
    error: conversationsError,
    isFetching: isRefreshingConversations,
    refetch: refetchConversations,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = trpc.chat.listConversations.useInfiniteQuery(
      {
        limit: 50,
        isArchived: false,
        search: search.trim() || undefined,
      },
      {
        initialCursor: 0,
        getNextPageParam: lastPage => lastPage.nextCursor ?? undefined,
        refetchInterval: 30_000,
        refetchIntervalInBackground: false,
      }
    );

  const { data: trashData, isLoading: trashLoading } =
    trpc.chat.listTrashedConversations.useQuery(undefined, {
      enabled: showTrash,
    });

  const deleteMutation = trpc.chat.deleteConversation.useMutation({
    onSuccess: () => {
      utils.chat.listConversations.invalidate();
      utils.chat.listTrashedConversations.invalidate();
      if (selectedConversationId === conversationToDelete) {
        onNewChat();
      }
    },
  });

  const updateMutation = trpc.chat.updateConversation.useMutation({
    onSuccess: () => {
      utils.chat.listConversations.invalidate();
    },
  });

  const deleteEmptyMutation = trpc.chat.deleteEmptyConversations.useMutation({
    onSuccess: () => {
      utils.chat.listConversations.invalidate();
      utils.chat.listTrashedConversations.invalidate();
      setCleanupDialogOpen(false);
    },
  });

  const deleteMultipleMutation =
    trpc.chat.deleteMultipleConversations.useMutation({
      onSuccess: () => {
        utils.chat.listConversations.invalidate();
        utils.chat.listTrashedConversations.invalidate();
        setBulkDeleteDialogOpen(false);
        const hadSelected =
          selectedConversationId && selectedIds.has(selectedConversationId);
        setSelectedIds(new Set());
        setSelectMode(false);
        if (hadSelected) onNewChat();
      },
    });

  const restoreMutation = trpc.chat.restoreConversation.useMutation({
    onSuccess: () => {
      utils.chat.listConversations.invalidate();
      utils.chat.listTrashedConversations.invalidate();
    },
  });

  const permanentDeleteMutation =
    trpc.chat.permanentlyDeleteConversation.useMutation({
      onSuccess: () => {
        utils.chat.listTrashedConversations.invalidate();
      },
    });

  const emptyTrashMutation = trpc.chat.emptyTrash.useMutation({
    onSuccess: () => {
      utils.chat.listTrashedConversations.invalidate();
      setEmptyTrashDialogOpen(false);
    },
  });

  const handleDelete = (id: number) => {
    setConversationToDelete(id);
    setDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (conversationToDelete) {
      deleteMutation.mutate({ id: conversationToDelete });
    }
    setDeleteDialogOpen(false);
    setConversationToDelete(null);
  };

  const handlePin = (id: number, isPinned: boolean) => {
    updateMutation.mutate({ id, isPinned: !isPinned });
  };

  const handleArchive = (id: number) => {
    updateMutation.mutate({ id, isArchived: true });
  };

  const startRename = (id: number, currentTitle: string) => {
    setEditingId(id);
    setEditingTitle(currentTitle);
  };

  const submitRename = () => {
    if (editingId && editingTitle.trim()) {
      updateMutation.mutate({ id: editingId, title: editingTitle.trim() });
    }
    setEditingId(null);
  };

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const formatDaysLeft = (trashedAt: Date | string) => {
    const trashed = new Date(trashedAt);
    const deleteDate = new Date(trashed.getTime() + 30 * 24 * 60 * 60 * 1000);
    const daysLeft = Math.ceil(
      (deleteDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    );
    return daysLeft > 0 ? `${daysLeft}d left` : "Expiring";
  };

  const conversations = data?.pages.flatMap(page => page.conversations) || [];
  const trashedConversations = trashData?.conversations || [];
  const emptyCount = conversations.filter(c => c.messageCount === 0).length;

  // Project is the navigation level; sessions remain ordered by recent activity.
  const groupedConversations = conversations.reduce((groups, conv) => {
    const projectId = (conv as any).projectId as string | null | undefined;
    const title = (conv as any).projectTitle as string | null | undefined;
    const groupKey = projectId === "personal" ? "personal" : projectId ? `project:${projectId}` : "unassigned";
    const label = projectId === "personal"
      ? t("sidebar.personalProject")
      : projectId && !title
        ? t("sidebar.projectUnavailable")
        : title || t("sidebar.unassignedProject");
    const group = groups.get(groupKey) ?? { label, conversations: [] as typeof conversations };
    group.conversations.push(conv);
    groups.set(groupKey, group);
    return groups;
  }, new Map<string, { label: string; conversations: typeof conversations }>());

  // ==================== TRASH VIEW ====================
  if (showTrash) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-[var(--color-background-surface)]">
        <div className="flex min-h-14 items-center justify-between border-b border-[var(--color-border)] px-3 py-2">
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setShowTrash(false);
                exitSelectMode();
              }}
              className="h-8 w-8 p-0"
            >
              <X className="h-4 w-4" />
            </Button>
            <h2 className="text-lg font-semibold">Trash</h2>
          </div>
          {trashedConversations.length > 0 && (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => setEmptyTrashDialogOpen(true)}
              className="gap-1 h-8 text-xs"
            >
              Empty Trash
            </Button>
          )}
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="p-2">
            {trashLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : trashedConversations.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                Trash is empty
              </div>
            ) : (
              <div className="space-y-1">
                <p className="px-2 text-xs text-muted-foreground mb-3">
                  Items are permanently deleted after 30 days.
                </p>
                {trashedConversations.map(conv => (
                  <div
                    key={conv.id}
                    className="group flex min-h-11 items-center gap-2 rounded-[var(--radius-element)] px-3 py-2 hover:bg-[var(--color-overlay-hover)]"
                  >
                    <div className="flex-1 min-w-0">
                      <span className="truncate text-sm font-medium text-muted-foreground block">
                        {conv.title}
                      </span>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>{conv.messageCount} messages</span>
                        <span>·</span>
                        <span className="text-orange-500">
                          {formatDaysLeft((conv as any).trashedAt)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 text-primary hover:text-primary"
                        onClick={() => restoreMutation.mutate({ id: conv.id })}
                        title="Restore"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                        onClick={() =>
                          permanentDeleteMutation.mutate({ id: conv.id })
                        }
                        title="Delete permanently"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </ScrollArea>

        <AlertDialog
          open={emptyTrashDialogOpen}
          onOpenChange={setEmptyTrashDialogOpen}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Empty trash?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete all {trashedConversations.length}{" "}
                conversation{trashedConversations.length !== 1 ? "s" : ""} in
                the trash. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => emptyTrashMutation.mutate()}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={emptyTrashMutation.isPending}
              >
                {emptyTrashMutation.isPending && (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                )}
                Empty Trash
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }

  // ==================== NORMAL VIEW ====================
  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--color-background-surface)]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--color-border)] p-3">
        {selectMode ? (
          <>
            <span className="text-sm font-medium">
              {t("sidebar.selected", { count: selectedIds.size })}
            </span>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (selectedIds.size === conversations.length)
                    setSelectedIds(new Set());
                  else setSelectedIds(new Set(conversations.map(c => c.id)));
                }}
                className="text-xs h-8"
              >
                {selectedIds.size === conversations.length
                  ? t("sidebar.selectNone")
                  : t("sidebar.selectAll")}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setBulkDeleteDialogOpen(true)}
                disabled={selectedIds.size === 0}
                className="gap-1 h-8"
              >
                <Trash2 className="h-3 w-3" />
                Delete
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={exitSelectMode}
                className="h-8 w-8 p-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="w-full space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">{t("sidebar.title")}</h2>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectMode(true)}
                  className="h-8 gap-1 px-2"
                  title={t("sidebar.select")}
                  type="button"
                >
                  <CheckSquare className="h-4 w-4" />
                  <span className="text-xs">{t("sidebar.select")}</span>
                </Button>
              </div>
              <div className="rounded-[var(--radius-container)] border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[var(--color-text-secondary)]">
                  {t("sidebar.startHere")}
                </p>
                <p className="mt-1 text-xs leading-5 text-[var(--color-text-secondary)]">
                  {t("sidebar.startHint")}
                </p>
                <div className="mt-3 grid gap-2">
                  <Button
                    size="sm"
                    onClick={onNewChat}
                    className="w-full justify-start gap-2"
                    type="button"
                  >
                    <MessageSquarePlus className="h-4 w-4" />
                    {t("startNewChat")}
                  </Button>
                  {onNewPersonalChat ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={onNewPersonalChat}
                      className="w-full justify-start gap-2"
                      title={t("sidebar.personalChatHint")}
                      type="button"
                    >
                      <Lock className="h-4 w-4" />
                      {t("startPersonalChat")}
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <RunnerPairingLink canCreate={canManageRunnerPairing} />

      {/* Search */}
      <div className="border-b border-[var(--color-border)] p-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label={t("sidebar.search")}
            placeholder={t("sidebar.search")}
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-8"
          />
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1" role="group" aria-label={t("sidebar.navigationView")}>
          <Button type="button" size="sm" variant={sidebarView === "sessions" ? "secondary" : "ghost"} aria-pressed={sidebarView === "sessions"} onClick={() => setSidebarView("sessions")}>
            {t("sidebar.sessionsView")}
          </Button>
          <Button type="button" size="sm" variant={sidebarView === "threads" ? "secondary" : "ghost"} aria-pressed={sidebarView === "threads"} onClick={() => setSidebarView("threads")}>
            {t("sidebar.threadsView")}
          </Button>
        </div>
        <p className="mt-2 px-1 text-xs text-muted-foreground">
          {t(sidebarView === "sessions" ? "sidebar.sessionsHint" : "sidebar.threadsHint")}
        </p>
      </div>

      {/* Conversation List */}
      {sidebarView === "threads" && !showTrash ? (
        <ScrollArea className="min-h-0 flex-1">
          <ThreadOverviewSidebarPanel
            search={search}
            selectedConversationId={selectedConversationId}
            selectedThreadId={selectedThreadId}
            onOpenThread={(conversationId, threadId) => {
              onSelectThread?.(conversationId, threadId);
              if (!onSelectThread) onSelectConversation(conversationId);
            }}
          />
        </ScrollArea>
      ) : <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="p-2">
          {conversationsError ? (
            <>
              <p className="text-sm text-destructive" role="alert">
                {t("sidebar.sessionsUnavailable")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refetchConversations()}
                disabled={isRefreshingConversations}
              >
                {isRefreshingConversations ? t("sidebar.refreshingSessions") : t("sidebar.retrySessions")}
              </Button>
            </>
          ) : null}
          {isLoading && conversations.length === 0 ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : conversationsError && conversations.length === 0 ? null : conversations.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              {search ? "No chats found" : "No conversations yet"}
            </div>
          ) : (
            Array.from(groupedConversations.entries()).map(([projectKey, group]) => (
              <section key={projectKey} className="mb-4" aria-label={group.label}>
                <div className="mb-2 px-2 text-xs font-medium text-muted-foreground">
                  <span>{group.label}</span>
                  <span className="ml-2" aria-label={t("sidebar.sessionCount", { count: group.conversations.length })}>{group.conversations.length}</span>
                </div>
                <div className="space-y-1">
                  {group.conversations.map(conv => (
                    <article
                      key={conv.id}
                      className={cn(
                        "group flex min-h-11 items-center gap-2 rounded-[var(--radius-element)] px-2 py-1 transition-colors",
                        selectMode && selectedIds.has(conv.id)
                          ? "bg-destructive/10"
                          : selectedConversationId === conv.id
                            ? "bg-[var(--color-accent-muted)] text-[var(--color-text-accent)]"
                            : "hover:bg-[var(--color-overlay-hover)] focus-within:bg-[var(--color-overlay-hover)]"
                      )}
                    >
                      {selectMode && (
                        <Checkbox
                          checked={selectedIds.has(conv.id)}
                          aria-label={t("sidebar.selectChat", { title: conv.title })}
                          onCheckedChange={() => toggleSelect(conv.id)}
                          className="shrink-0"
                        />
                      )}
                      {editingId === conv.id ? (
                        <label className="flex min-w-0 flex-1 items-center gap-2 px-1 py-1">
                          {conv.isPinned && (
                            <Pin
                              className="h-3 w-3 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                          )}
                          <span className="sr-only">
                            {t("sidebar.renameChat", { title: conv.title })}
                          </span>
                          <Input
                            value={editingTitle}
                            onChange={e => setEditingTitle(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === "Enter") submitRename();
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            onBlur={submitRename}
                            className="h-6 px-1 py-0 text-sm"
                            autoFocus
                          />
                        </label>
                      ) : (
                        <button
                          type="button"
                          aria-label={selectMode
                            ? t("sidebar.selectChat", { title: conv.title })
                            : t("sidebar.openChat", { title: conv.title })}
                          aria-current={!selectMode && selectedConversationId === conv.id ? "page" : undefined}
                          aria-pressed={selectMode ? selectedIds.has(conv.id) : undefined}
                          onClick={() => {
                            if (selectMode) toggleSelect(conv.id);
                            else onSelectConversation(conv.id);
                          }}
                          onDoubleClick={event => {
                            if (selectMode) return;
                            event.preventDefault();
                            startRename(conv.id, conv.title);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-element)] px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {conv.isPinned && (
                            <Pin className="h-3 w-3 shrink-0 text-muted-foreground" />
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">
                              {conv.title}
                            </span>
                            <span className="flex items-center gap-2 text-xs text-muted-foreground">
                              <span>{conv.messageCount} messages</span>
                              {(conv as any).projectId && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <ConversationScopeBadge
                                    projectId={(conv as any).projectId}
                                    projectTitle={(conv as any).projectTitle}
                                    className="h-4 px-1.5"
                                  />
                                </>
                              )}
                              {conv.totalCreditsUsed && Number(conv.totalCreditsUsed) > 0 ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{Number(conv.totalCreditsUsed).toFixed(2)} credits</span>
                                </>
                              ) : null}
                            </span>
                          </span>
                        </button>
                      )}

                      {!selectMode && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("sidebar.chatActions", { title: conv.title })}
                              className="h-8 w-8 shrink-0 p-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => startRename(conv.id, conv.title)}
                            >
                              <Edit2 className="mr-2 h-4 w-4" />
                              Rename
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handlePin(conv.id, conv.isPinned)}
                            >
                              <Pin className="mr-2 h-4 w-4" />
                              {conv.isPinned ? "Unpin" : "Pin"}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleArchive(conv.id)}
                            >
                              <Archive className="mr-2 h-4 w-4" />
                              Archive
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleDelete(conv.id)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              Move to Trash
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            ))
          )}
          {!isLoading && hasNextPage && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="my-2 w-full gap-2 text-xs text-muted-foreground"
              onClick={() => void fetchNextPage()}
              disabled={isFetchingNextPage}
            >
              {isFetchingNextPage && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              {isFetchingNextPage
                ? t("sidebar.loadingOlder")
                : t("sidebar.loadOlder")}
            </Button>
          )}
        </div>
        {selectedConversationId ? (
          <section className="border-t border-[var(--color-border)] px-3 py-3" aria-label={t("threads.title")}>
            <header className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("threads.title")}</h3>
              {onSelectThread ? (
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={createThread} disabled={createThreadMutation.isPending}>
                  {createThreadMutation.isPending ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <MessageSquarePlus className="mr-1 h-3 w-3" />}
                  {t("threads.new")}
                </Button>
              ) : null}
            </header>
            {threadsQuery.error ? (
              <section className="flex flex-wrap items-center gap-2" role="alert">
                <p className="text-xs text-muted-foreground">{t("threads.unavailable")}</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={threadsQuery.isFetching}
                  onClick={() => void threadsQuery.refetch()}
                >
                  {threadsQuery.isFetching ? t("threads.refreshing") : t("threads.retryOverview")}
                </Button>
              </section>
            ) : null}
            {threadsQuery.isLoading ? <p className="text-xs text-muted-foreground" role="status">{t("threads.loading")}</p> : null}
            <ol className="space-y-1">
              {(threadsQuery.data?.threads ?? []).map(thread => (
                <li key={thread.threadId ?? "main"}>
                  <button
                    type="button"
                    aria-current={selectedThreadId === thread.threadId ? "page" : undefined}
                    onClick={() => onSelectThread?.(selectedConversationId, thread.threadId)}
                    className={cn("flex min-h-9 w-full items-center justify-between gap-2 rounded-[var(--radius-element)] px-2 py-1 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", selectedThreadId === thread.threadId ? "bg-[var(--color-accent-muted)] text-[var(--color-text-accent)]" : "hover:bg-[var(--color-overlay-hover)]")}
                  >
                    <span className="min-w-0 truncate">{thread.threadId ? thread.title : t("threads.main")}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{t(`threads.status.${thread.status}`)}</span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>}

      {/* Team Rooms Section */}
      {onOpenTeamRoom && (
        <TeamRoomsSidebarSection onOpenTeamRoom={onOpenTeamRoom} />
      )}

      {/* Footer */}
      <div className="space-y-1 border-t border-[var(--color-border)] p-2">
        {!selectMode && emptyCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full gap-2 text-xs text-muted-foreground hover:text-destructive"
            onClick={() => setCleanupDialogOpen(true)}
          >
            <Trash2 className="h-3 w-3" />
            {`Delete empty chats (${emptyCount})`}
          </Button>
        )}
        {!selectMode && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full gap-2 text-xs text-muted-foreground"
            onClick={() => setShowTrash(true)}
          >
            <Trash className="h-3 w-3" />
            {t("sidebar.trash")}
          </Button>
        )}
      </div>

      {/* Move to Trash Dialog (single) */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move to trash?</AlertDialogTitle>
            <AlertDialogDescription>
              This conversation will be moved to trash. You can restore it
              within 30 days.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Move to Trash
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Cleanup Empty Chats Dialog */}
      <AlertDialog open={cleanupDialogOpen} onOpenChange={setCleanupDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete empty chats?</AlertDialogTitle>
            <AlertDialogDescription>
              This will move {emptyCount} conversation
              {emptyCount !== 1 ? "s" : ""} with 0 messages to trash.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteEmptyMutation.mutate()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteEmptyMutation.isPending}
            >
              {deleteEmptyMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              )}
              Move to Trash
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Move to Trash Dialog */}
      <AlertDialog
        open={bulkDeleteDialogOpen}
        onOpenChange={setBulkDeleteDialogOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Move {selectedIds.size} chat{selectedIds.size !== 1 ? "s" : ""} to
              trash?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Selected conversations will be moved to trash. You can restore
              them within 30 days.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                deleteMultipleMutation.mutate({ ids: Array.from(selectedIds) })
              }
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteMultipleMutation.isPending}
            >
              {deleteMultipleMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              )}
              Move to Trash
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Collapsible sidebar section showing recent team rooms */
function TeamRoomsSidebarSection({
  onOpenTeamRoom,
}: {
  onOpenTeamRoom: (roomId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { data: teamsData } = trpc.team.list.useQuery(undefined, {
    enabled: expanded,
  });

  return (
    <div className="border-t border-[var(--color-border)]">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex min-h-11 w-full items-center justify-between px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-[var(--color-overlay-hover)] hover:text-foreground"
      >
        <div className="flex items-center gap-2">
          <UsersRound className="h-4 w-4" />
          Team Rooms
        </div>
        <ChevronDown
          className={cn(
            "h-4 w-4 transition-transform",
            expanded && "rotate-180"
          )}
        />
      </button>
      {expanded && (
        <div className="px-2 pb-2">
          {!teamsData || teamsData.length === 0 ? (
            <div className="px-2 py-3 text-center text-xs text-muted-foreground">
              No teams yet
            </div>
          ) : (
            <div className="space-y-0.5">
              {teamsData.slice(0, 10).map((team: any) => (
                <button
                  key={team.id ?? team.teamId}
                  onClick={() => onOpenTeamRoom(team.id ?? team.teamId)}
                  className="flex min-h-10 w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm hover:bg-accent"
                >
                  <UsersRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{team.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
