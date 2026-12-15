"use client";
import {
  createContext,
  useMemo,
  useContext,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useSession } from "next-auth/react";
import {
  PROJECT_DOCUMENT_AI_NOTICE_VERSION,
  PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION,
} from "@/lib/project-documents/types";

type Choice = { notice: string; ai: boolean };
export function uploadChoiceScope(
  actor: string | undefined,
  project: string | null,
  notice: string
) {
  return actor && project
    ? JSON.stringify([
        actor,
        project,
        notice,
        PROJECT_DOCUMENT_AI_NOTICE_VERSION,
        PROJECT_DOCUMENT_DOWNLOAD_NOTICE_VERSION,
      ])
    : null;
}
export function uploadSession() {
  let choice: Choice | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => choice,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update: (next: Choice | null) => {
      choice = next;
      for (const listener of listeners) listener();
    },
  };
}
const Session = createContext<{
  actor: string | undefined;
  project: string | null;
  store: ReturnType<typeof uploadSession>;
} | null>(null);
export function ProjectUploadSession({
  project,
  children,
}: {
  project: string | null;
  children: ReactNode;
}) {
  const { data } = useSession();
  const actor = data?.user?.id;
  const value = useMemo(
    () => ({ actor, project, store: uploadSession() }),
    [actor, project]
  );
  return <Session.Provider value={value}>{children}</Session.Provider>;
}
export function useUploadSession(project: string) {
  const context = useContext(Session);
  const [fallback] = useState(uploadSession);
  const store = context?.project === project ? context.store : fallback;
  const choice = useSyncExternalStore(store.subscribe, store.read, () => null);
  return {
    store,
    choice,
    actor: context?.project === project ? context.actor : undefined,
  };
}
