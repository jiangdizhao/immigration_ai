"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  type InterpretationFieldKey,
  interpretationFieldLabels,
  type ReviewedDocumentField,
  reviewedDocumentFields,
} from "@/lib/project-documents/interpretation";

export type ReviewedFieldMapping = {
  destination: string;
  label: string;
  proposed: string;
  existing: string | null;
};
type Group = { field: ReviewedDocumentField; sources: ReviewedDocumentField[] };

export function groupReviewedInformation(
  fields: readonly ReviewedDocumentField[]
) {
  const groups = new Map<InterpretationFieldKey, Map<string, Group>>();
  for (const field of fields) {
    const values = groups.get(field.key) ?? new Map<string, Group>();
    const normalized = field.value
      .normalize("NFKC")
      .trim()
      .toLocaleLowerCase("en")
      .replace(/\s+/gu, " ");
    const current = values.get(normalized) ?? { field, sources: [] };
    if (
      !current.sources.some(
        ({ document }) =>
          document.versionId === field.document.versionId &&
          document.ordinal === field.document.ordinal
      )
    ) {
      current.sources.push(field);
    }
    values.set(normalized, current);
    groups.set(field.key, values);
  }
  return Array.from(groups, ([key, values]) => ({
    key,
    values: [...values.values()],
  }));
}

