import "server-only";
import { auth } from "@/app/(auth)/auth";
import { createPostgresCommercialRegistryStore } from "@/lib/db/commercial-registry-repository";
import { commercialRegistrySchemaAvailable } from "@/lib/db/service-engagement-schema-availability";
import { checkIpRateLimitStrict } from "@/lib/ratelimit";
import { exactTargetEngagementEnabled } from "@/lib/service-engagement/policy";
import { createCommercialRegistryHandler } from "./http";
import {
  createCommercialRegistryService,
  unavailableCommercialFormBytes,
  unavailableCommercialRegistryAuthority,
} from "./service";

const service = createCommercialRegistryService({
  store: createPostgresCommercialRegistryStore(),
  authority: unavailableCommercialRegistryAuthority,
  bytes: unavailableCommercialFormBytes,
});
export const commercialRegistryHandler = createCommercialRegistryHandler({
  async authenticate() {
    const session = await auth();
    return session?.user?.id
      ? { userId: session.user.id, type: session.user.type }
      : null;
  },
  enabled: exactTargetEngagementEnabled,
  schemaAvailable: commercialRegistrySchemaAvailable,
  async rateLimit(actorUserId) {
    try {
      await checkIpRateLimitStrict(actorUserId, {
        keyPrefix: "phase15-m4-commercial-registry",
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
