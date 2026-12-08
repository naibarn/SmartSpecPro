import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";

export type MetaAppProfile = {
  id: string;
  label: string;
  appId: string;
  loginConfigId: string | null;
  graphApiVersion: string;
  redirectUri: string;
  webhookCallbackUrl: string;
  threadsRedirectUri?: string;
};

type MetaAppProfileDraft = {
  label: string;
  appId: string;
  appSecret: string;
  webhookVerifyToken: string;
  loginConfigId: string;
  graphApiVersion: string;
};

const emptyDraft = (): MetaAppProfileDraft => ({
  label: "",
  appId: "",
  appSecret: "",
  webhookVerifyToken: "",
  loginConfigId: "",
  graphApiVersion: "v25.0",
});

function profileDraft(
  profile: MetaAppProfile | undefined
): MetaAppProfileDraft {
  if (!profile) return emptyDraft();
  return {
    label: profile.label,
    appId: profile.appId,
    appSecret: "",
    webhookVerifyToken: "",
    loginConfigId: profile.loginConfigId ?? "",
    graphApiVersion: profile.graphApiVersion,
  };
}

export function MetaAppProfiles({
  apps,
  selectedId,
  showPlatformProfile,
  onSelect,
  onSave,
  saving,
  t,
}: {
  apps: MetaAppProfile[];
  selectedId: string | null;
  showPlatformProfile: boolean;
  onSelect: (id: string | null) => void;
  onSave: (draft: MetaAppProfileDraft) => Promise<void>;
  saving: boolean;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const selected = apps.find(app => app.id === selectedId);
  const [draft, setDraft] = useState<MetaAppProfileDraft>(() =>
    profileDraft(selected)
  );
  const [error, setError] = useState<string | null>(null);
  const [showVerifyToken, setShowVerifyToken] = useState(false);
  const [verifyTokenNotice, setVerifyTokenNotice] = useState<string | null>(
    null
  );

  useEffect(() => {
    setDraft(profileDraft(selected));
    setError(null);
    setShowVerifyToken(false);
    setVerifyTokenNotice(null);
  }, [
    selectedId,
    selected?.appId,
    selected?.graphApiVersion,
    selected?.id,
    selected?.label,
    selected?.loginConfigId,
  ]);

  const update = (key: keyof MetaAppProfileDraft, value: string) => {
    setDraft(current => ({ ...current, [key]: value }));
    setError(null);
    setVerifyTokenNotice(null);
  };
  const save = async () => {
    if (!draft.webhookVerifyToken.trim()) {
      setError(t("channels.metaApps.validation.verifyTokenRequired"));
      return;
    }
    if (
      !draft.label.trim() ||
      !draft.appId.trim() ||
      !draft.appSecret.trim() ||
      !draft.graphApiVersion.trim()
    ) {
      setError(t("channels.metaApps.validation.required"));
      return;
    }
    try {
      await onSave({
        ...draft,
        label: draft.label.trim(),
        appId: draft.appId.trim(),
        appSecret: draft.appSecret.trim(),
        webhookVerifyToken: draft.webhookVerifyToken.trim(),
        loginConfigId: draft.loginConfigId.trim(),
        graphApiVersion: draft.graphApiVersion.trim(),
      });
      setDraft(current => ({
        ...current,
        appSecret: "",
        webhookVerifyToken: "",
      }));
      setShowVerifyToken(false);
      setVerifyTokenNotice(null);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : t("channels.metaApps.validation.saveFailed")
      );
    }
  };
  const copy = async (value: string) => {
    await navigator.clipboard?.writeText(value);
  };
  const generateVerifyToken = async () => {
    const randomBytes = crypto.getRandomValues(new Uint8Array(32));
    const token = Array.from(randomBytes, byte =>
      byte.toString(16).padStart(2, "0")
    ).join("");
    setDraft(current => ({ ...current, webhookVerifyToken: token }));
    setError(null);

    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(token);
      setShowVerifyToken(false);
      setVerifyTokenNotice(
        t("channels.metaApps.fields.verifyTokenGeneratedAndCopied")
      );
    } catch {
      setShowVerifyToken(true);
      setVerifyTokenNotice(
        t("channels.metaApps.fields.verifyTokenGeneratedCopyManually")
      );
    }
  };

  const options = [
    ...(showPlatformProfile
      ? [{ value: "platform", label: t("channels.metaApps.platformProfile") }]
      : []),
    ...apps.map(app => ({
      value: app.id,
      label: app.label,
      description: app.appId,
    })),
  ];

  return (
    <Card elevation="low">
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={4}>{t("channels.metaApps.title")}</Heading>
          <Text type="supporting">{t("channels.metaApps.description")}</Text>
        </VStack>
        <VStack gap={2}>
          <Heading level={5}>
            {t("channels.metaApps.creationGuide.title")}
          </Heading>
          <Link
            href="https://developers.facebook.com/apps/"
            isExternalLink
            type="supporting"
          >
            {t("channels.metaApps.openMeta")}
          </Link>
          <List listStyle="decimal">
            <ListItem
              label={
                <Text>{t("channels.metaApps.creationGuide.create.label")}</Text>
              }
              description={
                <Text type="supporting">
                  {t("channels.metaApps.creationGuide.create.description")}
                </Text>
              }
            />
            <ListItem
              label={
                <Text>
                  {t("channels.metaApps.creationGuide.credentials.label")}
                </Text>
              }
              description={
                <Text type="supporting">
                  {t("channels.metaApps.creationGuide.credentials.description")}
                </Text>
              }
            />
            <ListItem
              label={
                <Text>
                  {t("channels.metaApps.creationGuide.profile.label")}
                </Text>
              }
              description={
                <Text type="supporting">
                  {t("channels.metaApps.creationGuide.profile.description")}
                </Text>
              }
            />
            <ListItem
              label={
                <Text>
                  {t("channels.metaApps.creationGuide.callbacks.label")}
                </Text>
              }
              description={
                <Text type="supporting">
                  {t("channels.metaApps.creationGuide.callbacks.description")}
                </Text>
              }
            />
          </List>
        </VStack>
        <HStack gap={2} wrap="wrap" vAlign="end">
          <Selector
            label={t("channels.metaApps.selector")}
            options={options}
            placeholder={t("channels.metaApps.newProfile")}
            value={selectedId ?? (showPlatformProfile ? "platform" : "")}
            onChange={value => onSelect(value === "platform" ? null : value)}
            width="100%"
          />
          <Button
            label={t("channels.metaApps.add")}
            variant="secondary"
            onClick={() => onSelect("new")}
          />
        </HStack>
        {selectedId === "new" || selected ? (
          <form
            onSubmit={event => {
              event.preventDefault();
              void save();
            }}
          >
            <FormLayout direction="vertical" defaultOptionality="required">
              <TextInput
                label={t("channels.metaApps.fields.label")}
                value={draft.label}
                onChange={value => update("label", value)}
                isRequired
              />
              <TextInput
                label={t("channels.metaApps.fields.appId")}
                value={draft.appId}
                onChange={value => update("appId", value)}
                autoCapitalize="off"
                hasAutoCorrect={false}
                isReadOnly={Boolean(selected)}
                isRequired
              />
              <TextInput
                label={t("channels.metaApps.fields.appSecret")}
                value={draft.appSecret}
                onChange={value => update("appSecret", value)}
                type="password"
                autoComplete="new-password"
                description={t("channels.metaApps.fields.secretDescription")}
                isRequired
              />
              <TextInput
                label={t("channels.metaApps.fields.verifyToken")}
                value={draft.webhookVerifyToken}
                onChange={value => update("webhookVerifyToken", value)}
                type={showVerifyToken ? "text" : "password"}
                autoComplete="new-password"
                description={t(
                  "channels.metaApps.fields.verifyTokenDescription"
                )}
                status={
                  error && !draft.webhookVerifyToken.trim()
                    ? { type: "error", message: error }
                    : undefined
                }
                isRequired
              />
              <HStack gap={2} wrap="wrap">
                <Button
                  label={t("channels.metaApps.fields.generateVerifyToken")}
                  variant="secondary"
                  type="button"
                  isDisabled={saving}
                  onClick={() => void generateVerifyToken()}
                />
                {draft.webhookVerifyToken ? (
                  <Button
                    label={
                      showVerifyToken
                        ? t("channels.metaApps.fields.hideVerifyToken")
                        : t("channels.metaApps.fields.showVerifyToken")
                    }
                    variant="ghost"
                    type="button"
                    isDisabled={saving}
                    onClick={() => setShowVerifyToken(value => !value)}
                  />
                ) : null}
              </HStack>
              {verifyTokenNotice ? (
                <Text type="supporting">{verifyTokenNotice}</Text>
              ) : null}
              <TextInput
                label={t("channels.metaApps.fields.loginConfigId")}
                value={draft.loginConfigId}
                onChange={value => update("loginConfigId", value)}
                isOptional
              />
              <TextInput
                label={t("channels.metaApps.fields.graphApiVersion")}
                value={draft.graphApiVersion}
                onChange={value => update("graphApiVersion", value)}
                isRequired
              />
              {error && draft.webhookVerifyToken.trim() ? (
                <Text type="supporting">{error}</Text>
              ) : null}
              <Button
                label={
                  selected
                    ? t("channels.metaApps.update")
                    : t("channels.metaApps.save")
                }
                type="submit"
                variant="primary"
                isLoading={saving}
              />
            </FormLayout>
          </form>
        ) : null}
        {selected ? (
          <VStack gap={2}>
            <Text type="supporting">
              {t("channels.metaApps.configureCallbacks")}
            </Text>
            <TextInput
              label={t("channels.metaApps.redirectUri")}
              value={selected.redirectUri}
              onChange={() => undefined}
              isReadOnly
              width="100%"
            />
            <HStack gap={2} hAlign="end">
              <Button
                label={t("channels.metaApps.copyRedirectUri")}
                variant="secondary"
                onClick={() => void copy(selected.redirectUri)}
              />
            </HStack>
            {selected.threadsRedirectUri ? (
              <>
                <TextInput
                  label="Threads OAuth Redirect URI"
                  value={selected.threadsRedirectUri ?? ""}
                  onChange={() => undefined}
                  isReadOnly
                  width="100%"
                />
                <Text type="supporting">ใช้ Meta App เดียวกัน โดยเปิด Threads API use case และเพิ่ม callback นี้ใน Threads settings</Text>
              </>
            ) : null}
            <TextInput
              label={t("channels.metaApps.webhookCallbackUrl")}
              value={selected.webhookCallbackUrl}
              onChange={() => undefined}
              isReadOnly
              width="100%"
            />
            <HStack gap={2} hAlign="end">
              <Button
                label={t("channels.metaApps.copyWebhookCallbackUrl")}
                variant="secondary"
                onClick={() => void copy(selected.webhookCallbackUrl)}
              />
            </HStack>
          </VStack>
        ) : null}
      </VStack>
    </Card>
  );
}

