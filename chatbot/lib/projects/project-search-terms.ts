/** Bounded lexical expansion for document and task terminology. This is search
 * vocabulary only. It neither selects a task nor determines legal relevance. */
const vocabulary: readonly [readonly string[], readonly string[]][] = [
  [
    ["简历", "履历", "resume", "résumé", "curriculum vitae", "cv"],
    ["resume", "curriculum vitae"],
  ],
  [
    ["学历", "教育", "学位", "成绩单", "education", "degree", "transcript"],
    ["education", "degree", "university", "transcript"],
  ],
  [
    ["工作", "就业", "雇主", "employment", "employer", "work"],
    ["employment", "employer", "work"],
  ],
  [
    ["项目", "project", "portfolio"],
    ["project", "portfolio"],
  ],
  [
    ["课程", "学习", "course", "study"],
    ["course", "study"],
  ],
  [
    ["资金", "存款", "财务", "funding", "finance", "savings"],
    ["funding", "funds", "savings", "bank"],
  ],
  [
    ["保险", "保单", "insurance", "oshc"],
    ["insurance", "cover", "oshc", "policy"],
  ],
  [
    ["英语", "雅思", "english", "ielts"],
    ["english", "ielts", "language"],
  ],
  [
    ["护照", "身份", "passport", "identity"],
    ["passport", "identity"],
  ],
  [
    ["签证", "旅行", "visa", "travel"],
    ["visa", "travel"],
  ],
];

export function projectSearchTerms(question: string): string[] {
  const text = question.toLocaleLowerCase().slice(0, 2400);
  const ignored = new Set([
    "about",
    "what",
    "does",
    "have",
    "with",
    "your",
    "from",
    "please",
    "this",
    "that",
    "我的",
    "什么",
    "这个",
  ]);
  const terms: string[] = [];
  const add = (term: string) => {
    if (!terms.includes(term)) terms.push(term);
  };
  // A referenced document type is useful even when its contents are in a
  // different language. Interleave groups so one category cannot use the cap.
  const groups = vocabulary
    .filter(([triggers]) => triggers.some((t) => text.includes(t)))
    .map(([, aliases]) => aliases);
  for (let i = 0; i < 4; i++)
    for (const group of groups) if (group[i]) add(group[i]);
  const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  for (const { isWordLike, segment } of segmenter.segment(text)) {
    if (isWordLike && segment.length >= 2 && !ignored.has(segment))
      add(segment);
  }
  return terms.slice(0, 18);
}

/** Existing automatic associations are unambiguous across applications only
 * when the Project has exactly one application. Otherwise use explicit links. */
export function scopedDocumentVersions(input: {
  applicationCount: number;
  boundVersions: readonly string[];
  associatedVersions: readonly string[];
}): string[] {
  const versions = new Set(input.boundVersions);
  if (input.applicationCount === 1)
    for (const version of input.associatedVersions) versions.add(version);
  return [...versions];
}
