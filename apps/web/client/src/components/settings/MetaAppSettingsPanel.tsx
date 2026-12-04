import { useState } from "react";

import { trpc } from "@/lib/trpc";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { MetaAppProfiles } from "@/components/social/MetaAppProfiles";
import type { MetaAppProfile } from "@/components/social/MetaAppProfiles";

type MetaAppProfileDraft = {
  label: string;
  appId: string;
  appSecret: string;
  webhookVerifyToken: string;
  loginConfigId: string;
  graphApiVersion: string;
  threadsAppId: string;
  threadsAppSecret: string;
};

export function MetaAppSettingsPanel() {
  const { t } = useScopedTranslation("social");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const appsQuery = trpc.metaChannels.listMetaApps.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const utils = trpc.useUtils();
  const saveMutation = trpc.metaChannels.saveMetaApp.useMutation({
    gcTime: 0,
  });

  const save = async (draft: MetaAppProfileDraft) => {
    const saved = await saveMutation.mutateAsync({
      ...draft,
      loginConfigId: draft.loginConfigId || undefined,
      threadsAppId: draft.threadsAppId || undefined,
      threadsAppSecret: draft.threadsAppSecret || undefined,
    });
    await utils.metaChannels.listMetaApps.invalidate();
    if (saved.id) setSelectedId(saved.id);
    saveMutation.reset();
  };

  return (
    <MetaAppProfiles
      apps={(appsQuery.data?.apps ?? []) as MetaAppProfile[]}
      selectedId={selectedId}
      showPlatformProfile={false}
      onSelect={setSelectedId}
      onSave={save}
      saving={saveMutation.isPending}
      t={t}
    />
  );
}
