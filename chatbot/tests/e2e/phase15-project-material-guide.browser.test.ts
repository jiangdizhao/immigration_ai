import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type Route, test } from "@playwright/test";
import tailwindcss from "@tailwindcss/postcss";
import { build } from "esbuild";
import postcss from "postcss";
import { MAX_MATTER_DOCUMENT_BYTES } from "../../lib/matter-documents/formats";

const projectId = "11111111-1111-4111-8111-111111111111";
const assetId = "22222222-2222-4222-8222-222222222222";
const versionId = "33333333-3333-4333-8333-333333333333";
const runId = "44444444-4444-4444-8444-444444444444";
const otherVersion = "55555555-5555-4555-8555-555555555555";

const fixture = `
import { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ProjectDocumentsPanel } from "./components/project-documents-panel";
import { ProjectFactsPanel } from "./components/project-facts-panel";
import { ProjectGuidanceCard } from "./components/project-guidance-card";
import { materialReturnDestination } from "./lib/workspace/project-guidance";
import { locateGuidanceControl } from "./lib/workspace/project-guidance-navigation";
import { getWorkspaceCopy } from "./lib/workspace-copy";

const projectId = "${projectId}";
const locale = new URLSearchParams(location.search).get("locale") ?? "en";
document.documentElement.lang = locale;
const copy = getWorkspaceCopy(locale).projectEntry.documents;
const factsCopy = getWorkspaceCopy(locale).projectEntry.facts;
const withFacts = new URLSearchParams(location.search).has("facts");
const school = {
  id: "school:alpha", kind: "school_application", targetKind: "school_application",
  targetId: "alpha", title: "School Alpha", sourceKey: "schoolApplications", progress: "ready",
  record: { institution: { name: "School Alpha" } },
  actions: [{ code: "add_application_reference", actionability: "executable" }],
};
const available = !location.search.includes("restricted");
const journey = {
  project: { id: projectId, status: "active" },
  nodes: [school, { ...school, id: "school:beta", targetId: "beta", title: "School Beta" }],
  sources: [{ key: "projectDocuments", state: available ? "available" : "restricted" },
    { key: "schoolApplications", state: "available" }],
  workflowProjection: { tasks: [] },
};
function Fixture() {
  const region = useRef(null);
  const [view, setView] = useState("applications");
  const [destination, setDestination] = useState(null);
  const [material, setMaterial] = useState(null);
  const [origin, setOrigin] = useState(null);
  const [node, setNode] = useState(school);
  const [facts, setFacts] = useState(null);
  const [factsRefresh, setFactsRefresh] = useState(0);
  const [returnedDocument, setReturnedDocument] = useState(null);
  const returnToOrigin = materialReturnDestination(journey, origin);
  function navigate(target) {
    if (target.view === "documents" && target.nodeId && view !== "documents") setOrigin({ projectId, nodeId: target.nodeId });
    if (target.view === "applications" && target.nodeId) setNode(journey.nodes.find((item) => item.id === target.nodeId));
    if (target.materialReturn) setReturnedDocument(target.materialDocument ?? material);
    setDestination({ ...target });
    setView(target.view);
  }
  useLayoutEffect(() => {
    if (!destination || !region.current) return;
    const currentRegion = region.current;
    let cleanup = locateGuidanceControl(currentRegion, destination);
    const observer = new MutationObserver(() => {
      cleanup = locateGuidanceControl(currentRegion, destination);
      if (cleanup) observer.disconnect();
    });
    if (!cleanup) observer.observe(currentRegion, { childList: true, subtree: true });
    return () => { observer.disconnect(); cleanup?.(); };
  }, [destination, view]);
  return <main ref={region}>
    <ProjectGuidanceCard journey={journey} node={node} task={null} locale={locale} busy={false} onNavigate={navigate} interaction={{
      view, material, returnToMaterialOrigin: returnToOrigin
    }} />
    {view === "documents" ? <>
      <ProjectDocumentsPanel enabled={available} local locale={locale} copy={copy} projectId={projectId}
        projectRevision={1} onMaterialProgress={setMaterial} documentFacts={facts} factsAvailable={withFacts}
        factLabels={factsCopy.keyLabels} onNavigate={navigate} returnToOrigin={returnToOrigin}
        onFactsRefresh={() => { setFacts(null); setFactsRefresh((current) => current + 1); }} />
      {withFacts ? <ProjectFactsPanel copy={factsCopy} documentVersionId={destination?.documentVersionId} projectId={projectId}
        enabled locale={locale} refreshKey={factsRefresh} onProjection={setFacts} /> : null}
    </> :
      <details data-testid="school-supporting-materials"><summary>{node.title} supporting materials</summary>
        <p data-testid="selected-version">{returnedDocument?.versionId}</p>
      </details>}
  </main>;
}
createRoot(document.getElementById("root")).render(<Fixture />);
`;

