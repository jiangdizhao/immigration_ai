"use client";

import { useSession } from "next-auth/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Student500WorkspaceStep } from "@/lib/projects/stage-keys";
import type { WorkingDraft } from "@/lib/student-500/optimization-contracts";
import { draftChannel } from "@/lib/student-500/working-draft-channel";

type Content = WorkingDraft["content"];
const pending = new Map<string, ReturnType<typeof draftChannel>>();
export function useStudentWorkingDraft(input: {
  projectId?: string | null;
  applicationId?: string | null;
  step?: Student500WorkspaceStep;
  kind: WorkingDraft["kind"];
  baseVersion: string;
  enabled?: boolean;
  reset?: () => void;
  restore: (content: NonNullable<Content>, baseVersion: string) => void;
}) {
  const { data: session } = useSession();
  const actor = session?.user?.id;
  const url =
    input.enabled !== false &&
    input.projectId &&
    input.applicationId &&
    input.step
      ? `/api/projects/${input.projectId}/student-500-applications/${input.applicationId}/working-draft?kind=${input.kind}&step=${input.step}`
      : null;
  const id = JSON.stringify([actor, url]);
  const ch = useMemo(
    () => (actor && url ? (pending.get(id) ?? draftChannel(actor, url)) : null),
    [actor, url, id]
  );
  const reset = useRef(input.reset);
  reset.current = input.reset;
  const restore = useRef(input.restore);
  restore.current = input.restore;
  const [, render] = useState(0);
  useEffect(() => {
    if (!ch) {
      return;
    }
    pending.set(id, ch);
    let live = true;
    const update = () => {
      if (live) {
        render((n) => n + 1);
      } else if (!ch.retained && !ch.listeners.size && pending.get(id) === ch) {
        pending.delete(id);
      }
    };
    let edited = false;
    const onEdit = () => {
      if (ch.local || ch.status === "blocked") {
        edited = true;
      }
      update();
    };
    ch.listeners.add(onEdit);
    if (input.kind === "chat" && !ch.local?.content) {
      reset.current?.();
    }
    if (ch.local?.content) {
      restore.current(ch.local.content, ch.local.baseVersion);
    }
    void ch.flush().then(() => {
      if (
        live &&
        !edited &&
        !ch.local &&
        ch.status === "saved" &&
        ch.remote?.content
      ) {
        restore.current(ch.remote.content, ch.remote.baseVersion);
      }
    });
    return () => {
      live = false;
      ch.listeners.delete(onEdit);
      void ch.flush().finally(update);
    };
  }, [ch, id, input.kind]);
  return {
    edit: (content: Content) => ch?.edit(content, input.baseVersion),
    editSequence: () => ch?.editSequence,
    status: ch?.status ?? "idle",
    retry: () => void ch?.flush(),
    keep: () => ch?.keepLocal(),
    useSaved: () => {
      if (ch?.remote?.content) {
        restore.current(ch.remote.content, ch.remote.baseVersion);
      } else {
        input.reset?.();
      }
      ch?.useRemote();
    },
  };
}

export function WorkingDraftStatus({
  draft,
  zh,
}: {
  draft: ReturnType<typeof useStudentWorkingDraft>;
  zh: boolean;
}) {
  if (draft.status === "idle") {
    return null;
  }
  const labels = {
    saving: ["Saving working draft…", "正在保存草稿…"],
    saved: ["Working draft saved", "草稿已保存"],
    failed: ["Working draft could not be saved", "草稿尚未保存"],
    blocked: ["This text cannot be saved", "此文本无法保存"],
    conflict: ["Another tab changed this draft", "另一标签页修改了草稿"],
  };
  return (
    <div className="text-xs text-slate-700" role="status">
      {labels[draft.status][zh ? 1 : 0]}{" "}
      {draft.status === "failed" && (
        <button onClick={draft.retry} type="button">
          {zh ? "重试" : "Retry"}
        </button>
      )}
      {draft.status === "conflict" && (
        <>
          <button onClick={draft.useSaved} type="button">
            {zh ? "读取已保存草稿" : "Use saved draft"}
          </button>
          {" · "}
          <button onClick={draft.keep} type="button">
            {zh ? "保留当前编辑" : "Keep my edits"}
          </button>
        </>
      )}
    </div>
  );
}
