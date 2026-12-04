import { projectDocumentHandlers } from "@/lib/project-documents/runtime";

export async function GET(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  return projectDocumentHandlers.readReviewedInformation(request, projectId);
}
