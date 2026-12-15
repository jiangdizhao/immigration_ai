"use client";

import { useState } from "react";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  generationMessage,
  REVIEWED_GS_NOTICE,
  reviewedGsOutput,
} from "@/lib/student-500/preparation/reviewed-gs";

export type Student500GsSuggestion = z.infer<
  typeof reviewedGsOutput
>["sections"][number];

export function Student500ReviewedDraft({
  projectId,
  applicationId,
  prepareDraft,
  draftId,
  locale,
  disabled,
  onBusy,
  apply,
}: {
  projectId: string;
  applicationId: string;
  prepareDraft: () => Promise<string | null>;
  draftId: string | null;
  locale: string;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  apply: (
    draftId: string,
    sections: Student500GsSuggestion[],
    sourceLabels: string[]
  ) => void;
}) {
  const zh = locale.startsWith("zh");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function generate() {
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/student-500-applications/${encodeURIComponent(applicationId)}/reviewed-gs`,
        {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            draftId,
            consent: REVIEWED_GS_NOTICE,
            locale: zh ? "zh-CN" : "en",
            sources: [],
            includeProjectSources: true,
          }),
        }
      );
      if (!response.ok) {
        const reason = await response.json().catch(() => ({}));
        setError(
          generationMessage(reason.status, zh, reason.section, reason.action)
        );
        return;
      }
      const data = await response.json();
      const proposal = reviewedGsOutput.parse(data.proposal);
      const labels: string[] = Array.isArray(data.sourceLabels)
        ? data.sourceLabels
            .slice(0, 12)
            .map((label: unknown) =>
              typeof label === "string" ? label.slice(0, 160) : ""
            )
        : [];
      // Do not create even an initial editor version for an inadequate request.
      const base = draftId ?? (await prepareDraft());
      if (!base) {
        setError(generationMessage("sources_changed", zh));
        return;
      }
      apply(base, proposal.sections, labels);
    } catch {
      setError(generationMessage("generation_failed", zh));
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  return (
    <section
      className="space-y-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm"
      data-testid="student500-gs-information"
    >
      <p id="student500-gs-consent">
        {zh
          ? "点击生成即授权 AI 使用本申请已保存的资料及已获 AI 使用授权的文件。请核对生成内容并自行保存。"
          : "By generating, you authorize AI to use saved applicant details and documents already authorized for AI use. Review the wording before saving."}
      </p>
      <Button
        aria-describedby="student500-gs-consent"
        disabled={disabled || busy}
        onClick={generate}
        type="button"
        variant="outline"
      >
        {draftId
          ? zh
            ? "生成 GS 措辞建议"
            : "Generate GS wording suggestions"
          : zh
            ? "生成 GS 草稿"
            : "Generate GS draft"}
      </Button>
      {busy && (
        <output className="block">
          {zh ? "正在起草…" : "Generating GS working draft…"}
        </output>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
