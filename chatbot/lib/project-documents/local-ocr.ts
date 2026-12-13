import { execFile } from "node:child_process";
import type { DocumentVisionExtractor } from "@/lib/matter-documents/processing/types";

export const projectDocumentOcr: DocumentVisionExtractor = {
  extract({ bytes, signal }) {
    return new Promise((resolve, reject) => {
      const child = execFile(
        "tesseract",
        ["stdin", "stdout", "-l", "eng", "--psm", "3"],
        { timeout: 8000, signal, maxBuffer: 256 * 1024 },
        (error, stdout) => {
          if (error) {
            reject(new Error("vision_unavailable"));
          } else {
            resolve(stdout);
          }
        }
      );
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(bytes);
    });
  },
};
