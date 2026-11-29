import { staffCopilotHandler } from "@/lib/staff-copilot/runtime";

export async function POST(request: Request) {
  return await staffCopilotHandler.postDraft(request);
}
