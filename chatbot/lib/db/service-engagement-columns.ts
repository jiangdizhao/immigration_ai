import { getTableColumns, sql } from "drizzle-orm";
import { serviceEngagement } from "./schema";

/** Read old rows on databases that have not applied migration 0055. */
export const compatibleServiceEngagementColumns = {
  ...getTableColumns(serviceEngagement),
  scopeModel: sql<string>`coalesce(to_jsonb(${serviceEngagement})->>'scopeModel', 'legacy_project_v1')`,
  initialTargets: sql<unknown>`to_jsonb(${serviceEngagement})->'initialTargets'`,
};
