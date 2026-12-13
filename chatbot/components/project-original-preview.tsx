"use client";

import { useEffect, useRef, useState } from "react";
import {
  type ProjectDocumentRow,
  projectDocumentDownloadUrl,
} from "@/lib/workspace/project-documents-view";

const previewTypes = new Set(["application/pdf", "image/jpeg", "image/png"]);

function PdfPreview({ bytes, zh }: { bytes: Uint8Array; zh: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    let active = true;
    let dispose: (() => void) | undefined;
    setState("loading");

    async function draw() {
      const pdfjs = await import("pdfjs-dist");
      if (!active || !canvas.current) {
        return;
      }
      const worker = new Worker(
        new URL("./project-pdf-preview-worker.mjs", import.meta.url),
        { type: "module" }
      );
      const pdfWorker = pdfjs.PDFWorker.create({ port: worker });
      const task = pdfjs.getDocument({
        data: bytes.slice(),
        worker: pdfWorker,
        enableXfa: false,
        useWasm: false,
      });
      dispose = () => {
        task
          .destroy()
          .finally(() => {
            pdfWorker.destroy();
            worker.terminate();
          })
          .catch(() => undefined);
      };
      const pdf = await task.promise;
      const page = await pdf.getPage(pageNumber);
      const surface = canvas.current;
      if (!active || !surface) {
        return;
      }
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: Math.min(2, 1400 / Math.max(original.width, original.height)),
      });
      surface.width = Math.ceil(viewport.width);
      surface.height = Math.ceil(viewport.height);
      await page.render({ canvas: surface, viewport }).promise;
      if (active) {
        setPageCount(pdf.numPages);
        setState("ready");
      }
    }
    draw().catch(() => {
      if (active) {
        setState("failed");
      }
    });
    return () => {
      active = false;
      dispose?.();
    };
  }, [bytes, pageNumber]);

  return (
    <div className="space-y-2">
      {pageCount > 1 ? (
        <div className="flex items-center justify-between gap-2 text-sm">
          <button
            className="rounded border px-2 py-1 disabled:opacity-40"
            disabled={pageNumber <= 1}
            onClick={() => setPageNumber(pageNumber - 1)}
            type="button"
          >
            {zh ? "上一页" : "Previous"}
          </button>
          <span>
            {pageNumber} / {pageCount}
          </span>
          <button
            className="rounded border px-2 py-1 disabled:opacity-40"
            disabled={pageNumber >= pageCount}
            onClick={() => setPageNumber(pageNumber + 1)}
            type="button"
          >
            {zh ? "下一页" : "Next"}
          </button>
        </div>
      ) : null}
      {state !== "ready" ? (
        <output className="block text-sm text-slate-600">
          {state === "loading"
            ? zh
              ? "正在加载预览…"
              : "Loading preview…"
            : zh
              ? "无法预览，请下载原件查看。"
              : "Preview unavailable. Download the original to view it."}
        </output>
      ) : null}
      <canvas
        aria-label={zh ? "PDF 原件预览" : "Original PDF preview"}
        className="mx-auto h-auto max-w-full bg-white shadow-sm"
        data-testid="project-original-pdf"
        hidden={state !== "ready"}
        key={pageNumber}
        ref={canvas}
      />
    </div>
  );
}

export function ProjectOriginalPreview({
  projectId,
  row,
  locale,
  onAccessDenied,
}: {
  projectId: string;
  row: ProjectDocumentRow;
  locale: string;
  onAccessDenied?: () => void;
}) {
  const zh = locale.startsWith("zh");
  const url = projectDocumentDownloadUrl({
    projectId,
    assetId: row.assetId,
    versionId: row.versionId,
  });
  const allowed =
    row.downloadAvailable === true &&
    row.lifecycle === "active" &&
    row.storageStatus === "stored" &&
    row.securityStatus === "clean";
  const mime = row.canonicalMime;
  const [preview, setPreview] = useState<Uint8Array | string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!allowed || !previewTypes.has(mime)) {
      return;
    }
    const controller = new AbortController();
    let objectUrl: string | undefined;
    setPreview(null);
    setFailed(false);
    async function load() {
      const response = await fetch(url, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok || response.headers.get("Content-Type") !== mime) {
        if (
          !controller.signal.aborted &&
          [401, 403, 404].includes(response.status)
        ) {
          onAccessDenied?.();
        }
        throw new Error("preview_unavailable");
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (controller.signal.aborted) {
        return;
      }
      if (mime === "application/pdf") {
        setPreview(bytes);
      } else {
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        setPreview(objectUrl);
      }
    }
    load().catch(() => {
      if (!controller.signal.aborted) {
        setFailed(true);
      }
    });
    return () => {
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [allowed, mime, url, onAccessDenied]);

  if (!allowed || !previewTypes.has(mime) || failed || !preview) {
    return (
      <output className="block rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
        {allowed
          ? failed || !previewTypes.has(mime)
            ? zh
              ? "请下载原件查看。"
              : "Download the original to view it."
            : zh
              ? "正在加载预览…"
              : "Loading preview…"
          : zh
            ? "此版本暂不可查看。"
            : "This version is unavailable."}
      </output>
    );
  }
  return typeof preview === "string" ? (
    // biome-ignore lint/performance/noImgElement: Authorized browser-local object URL.
    <img
      alt={row.displayName ?? (zh ? "图片原件" : "Original image")}
      className="mx-auto max-h-[65vh] max-w-full rounded object-contain"
      data-testid="project-original-image"
      src={preview}
    />
  ) : (
    <PdfPreview bytes={preview} zh={zh} />
  );
}
