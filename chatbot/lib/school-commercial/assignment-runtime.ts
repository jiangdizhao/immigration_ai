import "server-only";
import { auth } from "@/app/(auth)/auth";
import { createPostgresSchoolCommercialAssignmentStore } from "@/lib/db/school-commercial-assignment-repository";
import { schoolCommercialAssignmentSchemaAvailable } from "@/lib/db/service-engagement-schema-availability";
import { checkIpRateLimitStrict } from "@/lib/ratelimit";
import { exactTargetEngagementEnabled } from "@/lib/service-engagement/policy";
import { createSchoolCommercialAssignmentHandler } from "./assignment-http";
import { createSchoolCommercialAssignmentService } from "./assignment-service";

export const schoolCommercialAssignmentService =
  createSchoolCommercialAssignmentService(
    createPostgresSchoolCommercialAssignmentStore()
  );
export const schoolCommercialAssignmentHandler =
  createSchoolCommercialAssignmentHandler({
    async authenticate() {
      const session = await auth();
      return session?.user?.id
        ? { userId: session.user.id, type: session.user.type }
        : null;
    },
    enabled: exactTargetEngagementEnabled,
    schemaAvailable: schoolCommercialAssignmentSchemaAvailable,
    async rateLimit(actorUserId) {
      try {
        await checkIpRateLimitStrict(actorUserId, {
          keyPrefix: "phase15-m4-school-assignment",
          maxRequests: 60,
          ttlSeconds: 3600,
        });
        return true;
      } catch {
        return false;
      }
    },
    service: schoolCommercialAssignmentService,
  });
