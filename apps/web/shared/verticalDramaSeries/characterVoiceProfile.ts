/**
 * Character-level voice direction for screenplay/video prompt authoring.
 * This is intentionally descriptive and independent from a provider's
 * catalog voice ID or TTS model configuration.
 */

export const CHARACTER_VOICE_PROFILE_MAX_LENGTH = 1_000;

export type CharacterVoiceProfileInput = {
  name?: string | null;
  role?: string | null;
  roleTier?: string | null;
  ageRange?: string | null;
  data?: unknown;
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function ageDescription(input: CharacterVoiceProfileInput, data: Record<string, unknown>): {
  description: string;
  senior: boolean;
  youngAdult: boolean;
  minor: boolean;
} {
  const visualBible = asRecord(data.visualBible);
  const designDna = asRecord(visualBible?.designDna) ?? asRecord(data.designDna);
  const promptProfile = asRecord(data.characterPromptProfile) ?? asRecord(visualBible?.characterPromptProfile);
  const identity = asRecord(promptProfile?.character_identity);
  const ageBand = text(promptProfile?.age_band).toLocaleLowerCase();
  const structuredAge = typeof identity?.age === "number"
    ? identity.age
    : undefined;
  const source = [
    input.ageRange,
    data.ageRange,
    visualBible?.ageRange,
    designDna?.ageRange,
    identity?.ageRange,
    structuredAge === undefined ? "" : `ประมาณ ${structuredAge} ปี`,
    data.ageStage,
  ].map(text).find(Boolean) ?? "";
  const profileDescription = text(data.description) || text(identity?.description);
  const normalized = `${source} ${profileDescription} ${text(data.ageStage)} ${ageBand}`
    .normalize("NFKC")
    .toLocaleLowerCase();
  const explicitAges = Array.from(
    normalized.matchAll(/(?:อายุ\s*|age\s*)?(\d{1,3})\s*(?:ปี|years?(?:\s+old)?|[- ]year[- ]old)/g),
    match => Number(match[1])
  );
  const sourceAges = explicitAges.length
    ? explicitAges
    : Array.from(source.matchAll(/\d{1,3}/g), match => Number(match[0]));
  const ages = (structuredAge === undefined ? sourceAges : [structuredAge])
    .filter(age => age > 0 && age < 120);
  const maxAge = ages.length ? Math.max(...ages) : undefined;
  const minAge = ages.length ? Math.min(...ages) : undefined;
  const senior = /สูงวัย|สูงอายุ|ผู้สูงอายุ|elder|senior|retired|older_adult/.test(normalized) || (minAge !== undefined && minAge >= 55);
  const youngAdult = /วัยหนุ่มสาว|young adult|university_student|adult_18_24|adult_25_34/.test(normalized) || (maxAge !== undefined && maxAge < 36 && maxAge >= 18);
  const minor = /เด็ก|วัยรุ่น|เยาวชน|ผู้เยาว์|child|minor|teen|teenager|early_childhood|school_age|child_6_12|teen_13_17/.test(normalized) || (minAge !== undefined && minAge < 18);

  const ageBandDescription: Record<string, string> = {
    child_6_12: "6–12 ปี",
    teen_13_17: "13–17 ปี",
    adult_18_24: "18–24 ปี",
    adult_25_34: "25–34 ปี",
    adult_35_plus: "35 ปีขึ้นไป",
  };
  const inferredDescription = source || (ages.length
    ? ages.length > 1
      ? `${minAge}–${maxAge} ปี`
      : `ประมาณ ${minAge} ปี`
    : ageBandDescription[ageBand]
      ? ageBandDescription[ageBand]
    : senior
      ? "สูงวัย"
      : minor
        ? "วัยรุ่น"
        : youngAdult
          ? "วัยผู้ใหญ่ตอนต้น"
          : "");
  return {
    description: inferredDescription,
    senior,
    youngAdult,
    minor,
  };
}

function genderDescription(data: Record<string, unknown>, roleTier?: string | null): "ผู้หญิง" | "ผู้ชาย" | undefined {
  const visualBible = asRecord(data.visualBible);
  const promptProfile = asRecord(data.characterPromptProfile) ?? asRecord(visualBible?.characterPromptProfile);
  const designDna = asRecord(visualBible?.designDna) ?? asRecord(data.designDna);
  const rawGender = [
    promptProfile?.gender_presentation,
    asRecord(promptProfile?.character_identity)?.gender_presentation,
    data.gender,
    data.genderPresentation,
    designDna?.gender,
  ].map(text).find(Boolean)?.toLocaleLowerCase();
  if (rawGender === "female" || rawGender === "หญิง" || rawGender === "ผู้หญิง") return "ผู้หญิง";
  if (rawGender === "male" || rawGender === "ชาย" || rawGender === "ผู้ชาย") return "ผู้ชาย";

  const tier = text(roleTier ?? designDna?.roleTier).toLocaleLowerCase();
  if (tier.endsWith("_female")) return "ผู้หญิง";
  if (tier.endsWith("_male")) return "ผู้ชาย";
  return undefined;
}

function speechPace(profile: Record<string, unknown> | undefined): string {
  const speed = text(profile?.speakingSpeed);
  const labels: Record<string, string> = {
    slow: "พูดช้าและเว้นจังหวะ",
    measured: "พูดเนิบอย่างมีจังหวะ",
    normal: "พูดด้วยจังหวะสนทนาปกติ",
    fast: "พูดเร็วขึ้นเล็กน้อย",
    rapid_fire: "พูดเร็วและต่อเนื่อง",
  };
  return labels[speed] ?? "พูดชัดและเป็นธรรมชาติ";
}

/** Build a stable Thai voice profile from the character's age and story profile. */
export function buildCharacterVoiceProfile(input: CharacterVoiceProfileInput): string {
  const data = asRecord(input.data) ?? {};
  const visualBible = asRecord(data.visualBible);
  const promptProfile = asRecord(data.characterPromptProfile) ?? asRecord(visualBible?.characterPromptProfile);
  const characterIdentity = asRecord(promptProfile?.character_identity);
  const speech = asRecord(data.speechProfile) ?? asRecord(asRecord(data.characterProfile)?.speechProfile);
  const personality = asRecord(data.personality) ?? asRecord(asRecord(data.characterProfile)?.personality);
  const age = ageDescription(input, data);
  const gender = genderDescription(data, input.roleTier);

  const identity = [
    gender ? `เสียง${gender}` : "เสียงพูด",
    age.senior
      ? "สูงวัย"
      : age.youngAdult
        ? "วัยผู้ใหญ่ตอนต้น"
        : age.minor
          ? "เด็กหรือวัยรุ่น"
          : age.description
            ? "วัยผู้ใหญ่"
            : "",
  ].filter(Boolean).join("");
  const timbre = age.senior
    ? "โทนทุ้มต่ำ นุ่ม มีเนื้อเสียง"
    : age.youngAdult && gender === "ผู้หญิง"
      ? "โทนสูงใสและชัด"
      : gender === "ผู้ชาย"
        ? "โทนกลางค่อนต่ำ ชัดและมั่นคง"
        : gender === "ผู้หญิง"
          ? "โทนกลางค่อนสูง ฟังชัด"
          : "โทนเสียงเป็นธรรมชาติ มีเอกลักษณ์เฉพาะตัว";
  const pace = speechPace(speech);
  const emotion = text(speech?.emotionalDefault)
    || text(personality?.emotionalBaseline)
    || text(asRecord(visualBible?.characterPromptProfile)?.performanceEnergy);
  const lineFunction = text(speech?.commonLineFunction);
  const profileTraits = [
    ...(Array.isArray(personality?.keywords) ? personality.keywords : []),
    ...(Array.isArray(characterIdentity?.personality_traits)
      ? characterIdentity.personality_traits
      : []),
  ].map(text).filter(Boolean);
  const traits = Array.from(new Set(profileTraits)).slice(0, 3).join(" และ ");
  const styleContext = [
    text(input.role),
    text(data.description) || text(characterIdentity?.description),
    typeof data.personality === "string" ? text(data.personality) : "",
    Array.isArray(personality?.keywords) ? personality.keywords.map(text).join(" ") : "",
    Array.isArray(characterIdentity?.personality_traits)
      ? characterIdentity.personality_traits.map(text).join(" ")
      : "",
    emotion,
  ].join(" ").toLocaleLowerCase();
  const roleColor = /ตัวร้าย|วายร้าย|villain|เจ้าเล่ห์|เย็นชา/.test(styleContext)
    ? "คุมเสียงนิ่งและมีน้ำหนัก"
    : /สดใส|ร่าเริง|ขี้เล่น|cheerful|playful|energetic/.test(styleContext)
      ? "น้ำเสียงสดใสและมีพลัง"
      : /ขี้อาย|เก็บตัว|reserved|shy|quiet/.test(styleContext)
        ? "น้ำเสียงนุ่มและเว้นจังหวะเล็กน้อย"
        : /อบอุ่น|ใจดี|อ่อนโยน|warm|kind|gentle/.test(styleContext)
          ? "น้ำเสียงอบอุ่นและอ่อนโยน"
          : "";
  const nameSeed = Array.from(text(input.name)).reduce(
    (sum, character) => sum + character.codePointAt(0)!,
    0,
  );
  const uniqueCadence = [
    "ลงท้ายประโยคผ่อนเสียง",
    "เน้นคำสำคัญด้วยน้ำหนักเสียง",
    "เว้นจังหวะสั้น ๆ ก่อนตอบ",
    "ออกเสียงชัดและไม่ลงท้ายแข็ง",
    "พูดต่อเนื่องลื่นไหลและลงท้ายชัดเจน",
  ][nameSeed % 5]!;
  const clauses = [
    `${identity}${age.description && /\d/.test(age.description) ? ` อายุ${age.description}` : ""}`,
    timbre,
    pace,
    emotion ? `น้ำเสียง${emotion}` : roleColor || (traits ? `บุคลิกเสียงสะท้อนความ${traits}` : "ถ้อยคำชัดและไม่เร่งรีบ"),
    lineFunction
      ? `จังหวะการพูดเหมาะกับการ${lineFunction} โดย${uniqueCadence}`
      : uniqueCadence,
  ];
  return clauses.join(" ").replace(/\s+/g, " ").trim().slice(0, CHARACTER_VOICE_PROFILE_MAX_LENGTH);
}

/** Add a generated default only when the stored character has no profile. */
export function ensureCharacterVoiceProfileData(
  value: unknown,
  input: Omit<CharacterVoiceProfileInput, "data">,
): Record<string, unknown> {
  const data = { ...(asRecord(value) ?? {}) };
  if (text(data.voiceProfile)) return data;
  data.voiceProfile = buildCharacterVoiceProfile({ ...input, data });
  return data;
}

/** Return the saved descriptive profile, or undefined when none is available. */
export function readCharacterVoiceProfile(value: unknown): string | undefined {
  const profile = text(asRecord(value)?.voiceProfile);
  return profile ? profile.slice(0, CHARACTER_VOICE_PROFILE_MAX_LENGTH) : undefined;
}
