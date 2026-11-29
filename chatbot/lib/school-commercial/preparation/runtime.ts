import "server-only";
import { generateText } from "ai";
import { auth } from "@/app/(auth)/auth";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { getLanguageModel } from "@/lib/ai/providers";
import { createPostgresCommercialPreparationStore } from "@/lib/db/school-commercial-preparation-repository";
import { schoolCommercialPreparationSchemaAvailable } from "@/lib/db/service-engagement-schema-availability";
import { checkIpRateLimitStrict } from "@/lib/ratelimit";
import { exactTargetEngagementEnabled } from "@/lib/service-engagement/policy";
import { createCommercialPreparationHandler } from "./http";
import { createCommercialPreparationService } from "./service";

const enabled = () =>
  exactTargetEngagementEnabled() &&
  process.env.PHASE15_M5_STAFF_COPILOT_ENABLED?.trim().toLowerCase() === "true";
const service = createCommercialPreparationService(
  createPostgresCommercialPreparationStore(),
  {
    contextualProviderEnabled: () =>
      process.env.PHASE15_M5_CONTEXTUAL_AI_ENABLED?.trim().toLowerCase() ===
      "true",
    async generateSuggestion(input) {
      const response = await generateText({
        model: getLanguageModel(DEFAULT_CHAT_MODEL),
        prompt: [
          "Write one brief administrative question for a customer in an Australian education application workflow.",
          "Use only the supplied category and status codes to decide what to ask. Do not claim a school requires anything, invent a deadline, offer immigration/legal advice, claim an application is complete, or suggest a business record was changed.",
          "Do not include names, IDs, school/course values, free-text messages, documents, URLs, or citations. The customer and assigned worker will review this wording before it is stored.",
          `Category: ${input.category}`,
          `Language: ${input.language}`,
          `Bounded status-only context: ${JSON.stringify(input.context)}`,
        ].join("\n"),
        maxOutputTokens: 260,
        temperature: 0.1,
        abortSignal: AbortSignal.timeout(8000),
      });
      return response.text;
    },
  }
);

export const commercialPreparationHandler = createCommercialPreparationHandler({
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
  enabled,
  schemaAvailable: schoolCommercialPreparationSchemaAvailable,
  async rateLimit(actorUserId) {
    try {
      await checkIpRateLimitStrict(actorUserId, {
        keyPrefix: "phase15-m5-commercial-preparation",
        maxRequests: 60,
        ttlSeconds: 3600,
      });
      return true;
    } catch {
      return false;
    }
  },
  service,
});
