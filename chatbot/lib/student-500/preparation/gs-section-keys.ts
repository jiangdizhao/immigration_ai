export const STUDENT_500_GS_SECTION_KEYS = [
  "applicant_background",
  "course_and_reasons",
  "understanding_of_study",
  "study_employment_history",
  "future_plans",
] as const;

export const STUDENT_500_GS_EXTRA_SECTIONS = [
  {
    sectionKey: "other_relevant_information",
    heading: "Other relevant information",
  },
  {
    sectionKey: "additional_student_visa_history",
    heading: "Additional visa history (if applicable)",
  },
] as const;
