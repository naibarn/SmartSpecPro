import { useState } from "react";
import type { ReactNode } from "react";
import { useLocation } from "wouter";

import { HStack } from "@astryxdesign/core/HStack";
import { Heading } from "@astryxdesign/core/Heading";
import { Section } from "@astryxdesign/core/Section";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { HelpButton } from "@/components/help";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DashboardSurface } from "@/components/dashboard";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantFeatureFlag } from "@/hooks/useTenantFeatureFlag";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { DesktopReleaseConfigPanel } from "@/features/desktop-releases/DesktopReleaseConfigPanel";
import { DesktopReleasePanel } from "@/features/desktop-releases/DesktopReleasePanel";
import { RunnerReleaseAdminPanel } from "@/features/desktop-releases/RunnerReleaseAdminPanel";
import { WorkerAppBuildPanel } from "@/features/desktop-releases/WorkerAppBuildPanel";
import { WorkerRuntimeReleasePanel } from "@/features/desktop-releases/WorkerRuntimeReleasePanel";
import {
  RunnerReleasePanel,
  type RunnerReleaseMode,
} from "@/features/runner-releases/RunnerReleasePanel";

type WorkspaceGuideProps = {
  title: string;
  summary: string;
  useWhen: string;
  steps: string[];
};

type ReleaseWorkspace = {
  value: string;
  label: string;
  guide: WorkspaceGuideProps;
  content: ReactNode;
};

function WorkspaceGuide({
  title,
  summary,
  useWhen,
  steps,
}: WorkspaceGuideProps) {
  return (
    <Section variant="muted">
      <VStack gap={2}>
        <Heading level={2}>{title}</Heading>
        <Text type="body">{summary}</Text>
        <Text type="supporting">{useWhen}</Text>
        <VStack gap={1} aria-label={`${title} steps`}>
          {steps.map((step, index) => (
            <Text key={step} type="supporting">
              {index + 1}. {step}
            </Text>
          ))}
        </VStack>
      </VStack>
    </Section>
  );
}

function AdminOnlyNotice({ children }: { children: ReactNode }) {
  return (
    <Section variant="muted">
      <Text type="supporting">{children}</Text>
    </Section>
  );
}

type RunnerWorkspaceMode = Exclude<RunnerReleaseMode, "detected"> | "publish";

function RunnerWorkspace({
  enabled,
  canPublish,
}: {
  enabled: boolean;
  canPublish: boolean;
}) {
  const { t } = useScopedTranslation(["dashboard"]);
  const [activeMode, setActiveMode] = useState<RunnerWorkspaceMode>("linux");
  const modes: Array<{
    value: RunnerWorkspaceMode;
    label: string;
    guide: WorkspaceGuideProps;
  }> = [
    {
      value: "linux",
      label: t("desktopHost.runnerModes.linux.label"),
      guide: {
        title: t("desktopHost.runnerModes.linux.title"),
        summary: t("desktopHost.runnerModes.linux.summary"),
        useWhen: t("desktopHost.runnerModes.linux.useWhen"),
        steps: [
          t("desktopHost.runnerModes.linux.step1"),
          t("desktopHost.runnerModes.linux.step2"),
          t("desktopHost.runnerModes.linux.step3"),
        ],
      },
    },
    {
      value: "windows",
      label: t("desktopHost.runnerModes.windows.label"),
      guide: {
        title: t("desktopHost.runnerModes.windows.title"),
        summary: t("desktopHost.runnerModes.windows.summary"),
        useWhen: t("desktopHost.runnerModes.windows.useWhen"),
        steps: [
          t("desktopHost.runnerModes.windows.step1"),
          t("desktopHost.runnerModes.windows.step2"),
          t("desktopHost.runnerModes.windows.step3"),
        ],
      },
    },
    {
      value: "macos",
      label: t("desktopHost.runnerModes.macos.label"),
      guide: {
        title: t("desktopHost.runnerModes.macos.title"),
        summary: t("desktopHost.runnerModes.macos.summary"),
        useWhen: t("desktopHost.runnerModes.macos.useWhen"),
        steps: [
          t("desktopHost.runnerModes.macos.step1"),
          t("desktopHost.runnerModes.macos.step2"),
          t("desktopHost.runnerModes.macos.step3"),
        ],
      },
    },
    ...(canPublish
      ? [
          {
            value: "publish" as const,
            label: t("desktopHost.runnerModes.publish.label"),
            guide: {
              title: t("desktopHost.runnerModes.publish.title"),
              summary: t("desktopHost.runnerModes.publish.summary"),
              useWhen: t("desktopHost.runnerModes.publish.useWhen"),
              steps: [
                t("desktopHost.runnerModes.publish.step1"),
                t("desktopHost.runnerModes.publish.step2"),
              ],
            },
          },
        ]
      : []),
  ];
  const selectedMode =
    modes.find(mode => mode.value === activeMode) ?? modes[0]!;

  return (
    <VStack gap={4}>
      <TabList
        value={selectedMode.value}
        onChange={value => setActiveMode(value as RunnerWorkspaceMode)}
        role="tablist"
        aria-label={t("desktopHost.runnerModes.label")}
        size="lg"
        hasDivider
        overflow="scroll"
      >
        {modes.map(mode => (
          <Tab
            key={mode.value}
            id={`runner-mode-${mode.value}`}
            value={mode.value}
            label={mode.label}
            panelId={`runner-panel-${mode.value}`}
          />
        ))}
      </TabList>
      <Section
        id={`runner-panel-${selectedMode.value}`}
        role="tabpanel"
        aria-labelledby={`runner-mode-${selectedMode.value}`}
        variant="transparent"
        padding={0}
      >
        <VStack gap={4}>
          <WorkspaceGuide {...selectedMode.guide} />
          {selectedMode.value === "publish" ? (
            <RunnerReleaseAdminPanel />
          ) : (
            <RunnerReleasePanel
              key={selectedMode.value}
              enabled={enabled}
              mode={selectedMode.value}
            />
          )}
        </VStack>
      </Section>
    </VStack>
  );
}

