import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/app/(auth)/auth";
import { PremiumAnswerModeWorkspace } from "@/components/premium-answer-mode-workspace";
import { SiteHeader } from "@/components/site-header";
import { WorkspaceViewportFrame } from "@/components/workspace-viewport-frame";
import { projectFoundationSchemaStatus } from "@/lib/db/project-foundation-schema-availability";
import type { PolicyLaunchRequestState } from "@/lib/policy-intelligence/conversation-policy-binding";
import {
  POLICY_SLUG_PATTERN,
  type PolicyWorkspaceReference,
  workspaceGuestRedirectUrl,
} from "@/lib/policy-intelligence-product";
import { getPolicyWorkspaceReference } from "@/lib/policy-intelligence-server";
import { projectChatWritesEnabled } from "@/lib/projects/chat-policy";
import {
  type ProjectFoundationSchemaState,
  resolvePersonalProjectCapability,
  resolveSchoolPreparationAvailability,
  resolveStudent500Availability,
} from "@/lib/projects/personal-project-capability";
import { schoolAdmissionsEnabled } from "@/lib/school-admissions/contracts";
import { schoolApplicationsEnabled } from "@/lib/school-applications/contracts";
import { normalizeSiteLocale, SITE_LOCALE_COOKIE } from "@/lib/site-locale";
import { hasCurrentStaffCopilotAssignment } from "@/lib/staff-copilot/runtime";
import { student500ApplicationsEnabled } from "@/lib/student-500/contracts";
import { submissionPackagesEnabled } from "@/lib/submission-packages/contracts";
import { getWorkspaceCopy } from "@/lib/workspace-copy";

export default async function AIWorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ policy?: string; launch?: string; chatId?: string }>;
}) {
  const { policy, launch, chatId } = await searchParams;
  const validChatId =
    chatId && /^[0-9a-f-]{36}$/iu.test(chatId) ? chatId : null;
  const isPolicyEntry = launch === "policy" || Boolean(validChatId);
  // A `policy` parameter without the launch intent is not a policy entry, but a
  // well-formed slug is still carried through so a reload of a policy
  // conversation keeps its topic parameter.
  const requestedSlug =
    policy && POLICY_SLUG_PATTERN.test(policy) ? policy : null;
  const policyLaunchRequested = Boolean(
    requestedSlug && isPolicyEntry && launch === "policy" && !validChatId
  );

  const session = await auth();
  if (!session?.user) {
    const redirectUrl = workspaceGuestRedirectUrl(
      requestedSlug,
      launch ?? null,
      validChatId
    );
    redirect(
      `/api/auth/guest?${new URLSearchParams({ redirectUrl }).toString()}`
    );
  }

  // These read-only capability checks are independent once the session is known.
  const [showStaffCopilot, schemaStatus] = await Promise.all([
    session.user.type === "regular" && session.user.role === "user"
      ? hasCurrentStaffCopilotAssignment(session.user.id)
      : Promise.resolve(false),
    projectFoundationSchemaStatus().catch(
      (): ProjectFoundationSchemaState => "unknown"
    ),
  ]);
  const staffCopilotCopy = showStaffCopilot
    ? getWorkspaceCopy(
        normalizeSiteLocale((await cookies()).get(SITE_LOCALE_COOKIE)?.value)
      ).staffCopilot
    : null;

  /**
   * Phase 13 P1: personal Project availability is decided from the
   * server-authenticated session, the Project write capability and the additive
   * schema probe only. It never depends on VIP entitlement, a registered-customer
   * lookup or a client-supplied role. A failed probe is reported as an honest
   * unavailable state instead of silently hiding the whole Project surface.
   */
  const personalProject = resolvePersonalProjectCapability({
    role: session.user.role,
    schemaStatus,
    sessionType: session.user.type,
    userId: session.user.id,
    writesEnabled: projectChatWritesEnabled(),
  });

  /**
   * M5.1/M5.2 preparation is a separate capability layered on the Project
   * workspace. It stays registered-account private by the accepted M5 authority
   * contract, so guests and staff see a truthful restricted notice rather than a
   * silently missing panel. The API re-checks capability, schema and authority on
   * every request.
   */
  const schoolApplicationsFeature = schoolApplicationsEnabled();
  const schoolAdmissionsFeature = schoolAdmissionsEnabled();
  const schoolPreparation = resolveSchoolPreparationAvailability({
    admissionsEnabled: schoolAdmissionsFeature,
    applicationsEnabled: schoolApplicationsFeature,
    project: personalProject,
  });
  /**
   * M6.1 Student 500 preparation follows the same accepted authority contract:
   * registered personal accounts only, and the API re-checks capability, schema
   * and authority on every request.
   */
  const student500Preparation = resolveStudent500Availability({
    project: personalProject,
    student500Enabled: student500ApplicationsEnabled(),
  });

  /**
   * Phase 12 Stage 2: a policy launch either resolves the published topic or
   * reports an explicit, recoverable launch state. It must never silently
   * downgrade into an unrelated historical conversation or an apparently
   * successful generic blank chat.
   */
  let policyReference: PolicyWorkspaceReference | null = null;
  let policyLaunchState: PolicyLaunchRequestState = "resolved";
  if (requestedSlug && isPolicyEntry) {
    policyReference = await getPolicyWorkspaceReference(requestedSlug);
    if (!policyReference) {
      policyLaunchState = "unavailable";
    }
  }

  return (
    <WorkspaceViewportFrame>
      <SiteHeader />
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto xl:overflow-hidden">
        {staffCopilotCopy ? (
          <div className="mx-auto mt-3 w-full max-w-7xl px-4 sm:px-6 lg:px-8">
            <Link
              className="inline-flex rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-semibold text-sky-950 hover:bg-sky-100"
              href="/staff/copilot"
            >
              {staffCopilotCopy.launchLink}
            </Link>
          </div>
        ) : null}
        <PremiumAnswerModeWorkspace
          catalogueViewerId={
            schoolPreparation.applicationsEnabled ? session.user.id : undefined
          }
          initialChatId={validChatId}
          key={session.user.id}
          policyLaunch={policyLaunchRequested}
          policyLaunchState={policyLaunchState}
          policyReference={policyReference}
          projectAvailability={personalProject.availability}
          projectFactsEnabled={
            // Phase 14-B: basic information stays off unless the owner enables it, but the
            // panel is now reachable (previously nothing supplied this capability).
            process.env.PHASE14_PROJECT_FACTS_ENABLED?.trim().toLowerCase() ===
            "true"
          }
          projectReviewEnabled={
            process.env.PHASE13_PROJECT_REVIEW_ENABLED?.trim().toLowerCase() ===
            "true"
          }
          requestedPolicySlug={requestedSlug}
          schoolAdmissionsEnabled={schoolPreparation.admissionsEnabled}
          schoolApplicationsEnabled={schoolPreparation.applicationsEnabled}
          schoolPreparationRestricted={
            schoolPreparation.restricted || student500Preparation.restricted
          }
          student500Enabled={student500Preparation.enabled}
          submissionCapabilityEnabled={submissionPackagesEnabled()}
          temporaryGuestProject={personalProject.temporaryGuestProject}
        />
      </main>
    </WorkspaceViewportFrame>
  );
}
