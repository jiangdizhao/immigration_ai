import "server-only";
import { generateText } from "ai";
import { auth } from "@/app/(auth)/auth";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { getLanguageModel } from "@/lib/ai/providers";
import { schoolCommercialPreparationSchemaAvailable } from "@/lib/db/service-engagement-schema-availability";
import { staffCopilotStore } from "@/lib/db/staff-copilot-repository";
import { checkIpRateLimitStrict } from "@/lib/ratelimit";
import { exactTargetEngagementEnabled } from "@/lib/service-engagement/policy";
import { createStaffCopilotHandler } from "./http";
import { createStaffCopilotService, staffCopilotDraftPrompt } from "./service";

export function staffCopilotEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (
    exactTargetEngagementEnabled(env) &&
    env.PHASE15_M5_STAFF_COPILOT_ENABLED?.trim().toLowerCase() === "true"
  );
}

/** Small server-side discoverability check; returns no customer target fields. */
export async function hasCurrentStaffCopilotAssignment(
  actorUserId: string
): Promise<boolean> {
  if (!staffCopilotEnabled()) {
    return false;
  }
  try {
    const queue = await service.list(actorUserId);
    return queue.items.length > 0;
  } catch {
    return false;
  }
}

const service = createStaffCopilotService(staffCopilotStore, async (input) => {
  const result = await generateText({
    model: getLanguageModel(DEFAULT_CHAT_MODEL),
    prompt: staffCopilotDraftPrompt(input.kind, input.language),
    maxOutputTokens: 700,
    temperature: 0.2,
    abortSignal: AbortSignal.timeout(10_000),
  });
  return result.text;
});

export const staffCopilotHandler = createStaffCopilotHandler({
  async authenticate() {
    const session = await auth();
    return session?.user?.id
      ? {
          userId: session.user.id,
          type: session.user.type,
          role: session.user.role,
        }
      : null;
  },
  enabled: staffCopilotEnabled,
  schemaAvailable: schoolCommercialPreparationSchemaAvailable,
  async rateLimit(actorUserId) {
    try {
      await checkIpRateLimitStrict(actorUserId, {
        keyPrefix: "phase15-m5-staff-copilot",
        maxRequests: 30,
        ttlSeconds: 3600,
      });
      return true;
    } catch {
      return false;
    }
  },
  service,
});
