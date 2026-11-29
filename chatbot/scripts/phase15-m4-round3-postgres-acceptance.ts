// biome-ignore-all lint/suspicious/noMisplacedAssertion: assertions guard the separately authorized synthetic runner.
/**
 * Opt-in Phase 15 M4 Round 3 acceptance. It creates a fresh, uniquely marked
 * synthetic Project and business targets through the existing Project, School,
 * Student 500 and engagement services. It never cleans up, resets or reuses data.
 * Actual positive professional authority and external dispatch remain unavailable.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type postgres from "postgres";
import { assertPhase15M4Round3Environment } from "./phase15-m4-round3-postgres-guard";

let stage = "environment_guard";
let retainedScope: {
  label: string;
  projectId: string | null;
  schoolIds: string[];
  student500Id: string | null;
} | null = null;

function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function safeCode(error: unknown) {
  const candidate =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message: unknown }).message)
        : "unexpected_error";
  return /^[a-z0-9_:-]{1,96}$/iu.test(candidate)
    ? candidate
    : "unexpected_error";
}

async function main() {
  const { expectedSystemIdentifier, ownerUserId } =
    assertPhase15M4Round3Environment(process.env);

  // Capabilities are process-local acceptance flags; no production configuration
  // or customer-facing deployment is changed by this runner.
  process.env.PHASE13_PROJECT_CHAT_ENABLED = "true";
  process.env.PHASE13_SCHOOL_APPLICATIONS_ENABLED = "true";
  process.env.PHASE13_STUDENT500_ENABLED = "true";
  process.env.PHASE15_M4_COMMERCIAL_PREPARATION_ENABLED = "true";
  process.env.PHASE13_SERVICE_ENGAGEMENT_ENABLED = "true";

  const { getLazyDatabase, closeLazyDatabase } = await import(
    "../lib/db/runtime-client"
  );
  const database = getLazyDatabase() as unknown as {
    _: { session: { client: ReturnType<typeof postgres> } };
  };
  const client = database._.session.client;
  assert.equal(
    client.options.path,
    "/home/rico/.local/state/immigration-ai/phase15-m1-socket/.s.PGSQL.55432"
  );
  assert.equal(client.options.database, "immigration_ai_phase15_m1_test");
  assert.equal(client.options.user, "phase15_m1_runner");
  // The selected shared-runtime socket path encodes port 55432.

  try {
    stage = "identity_and_privilege_preflight";
    const [identity] = await client`
      select current_database() as database,
             current_user as role,
             current_schema() as schema,
             current_setting('port')::int as port,
             current_setting('server_version_num')::int as version,
             inet_client_addr()::text as client_address,
             (select system_identifier::text from pg_control_system()) as system_identifier,
             r.rolsuper as superuser,
             r.rolcreaterole as create_role,
             r.rolcreatedb as create_database,
             r.rolreplication as replication,
             r.rolcanlogin as can_login,
             has_database_privilege(current_user, current_database(), 'CONNECT') as may_connect,
             has_schema_privilege(current_user, 'public', 'USAGE') as public_usage,
             has_schema_privilege(current_user, 'public', 'CREATE') as public_create
        from pg_roles r where r.rolname = current_user
    `;
    assert.ok(identity);
    assert.deepEqual(
      [
        identity.database,
        identity.role,
        identity.schema,
        identity.port,
        identity.version,
        identity.client_address,
        identity.system_identifier,
        identity.superuser,
        identity.create_role,
        identity.create_database,
        identity.replication,
        identity.can_login,
        identity.may_connect,
        identity.public_usage,
        identity.public_create,
      ],
      [
        "immigration_ai_phase15_m1_test",
        "phase15_m1_runner",
        "public",
        55_432,
        170_012,
        null,
        expectedSystemIdentifier,
        false,
        false,
        false,
        false,
        true,
        true,
        true,
        true,
      ]
    );

    const schemas = await client`
      select schema_name from information_schema.schemata
       where schema_name <> 'information_schema'
         and schema_name not like 'pg\_%'
       order by schema_name
    `;
    assert.deepEqual(
      schemas.map((row) => String(row.schema_name)),
      ["drizzle", "public"]
    );
    const tablePrivileges = await client`
      select
        has_table_privilege(current_user, 'public."StudyJourneyProject"', 'INSERT') as project_insert,
        has_table_privilege(current_user, 'public."SchoolApplication"', 'INSERT') as school_insert,
        has_table_privilege(current_user, 'public."Student500Application"', 'INSERT') as student_insert,
        has_table_privilege(current_user, 'public."ServiceEngagement"', 'INSERT') as engagement_insert,
        has_table_privilege(current_user, 'public."ServiceEngagementTarget"', 'INSERT') as target_insert,
        has_table_privilege(current_user, 'public."ServiceEngagementTarget"', 'UPDATE') as target_update
    `;
    assert.deepEqual(Object.values(tablePrivileges[0] ?? {}), [
      true,
      true,
      true,
      true,
      true,
      true,
    ]);

    const migrationJournal = JSON.parse(
      await readFile(resolve("lib/db/migrations/meta/_journal.json"), "utf8")
    ) as { entries: { idx: number; tag: string; when: number }[] };
    const head = migrationJournal.entries.at(-1);
    assert.equal(migrationJournal.entries.length, 56);
    assert.equal(head?.idx, 55);
    assert.equal(head?.tag, "0055_phase15_m4_exact_engagement");
    const ledger = await client`
      select hash, created_at from drizzle.__drizzle_migrations order by created_at
    `;
    const migrationHash = createHash("sha256")
      .update(await readFile(resolve(`lib/db/migrations/${head.tag}.sql`)))
      .digest("hex");
    assert.equal(ledger.length, 56);
    for (let index = 0; index < migrationJournal.entries.length; index += 1) {
      const entry = migrationJournal.entries[index];
      const row = ledger[index];
      assert.ok(entry && row);
      const expectedHash = createHash("sha256")
        .update(await readFile(resolve(`lib/db/migrations/${entry.tag}.sql`)))
        .digest("hex");
      assert.equal(
        Number(row.created_at),
        entry.when,
        `ledger timestamp at ${entry.tag}`
      );
      assert.equal(row.hash, expectedHash, `ledger hash at ${entry.tag}`);
    }
    assert.equal(String(ledger.at(-1)?.created_at), String(head.when));
    assert.equal(ledger.at(-1)?.hash, migrationHash);

    stage = "synthetic_owner_preflight";
    const [owner] = await client`
      select id, email, role from "User" where id = ${ownerUserId}
    `;
    assert.ok(owner, "pre-created synthetic owner must exist");
    assert.equal(owner.role, "user");
    assert.match(String(owner.email), /^[^@\s]+@example\.test$/iu);
    const [ownedProjects] = await client`
      select count(*)::int as count from "StudyJourneyProject"
       where "ownerUserId" = ${ownerUserId} and status = 'active'
    `;
    assert.ok(
      Number(ownedProjects?.count) < 20,
      "synthetic owner Project limit preflight"
    );

    stage = "fixture_creation_through_business_services";
    const [
      { createProjectFoundationRepository },
      { schoolApplicationService },
      { student500Service },
      { createServiceEngagementRepository },
      { hashProjectOperationRequest },
      { loadProjectStateForActor },
      { buildProjectAssistantContext },
    ] = await Promise.all([
      import("../lib/db/project-foundation"),
      import("../lib/school-applications/runtime"),
      import("../lib/student-500/runtime"),
      import("../lib/db/service-engagement-repository"),
      import("../lib/db/project-foundation-utils"),
      import("../lib/workspace/project-state-server"),
      import("../lib/projects/project-assistant-context"),
    ]);
    const fixtureId = randomUUID();
    retainedScope = {
      label: `P15 M4 Synthetic R3 ${fixtureId}`,
      projectId: null,
      schoolIds: [],
      student500Id: null,
    };
    const foundation = createProjectFoundationRepository();
    const createdProject = await foundation.createProject({
      actorUserId: ownerUserId,
      operationId: `m4r3-project-${fixtureId}`,
      displayName: retainedScope.label,
    });
    assert.equal(createdProject.replayed, false);
    const projectId = createdProject.project.id;
    retainedScope.projectId = projectId;

    const schools = [] as { id: string }[];
    for (const suffix of ["A", "B", "C", "D"]) {
      const created = await schoolApplicationService.create({
        actorUserId: ownerUserId,
        projectId,
        operationId: `m4r3-school-${suffix}-${fixtureId}`,
        institutionName: `Synthetic Institution ${suffix}`,
        courseTitle: `Synthetic M4 Course ${suffix}`,
        intakeLabel: "July 2027",
      });
      assert.equal(created.replayed, false);
      schools.push({ id: created.application.applicationId });
      retainedScope.schoolIds.push(created.application.applicationId);
    }
    const schoolATarget = schools.at(0);
    const schoolBTarget = schools.at(1);
    const schoolCTarget = schools.at(2);
    const schoolDTarget = schools.at(3);
    assert.ok(schoolATarget && schoolBTarget && schoolCTarget && schoolDTarget);
    const student = await student500Service.create({
      actorUserId: ownerUserId,
      projectId,
      operationId: `m4r3-student-${fixtureId}`,
      context: {
        applicationPlace: "unknown",
        asOfDate: new Date().toISOString().slice(0, 10),
        coeStatus: "unknown",
        entryRoute: "no_school_application",
      },
    });
    assert.equal(student.replayed, false);
    retainedScope.student500Id = student.application.applicationId;

    const exact = createServiceEngagementRepository();
    const currentProject = () =>
      foundation.authorizeProjectRead({ actorUserId: ownerUserId, projectId });
    const setIntent = async (
      targetKind: "managed_school_application" | "student_500_visa_application",
      targetId: string,
      intent: "self_service" | "managed_requested"
    ) => {
      const project = await currentProject();
      return exact.setProjectServiceIntent({
        actorUserId: ownerUserId,
        projectId,
        targetKind,
        targetId,
        intent,
        expectedProjectRevision: project.revision,
        expectedIntentRevision: 0,
        operationId: `m4r3-intent-${randomUUID()}`,
        requestHash: hashProjectOperationRequest({
          intent,
          targetId,
          targetKind,
        }),
      });
    };
    await setIntent(
      "managed_school_application",
      schoolATarget.id,
      "self_service"
    );
    await setIntent(
      "student_500_visa_application",
      student.application.applicationId,
      "managed_requested"
    );

    const schoolAgreement = await exact.createEngagement({
      actorUserId: ownerUserId,
      projectId,
      serviceMode: "managed",
      scopeCodes: ["school_admissions"],
      targets: [schoolBTarget, schoolCTarget, schoolDTarget].map(({ id }) => ({
        scopeCode: "school_admissions" as const,
        targetId: id,
        targetKind: "managed_school_application" as const,
      })),
      expectedProjectRevision: (await currentProject()).revision,
      operationId: `m4r3-schools-agreement-${fixtureId}`,
      requestHash: hash({
        fixtureId,
        targetIds: [schoolBTarget, schoolCTarget, schoolDTarget].map(
          ({ id }) => id
        ),
      }),
    });
    const visaAgreement = await exact.createEngagement({
      actorUserId: ownerUserId,
      projectId,
      serviceMode: "managed",
      scopeCodes: ["student_500_visa"],
      targets: [
        {
          scopeCode: "student_500_visa",
          targetId: student.application.applicationId,
          targetKind: "student_500_visa_application",
        },
      ],
      expectedProjectRevision: (await currentProject()).revision,
      operationId: `m4r3-visa-agreement-${fixtureId}`,
      requestHash: hash({
        fixtureId,
        studentId: student.application.applicationId,
      }),
    });
    assert.equal(schoolAgreement.replayed, false);
    assert.equal(visaAgreement.replayed, false);

    stage = "target_release_isolation_and_operation_replay";
    const schoolEngagementId = schoolAgreement.engagement.engagementId;
    const releaseB = {
      actorUserId: ownerUserId,
      projectId,
      engagementId: schoolEngagementId,
      targetKind: "managed_school_application" as const,
      targetId: schoolBTarget.id,
      expectedProjectRevision: (await currentProject()).revision,
      expectedEngagementRevision: schoolAgreement.engagement.revision,
      operationId: `m4r3-release-b-${fixtureId}`,
      requestHash: hash({ fixtureId, release: "B" }),
    };
    const releasedB = await exact.releaseEngagementTarget(releaseB);
    assert.equal(releasedB.replayed, false);
    const C = await exact.readTargetCommercialEngagementHistory({
      actorUserId: ownerUserId,
      projectId,
      targetKind: "managed_school_application",
      targetId: schoolCTarget.id,
    });
    assert.equal(C.hasMore, false);
    assert.equal(C.items?.length, 1);
    assert.equal(C.items?.[0]?.reservationStatus, "reserved");

    const releaseDProject = await currentProject();
    const concurrentRelease = {
      actorUserId: ownerUserId,
      projectId,
      engagementId: schoolEngagementId,
      targetKind: "managed_school_application" as const,
      targetId: schoolDTarget.id,
      expectedProjectRevision: releaseDProject.revision,
      expectedEngagementRevision: releasedB.engagement.revision,
      operationId: `m4r3-release-d-${fixtureId}`,
      requestHash: hash({ fixtureId, release: "D" }),
    };
    const concurrent = await Promise.all([
      exact.releaseEngagementTarget(concurrentRelease),
      exact.releaseEngagementTarget(concurrentRelease),
    ]);
    assert.equal(concurrent.filter((result) => !result.replayed).length, 1);
    assert.equal(concurrent.filter((result) => result.replayed).length, 1);
    await assert.rejects(
      () =>
        exact.releaseEngagementTarget({
          ...concurrentRelease,
          targetId: schoolCTarget.id,
          requestHash: hash({ fixtureId, release: "C" }),
        }),
      (error: unknown) => safeCode(error) === "idempotency_conflict"
    );

    stage = "fresh_repository_and_project_state_readback";
    const reopened = createServiceEngagementRepository();
    const B = await reopened.readTargetCommercialEngagementHistory({
      actorUserId: ownerUserId,
      projectId,
      targetKind: "managed_school_application",
      targetId: schoolBTarget.id,
    });
    assert.equal(B.items?.[0]?.reservationStatus, "released");
    const state = await loadProjectStateForActor({
      actorUserId: ownerUserId,
      actorType: "regular",
      projectId,
    });
    assert.equal(state.kind, "ok");
    if (state.kind !== "ok") {
      throw new Error("project_state_unavailable");
    }
    const packet = buildProjectAssistantContext(
      state.state,
      "project_state_unavailable",
      "What is the service status?"
    );
    assert.equal(packet.availability, "available");
    const schoolAState = packet.indexes.schoolApplications?.find(
      (row) => row.applicationId === schoolATarget.id
    );
    const visa = packet.indexes.student500Applications?.find(
      (row) => row.applicationId === student.application.applicationId
    );
    assert.equal(schoolAState?.commercial.sourceState, "available");
    if (schoolAState?.commercial.sourceState === "available") {
      assert.equal(schoolAState.commercial.intent.value, "self_service");
    }
    assert.equal(visa?.commercial.sourceState, "available");
    if (visa?.commercial.sourceState === "available") {
      assert.equal(visa.commercial.intent.value, "managed_requested");
    }

    stage = "separate_process_project_state_readback";
    const child = spawnSync(
      process.execPath,
      [
        "--conditions=react-server",
        "--import",
        "tsx",
        "scripts/phase15-m4-round3-postgres-readback.ts",
      ],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        env: {
          ...process.env,
          PHASE15_M4_READBACK_PROJECT_ID: projectId,
          PHASE15_M4_READBACK_SCHOOL_A_ID: schoolATarget.id,
          PHASE15_M4_READBACK_STUDENT500_ID: student.application.applicationId,
        },
        maxBuffer: 16 * 1024,
        timeout: 45_000,
      }
    );
    assert.equal(child.error, undefined, "separate_readback_process_spawned");
    assert.equal(child.signal, null, "separate_readback_process_completed");
    assert.equal(child.status, 0, "separate_readback_process_passed");
    const childResult = JSON.parse(child.stdout.trim()) as {
      result?: string;
      checks?: string[];
    };
    assert.equal(childResult.result, "PASS");
    assert.deepEqual(childResult.checks, [
      "exact database identity and migration ledger",
      "fresh-process authorized M1/M2 context readback",
      "School A self-service intent and Student 500 managed intent remain target-scoped",
    ]);

    process.stdout.write(
      `${JSON.stringify({
        result: "PASS",
        identityVerified: true,
        database: "immigration_ai_phase15_m1_test",
        role: "phase15_m1_runner",
        port: 55_432,
        migrationHead: "0055_phase15_m4_exact_engagement",
        fixture: "unique synthetic Project retained; no cleanup performed",
        schoolTargets: 4,
        student500Targets: 1,
        checks: [
          "T1 independent DIY and managed visa intent",
          "T2 multi-school exact agreement",
          "T5 target release and retained history",
          "T6 operation replay, reuse rejection and concurrency",
          "T8 M1/M2 fresh-service and separate-process readback",
        ],
        notVerified: [
          "T3/T4 positive human/professional authority and external dispatch",
          "T7 full role matrix and SQL constraint adversarial matrix",
        ],
      })}\n`
    );
  } finally {
    await closeLazyDatabase();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({
      result: "FAIL",
      stage,
      code: safeCode(error),
      retainedScope,
    })}\n`
  );
  process.exitCode = 1;
});
