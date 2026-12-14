import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { ZipFile } from "yazl";

const office =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const escapeXml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export async function gsDocx(text: string): Promise<Buffer> {
  const archive = new ZipFile();
  const add = (name: string, xml: string) =>
    archive.addBuffer(Buffer.from(xml), name);
  add(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  );
  add(
    "_rels/.rels",
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="word/document.xml"/></Relationships>`
  );
  const paras = text
    .split(/\r?\n/)
    .map(
      (line) =>
        `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`
    )
    .join("");
  add(
    "word/document.xml",
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1200" w:bottom="1200" w:left="1300" w:right="1300"/></w:sectPr></w:body></w:document>`
  );
  archive.end();
  const chunks: Buffer[] = [];
  for await (const chunk of archive.outputStream as Readable) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** Convert only the server-generated OOXML above, never a customer upload. */
export async function gsPdf(docx: Buffer) {
  const dir = await mkdtemp(join(tmpdir(), "student500-gs-"));
  try {
    const file = join(dir, "working.docx");
    await writeFile(file, docx, { mode: 0o600 });
    await promisify(execFile)(
      "libreoffice",
      [
        `-env:UserInstallation=${pathToFileURL(join(dir, "profile")).href}`,
        "--headless",
        "--convert-to",
        "pdf:writer_pdf_Export",
        "--outdir",
        dir,
        file,
      ],
      { timeout: 20_000, maxBuffer: 8192 }
    );
    return await readFile(join(dir, "working.pdf"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
