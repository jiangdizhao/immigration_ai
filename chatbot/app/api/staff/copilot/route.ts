import { staffCopilotHandler } from "@/lib/staff-copilot/runtime";

export async function GET(request: Request) {
  return await staffCopilotHandler.getQueue(request);
}
