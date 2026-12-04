"use client";

import { useState } from "react";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  interpretationFieldLabels,
  type ReviewedDocumentField,
  reviewedDocumentFields,
} from "@/lib/project-documents/interpretation";
import {
  REVIEWED_GS_NOTICE,
  reviewedGsFieldKeys,
  reviewedGsOutput,
  reviewedGsSourceId,
} from "@/lib/student-500/preparation/reviewed-gs";

export function Student500ReviewedDraft({
  projectId,
  applicationId,
  draftId,
  locale,
  headings,
  apply,
}: {
  projectId: string;
  applicationId: string;
  draftId: string;
  locale: string;
  headings: Record<string, string>;
  apply: (sectionKey: string, text: string) => void;
}) {
  const zh = locale.startsWith("zh");
  const [fields, setFields] = useState<ReviewedDocumentField[] | null>(null);
  const [chosen, setChosen] = useState<ReviewedDocumentField[]>([]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [proposal, setProposal] = useState<z.infer<
    typeof reviewedGsOutput
  > | null>(null);

  async function load() {
    setBusy(true);
    setError(false);
    setProposal(null);
    setChosen([]);
    setConsent(false);
    try {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/documents/reviewed`,
        { cache: "no-store" }
      );
      if (!response.ok) {
        throw new Error("unavailable");
      }
      const parsed = reviewedDocumentFields.parse(
        (await response.json()).fields
      );
      setFields(
        parsed.filter(({ key }) =>
          reviewedGsFieldKeys.some((candidate) => key === candidate)
        )
      );
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function prepare() {
    setBusy(true);
    setError(false);
    setProposal(null);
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
            sources: chosen.map(reviewedGsSourceId),
          }),
        }
      );
      if (!response.ok) {
        throw new Error("unavailable");
      }
      setProposal(reviewedGsOutput.parse((await response.json()).proposal));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
      setConsent(false);
    }
  }

  return (
    <section
      className="space-y-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm"
      data-testid="student500-gs-information"
    >
      <Button
        disabled={busy}
        onClick={() => load().catch(() => undefined)}
        type="button"
        variant="outline"
      >
        {zh
          ? "为 GS 草稿选择已核对的资料"
          : "Select reviewed information for GS"}
      </Button>
      {busy ? (
        <output className="block">{zh ? "正在处理…" : "Working…"}</output>
      ) : null}
      {error ? (
        <p role="alert">
          {zh
            ? "暂无法生成建议。请重新加载资料并检查草稿是否已更新。"
            : "Suggestions are unavailable. Reload the information and check whether the draft has changed."}
        </p>
      ) : null}
      {fields?.length === 0 ? (
        <p>
          {zh
            ? "暂无可重用的资料。请先在项目文件中解读并核对学习背景或学习计划。"
            : "No reviewed details are available. Interpret and review your study background or plans in Project Documents."}
        </p>
      ) : null}
      {fields?.length ? (
        <>
          <p>
            {zh
              ? "选择适用于此申请的资料。不同来源出现不同值时，请只选择您能确认的值。"
              : "Select details for this application. If sources disagree, choose only the values you can confirm."}
          </p>
          <div className="max-h-60 space-y-1 overflow-y-auto rounded border bg-white p-2">
            {fields.map((field) => {
              const id = reviewedGsSourceId(field);
              const selected = chosen.some(
                (entry) => reviewedGsSourceId(entry) === id
              );
              return (
                <label className="flex items-start gap-2" key={id}>
                  <input
                    checked={selected}
                    disabled={
                      busy ||
                      (!selected &&
                        (chosen.length >= 12 ||
                          chosen.some((entry) => entry.key === field.key)))
                    }
                    onChange={(event) => {
                      setProposal(null);
                      setConsent(false);
                      setChosen(
                        event.target.checked
                          ? [...chosen, field]
                          : chosen.filter(
                              (entry) => reviewedGsSourceId(entry) !== id
                            )
                      );
                    }}
                    type="checkbox"
                  />
                  <span>
                    {interpretationFieldLabels[field.key][zh ? 1 : 0]} ·{" "}
                    {field.value}
                    <br />
                    <span className="text-slate-600">
                      {field.document.displayName ??
                        (zh ? "项目文件" : "Project document")}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          <label className="flex items-start gap-2">
            <input
              checked={consent}
              disabled={busy || !chosen.length}
              onChange={(event) => setConsent(event.target.checked)}
              type="checkbox"
            />
            {zh
              ? "我授权 AI 使用所选资料为此 GS 草稿建议措辞。建议不会自动保存。"
              : "I authorize AI to suggest wording for this GS draft using these selected details. Suggestions are saved only if I use them and save the draft."}
          </label>
          <Button
            disabled={!chosen.length || !consent || busy}
            onClick={() => prepare().catch(() => undefined)}
            type="button"
          >
            {zh ? "生成措辞建议" : "Suggest draft wording"}
          </Button>
        </>
      ) : null}
      {proposal ? (
        <div className="space-y-2" data-testid="student500-gs-suggestions">
          <p className="font-medium">
            {zh ? "AI 建议，待您审核" : "AI suggestions for your review"}
          </p>
          {proposal.sections.map(({ sectionKey, text, question, sources }) => (
            <article
              className="space-y-1 rounded border bg-white p-2"
              key={sectionKey}
            >
              <h5 className="font-medium">{headings[sectionKey]}</h5>
              {text.trim() ? (
                <>
                  <p className="whitespace-pre-wrap">{text}</p>
                  <p className="text-xs text-slate-600">
                    {sources
                      .map((n) => chosen[n - 1])
                      .filter(Boolean)
                      .map(
                        (entry) =>
                          interpretationFieldLabels[entry.key][zh ? 1 : 0]
                      )
                      .join(zh ? "、" : ", ")}
                  </p>
                  <Button
                    onClick={() => apply(sectionKey, text)}
                    type="button"
                    variant="outline"
                  >
                    {zh ? "填入此草稿段落" : "Use in this draft section"}
                  </Button>
                </>
              ) : null}
              {question ? <p className="text-amber-900">{question}</p> : null}
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