export function MetaAppPicker({
  apps,
  selectedId,
  showPlatformProfile,
  onSelect,
  t,
}: {
  apps: MetaAppProfile[];
  selectedId: string | null;
  showPlatformProfile: boolean;
  onSelect: (id: string | null) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const options = [
    ...(showPlatformProfile
      ? [{ value: "platform", label: t("channels.metaApps.platformProfile") }]
      : []),
    ...apps.map(app => ({
      value: app.id,
      label: app.label,
      description: app.appId,
    })),
  ];

  return (
    <Card elevation="low">
      <VStack gap={3}>
        <Heading level={4}>{t("channels.metaApps.connectionTitle")}</Heading>
        <Text type="supporting">
          {t("channels.metaApps.connectionDescription")}
        </Text>
        <HStack gap={2} wrap="wrap" vAlign="end">
          <Selector
            label={t("channels.metaApps.selector")}
            options={options}
            placeholder={t("channels.metaApps.selectProfile")}
            value={selectedId ?? (showPlatformProfile ? "platform" : "")}
            onChange={value => onSelect(value === "platform" ? null : value)}
            width="100%"
          />
          <Link href="/settings?tab=integrations" type="supporting">
            {t("channels.metaApps.manageInSettings")}
          </Link>
        </HStack>
        {!apps.length && !showPlatformProfile ? (
          <Text type="supporting">{t("channels.metaApps.noProfiles")}</Text>
        ) : null}
      </VStack>
    </Card>
  );
}