let bundle = "";
let workspaceCss = "";
test.beforeAll(async () => {
  const globals = resolve(process.cwd(), "app/globals.css");
  workspaceCss = (
    await postcss([tailwindcss()]).process(await readFile(globals, "utf8"), {
      from: globals,
    })
  ).css;
  const result = await build({
    absWorkingDir: process.cwd(),
    stdin: { contents: fixture, loader: "tsx", resolveDir: process.cwd() },
    platform: "browser",
    jsx: "automatic",
    bundle: true,
    write: false,
  });
  bundle = result.outputFiles[0]?.text ?? "";
});

async function serveFixture(route: Route) {
  const url = route.request().url();
  if (url.endsWith("/fixture.js")) {
    await route.fulfill({
      body: bundle,
      contentType: "application/javascript",
    });
  } else if (url.endsWith("/workspace.css")) {
    await route.fulfill({ body: workspaceCss, contentType: "text/css" });
  } else {
    await route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/workspace.css"></head><body><div id="root" class="mx-auto max-w-2xl p-5"></div><script src="/fixture.js"></script></body></html>',
    });
  }
}

test("materials guide highlights the picker, checks the exact file and returns to the originating School", async ({
  page,
}, testInfo) => {
  let security = "pending";
  let uploaded = false;
  let extracted = false;
  const finishUpload = Promise.withResolvers<void>();
  const actions: string[] = [];
  await page.route("http://127.0.0.1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      url.pathname === `/api/projects/${projectId}` &&
      request.method() === "GET"
    ) {
      await route.fulfill({
        json: {
          project: { id: projectId, revision: security === "clean" ? 5 : 4 },
        },
      });
    } else if (
      url.pathname.endsWith("/evidence") &&
      request.method() === "GET"
    ) {
      expect(url.searchParams.get("versionId")).toBe(versionId);
      expect(url.searchParams.get("runId")).toBe(runId);
      await route.fulfill({
        json: {
          content: {
            versionId,
            runId,
            page: 1,
            status: "complete",
            totalSections: 1,
            sections: [
              {
                ordinal: 1,
                locator: { kind: "page", page: 1 },
                excerpt:
                  "Original synthetic text can still be read without any saved Fact.",
              },
            ],
          },
        },
      });
    } else if (url.pathname.endsWith("/evidence")) {
      const body = request.postDataJSON();
      expect(body.versionId).toBe(versionId);
      actions.push(body.action);
      if (body.action === "scan") {
        security = "clean";
        await route.fulfill({
          json: { scan: { securityStatus: security, projectRevision: 5 } },
        });
      } else {
        extracted = true;
        await route.fulfill({
          json: {
            evidence: { runId, status: "complete", candidateCount: 1 },
            proposedFacts: null,
          },
        });
      }
    } else if (request.url().endsWith("/documents")) {
      if (request.method() === "POST") {
        expect(request.headers()["x-project-document-local-consent"]).toBe(
          "local-synthetic-files-v1"
        );
        expect(request.postDataBuffer()?.toString()).toBe("synthetic-only PDF");
        await finishUpload.promise;
        uploaded = true;
        await route.fulfill({
          status: 201,
          json: {
            document: {
              assetId,
              versionId,
              storageStatus: "stored",
              securityStatus: security,
              projectRevision: 4,
            },
          },
        });
      } else {
        await route.fulfill({
          json: {
            documents: uploaded
              ? [
                  {
                    assetId,
                    versionId,
                    versionNumber: 1,
                    lifecycle: "active",
                    canonicalMime: "application/pdf",
                    originKind: "direct_upload",
                    byteSize: 18,
                    storageStatus: "stored",
                    securityStatus: security,
                    processingAvailable: true,
                    processing:
                      security === "clean"
                        ? {
                            status: extracted ? "complete" : "not_started",
                            candidateCount: extracted ? 1 : 0,
                            runId: extracted ? runId : null,
                          }
                        : undefined,
                  },
                ]
              : [],
          },
        });
      }
    } else {
      await serveFixture(route);
    }
  });

  await page.goto("http://127.0.0.1/materials");
  const guide = page.getByTestId("project-action-guide");
  await guide
    .getByRole("button", { name: "Upload supporting materials" })
    .click();
  const picker = page.getByTestId("project-document-upload");
  await expect(picker).toHaveAccessibleName("Select file");
  await expect(picker).toBeFocused();
  await expect(picker).toHaveCSS("outline-style", "solid");
  await expect(picker).toHaveCSS("outline-width", "2px");
  await expect(picker).toHaveCSS("height", "40px");
  await expect(page.getByText(/Supported formats.*25 MiB/u)).toBeVisible();
  await expect(page.locator('input[type="file"]')).toBeHidden();
  const submit = page.getByRole("button", {
    name: "Upload a Project document",
  });
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAccessibleDescription(
    "Select a file to continue."
  );
  if (process.env.PHASE15_PICKER_SCREENSHOTS) {
    await page.screenshot({ path: testInfo.outputPath("picker-after-en.png") });
  }

  const invalidChooser = page.waitForEvent("filechooser");
  await picker.click();
  await (await invalidChooser).setFiles({
    name: "Synthetic.exe",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("unsupported format"),
  });
  await expect(page.getByText("Synthetic.exe", { exact: true })).toBeVisible();
  await expect(submit).toHaveAccessibleDescription(/supported formats/u);
  const consent = page.getByRole("checkbox", {
    name: /local synthetic testing/u,
  });
  await consent.check();
  await expect(submit).toBeDisabled();

  const replacementChooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace file" }).press("Enter");
  const synthetic = {
    name: "Synthetic.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("synthetic-only PDF"),
  };
  await (await replacementChooser).setFiles(synthetic);
  await expect(page.getByText("Synthetic.pdf", { exact: true })).toBeVisible();
  await expect(page.getByText("18 B", { exact: true })).toBeVisible();
  await expect(consent).not.toBeChecked();
  await expect(submit).toHaveAccessibleDescription(
    "Confirm your consent to enable upload."
  );
  await expect(submit).toBeDisabled();

  await page.getByRole("button", { name: "Remove file" }).click();
  await expect(page.getByText("Synthetic.pdf", { exact: true })).toHaveCount(0);
  await expect(picker).toHaveAccessibleName("Select file");
  await expect(picker).toBeFocused();
  await expect(submit).toHaveAccessibleDescription(
    "Select a file to continue."
  );

  const chooser = page.waitForEvent("filechooser");
  await picker.click();
  await (await chooser).setFiles(synthetic);
  await consent.check();
  await expect(submit).toBeEnabled();
  try {
    await submit.click();
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveAccessibleDescription(
      /operation is in progress/u
    );
    await expect(picker).toBeDisabled();
  } finally {
    finishUpload.resolve();
  }
  await guide.getByRole("button", { name: "Check the saved file" }).click();
  await expect(
    page.getByTestId(`project-document-scan-${versionId}`)
  ).toBeFocused();
  await page.getByTestId(`project-document-scan-${versionId}`).click();
  await guide
    .getByRole("button", { name: "Extract information for review" })
    .click();
  await expect(
    page.getByTestId(`project-document-extract-${versionId}`)
  ).toBeFocused();
  await page.getByTestId(`project-document-extract-${versionId}`).click();
  const processed = page.getByTestId(`project-document-card-${versionId}`);
  await expect(processed.getByText("Extraction complete")).toBeVisible();
  await expect(
    processed.getByText(/Saving structured information could not be confirmed/u)
  ).toBeVisible();
  await guide.getByRole("button", { name: "View extracted content" }).click();
  const readText = processed.getByRole("button", {
    name: "View extracted content",
  });
  await expect(readText).toBeFocused();
  await readText.click();
  await expect(
    processed.getByText(
      "Original synthetic text can still be read without any saved Fact."
    )
  ).toBeVisible();
  await guide
    .getByRole("button", { name: "Continue preparing your application" })
    .click();
  await expect(
    page.getByText("School Alpha supporting materials")
  ).toBeFocused();
  await expect(page.getByTestId("selected-version")).toHaveText(versionId);
  expect(actions).toEqual(["scan", "extract"]);

  await page.goto("http://127.0.0.1/materials?restricted");
  await expect(
    guide.getByRole("button", { name: "Upload supporting materials" })
  ).toHaveCount(0);
});

