import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import en from "../../../locales/en/social.json";
import th from "../../../locales/th/social.json";
import { MetaAppProfiles } from "../MetaAppProfiles";

function renderGuide(translations: Record<string, string>) {
  return render(
    <MetaAppProfiles
      apps={[]}
      selectedId={null}
      showPlatformProfile={false}
      onSelect={vi.fn()}
      onSave={vi.fn()}
      saving={false}
      t={key => translations[key] ?? key}
    />,
  );
}

describe("MetaAppProfiles setup guide", () => {
  it("explains exact domain, OAuth, and profile-specific Page webhook setup in Thai", () => {
    renderGuide(th as Record<string, string>);

    expect(screen.getByText(th["channels.metaApps.creationGuide.domain.label"])).toBeInTheDocument();
    expect(screen.getByText(th["channels.metaApps.creationGuide.oauth.label"])).toBeInTheDocument();
    expect(screen.getByText(th["channels.metaApps.creationGuide.webhooks.label"])).toBeInTheDocument();
    expect(screen.getByText(th["channels.metaApps.creationGuide.troubleshooting.description"])).toBeInTheDocument();
    expect(th["channels.metaApps.creationGuide.troubleshooting.description"]).toContain("Unable to validate Meta App credentials");
    expect(th["channels.metaApps.creationGuide.troubleshooting.description"]).toContain("ประวัติการเผยแพร่จะแสดงตามผู้ใช้ที่เชื่อมต่อ");
    expect(th["channels.metaApps.creationGuide.troubleshooting.description"]).toContain("เป็นข้อมูล SmartAIHub ไม่ใช่ Meta App");
  });

  it("explains exact domain, OAuth, and profile-specific Page webhook setup in English", () => {
    renderGuide(en as Record<string, string>);

    expect(screen.getByText(en["channels.metaApps.creationGuide.domain.label"])).toBeInTheDocument();
    expect(screen.getByText(en["channels.metaApps.creationGuide.oauth.label"])).toBeInTheDocument();
    expect(screen.getByText(en["channels.metaApps.creationGuide.webhooks.label"])).toBeInTheDocument();
    expect(screen.getByText(en["channels.metaApps.creationGuide.troubleshooting.description"])).toBeInTheDocument();
    expect(en["channels.metaApps.creationGuide.troubleshooting.description"]).toContain("Unable to validate Meta App credentials");
    expect(en["channels.metaApps.creationGuide.troubleshooting.description"]).toContain("Publishing history is scoped");
    expect(en["channels.metaApps.creationGuide.troubleshooting.description"]).toContain("SmartAIHub data, not a Meta setting");
  });
});
