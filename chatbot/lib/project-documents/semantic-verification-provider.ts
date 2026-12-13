import "server-only";
import { openai } from "@ai-sdk/openai";
import {
  generateText,
  jsonSchema,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  Output,
} from "ai";
import type { z } from "zod";
import {
  SEMANTIC_VERIFICATION_MAX_TOKENS,
  SEMANTIC_VERIFICATION_MODEL,
  SEMANTIC_VERIFICATION_TIMEOUT_MS,
  verificationInstructions,
  verificationJsonSchema,
} from "./semantic-verification-contract";
import type {
  verificationInput,
  verifierResponse,
  VerificationFailure,
} from "./semantic-verification";

export async function verifyDocumentCandidates(
  input: ReturnType<typeof verificationInput>
) {
  const abortSignal = AbortSignal.timeout(SEMANTIC_VERIFICATION_TIMEOUT_MS);
  try {
    const result = await generateText({
      model: openai.chat(SEMANTIC_VERIFICATION_MODEL),
      maxRetries: 0,
      maxOutputTokens: SEMANTIC_VERIFICATION_MAX_TOKENS,
      abortSignal,
      providerOptions: {
        openai: { reasoningEffort: "high", systemMessageMode: "system" },
      },
      output: Output.object({
        name: "document_verdicts",
        schema: jsonSchema<z.infer<typeof verifierResponse>>(
          verificationJsonSchema
        ),
      }),
      system: verificationInstructions,
      prompt: JSON.stringify(input),
    });
    if (result.finishReason !== "stop") {
      return { failure: "malformed_response" as const };
    }
    return { output: result.output };
  } catch (cause) {
    let failure: VerificationFailure = "provider_unavailable";
    if (abortSignal.aborted) {
      failure = "timeout";
    } else if (
      NoObjectGeneratedError.isInstance(cause) ||
      NoOutputGeneratedError.isInstance(cause)
    ) {
      failure = "malformed_response";
    }
    return { failure };
  }
}