test("Chinese upload control localizes selection, file size, consent and rejected-file recovery", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 430, height: 850 });
  await page.route("http://127.0.0.1/**", async (route) => {
    const request = route.request();
    if (request.url().endsWith("/documents")) {
      await route.fulfill(
        request.method() === "POST"
          ? {
              status: 400,
              json: {
                error:
                  "The file content does not match its extension and type.",
              },
            }
          : { json: { documents: [] } }
      );
    } else {
      await serveFixture(route);
    }
  });
  await page.goto("http://127.0.0.1/materials?locale=zh-CN");
  await page
    .getByTestId("project-action-guide")
    .getByRole("button", { name: "上传支持材料" })
    .click();
  const picker = page.getByRole("button", { name: "选择文件", exact: true });
  await expect(picker).toBeFocused();
  await expect(page.locator('input[type="file"]')).toBeHidden();
  await expect(page.getByText(/每个文件最大 25 MiB/u)).toBeVisible();
  const submit = page.getByRole("button", {
    name: "上传项目文件",
    exact: true,
  });
  await expect(submit).toHaveAccessibleDescription("请先选择文件。");
  const largeChooser = page.waitForEvent("filechooser");
  await picker.click();
  await (await largeChooser).setFiles({
    name: "超出大小限制.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.alloc(MAX_MATTER_DOCUMENT_BYTES + 1),
  });
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAccessibleDescription(
    "文件过大，请选择不超过 25 MiB 的文件。"
  );

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "更换文件" }).click();
  await (await chooser).setFiles({
    name: "测试材料.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.alloc(1536),
  });
  await expect(page.getByText("测试材料.pdf", { exact: true })).toBeVisible();
  await expect(page.getByText("1.5 KiB", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "更换文件" })).toBeVisible();
  await expect(page.getByRole("button", { name: "移除文件" })).toBeVisible();
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAccessibleDescription("请先勾选同意选项。");
  if (process.env.PHASE15_PICKER_SCREENSHOTS) {
    await page.screenshot({ path: testInfo.outputPath("picker-after-zh.png") });
  }
  await page.getByRole("checkbox").check();
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAccessibleDescription(
    "文件未通过上传检查，请重新选择。"
  );
  await page.getByRole("button", { name: "移除文件" }).click();
  await expect(picker).toBeFocused();
  await expect(submit).toHaveAccessibleDescription("请先选择文件。");
});