function roleLabel(role?: string | null) {
  if (role === "admin") return "Admin";
  if (role === "domain_admin") return "Domain admin";
  return "Team member";
}

export default function AdminDesktopHost() {
  const { t } = useScopedTranslation(["dashboard"]);
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const desktopHostEnabled = useTenantFeatureFlag("desktopHostEnabled");
  const canManageReleaseSettings = user?.role === "admin";
  const [activeWorkspace, setActiveWorkspace] = useState("runner");

  const releaseWorkspacePath =
    user?.role === "admin"
      ? "/admin/desktop-host"
      : "/domain-admin/desktop-host";
  const governancePath =
    user?.role === "admin"
      ? "/admin/desktop-host/governance"
      : "/domain-admin/desktop-host/governance";

  const workspaces: ReleaseWorkspace[] = [
    {
      value: "desktop-app",
      label: t("desktopHost.tabs.desktopApp"),
      guide: {
        title: t("desktopHost.guides.desktopApp.title"),
        summary: t("desktopHost.guides.desktopApp.summary"),
        useWhen: t("desktopHost.guides.desktopApp.useWhen"),
        steps: [
          t("desktopHost.guides.desktopApp.step1"),
          t("desktopHost.guides.desktopApp.step2"),
          t("desktopHost.guides.desktopApp.step3"),
        ],
      },
      content: (
        <DesktopReleasePanel
          variant="admin"
          enabled={Boolean(user)}
          canTriggerBuild={canManageReleaseSettings}
        />
      ),
    },
    {
      value: "worker-app",
      label: t("desktopHost.tabs.workerApp"),
      guide: {
        title: t("desktopHost.guides.workerApp.title"),
        summary: t("desktopHost.guides.workerApp.summary"),
        useWhen: t("desktopHost.guides.workerApp.useWhen"),
        steps: [
          t("desktopHost.guides.workerApp.step1"),
          t("desktopHost.guides.workerApp.step2"),
          t("desktopHost.guides.workerApp.step3"),
        ],
      },
      content: canManageReleaseSettings ? (
        <WorkerAppBuildPanel />
      ) : (
        <AdminOnlyNotice>{t("desktopHost.adminOnlyBuild")}</AdminOnlyNotice>
      ),
    },
    {
      value: "worker-runtime",
      label: t("desktopHost.tabs.workerRuntime"),
      guide: {
        title: t("desktopHost.guides.workerRuntime.title"),
        summary: t("desktopHost.guides.workerRuntime.summary"),
        useWhen: t("desktopHost.guides.workerRuntime.useWhen"),
        steps: [
          t("desktopHost.guides.workerRuntime.step1"),
          t("desktopHost.guides.workerRuntime.step2"),
          t("desktopHost.guides.workerRuntime.step3"),
        ],
      },
      content: canManageReleaseSettings ? (
        <WorkerRuntimeReleasePanel />
      ) : (
        <AdminOnlyNotice>{t("desktopHost.adminOnlyBuild")}</AdminOnlyNotice>
      ),
    },
    {
      value: "runner",
      label: t("desktopHost.tabs.runner"),
      guide: {
        title: t("desktopHost.guides.runner.title"),
        summary: t("desktopHost.guides.runner.summary"),
        useWhen: t("desktopHost.guides.runner.useWhen"),
        steps: [
          t("desktopHost.guides.runner.step1"),
          t("desktopHost.guides.runner.step2"),
          t("desktopHost.guides.runner.step3"),
        ],
      },
      content: (
        <RunnerWorkspace
          enabled={Boolean(user)}
          canPublish={canManageReleaseSettings}
        />
      ),
    },
    ...(canManageReleaseSettings
      ? [
          {
            value: "build-settings",
            label: t("desktopHost.tabs.buildSettings"),
            guide: {
              title: t("desktopHost.guides.buildSettings.title"),
              summary: t("desktopHost.guides.buildSettings.summary"),
              useWhen: t("desktopHost.guides.buildSettings.useWhen"),
              steps: [
                t("desktopHost.guides.buildSettings.step1"),
                t("desktopHost.guides.buildSettings.step2"),
                t("desktopHost.guides.buildSettings.step3"),
              ],
            },
            content: <DesktopReleaseConfigPanel enabled defaultExpanded />,
          },
        ]
      : []),
  ];
  const selectedWorkspace =
    workspaces.find(workspace => workspace.value === activeWorkspace) ??
    workspaces[0]!;

  return (
    <VStack as="main" gap={5} padding={4}>
      <DashboardSurface>
        <VStack gap={3} padding={5}>
          <VStack gap={1}>
            <Heading level={1}>{t("desktopHost.title")}</Heading>
            <Text type="supporting">{t("desktopHost.description")}</Text>
          </VStack>
          <HStack gap={2} wrap="wrap" align="center">
            <Badge variant="outline">{roleLabel(user?.role)}</Badge>
            <Badge variant="outline">
              {desktopHostEnabled
                ? t("desktopHost.status.enabled")
                : t("desktopHost.status.preview")}
            </Badge>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate("/dashboard")}
            >
              {t("desktopHost.backToDashboard")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate(governancePath)}
            >
              {t("desktopHost.openGovernance")}
            </Button>
            <HelpButton
              page={releaseWorkspacePath}
              topic="desktop-host"
              variant="outline"
              size="sm"
              label={t("desktopHost.help")}
            />
          </HStack>
        </VStack>
      </DashboardSurface>

      <Section>
        <VStack gap={4}>
          <Text type="supporting">{t("desktopHost.chooseWorkspace")}</Text>
          <TabList
            value={activeWorkspace}
            onChange={setActiveWorkspace}
            role="tablist"
            aria-label={t("desktopHost.tabs.label")}
            size="lg"
            hasDivider
            overflow="scroll"
          >
            {workspaces.map(workspace => (
              <Tab
                key={workspace.value}
                id={`tab-${workspace.value}`}
                value={workspace.value}
                label={workspace.label}
                panelId={`panel-${workspace.value}`}
              />
            ))}
          </TabList>

          <Section
            id={`panel-${selectedWorkspace.value}`}
            role="tabpanel"
            aria-labelledby={`tab-${selectedWorkspace.value}`}
            variant="transparent"
            padding={0}
          >
            <VStack gap={4}>
              <WorkspaceGuide {...selectedWorkspace.guide} />
              {selectedWorkspace.content}
            </VStack>
          </Section>
        </VStack>
      </Section>
    </VStack>
  );
}
