/** Explicit synthetic acceptance only. Every identity is newly generated. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
async function main() {
  assert.equal(process.env.STUDENT500_TEST_ISOLATED, "1");
  // Adapt the Next server-only marker for this standalone Node 24 acceptance process.
  const { registerHooks } = (await import("node:module")) as unknown as {
    registerHooks(hooks: object): unknown;
  };
  registerHooks({
    resolve(
      id: string,
      context: unknown,
      next: (id: string, ctx: unknown) => unknown
    ) {
      return id === "server-only"
        ? {
            shortCircuit: true,
            url: new URL(
              "../node_modules/server-only/empty.js",
              import.meta.url
            ).href,
          }
        : next(id, context);
    },
  });
  const { projectFoundationRepository } = await import(
    "@/lib/db/project-foundation"
  );
  const { closeLazyDatabase, getLazyDatabase } = await import(
    "@/lib/db/runtime-client"
  );
  const { readStudent500Knowledge } = await import(
    "@/lib/projects/student500-knowledge"
  );
  const { currentPreparationCheck, receiveIssue } = await import(
    "@/lib/student-500/current-preparation-check"
  );
  const { student500PreparationDetailsForOwner, student500WorkingDraft } =
    await import("@/lib/student-500/postgres-repository");
  const { student500Service } = await import("@/lib/student-500/runtime");
  const db = getLazyDatabase();
  const [id] = await db.execute(
    sql`select current_database() as db,current_user as role,current_setting('port') as port,inet_server_addr() is null as socket`
  );
  assert.deepEqual(
    { ...id },
    {
      db: "immigration_ai_phase15_product_test",
      role: "phase15_m1_runner",
      port: "55432",
      socket: true,
    }
  );
  const journal = JSON.parse(
    readFileSync("lib/db/migrations/meta/_journal.json", "utf8")
  );
  const ledger = await db.execute(
    sql`select created_at::text as ts,hash from drizzle.__drizzle_migrations order by created_at`
  );
  assert.deepEqual(
    Array.from(ledger, (r) => ({ ...r })),
    journal.entries.map((e: { tag: string; when: number }) => ({
      ts: String(e.when),
      hash: createHash("sha256")
        .update(readFileSync(`lib/db/migrations/${e.tag}.sql`))
        .digest("hex"),
    }))
  );
  const actorUserId = randomUUID(),
    other = randomUUID();
  await db.execute(
    sql`insert into "User" (id,email,role) values (${actorUserId},${actorUserId + "@optimization.invalid"},'user'),(${other},${other + "@optimization.invalid"},'user')`
  );
  const { project } = await projectFoundationRepository.createProject({
    actorUserId,
    operationId: randomUUID(),
    displayName: "Synthetic preparation check",
  });
  const { application } = await student500Service.create({
    actorUserId,
    projectId: project.id,
    operationId: randomUUID(),
    context: {
      applicationPlace: "offshore",
      entryRoute: "offer_only",
      asOfDate: "2026-12-14",
    },
  });
  const scope = {
    actorUserId,
    projectId: project.id,
    applicationId: application.applicationId,
  };
  for (const kind of ["basic", "gs", "chat", "preparation"] as const) {
    const key = { step: "student500_study", kind } as const;
    const change = {
      expectedRevision: 0,
      baseVersion: "1",
      operationId: randomUUID(),
      content: { text: "synthetic partial input" },
    };
    const draft = await student500WorkingDraft(scope, key, change);
    assert.equal(draft?.revision, 1);
    assert.deepEqual(draft.content, change.content);
    assert.deepEqual(await student500WorkingDraft(scope, key, change), draft);
    await closeLazyDatabase();
    assert.deepEqual(
      (await student500WorkingDraft(scope, key))?.content,
      change.content
    );
    await assert.rejects(
      student500WorkingDraft({ ...scope, actorUserId: other }, key)
    );
    await assert.rejects(
      student500WorkingDraft({ ...scope, projectId: randomUUID() }, key)
    );
    const writes = await Promise.allSettled(
      ["one", "two"].map((text) =>
        student500WorkingDraft(scope, key, {
          ...change,
          expectedRevision: 1,
          operationId: randomUUID(),
          content: { text },
        })
      )
    );
    assert.equal(writes.filter((r) => r.status === "fulfilled").length, 1);
  }
  assert.equal(
    (await student500PreparationDetailsForOwner(scope))?.versions.length,
    0
  );
  const missingOnly = await currentPreparationCheck(scope);
  assert.equal(
    await receiveIssue(scope, missingOnly, "student500_planning"),
    null
  );
  const details = {
    courseStart: "2027-09-01",
    courseEnd: "2027-03-01",
    employmentStatus: "no_work" as const,
    educationHistory: "Synthetic prior qualification",
  };
  await student500PreparationDetailsForOwner(scope, {
    expectedRevision: 0,
    operationId: randomUUID(),
    details,
  });
  const c = await currentPreparationCheck(scope);
  assert.equal(c.findings.filter((f) => f.id === "course_dates").length, 1);
  assert.equal(
    c.requirements.find((r) => r.id === "employment_support")?.applicability,
    "not_applicable"
  );
  assert.equal((await currentPreparationCheck(scope)).checkedAt, c.checkedAt);
  assert.ok(await receiveIssue(scope, c, "student500_study"));
  assert.equal(await receiveIssue(scope, c, "student500_study"), null);
  const packet = await readStudent500Knowledge({
    ...scope,
    question: "Which issue did the saved preparation check find?",
  });
  assert.ok(await packet.validateBeforeDispatch());
  assert.ok(
    packet.preparation.some((p) => p.includes("saved end date precedes"))
  );
  assert.ok(
    packet.preparation.some(
      (p) =>
        p.includes("Completed preparation checks") &&
        p.includes("confirmed_information") &&
        p.includes("education")
    )
  );
  await student500PreparationDetailsForOwner(scope, {
    expectedRevision: 1,
    operationId: randomUUID(),
    details: { ...details, courseEnd: "2028-03-01" },
  });
  const fixed = await currentPreparationCheck(scope);
  assert.notEqual(fixed.identity, c.identity);
  assert.ok(!fixed.findings.some((f) => f.id === "course_dates"));
  assert.equal(await packet.validateBeforeDispatch(), false);

  const before = await student500PreparationDetailsForOwner(scope);
  assert.ok(before);
  const combinedOperation = randomUUID();
  const combined = {
    expectedRevision: before.versions[0].revision,
    operationId: combinedOperation,
    details: {
      ...before.versions[0].details,
      background: "Synthetic combined save",
    },
    applicationContext: {
      expectedApplicationRevision: before.applicationRevision,
      context: { ...before.context, applicantAgeBand: "adult" as const },
    },
  };
  const committed = await student500PreparationDetailsForOwner(scope, combined);
  assert.equal(committed?.context.applicantAgeBand, "adult");
  assert.equal(
    committed?.versions[0].details.background,
    "Synthetic combined save"
  );
  assert.equal(committed?.applicationRevision, before.applicationRevision + 1);
  const replay = await student500PreparationDetailsForOwner(scope, combined);
  assert.equal(replay?.versions[0].revision, committed?.versions[0].revision);
  await assert.rejects(
    student500PreparationDetailsForOwner(scope, {
      ...combined,
      operationId: randomUUID(),
      expectedRevision: committed!.versions[0].revision,
      details: { ...combined.details, background: "must roll back" },
      applicationContext: {
        expectedApplicationRevision: committed!.applicationRevision,
        context: {
          ...before.context,
          schoolApplicationId: randomUUID(),
          entryRoute: "school_application_in_progress",
        },
      },
    })
  );
  const afterFailed = await student500PreparationDetailsForOwner(scope);
  assert.equal(
    afterFailed?.versions[0].revision,
    committed?.versions[0].revision
  );
  assert.equal(afterFailed?.context.applicantAgeBand, "adult");
  await assert.rejects(
    student500PreparationDetailsForOwner(scope, {
      ...combined,
      operationId: randomUUID(),
      expectedRevision: committed!.versions[0].revision,
      applicationContext: {
        ...combined.applicationContext,
        expectedApplicationRevision: before.applicationRevision,
      },
    })
  );
  console.log(
    "PASS: combined context and preparation save is atomic, replay-safe and revision-guarded."
  );
  console.log(
    "PASS: four persisted draft kinds, replay, reconnect, concurrency, unauthorized access, independent formal versions, shared check, issue deduplication and invalidation."
  );
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
