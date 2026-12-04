"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  PROJECT_DOCUMENT_CONTENT_PAGE_SIZE,
  type ProjectDocumentContentPage,
} from "@/lib/project-documents/types";

function sourceLabel(
  locator: ProjectDocumentContentPage["sections"][number]["locator"],
  zh: boolean
) {
  switch (locator.kind) {
    case "page":
      return zh ? `第 ${locator.page} 页` : `Page ${locator.page}`;
    case "line":
      return zh
        ? `第 ${locator.start}–${locator.end} 行`
        : `Lines ${locator.start}–${locator.end}`;
    case "block":
      return zh
        ? `内容块 ${locator.start}–${locator.end}`
        : `Text blocks ${locator.start}–${locator.end}`;
    case "row":
      return zh
        ? `第 ${locator.start}–${locator.end} 行`
        : `Rows ${locator.start}–${locator.end}`;
    case "sheet_row":
      return zh
        ? `${locator.sheet}，第 ${locator.start}–${locator.end} 行`
        : `${locator.sheet}, rows ${locator.start}–${locator.end}`;
    case "json_path":
      return locator.path;
    case "image":
      return zh ? `图片 ${locator.image}` : `Image ${locator.image}`;
    default:
      return null;
  }
}

export function ProjectDocumentContent({
  endpoint,
  versionId,
  runId,
  locale,
  onViewed,
}: {
  endpoint: string;
  versionId: string;
  runId: string;
  locale: string;
  onViewed: (runId: string) => void;
}) {
  const zh = locale.startsWith("zh");
  const heading = useRef<HTMLHeadingElement>(null);
  const [request, setRequest] = useState({ page: 1 });
  const { page } = request;
  const [result, setResult] = useState<ProjectDocumentContentPage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    const { page } = request;
    const abort = new AbortController();
    const query = new URLSearchParams({ versionId, runId, page: String(page) });
    async function load() {
      try {
        const response = await fetch(`${endpoint}?${query}`, {
          cache: "no-store",
          signal: abort.signal,
        });
        if (!response.ok) {
          throw new Error("content_unavailable");
        }
        const { content } = (await response.json()) as {
          content?: ProjectDocumentContentPage;
        };
        if (
          !content ||
          content.versionId !== versionId ||
          content.runId !== runId ||
          content.page !== page ||
          !Array.isArray(content.sections)
        ) {
          throw new Error("invalid_content_page");
        }
        if (!abort.signal.aborted) {
          setResult(content);
          onViewed(runId);
        }
      } catch {
        if (!abort.signal.aborted) {
          setFailed(true);
        }
      }
    }
    setResult(null);
    setFailed(false);
    load().catch(() => undefined);
    return () => abort.abort();
  }, [endpoint, onViewed, request, runId, versionId]);

  const current = result?.page === page ? result : null;
  const pageCount = Math.max(
    1,
    Math.ceil(
      (current?.totalSections ?? 0) / PROJECT_DOCUMENT_CONTENT_PAGE_SIZE
    )
  );
  return (
    <section
      className="space-y-3 rounded-lg border border-blue-200 bg-white p-3"
      data-testid={`project-document-content-${versionId}`}
    >
      <h5 className="font-semibold text-slate-950" ref={heading} tabIndex={-1}>
        {zh ? "提取的原文" : "Extracted text"}
      </h5>
      <p className="text-sm text-slate-600">
        {zh
          ? "请与原文件核对。文字提取可能遗漏内容或版式。查看原文无需将其发送给 AI。可在项目信息中确认需要使用的内容，并单独授权 AI 使用。"
          : "Compare this text with the original. Extraction can miss content or formatting. Viewing stays local. Confirm any relevant Facts and authorize them separately before discussing them in Project Chat."}
      </p>
      {failed ? (
        <div className="space-y-2" role="alert">
          <p className="text-sm text-amber-900">
            {zh
              ? "暂无法读取提取内容。请确认文件仍可用后重试。"
              : "Extracted text is unavailable. Check that the file is still available and try again."}
          </p>
          <Button
            onClick={() => setRequest({ page })}
            size="sm"
            type="button"
            variant="outline"
          >
            {zh ? "重试" : "Try again"}
          </Button>
        </div>
      ) : current ? (
        <>
          {current.status === "partial" ? (
            <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-900">
              {zh
                ? "只提取了部分内容。扫描图像、缺失页面或截断的段落需要核对原文件。"
                : "Only part of this file was extracted. Check the original for scanned images, missing pages or truncated sections."}
            </p>
          ) : null}
          {current.sections.length === 0 ? (
            <p className="text-sm">
              {zh
                ? "此处没有可显示的文字。"
                : "There is no text to display on this page."}
            </p>
          ) : (
            <ol
              aria-label={zh ? "提取的段落" : "Extracted sections"}
              className="max-h-[28rem] space-y-3 overflow-y-auto"
            >
              {current.sections.map((section) => (
                <li
                  className="rounded-md bg-slate-50 p-3"
                  key={section.ordinal}
                >
                  <h6 className="font-medium text-slate-700">
                    {zh
                      ? `第 ${section.ordinal} 段`
                      : `Section ${section.ordinal}`}
                    {sourceLabel(section.locator, zh)
                      ? ` · ${sourceLabel(section.locator, zh)}`
                      : null}
                  </h6>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-900">
                    {section.excerpt}
                  </p>
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <output>
              {zh
                ? `第 ${page} 页，共 ${pageCount} 页 · ${current.totalSections} 段`
                : `Page ${page} of ${pageCount} · ${current.totalSections} sections`}
            </output>
            {pageCount > 1 ? (
              <>
                <Button
                  disabled={page <= 1}
                  onClick={() => setRequest({ page: page - 1 })}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {zh ? "上一页" : "Previous page"}
                </Button>
                <Button
                  disabled={page >= pageCount}
                  onClick={() => setRequest({ page: page + 1 })}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {zh ? "下一页" : "Next page"}
                </Button>
              </>
            ) : null}
          </div>
        </>
      ) : (
        <output className="block text-sm">
          {zh
            ? "正在加载此文件的提取内容…"
            : "Loading extracted text for this file…"}
        </output>
      )}
    </section>
  );
}
