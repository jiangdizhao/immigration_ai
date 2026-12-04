import { projectDocumentHandlers } from "@/lib/project-documents/runtime";

async function handle(
  request: Request,
  context: { params: Promise<{ projectId: string; assetId: string }> }
) {
  const { projectId, assetId } = await context.params;
  return projectDocumentHandlers.interpretDocument(request, projectId, assetId);
}

export { handle as GET, handle as PATCH, handle as POST };