test("completed extraction survives refresh and opens review for the exact document version", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  let extracted = false;
  let confirmed = false;
  const finishExtract = Promise.withResolvers<void>();
  const primaryFact = {
    assertionId: "fixture-fact-a",
    assertionVersion: 1,
    key: "study.course",
    valueType: "string",
    value: "Synthetic Data Science Course",
    originKind: "document_extracted",
    sourceEvidenceRef: "fixture-ref-a",
    sourceDocumentVersionId: versionId,
  };
  const otherFact = {
    ...primaryFact,
    assertionId: "fixture-fact-b",
    sourceEvidenceRef: "fixture-ref-b",
    sourceDocumentVersionId: otherVersion,
    value: "Other version course",
  };
  const row = {
    assetId,
    versionId,
    versionNumber: 2,
    lifecycle: "active",
    canonicalMime: "application/pdf",
    originKind: "direct_upload",
    byteSize: 1536,
    createdAt: "2026-12-04T01:30:00.000Z",
    storageStatus: "stored",
    securityStatus: "clean",
    processingAvailable: true,
  };
  await page.route("http://127.0.0.1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      url.pathname === `/api/projects/${projectId}` &&
      request.method() === "GET"
    ) {
      await route.fulfill({
        json: { project: { id: projectId, revision: 5 } },
      });
    } else if (
      url.pathname.endsWith("/evidence") &&
      request.method() === "GET"
    ) {
      expect(url.searchParams.get("versionId")).toBe(versionId);
      expect(url.searchParams.get("runId")).toBe(runId);
      const pageNumber = Number(url.searchParams.get("page"));
      await route.fulfill({
        json: {
          content: {
            versionId,
            runId,
            page: pageNumber,
            status: "complete",
            totalSections: 23,
            sections: [
              {
                ordinal: pageNumber === 1 ? 1 : 21,
                locator: { kind: "block", start: pageNumber, end: pageNumber },
                excerpt:
                  pageNumber === 1
                    ? "Synthetic extract with a literal <script> tag\nApplicant name: Alex Chen"
                    : "Later section from the same saved run.",
              },
            ],
          },
        },
      });
    } else if (url.pathname.endsWith("/evidence")) {
      expect(request.postDataJSON()).toMatchObject({
        versionId,
        action: "extract",
      });
      await finishExtract.promise;
      extracted = true;
      await route.fulfill({
        json: {
          evidence: { runId, status: "complete", candidateCount: 23 },
          proposedFacts: { proposedCount: 1, failedCount: 1, skipped: false },
        },
      });
    } else if (request.url().endsWith("/documents")) {
      await route.fulfill({
        json: {
          documents: [
            {
              ...row,
              processing: extracted
                ? { runId, status: "complete", candidateCount: 23 }
                : { runId: null, status: "not_started", candidateCount: 0 },
            },
            {
              ...row,
              versionId: otherVersion,
              versionNumber: 1,
              processing: {
                runId: "older-run",
                status: "complete",
                candidateCount: 1,
              },
            },
          ],
        },
      });
    } else if (request.url().endsWith("/facts")) {
      if (request.method() === "POST") {
        expect(request.postDataJSON()).toMatchObject({
          action: "confirm",
          items: [
            { assertionId: primaryFact.assertionId, assertionVersion: 1 },
          ],
        });
        expect(request.postDataJSON().items).toHaveLength(1);
        confirmed = true;
      }
      await route.fulfill({
        json: {
          projection: {
            candidates: [
              ...(extracted
                ? [
                    {
                      ...primaryFact,
                      state: confirmed ? "customer_confirmed" : "proposed",
                    },
                  ]
                : []),
              { ...otherFact, state: "proposed" },
            ],
            authorizedForAI: [],
            conflictCount: 0,
          },
        },
      });
    } else {
      await serveFixture(route);
    }
  });

  await page.goto("http://127.0.0.1/materials?facts");
  const guide = page.getByTestId("project-action-guide");
  const openDocuments = () =>
    guide.getByRole("button", { name: "Upload supporting materials" }).click();
  await openDocuments();
  const card = page.getByTestId(`project-document-card-${versionId}`);
  await expect(card.getByText("Extraction not started")).toBeVisible();
  try {
    await card
      .getByRole("button", { name: "Extract information", exact: true })
      .click();
    await expect(card.getByText("Extracting information…")).toBeVisible();
  } finally {
    finishExtract.resolve();
  }
  await expect(card.getByText("Extraction complete")).toBeVisible();
  await expect(
    card.getByText(/23 text sections were extracted/u)
  ).toBeVisible();
  await expect(card.getByText(/1 item could not be saved/u)).toBeVisible();
  await expect(card.getByText(primaryFact.value)).toBeVisible();
  await expect(card.getByText(otherFact.value)).toHaveCount(0);
  await expect(card.getByText("PDF file")).toBeVisible();
  await expect(card.getByText(/1\.5 KiB/u)).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Review extracted information" })
  ).toBeEnabled();
  if (process.env.PHASE15_VISIBILITY_SCREENSHOTS) {
    await page.screenshot({
      path: testInfo.outputPath("extraction-results-en.png"),
    });
  }

  await page.reload();
  await openDocuments();
  await expect(card.getByText("Extraction complete")).toBeVisible();
  await expect(card.getByText(primaryFact.value)).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Extract information", exact: true })
  ).toHaveCount(0);
  await card.getByRole("button", { name: "View extracted content" }).click();
  const content = page.getByTestId(`project-document-content-${versionId}`);
  await expect(content.getByText(/literal <script> tag/u)).toBeVisible();
  await expect(content.locator("script")).toHaveCount(0);
  await expect(content.getByText("Page 1 of 2 · 23 sections")).toBeVisible();
  if (process.env.PHASE15_FINAL_SCREENSHOTS) {
    await content.screenshot({
      path: testInfo.outputPath("t3-final-extracted-content-en.png"),
    });
  }
  await content.getByRole("button", { name: "Next page" }).click();
  await expect(
    content.getByText("Later section from the same saved run.")
  ).toBeVisible();
  await expect(content.getByText("Page 2 of 2 · 23 sections")).toBeVisible();
  await card
    .getByRole("button", { name: "Review extracted information" })
    .click();
  const confirm = page.getByTestId(`project-facts-review-${versionId}`);
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveCSS("outline-width", "2px");
  const facts = page.getByTestId("project-facts-panel");
  await expect(facts.getByText(primaryFact.value)).toBeVisible();
  await expect(facts.getByText(otherFact.value)).toHaveCount(0);
  await confirm.click();
  await expect(
    facts.getByText(
      "Saved. Review confirmation and AI use here, or return to your preparation."
    )
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Review extracted information" })
  ).toHaveCount(0);
  await guide
    .getByRole("button", { name: "Continue preparing your application" })
    .click();
  await expect(
    page.getByText("School Alpha supporting materials")
  ).toBeFocused();
  await expect(page.getByTestId("selected-version")).toHaveText(versionId);
});

