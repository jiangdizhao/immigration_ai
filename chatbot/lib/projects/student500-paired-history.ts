import "server-only";

import { sql } from "drizzle-orm";
import { projectFoundationRepository } from "@/lib/db/project-foundation";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import {
  type Student500HistoryScope,
  selectStudent500History,
} from "./student500-paired-history-selection";

/** Read only completed, owner- and Project-scoped persisted pairs. */
export async function readStudent500PairedHistory(input: {
  scope: Student500HistoryScope;
  question: string;
  validateSources: (snapshot: unknown) => Promise<boolean>;
}) {
  const { scope } = input;
  await projectFoundationRepository.authorizeProjectRead(scope);
  const rows = await getLazyDatabase().execute<{
    chatId: string;
    turnId: string;
    clientTurnId: string;
    userMessageId: string;
    assistantMessageId: string;
    stageKey: string;
    userParts: unknown;
    assistantParts: unknown;
  }>(sql`
    select t."chatId"::text, t.id::text as "turnId", t."clientTurnId",
      t."userMessageId"::text, t."assistantMessageId"::text, s."stageKey",
      u.parts as "userParts", a.parts as "assistantParts"
    from "ConversationTurn" t
    join "ProjectConversationStage" s on s."chatId" = t."chatId"
      and s."projectId" = ${scope.projectId} and s."createdByUserId" = ${scope.actorUserId}
    join "ProjectConversation" pc on pc."chatId" = t."chatId"
      and pc."projectId" = s."projectId" and pc."createdByUserId" = s."createdByUserId"
    join "Chat" c on c.id = t."chatId" and c."userId" = ${scope.actorUserId}
    join "Message_v2" u on u.id = t."userMessageId" and u."chatId" = t."chatId" and u.role = 'user'
    join "Message_v2" a on a.id = t."assistantMessageId" and a."chatId" = t."chatId" and a.role = 'assistant'
    where t."userId" = ${scope.actorUserId} and t.status = 'assistant_persisted'
    order by t."createdAt" desc, t.id desc limit 60
  `);
  return selectStudent500History({ ...input, rows });
}
