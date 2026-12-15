import {
  extractTextFromParts,
  isMetadataPart,
} from "@/lib/conversations/message-parts";
import { projectSearchTerms } from "./project-search-terms";

export type Student500HistoryScope = {
  actorUserId: string;
  projectId: string;
  applicationId: string;
  chatId: string;
  stageKey: string;
};

type Row = {
  chatId: string;
  turnId: string;
  clientTurnId: string;
  userMessageId: string;
  assistantMessageId: string;
  stageKey: string;
  userParts: unknown;
  assistantParts: unknown;
};

/** Strictly admit server-attributed, fully source-validated completed pairs. */
export async function selectStudent500History(input: {
  scope: Student500HistoryScope;
  question: string;
  rows: readonly Row[];
  validateSources: (snapshot: unknown) => Promise<boolean>;
}) {
  const terms = projectSearchTerms(input.question);
  const selected: {
    stageKey: string;
    question: string;
    recommendation: string;
    current: boolean;
    score: number;
    snapshot: unknown;
  }[] = [];
  const seen = new Set<string>();
  for (const row of input.rows.slice(0, 60)) {
    if (!Array.isArray(row.assistantParts)) {
      continue;
    }
    const metadata = row.assistantParts.find(isMetadataPart);
    const provenance = metadata?.student500TurnProvenance;
    if (
      !provenance ||
      typeof provenance !== "object" ||
      Array.isArray(provenance)
    ) {
      continue;
    }
    const p = provenance as Record<string, unknown>;
    if (
      p.version !== 2 ||
      p.dependenciesComplete !== true ||
      p.recallEligible !== true ||
      p.actorUserId !== input.scope.actorUserId ||
      p.projectId !== input.scope.projectId ||
      p.applicationId !== input.scope.applicationId ||
      p.chatId !== row.chatId ||
      p.turnId !== row.turnId ||
      p.clientTurnId !== row.clientTurnId ||
      p.userMessageId !== row.userMessageId ||
      p.assistantMessageId !== row.assistantMessageId ||
      p.stageKey !== row.stageKey ||
      !p.sourceSnapshot
    ) {
      continue;
    }
    const question = extractTextFromParts(row.userParts).trim().slice(0, 900);
    const recommendation = extractTextFromParts(row.assistantParts)
      .trim()
      .slice(0, 1200);
    if (!question || !recommendation || question === input.question.trim()) {
      continue;
    }
    const current =
      row.chatId === input.scope.chatId &&
      row.stageKey === input.scope.stageKey;
    const searchable =
      `${question} ${recommendation} ${row.stageKey}`.toLocaleLowerCase();
    const score = terms.filter((term) => searchable.includes(term)).length;
    if (!current && score === 0) {
      continue;
    }
    const key = `${row.stageKey}\u0000${question}\u0000${recommendation}`;
    if (
      seen.has(key) ||
      !(await input.validateSources(p.sourceSnapshot).catch(() => false))
    ) {
      continue;
    }
    seen.add(key);
    selected.push({
      stageKey: row.stageKey,
      question,
      recommendation,
      current,
      score,
      snapshot: p.sourceSnapshot,
    });
  }
  return selected
    .filter((pair) => pair.current)
    .slice(0, 3)
    .concat(
      selected
        .filter((pair) => !pair.current)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
    );
}
