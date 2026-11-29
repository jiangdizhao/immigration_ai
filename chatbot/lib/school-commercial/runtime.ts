import "server-only";
import { auth } from "@/app/(auth)/auth";
import { createPostgresSchoolCommercialRouteStore } from "@/lib/db/school-commercial-route-repository";
import { schoolCommercialRouteSchemaAvailable } from "@/lib/db/service-engagement-schema-availability";
import { checkIpRateLimitStrict } from "@/lib/ratelimit";
import { exactTargetEngagementEnabled } from "@/lib/service-engagement/policy";
import { createSchoolCommercialRouteHandler } from "./route-http";
import { createSchoolCommercialRouteService } from "./route-service";

export const schoolCommercialRouteService = createSchoolCommercialRouteService(
  createPostgresSchoolCommercialRouteStore()
);

export const schoolCommercialRouteHandler = createSchoolCommercialRouteHandler({
  async authenticate() {
    const session = await auth();
    return session?.user?.id
      ? { userId: session.user.id, type: session.user.type }
      : null;
  },
  enabled: exactTargetEngagementEnabled,
  schemaAvailable: schoolCommercialRouteSchemaAvailable,
  async rateLimit(actorUserId) {
    try {
      await checkIpRateLimitStrict(actorUserId, {
        keyPrefix: "phase15-m4-school-route",
        maxRequests: 60,
        ttlSeconds: 3600,
      });
      return true;
    } catch {
      return false;
    }
  },
  service: schoolCommercialRouteService,
});
