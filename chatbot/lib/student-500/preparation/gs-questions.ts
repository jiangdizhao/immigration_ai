import type { Student500Context } from "../contracts";
import { STUDENT_500_GS_EXTRA_SECTIONS } from "./gs-section-keys";

export const gsQuestions = [
  {
    sections: ["applicant_background", "study_employment_history"],
    en: "Current circumstances and ties",
    zh: "目前情况及联系",
  },
  {
    sections: ["course_and_reasons", "understanding_of_study"],
    en: "Why this course in Australia with this provider",
    zh: "选择澳洲、该课程及该院校的原因",
  },
  {
    sections: ["future_plans"],
    en: "How the course will benefit you",
    zh: "课程将带来的益处",
  },
  {
    sections: ["other_relevant_information"],
    en: "Other relevant information (if any)",
    zh: "其他相关信息（如有）",
  },
  {
    sections: ["additional_student_visa_history"],
    en: "Additional visa history question (where applicable)",
    zh: "额外签证历史问题（如适用）",
  },
] as const;

/** The reserved numbered annotation used by the earlier generator. Saved text is unchanged. */
export function copyReadyGsText(text: string) {
  return text.replace(/[ \t]*\(source: [0-9]+(?:,\s*[0-9]+)*\)/gu, "").trim();
}

export function gsWordCount(text: string) {
  return copyReadyGsText(text).split(/\s+/u).filter(Boolean).length;
}

export type DraftQuestionSection = {
  sectionKey: string;
  heading: string;
  text: string;
  source: string;
  factReferenceIds?: readonly string[];
  missingInformation?: readonly string[];
};

export function editableGsSections<T extends DraftQuestionSection>(
  sections: readonly T[]
) {
  return [
    ...sections,
    ...STUDENT_500_GS_EXTRA_SECTIONS.filter(
      ({ sectionKey }) =>
        !sections.some((section) => section.sectionKey === sectionKey)
    ).map(({ sectionKey, heading }) => ({
      sectionKey,
      heading,
      text: "",
      source: "missing",
      factReferenceIds: [],
      missingInformation: [],
    })),
  ];
}

export function officialGsResponseText(
  sections: readonly DraftQuestionSection[],
  context?: Partial<
    Pick<Student500Context, "applicationPlace" | "currentVisaSubclass">
  >,
  zh = false,
  wordLimit = 150,
  previousStudentVisa = false
) {
  const extraRequired =
    previousStudentVisa ||
    (context?.applicationPlace === "onshore" &&
      Boolean(
        context.currentVisaSubclass && context.currentVisaSubclass !== "500"
      ));
  const language = zh ? "zh" : "en";
  return gsQuestions
    .map((question, index) => {
      const text = question.sections
        .map((key) => {
          const section = sections.find(({ sectionKey }) => sectionKey === key);
          return section?.source === "customer_text"
            ? copyReadyGsText(section.text)
            : "";
        })
        .filter(Boolean)
        .join("\n\n");
      const words = gsWordCount(text);
      const placeholder =
        index < 3 || (index === 4 && extraRequired)
          ? zh
            ? "[尚未填写]"
            : "[Answer still needed]"
          : index === 4
            ? zh
              ? "[如曾持学生签证，或在澳洲持其他签证递交，请核对该问题。]"
              : "[Check whether this question applies if you previously held a Student visa or are applying in Australia from another visa.]"
            : zh
              ? "[未填其他信息]"
              : "[No additional wording saved]";
      return `${question[language]} — ${words}/${wordLimit} ${zh ? "词" : "words"}\n${text || placeholder}`;
    })
    .join("\n\n");
}