test("Chinese document cards show persisted partial, unsupported, failed and zero-Fact outcomes", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 430, height: 850 });
  const summaries = [
    { status: "partial", candidateCount: 2, runId: "partial-run" },
    { status: "unsupported", candidateCount: 0, runId: null },
    { status: "failed", candidateCount: 0, runId: "failed-run" },
    { status: "complete", candidateCount: 0, runId: "no-facts-run" },
    { status: "complete", candidateCount: 5, runId: "revoked-run" },
  ];
  await page.route("http://127.0.0.1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/evidence")) {
      expect(url.searchParams.get("versionId")).toBe("scenario-0");
      expect(url.searchParams.get("runId")).toBe("partial-run");
      await route.fulfill({
        json: {
          content: {
            versionId: "scenario-0",
            runId: "partial-run",
            status: "partial",
            page: 1,
            totalSections: 2,
            sections: [
              {
                ordinal: 1,
                locator: { kind: "page", page: 1 },
                excerpt: "这是原始文件中的一段模拟内容。",
              },
            ],
          },
        },
      });
    } else if (url.pathname.endsWith("/facts")) {
      await route.fulfill({
        json: {
          projection: {
            candidates: [
              {
                assertionId: "partial-course",
                assertionVersion: 1,
                key: "study.course",
                value: "模拟信息技术课程",
                originKind: "document_extracted",
                state: "proposed",
                sourceEvidenceRef: "partial-course-ref",
                sourceDocumentVersionId: "scenario-0",
              },
            ],
            authorizedForAI: [],
            conflictCount: 0,
          },
        },
      });
    } else if (url.pathname.endsWith("/documents")) {
      await route.fulfill({
        json: {
          documents: summaries.map((processing, index) => ({
            assetId,
            versionId: `scenario-${index}`,
            versionNumber: index + 1,
            lifecycle: "active",
            canonicalMime:
              processing.status === "unsupported"
                ? "image/jpeg"
                : "application/pdf",
            byteSize: 1536,
            originKind: "direct_upload",
            storageStatus: "stored",
            securityStatus: "clean",
            processingAvailable: index !== 4,
            processing,
          })),
        },
      });
    } else {
      await serveFixture(route);
    }
  });
  await page.goto("http://127.0.0.1/materials?locale=zh-CN&facts");
  await page
    .getByTestId("project-action-guide")
    .getByRole("button", { name: "上传支持材料" })
    .click();
  const card = (index: number) =>
    page.getByTestId(`project-document-card-scenario-${index}`);
  await expect(
    card(0).getByText("部分内容已提取", { exact: true })
  ).toBeVisible();
  await expect(card(0).getByText(/提取了 2 段/u)).toBeVisible();
  await expect(
    card(0).getByRole("button", { name: "查看并确认提取的信息" })
  ).toBeEnabled();
  await expect(card(0).getByText("模拟信息技术课程")).toBeVisible();
  await expect(card(1).getByText("JPG 文件")).toBeVisible();
  await expect(card(1).getByText("此文件格式不支持文字提取")).toBeVisible();
  await expect(card(2).getByText("提取失败")).toBeVisible();
  await expect(card(3).getByText("提取完成")).toBeVisible();
  await expect(
    card(3).getByText("此文件暂无可供确认的结构化信息。")
  ).toBeVisible();
  await expect(
    card(3).getByRole("button", { name: "返回申请材料" })
  ).toBeEnabled();
  await expect(card(4).getByText("当前结果不可用")).toBeVisible();
  await expect(card(4).getByText("提取完成")).toHaveCount(0);
  await expect(
    card(4).getByRole("button", { name: "返回申请材料" })
  ).toHaveCount(0);
  for (let index = 0; index < summaries.length; index += 1) {
    await expect(
      card(index).getByRole("button", { name: "提取资料" })
    ).toHaveCount(0);
  }
  await card(0).getByRole("button", { name: "查看提取内容" }).click();
  const zhContent = page.getByTestId("project-document-content-scenario-0");
  await expect(
    zhContent.getByText("这是原始文件中的一段模拟内容。")
  ).toBeVisible();
  await expect(zhContent.getByText(/只提取了部分内容/u)).toBeVisible();
  if (process.env.PHASE15_FINAL_SCREENSHOTS) {
    await zhContent.screenshot({
      path: testInfo.outputPath("t3-final-extracted-content-zh.png"),
    });
  }
  if (process.env.PHASE15_VISIBILITY_SCREENSHOTS) {
    await card(0).screenshot({
      path: testInfo.outputPath("extraction-results-zh.png"),
    });
  }
  await card(0).getByRole("button", { name: "查看并确认提取的信息" }).click();
  await expect(
    page.getByTestId("project-facts-review-scenario-0")
  ).toBeFocused();
});
