import { student500PreparationDetailsForOwner } from "@/lib/student-500/postgres-repository";
import { gsDocx, gsPdf } from "@/lib/student-500/preparation/gs-document";
import { officialGsResponseText } from "@/lib/student-500/preparation/gs-questions";
import { student500PreparationHandlers } from "@/lib/student-500/preparation/runtime";
import { preparationScope } from "@/lib/student-500/preparation-details-http";
import { currentPublicRules } from "@/lib/student-500/public-rules";

type RouteContext = {
  params: Promise<{
    applicationId: string;
    draftId: string;
    projectId: string;
  }>;
};

/** Reopens one immutable, authorized provisional GS draft version. */
export async function GET(request: Request, context: RouteContext) {
  const { applicationId, draftId, projectId } = await context.params;
  const format = new URL(request.url).searchParams.get("format");
  if (format === "pdf" || format === "docx") {
    const read = () =>
      student500PreparationHandlers.getDraft(
        request,
        projectId,
        applicationId,
        draftId
      );
    const response = await read();
    if (!response.ok) return response;
    const { draft } = await response.json();
    if (draft?.id !== draftId || draft.redactedSectionCount)
      return new Response(null, { status: 409 });
    const scope = await preparationScope({ projectId, applicationId });
    if (scope instanceof Response) return scope;
    try {
      const saved = await student500PreparationDetailsForOwner(scope);
      if (!saved) return new Response(null, { status: 503 });
      const rules = await currentPublicRules(saved.context.asOfDate);
      const text = officialGsResponseText(
        draft.sections,
        saved.context,
        false,
        rules.wordLimit,
        saved.versions[0]?.details.previousStudentVisa === "yes"
      );
      const docx = await gsDocx(text);
      const bytes = format === "pdf" ? await gsPdf(docx) : docx;
      const confirm = await read();
      if (!confirm.ok) return confirm;
      const fresh = await student500PreparationDetailsForOwner(scope);
      if (
        !fresh ||
        fresh.applicationRevision !== saved.applicationRevision ||
        fresh.versions[0]?.revision !== saved.versions[0]?.revision ||
        (await currentPublicRules(fresh.context.asOfDate)).version !==
          rules.version
      )
        return new Response(null, { status: 409 });
      const after = (await confirm.json()).draft;
      if (
        after?.id !== draftId ||
        after.redactedSectionCount ||
        JSON.stringify(after.sections) !== JSON.stringify(draft.sections)
      )
        return new Response(null, { status: 409 });
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Type":
            format === "pdf"
              ? "application/pdf"
              : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="GS-working-draft-v${draft.version}.${format}"`,
        },
      });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
  return student500PreparationHandlers.getDraft(
    request,
    projectId,
    applicationId,
    draftId
  );
}
