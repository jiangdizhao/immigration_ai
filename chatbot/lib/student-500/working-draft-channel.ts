import { evaluateWidgetSubmission } from "@/lib/political-gate";
import type { WorkingDraft } from "./optimization-contracts";

type Content = WorkingDraft["content"];
type Status = "idle" | "saving" | "saved" | "failed" | "conflict" | "blocked";
type Edit = { content: Content; baseVersion: string; operationId: string };

export function draftChannel(
  actor: string,
  url: string,
  transport: typeof fetch = fetch
) {
  let revision: number | null = null;
  let newest: Edit | null = null;
  let sending: Edit | null = null;
  let remote: WorkingDraft | null = null;
  let status: Status = "idle";
  let flight: Promise<void> | null = null;
  const blocked = () => status === "blocked";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let since = 0;
  let editSequence = 0;
  const listeners = new Set<() => void>();
  const headers = {
    "x-draft-actor": actor,
    "Content-Type": "application/json",
  };
  function notify(next: Status) {
    status = next;
    for (const listener of listeners) {
      listener();
    }
  }
  async function load() {
    const response = await transport(url, { headers, cache: "no-store" });
    if (!response.ok) {
      throw new Error("read");
    }
    remote = (await response.json()).draft;
    revision = remote?.revision ?? 0;
  }
  async function write() {
    clearTimeout(timer);
    since = 0;
    if (status === "conflict" || blocked()) {
      return;
    }
    try {
      if (revision === null) {
        await load();
        if (remote?.content && newest) {
          notify("conflict");
          return;
        }
      }
      while (newest || sending) {
        sending ??= newest;
        if (!sending) {
          break;
        }
        const response = await transport(url, {
          method: "PUT",
          headers,
          body: JSON.stringify({ ...sending, expectedRevision: revision }),
        });
        if (response.status === 409) {
          sending = null;
          await load();
          notify("conflict");
          return;
        }
        if (!response.ok) {
          throw new Error("write");
        }
        remote = (await response.json()).draft;
        revision = remote!.revision;
        if (newest === sending) {
          newest = null;
        }
        sending = null;
      }
      if (!blocked()) {
        notify(remote?.content ? "saved" : "idle");
      }
    } catch {
      notify("failed");
    }
  }
  function flush() {
    return (flight ??= write().finally(() => {
      flight = null;
    }));
  }
  return {
    listeners,
    flush,
    get status() {
      return status;
    },
    get remote() {
      return remote;
    },
    get local() {
      return newest;
    },
    get editSequence() {
      return editSequence;
    },
    edit(content: Content, baseVersion: string) {
      editSequence += 1;
      if (
        evaluateWidgetSubmission({ currentIntakeFacts: content }).decision ===
        "block"
      ) {
        clearTimeout(timer);
        newest = null;
        notify("blocked");
        return;
      }
      newest = { content, baseVersion, operationId: crypto.randomUUID() };
      if (status === "conflict") {
        return;
      }
      notify("saving");
      since ||= Date.now();
      clearTimeout(timer);
      timer = setTimeout(
        flush,
        Math.max(0, Math.min(1000, 5000 - (Date.now() - since)))
      );
    },
    useRemote() {
      newest = null;
      sending = null;
      notify(remote?.content ? "saved" : "idle");
    },
    keepLocal() {
      if (newest) {
        notify("saving");
        void flush();
      }
    },
    get retained() {
      return !!(newest || sending || flight || status === "conflict");
    },
  };
}
