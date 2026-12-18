import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Section } from "@astryxdesign/core/Section";
import { Text } from "@astryxdesign/core/Text";
import { trpc } from "../../lib/trpc";
import { useScopedTranslation } from "../../i18n/useScopedTranslation";

type ProviderSchedulerAdminSettings = {
  kie_ai: { submissionWindowMax: number; providerMaxConcurrent: number; userMaxConcurrent: number };
  openrouter: { submissionWindowMax: number; dailyWindowMax: number; providerMaxConcurrent: number; userMaxConcurrent: number };
};

const DEFAULT_SETTINGS: ProviderSchedulerAdminSettings = {
  kie_ai: { submissionWindowMax: 16, providerMaxConcurrent: 50, userMaxConcurrent: 8 },
  openrouter: { submissionWindowMax: 18, dailyWindowMax: 1_000, providerMaxConcurrent: 10, userMaxConcurrent: 5 },
};

export function AdminProviderJobLimitsPanel() {
  const { t } = useScopedTranslation("admin");
  const settingsQuery = trpc.llmProviders.getWorkerProviderAdmissionSettings.useQuery();
  const [settings, setSettings] = useState<ProviderSchedulerAdminSettings>(DEFAULT_SETTINGS);
  const [saveState, setSaveState] = useState<"idle" | "saved" | "error">("idle");

  useEffect(() => {
    if (settingsQuery.data) setSettings(settingsQuery.data);
  }, [settingsQuery.data]);

  const updateMutation = trpc.llmProviders.updateWorkerProviderAdmissionSettings.useMutation({
    onSuccess: (savedSettings) => {
      setSettings(savedSettings);
      setSaveState("saved");
    },
    onError: () => setSaveState("error"),
  });

  const updateKie = (key: keyof ProviderSchedulerAdminSettings["kie_ai"], value: number) => {
    setSettings(current => ({
      ...current,
      kie_ai: {
        ...current.kie_ai,
        [key]: value,
        ...(key === "providerMaxConcurrent" && current.kie_ai.userMaxConcurrent > value
          ? { userMaxConcurrent: value }
          : {}),
      },
    }));
    setSaveState("idle");
  };
  const updateOpenRouter = (key: keyof ProviderSchedulerAdminSettings["openrouter"], value: number) => {
    setSettings(current => ({
      ...current,
      openrouter: {
        ...current.openrouter,
        [key]: value,
        ...(key === "providerMaxConcurrent" && current.openrouter.userMaxConcurrent > value
          ? { userMaxConcurrent: value }
          : {}),
      },
    }));
    setSaveState("idle");
  };

  return (
    <Section>
      <Heading level={2}>{t("admin.llmProviders.workerLimits.title")}</Heading>
      <Text>{t("admin.llmProviders.workerLimits.description")}</Text>
      <Grid columns={{ minWidth: 240, max: 4 }} gap={3}>
        <NumberInput
          label={t("admin.llmProviders.workerLimits.kieUserConcurrency")}
          description={t("admin.llmProviders.workerLimits.runningJobsPerUser")}
          value={settings.kie_ai.userMaxConcurrent}
          onChange={value => updateKie("userMaxConcurrent", value)}
          min={1} max={settings.kie_ai.providerMaxConcurrent} isIntegerOnly
        />
        <NumberInput
          label={t("admin.llmProviders.workerLimits.kieProviderConcurrency")}
          description={t("admin.llmProviders.workerLimits.totalRunningJobs")}
          value={settings.kie_ai.providerMaxConcurrent}
          onChange={value => updateKie("providerMaxConcurrent", value)}
          min={1} max={100} isIntegerOnly
        />
        <NumberInput
          label={t("admin.llmProviders.workerLimits.kieSubmissionRate")}
          description={t("admin.llmProviders.workerLimits.kieWindow")}
          value={settings.kie_ai.submissionWindowMax}
          onChange={value => updateKie("submissionWindowMax", value)}
          min={1} max={16} isIntegerOnly
        />
        <NumberInput
          label={t("admin.llmProviders.workerLimits.openrouterUserConcurrency")}
          description={t("admin.llmProviders.workerLimits.runningJobsPerUser")}
          value={settings.openrouter.userMaxConcurrent}
          onChange={value => updateOpenRouter("userMaxConcurrent", value)}
          min={1} max={settings.openrouter.providerMaxConcurrent} isIntegerOnly
        />
        <NumberInput
          label={t("admin.llmProviders.workerLimits.openrouterProviderConcurrency")}
          description={t("admin.llmProviders.workerLimits.totalRunningJobs")}
          value={settings.openrouter.providerMaxConcurrent}
          onChange={value => updateOpenRouter("providerMaxConcurrent", value)}
          min={1} max={10} isIntegerOnly
        />
        <NumberInput
          label={t("admin.llmProviders.workerLimits.openrouterSubmissionRate")}
          description={t("admin.llmProviders.workerLimits.openrouterWindow")}
          value={settings.openrouter.submissionWindowMax}
          onChange={value => updateOpenRouter("submissionWindowMax", value)}
          min={1} max={18} isIntegerOnly
        />
        <NumberInput
          label={t("admin.llmProviders.workerLimits.openrouterDailyLimit")}
          description={t("admin.llmProviders.workerLimits.openrouterDailyDescription")}
          value={settings.openrouter.dailyWindowMax}
          onChange={value => updateOpenRouter("dailyWindowMax", value)}
          min={1} max={1_000} isIntegerOnly
        />
      </Grid>
      <Button
        onClick={() => updateMutation.mutate(settings)}
        disabled={settingsQuery.isLoading || settingsQuery.isError || updateMutation.isPending}
      >
        {updateMutation.isPending
          ? t("admin.llmProviders.workerLimits.saving")
          : t("admin.llmProviders.workerLimits.save")}
      </Button>
      {saveState === "saved" && <Text>{t("admin.llmProviders.workerLimits.saved")}</Text>}
      {saveState === "error" && <Text>{t("admin.llmProviders.workerLimits.saveFailed")}</Text>}
      {settingsQuery.isError && <Text>{t("admin.llmProviders.workerLimits.loadFailed")}</Text>}
    </Section>
  );
}
