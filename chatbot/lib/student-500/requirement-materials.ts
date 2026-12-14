/** Reviewed baseline groupings. Categories express relevance only; the check
 * does not infer evidentiary sufficiency from a file's category or filename. */
export const materials: Record<
  string,
  [
    string,
    string,
    "information" | "ordinary" | "conditional" | "support" | "output",
    string?,
  ]
> = {
  route: [
    "Lodgement circumstances",
    "Record location, planned date and principal course.",
    "information",
  ],
  current_visa: [
    "Current visa",
    "Confirm subclass, stream, holder status and onshore circumstances.",
    "conditional",
    "background",
  ],
  exceptions: [
    "Visa history and exceptions",
    "Record any relevant history and official decisions for individual review.",
    "conditional",
    "background",
  ],
  identity: [
    "Identity and contact",
    "Use the current passport and supporting name-change records where relevant.",
    "ordinary",
    "identity",
  ],
  family: [
    "Family relationships",
    "Record all family members and accompanying status. Check relationship evidence for the applicable route.",
    "conditional",
    "identity",
  ],
  minors: [
    "Under-18 arrangements",
    "Review parental identification, consent and applicable welfare arrangements.",
    "conditional",
    "identity",
  ],
  representative: [
    "Schooling and assistance",
    "Check schooling and authorized assistance where applicable.",
    "conditional",
  ],
  course: [
    "Courses and enrolment",
    "Compare each intended CRICOS course and its CoE or applicable alternative.",
    "ordinary",
    "study",
  ],
  special_course: [
    "Alternative study evidence",
    "Check any exchange, government sponsorship or research arrangements individually.",
    "conditional",
    "study",
  ],
  progression: [
    "Course change or research",
    "Check earlier and proposed courses and the specific basis for any exception.",
    "conditional",
    "study",
  ],
  education: [
    "Education history",
    "Record qualifications, institutions and periods of study.",
    "information",
  ],
  employment: [
    "Employment and gaps",
    "Record employment, self-employment, gaps or no work history.",
    "information",
  ],
  employment_support: [
    "Employment records",
    "Employment records may support relevant reported work.",
    "support",
    "background",
  ],
  english_route: [
    "English pathway",
    "Distinguish the visa pathway, the personal checklist and the institution’s admission requirements.",
    "information",
  ],
  test: [
    "English test result",
    "Check the applicable test, test date, delivery method and scores.",
    "conditional",
    "english",
  ],
  exemption: [
    "Exemption evidence",
    "Record the specific basis and exact supporting version. A possible exemption needs review.",
    "conditional",
    "english",
  ],
  budget: [
    "Funding and budget",
    "Record costs, funding sources, ownership and availability.",
    "information",
  ],
  funds: [
    "Funds route",
    "Review deposit, loan or scholarship evidence and access to funds.",
    "conditional",
    "finance",
  ],
  income: [
    "Annual income route",
    "Check the eligible relative and government income document for the relevant period.",
    "conditional",
    "finance",
  ],
  deductions: [
    "Special arrangements and payments",
    "Check special support and evidence of any tuition deductions.",
    "conditional",
    "finance",
  ],
  cover: [
    "Health cover",
    "Compare OSHC or an applicable exception with the planned stay and people covered.",
    "ordinary",
    "other",
  ],
  health: [
    "Health declarations",
    "Record declarations. Examination and referral documents depend on official requests.",
    "information",
  ],
  character: [
    "Character declarations",
    "Record applicable declarations and any case-specific police or court requests.",
    "information",
  ],
  gs_core: [
    "GS responses",
    "Prepare separate English responses to the four main questions.",
    "output",
  ],
  gs_extra: [
    "Additional visa history question",
    "Check prior Student visas and current onshore visa circumstances.",
    "conditional",
  ],
  gs_support: [
    "GS supporting evidence",
    "Reuse relevant academic, personal and employment evidence.",
    "support",
    "background",
  ],
  personal_list: [
    "Personal official checklist",
    "Check the actual ImmiAccount list and any subsequent requests.",
    "information",
  ],
  consistency: [
    "Consistency and translations",
    "Compare dates, facts, readable originals and corresponding translations.",
    "information",
  ],
  declarations: [
    "Applicant declarations",
    "Read and confirm the applicable declarations personally.",
    "information",
  ],
  scope: [
    "Export scope",
    "Confirm the saved versions and outstanding matters included in the package.",
    "information",
  ],
  package: [
    "Preparation package",
    "Download the summary, responses, evidence index and outstanding actions.",
    "output",
  ],
  handoff: [
    "Manual government handoff",
    "Attach individual supported files in ImmiAccount.",
    "information",
  ],
};
