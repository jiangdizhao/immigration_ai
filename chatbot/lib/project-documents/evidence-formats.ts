import { MATTER_DOCUMENT_MIME } from "@/lib/matter-documents/formats";
import {
  extractCsv,
  extractJson,
  extractTextDocument,
} from "@/lib/matter-documents/processing/text";
import type { ProcessingResult } from "@/lib/matter-documents/processing/types";

export type ProjectEvidenceFormat =
  | "text"
  | "json"
  | "csv"
  | "docx"
  | "pdf"
  | "jpeg"
  | "png";

export type ProjectEvidenceFormatRule = {
  format: ProjectEvidenceFormat;
  maxBytes: number;
};

const MIB = 1024 * 1024;

const RULES: Record<string, ProjectEvidenceFormatRule> = {
  [MATTER_DOCUMENT_MIME.txt]: { format: "text", maxBytes: 2 * MIB },
  [MATTER_DOCUMENT_MIME.markdown]: { format: "text", maxBytes: 2 * MIB },
  [MATTER_DOCUMENT_MIME.json]: { format: "json", maxBytes: 2 * MIB },
  [MATTER_DOCUMENT_MIME.csv]: { format: "csv", maxBytes: 2 * MIB },
  [MATTER_DOCUMENT_MIME.docx]: { format: "docx", maxBytes: 8 * MIB },
  [MATTER_DOCUMENT_MIME.pdf]: { format: "pdf", maxBytes: 8 * MIB },
  [MATTER_DOCUMENT_MIME.jpeg]: { format: "jpeg", maxBytes: 8 * MIB },
  [MATTER_DOCUMENT_MIME.png]: { format: "png", maxBytes: 8 * MIB },
};

export function supportsProjectOcr(format: ProjectEvidenceFormat | undefined) {
  return format === "pdf" || format === "jpeg" || format === "png";
}

export function projectEvidenceFormat(
  canonicalMime: string
): ProjectEvidenceFormatRule | null {
  return RULES[canonicalMime] ?? null;
}

export function projectEvidenceMaxBytes(canonicalMime: string): number | null {
  return projectEvidenceFormat(canonicalMime)?.maxBytes ?? null;
}

/**
 * Deterministic format dispatch. Returns `null` for a format we deliberately do not
 * process (the caller then records an `unsupported` run); throws only for genuinely
 * malformed or unreadable input.
 */
export async function parseProjectEvidenceDocument(input: {
  bytes: Uint8Array;
  canonicalMime: string;
}): Promise<ProcessingResult | null> {
  const rule = projectEvidenceFormat(input.canonicalMime);
  if (!rule) {
    return null;
  }
  if (
    rule.format === "pdf" ||
    rule.format === "jpeg" ||
    rule.format === "png"
  ) {
    const { projectDocumentOcr } = await import("./local-ocr");
    if (rule.format !== "pdf") {
      const { extractImage } = await import(
        "@/lib/matter-documents/processing/vision"
      );
      return extractImage({
        bytes: input.bytes,
        mediaType: rule.format === "jpeg" ? "image/jpeg" : "image/png",
        vision: projectDocumentOcr,
        signal: AbortSignal.timeout(10_000),
      });
    }
    const { processMatterDocument } = await import(
      "@/lib/matter-documents/processing/registry"
    );
    return processMatterDocument({
      format: "pdf",
      bytes: input.bytes,
      documentId: "project-document",
      vision: projectDocumentOcr,
    });
  }
  if (process.env.NODE_ENV === "production" && rule.format === "docx") {
    // Reuse the packaged native worker so the Next server bundle does not try
    // to load PDF.js and its worker as in-process dependencies.
    const { runParserWorker } = await import(
      "@/lib/matter-documents/processing/parser-worker"
    );
    return (
      await runParserWorker({
        format: rule.format,
        bytes: input.bytes,
        renderScannedPages: false,
      })
    ).result;
  }
  switch (rule.format) {
    case "text":
      return extractTextDocument(input.bytes);
    case "json":
      return extractJson(input.bytes);
    case "csv":
      return extractCsv(input.bytes);
    case "docx": {
      // Loaded on demand: the Project evidence path must not pull the Office/PDF
      // parser dependency tree into every request that only resolves text facts.
      const { extractDocx } = await import(
        "@/lib/matter-documents/processing/office"
      );
      return await extractDocx(input.bytes);
    }
    default:
      return null;
  }
}
