export const DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_FORMATS = [
  { id: "what_if", label: "What If", labelTh: "ถ้า...จะเกิดอะไรขึ้น" },
  { id: "how_it_works", label: "How It Works", labelTh: "ทำงานอย่างไร" },
  { id: "why_it_happens", label: "Why It Happens", labelTh: "ทำไมจึงเกิดขึ้น" },
  {
    id: "hidden_facts",
    label: "Hidden Facts",
    labelTh: "เรื่องที่หลายคนไม่รู้",
  },
  {
    id: "history_storytelling",
    label: "History Storytelling",
    labelTh: "เล่าประวัติและวิวัฒนาการ",
  },
  { id: "future_scenario", label: "Future Scenario", labelTh: "ภาพอนาคต" },
  {
    id: "scientific_explainer",
    label: "Scientific Explainer",
    labelTh: "อธิบายวิทยาศาสตร์",
  },
  {
    id: "geographic_explainer",
    label: "Geographic Explainer",
    labelTh: "อธิบายภูมิศาสตร์",
  },
  { id: "comparison", label: "Comparison", labelTh: "เปรียบเทียบ" },
  {
    id: "mystery_discovery",
    label: "Mystery & Discovery",
    labelTh: "ปริศนาและการค้นพบ",
  },
  {
    id: "technology_explained",
    label: "Technology Explained",
    labelTh: "อธิบายเทคโนโลยี",
  },
  {
    id: "process_visualization",
    label: "Process Visualization",
    labelTh: "เล่ากระบวนการด้วยภาพ",
  },
  {
    id: "myth_vs_fact",
    label: "Myth vs Fact",
    labelTh: "ความเชื่อกับข้อเท็จจริง",
  },
  {
    id: "beginner_guide",
    label: "Beginner's Guide",
    labelTh: "คู่มือฉบับเริ่มต้น",
  },
  {
    id: "common_mistakes",
    label: "Common Mistakes",
    labelTh: "ข้อผิดพลาดที่พบบ่อย",
  },
  {
    id: "decision_guide",
    label: "Decision Guide",
    labelTh: "แนวทางช่วยตัดสินใจ",
  },
] as const;

export type DocumentaryVisualExplainerKnowledgeFormat =
  (typeof DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_FORMATS)[number]["id"];

export const DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_DOMAINS = [
  {
    id: "general_knowledge",
    label: "General Knowledge",
    labelTh: "ความรู้ทั่วไปและหัวข้ออื่น ๆ",
  },
  {
    id: "science_nature",
    label: "Science & Nature",
    labelTh: "วิทยาศาสตร์และธรรมชาติ",
  },
  {
    id: "history_culture",
    label: "History & Culture",
    labelTh: "ประวัติศาสตร์และวัฒนธรรม",
  },
  {
    id: "geography_environment",
    label: "Geography & Environment",
    labelTh: "ภูมิศาสตร์และสิ่งแวดล้อม",
  },
  {
    id: "food_agriculture",
    label: "Food & Agriculture",
    labelTh: "อาหารและการเกษตร",
  },
  {
    id: "health_wellness",
    label: "Health & Wellbeing",
    labelTh: "สุขภาพและสุขภาวะ",
  },
  {
    id: "society_economy",
    label: "Society & Economy",
    labelTh: "สังคมและเศรษฐกิจ",
  },
  { id: "arts_culture", label: "Arts & Culture", labelTh: "ศิลปะและวัฒนธรรม" },
  {
    id: "education",
    label: "Education & Learning",
    labelTh: "การศึกษาและการเรียนรู้",
  },
  {
    id: "travel_places",
    label: "Travel & Places",
    labelTh: "การท่องเที่ยวและสถานที่",
  },
  { id: "work_career", label: "Work & Careers", labelTh: "การทำงานและอาชีพ" },
  { id: "parenting", label: "Parenting", labelTh: "การเลี้ยงลูก" },
  {
    id: "fashion_style",
    label: "Fashion & Clothing",
    labelTh: "การแต่งตัวและเสื้อผ้า",
  },
  {
    id: "interior_design",
    label: "Home & Interior Design",
    labelTh: "การแต่งบ้าน",
  },
  { id: "sports", label: "Sports", labelTh: "กีฬา" },
  {
    id: "exercise_fitness",
    label: "Exercise & Fitness",
    labelTh: "การออกกำลังกาย",
  },
  {
    id: "beauty_makeup",
    label: "Beauty & Makeup",
    labelTh: "ความสวยความงามและการแต่งหน้า",
  },
  { id: "self_care", label: "Self-care", labelTh: "การดูแลตัวเอง" },
  { id: "technology", label: "Technology", labelTh: "เทคโนโลยี" },
  {
    id: "artificial_intelligence",
    label: "Artificial Intelligence",
    labelTh: "AI",
  },
] as const;

export type DocumentaryVisualExplainerKnowledgeDomain =
  (typeof DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_DOMAINS)[number]["id"];

export function getDocumentaryKnowledgeFormatLabel(
  id: string,
  language: "th" | "en" = "th"
): string {
  const format = DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_FORMATS.find(
    item => item.id === id || item.label === id || item.labelTh === id
  );
  return format ? (language === "th" ? format.labelTh : format.label) : id;
}

export function getDocumentaryKnowledgeDomainLabel(
  id: string,
  language: "th" | "en" = "th"
): string {
  const domain = DOCUMENTARY_VISUAL_EXPLAINER_KNOWLEDGE_DOMAINS.find(
    item => item.id === id || item.label === id || item.labelTh === id
  );
  return domain ? (language === "th" ? domain.labelTh : domain.label) : id;
}
