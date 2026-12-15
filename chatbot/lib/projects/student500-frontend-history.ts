import { EMPTY_CONVERSATION_DOCUMENT_STATUS } from "@/lib/matter-documents/conversation-document-status";
import type { WorkspaceContext } from "@/lib/workspace/context-resolver";
import type { ProjectContextPacket } from "./project-context";

/** Browser history has no trustworthy application or source provenance. Keep
 * only the current user message for a private Student 500 provider request. */
export function student500CurrentMessage<T extends { role: string }>(
  messages: readonly T[]
): T[] {
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index].role === "user") {
      return [messages[index]];
    }
  }
  return [];
}

/** A conversation attachment has Chat authority only, never an application
 * binding on a reused Chat. Omit filenames as well as text when ambiguous. */
export function student500ScopedDocuments(
  packet: ProjectContextPacket | null,
  documents: WorkspaceContext["documents"]
): WorkspaceContext["documents"] {
  if (!packet?.privateStudent500) {
    return documents;
  }
  if (!packet.student500SingleApplication) {
    return {
      evidence: { documents: [] },
      manifest: [],
      status: { ...EMPTY_CONVERSATION_DOCUMENT_STATUS, unusableFilenames: [] },
    };
  }
  return {
    ...documents,
    status: { ...documents.status, unusableFilenames: [] },
  };
}
