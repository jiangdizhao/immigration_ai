import { z } from "zod";
import {
  catalogueIdSchema,
  catalogueScopeSchema,
} from "@/lib/course-catalogue/catalogue";

export const courseReferenceSchema = z.discriminatedUnion("source", [
  z.object({ source: z.literal("catalogue"), id: catalogueIdSchema }).strict(),
  z
    .object({
      source: z.literal("research"),
      assistantMessageId: z.string().uuid(),
      candidateId: z.string().uuid(),
    })
    .strict(),
]);
export type CourseReference = z.infer<typeof courseReferenceSchema>;

const collectionSchema = z
  .object({
    catalogue: catalogueScopeSchema.optional(),
    references: z.array(courseReferenceSchema).max(6),
  })
  .strict()
  .superRefine((collection, context) => {
    if (
      (!collection.catalogue && collection.references.length === 0) ||
      (!collection.catalogue &&
        collection.references.some(({ source }) => source === "catalogue")) ||
      new Set(collection.references.map(courseReferenceKey)).size !==
        collection.references.length
    ) {
      context.addIssue({
        code: "custom",
        message: "Invalid course collection selection",
      });
    }
  });

export function courseReferenceKey(reference: CourseReference): string {
  return reference.source === "catalogue"
    ? `cricos:${reference.id}`
    : `research:${reference.assistantMessageId}:${reference.candidateId}`;
}

const legacySelection = z
  .object({
    assistantMessageId: z.string().uuid(),
    candidateIds: z
      .array(z.string().uuid())
      .min(1)
      .max(6)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .strict();

export const courseTurnSchema = z.union([
  z
    .object({
      operation: z.literal("discover"),
      collection: collectionSchema.optional(),
    })
    .strict(),
  legacySelection
    .extend({ operation: z.enum(["analyze", "context"]) })
    .strict(),
  z
    .object({
      operation: z.enum(["analyze", "context"]),
      collection: collectionSchema,
    })
    .strict(),
]);

export type CourseTurn = z.infer<typeof courseTurnSchema>;
export type CourseSelection =
  | z.infer<typeof legacySelection>
  | { collection: z.infer<typeof collectionSchema> };

export function collectionRequestIdentity(
  turn: CourseTurn | undefined
): string | undefined {
  return turn && "collection" in turn && turn.collection
    ? JSON.stringify(turn)
    : undefined;
}
