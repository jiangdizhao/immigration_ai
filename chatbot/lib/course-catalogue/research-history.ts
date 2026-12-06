import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import {
  chat,
  message,
  projectConversation,
  projectMembership,
  studyJourneyProject,
} from "@/lib/db/schema";
import { boundCourseResearchResultSchema } from "@/lib/workspace/course-research";

const PAGE_SIZE = 12;

export async function readCourseResearchHistory({
  actorUserId,
  projectId,
  chatId,
  offset,
}: {
  actorUserId: string;
  projectId: string;
  chatId: string;
  offset: number;
}) {
  const db = getLazyDatabase();
  const owned = db
    .select({ id: chat.id })
    .from(chat)
    .innerJoin(projectConversation, eq(projectConversation.chatId, chat.id))
    .innerJoin(
      studyJourneyProject,
      eq(studyJourneyProject.id, projectConversation.projectId)
    )
    .where(
      and(
        eq(chat.id, chatId),
        eq(chat.userId, actorUserId),
        eq(projectConversation.createdByUserId, actorUserId),
        eq(projectConversation.projectId, projectId),
        eq(studyJourneyProject.status, "active"),
        sql`(${studyJourneyProject.ownerUserId} = ${actorUserId} or exists (
        select 1 from ${projectMembership}
         where ${projectMembership.projectId} = ${projectId}
           and ${projectMembership.userId} = ${actorUserId}
           and ${projectMembership.status} = 'active'
      ))`
      )
    );
  const envelope = sql<unknown>`(
    select part->'courseResearchResult'
      from json_array_elements(case when json_typeof(${message.parts}) = 'array' then ${message.parts} else '[]'::json end) as p(part)
     where part->>'type' = 'metadata'
       and json_typeof(part->'courseResearchResult'->'candidates') = 'array'
     limit 1
  )`;
  const rows = await db
    .select({ id: message.id, result: envelope })
    .from(message)
    .where(
      and(
        eq(message.chatId, chatId),
        eq(message.role, "assistant"),
        sql`exists (${owned})`,
        sql`json_array_length(${envelope}->'candidates') > 0`
      )
    )
    .orderBy(desc(message.createdAt), desc(message.id))
    .limit(PAGE_SIZE + 1)
    .offset(offset);
  return {
    batches: rows.slice(0, PAGE_SIZE).flatMap(({ id, result }) => {
      const parsed = boundCourseResearchResultSchema.safeParse(result);
      return parsed.success &&
        parsed.data.assistantMessageId === id &&
        parsed.data.projectId === projectId &&
        parsed.data.chatId === chatId
        ? [parsed.data]
        : [];
    }),
    nextOffset: rows.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
  };
}