export function ReviewedProjectInformation({
  projectId,
  locale,
  fieldKeys,
  mapping,
  apply,
  statements = [],
}: {
  projectId: string;
  locale: string;
  fieldKeys: readonly InterpretationFieldKey[];
  mapping: (field: ReviewedDocumentField) => ReviewedFieldMapping | null;
  apply: (fields: readonly ReviewedDocumentField[]) => void;
  statements?: readonly { id: string; text: string }[];
}) {
  const zh = locale.startsWith("zh");
  const [fields, setFields] = useState<ReviewedDocumentField[] | null>(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const groups = groupReviewedInformation(
    (fields ?? []).filter(({ key }) => fieldKeys.includes(key))
  );

  const clean = new Map<string, ReviewedDocumentField>();
  const conflicts = new Set<string>();
  for (const { values } of groups) {
    for (const { field } of values) {
      const match = mapping(field);
      if (match) {
        if (values.length > 1) {
          conflicts.add(match.destination);
        }
        if (!match.existing) {
          clean.set(match.destination, field);
        }
      }
    }
  }
  const compatible = Array.from(clean)
    .filter(([key]) => !conflicts.has(key))
    .map(([, value]) => value);

  async function readReviewed() {
    const response = await fetch(
      `/api/projects/${encodeURIComponent(projectId)}/documents/reviewed`,
      { cache: "no-store" }
    );
    if (!response.ok) {
      throw new Error("unavailable");
    }
    return reviewedDocumentFields.parse((await response.json()).fields);
  }
  async function load() {
    setFeedback(null);
    setFields(null);
    setPending(true);
    try {
      setFields(await readReviewed());
    } catch {
      setFeedback(
        zh
          ? "暂无法读取已核对的项目资料。您仍可手动填写。"
          : "Reviewed Project information is unavailable. You can still enter details manually."
      );
    } finally {
      setPending(false);
    }
  }

  async function applyReviewed(
    selected: readonly ReviewedDocumentField[],
    bulk = false
  ) {
    setPending(true);
    setFeedback(null);
    try {
      const current = await readReviewed();
      const freshGroups = groupReviewedInformation(current);
      const verified = selected.filter(
        (choice) =>
          current.some(
            (field) =>
              field.key === choice.key &&
              field.value === choice.value &&
              field.document.versionId === choice.document.versionId &&
              field.document.runId === choice.document.runId &&
              field.document.ordinal === choice.document.ordinal
          ) &&
          (!bulk ||
            freshGroups.find(({ key }) => key === choice.key)?.values.length ===
              1)
      );
      if (verified.length !== selected.length) {
        setFields(current);
        throw new Error("changed");
      }
      apply(verified);
      setFeedback(
        zh
          ? "已将可用资料填入空白表单项目。请核对并保存。"
          : "Available details were applied to empty form fields. Review and save the form."
      );
    } catch {
      setFeedback(
        zh
          ? "资料已变更或暂不可用。请重新核对后再使用。"
          : "The reviewed details changed or are unavailable. Review them again before applying."
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3"
      data-testid="reviewed-project-information"
    >
      <Button
        disabled={pending}
        onClick={() => load().catch(() => undefined)}
        type="button"
        variant="outline"
      >
        {zh
          ? "查看可重用的项目资料"
          : "Review Project information for this form"}
      </Button>
      {pending ? (
        <output className="block">
          {zh
            ? "正在检查当前可用的资料…"
            : "Checking currently available information…"}
        </output>
      ) : null}
      {feedback ? <output className="block text-sm">{feedback}</output> : null}
      {fields && groups.length === 0 ? (
        <p className="text-sm">
          {zh
            ? "此表单暂无可重用的已核对资料。请先在项目文件中解读并核对支持材料。"
            : "There is no reviewed information for this form yet. Interpret and review supporting files in Project Documents."}
        </p>
      ) : null}
      {fields && groups.length ? (
        <div className="space-y-1 text-sm">
          <p>
            {zh
              ? "预览下方可带入的资料。它们已由您核对；确认项目事实和授权 AI 使用是独立操作。"
              : "Preview the mappings below. You reviewed these details. Confirming Project Facts and allowing AI use are separate actions."}
          </p>
          {compatible.length ? (
            <Button
              disabled={pending}
              onClick={() => applyReviewed(compatible, true)}
              type="button"
            >
              {zh
                ? "填入所有无冲突的空白项目"
                : "Apply compatible details to empty fields"}
            </Button>
          ) : null}
        </div>
      ) : null}
      {groups.map(({ key, values }) => (
        <div className="space-y-1 rounded border bg-white p-2" key={key}>
          <p className="font-medium">
            {interpretationFieldLabels[key][zh ? 1 : 0]}
          </p>
          {values.length > 1 ? (
            <p className="text-sm text-amber-900">
              {zh
                ? "来源中的值不同。请核对后选择适用的值。"
                : "The sources disagree. Check them and choose the appropriate value."}
            </p>
          ) : null}
          {values.map(({ field, sources }) => {
            const target = mapping(field);
            return (
              <div
                className="flex items-start justify-between gap-3 border-t py-1"
                key={`${field.document.versionId}:${field.document.ordinal}:${field.value}`}
              >
                <div className="min-w-0 break-words text-sm">
                  <p>{field.value}</p>
                  <ul>
                    {sources.map(({ document, corrected }) => (
                      <li key={`${document.versionId}:${document.ordinal}`}>
                        {document.displayName ??
                          (zh ? "项目文件" : "Project document")}{" "}
                        · {zh ? "段落" : "Section"} {document.ordinal}
                        {corrected
                          ? zh
                            ? " · 已由您修正"
                            : " · corrected by you"
                          : ""}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="max-w-48 space-y-1 text-sm">
                  {target ? (
                    <>
                      <p>
                        <strong>{target.label}</strong> · {target.proposed}
                      </p>
                      {target.existing ? (
                        <p>
                          {zh ? "已填写，保留现值：" : "Existing value kept: "}
                          {target.existing}
                        </p>
                      ) : (
                        <Button
                          disabled={pending}
                          onClick={() => applyReviewed([field])}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          {zh ? "使用" : "Use"}
                        </Button>
                      )}
                    </>
                  ) : (
                    <p>
                      {zh
                        ? "此值无可直接填写的栏位。"
                        : "No direct field mapping in this form."}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}
      {statements.length ? (
        <details className="rounded border bg-white p-2 text-sm">
          <summary className="cursor-pointer font-medium">
            {zh
              ? "查看此对话中我提供的信息"
              : "Review what I said in this conversation"}
          </summary>
          <p className="mt-2 text-slate-600">
            {zh
              ? "这里显示您自己的陈述。若对话提出受支持的结构化建议，请在对话中点击审核操作。"
              : "These are your own statements. For a supported structured suggestion, use its review action in the conversation."}
          </p>
          <ul className="space-y-2">
            {statements.map(({ id, text }) => (
              <li className="whitespace-pre-wrap break-words" key={id}>
                {text}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
