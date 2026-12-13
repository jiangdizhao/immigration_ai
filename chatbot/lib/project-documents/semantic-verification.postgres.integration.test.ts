// biome-ignore-all lint/suspicious/noMisplacedAssertion: Assertions run inside the guarded transaction.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { test } from "node:test";
import { PostgresProjectDocumentEvidencePersistence } from "./postgres-evidence-persistence";

const evidence = process.env.DIRE_ADMISSION_BROWSER_EVIDENCE;
const databaseName = "immigration_ai_phase15_product_test";
const socket =
  "/home/rico/.local/state/immigration-ai/phase15-m1-socket/.s.PGSQL.55432";

test(
  "exact-version verification recovery, late replacement and revocation on the isolated synthetic fixture",
  {
    skip: !evidence && "Requires the new synthetic admission browser fixture",
  },
  async () => {
    assert.ok(evidence);
    const fixture = JSON.parse(await readFile(evidence, "utf8"));
    assert.ok(fixture.operations?.noUnsupportedOrProposedPrefill);
    const client = postgres({
      path: socket,
      port: 55432,
      database: databaseName,
      username: "phase15_m1_runner",
      max: 1,
      connect_timeout: 5,
    });
    try {
      const [identity] =
        await client`select current_database() as db, current_user as role,
      current_setting('port') as port, inet_server_addr() is null as socket`;
      assert.deepEqual(
        { ...identity },
        {
          db: databaseName,
          role: "phase15_m1_runner",
          port: "55432",
          socket: true,
        }
      );
      const ledger =
        await client`select created_at::text ts, hash from drizzle.__drizzle_migrations order by created_at`;
      const journal = JSON.parse(
        await readFile("lib/db/migrations/meta/_journal.json", "utf8")
      );
      assert.equal(ledger.length, 62);
      assert.equal(journal.entries.length, 62);
      for (const [index, entry] of journal.entries.entries()) {
        const expected = createHash("sha256")
          .update(await readFile(`lib/db/migrations/${entry.tag}.sql`))
          .digest("hex");
        assert.deepEqual(
          { ...ledger[index] },
          { ts: String(entry.when), hash: expected }
        );
      }
      const target = {
        projectId: fixture.projectId,
        actorUserId: fixture.actor,
        versionId: fixture.document.versionId,
        assetId: fixture.document.assetId,
        runId: fixture.documentRun,
      };
      const scope = sql`"projectId" = ${target.projectId} and "versionId" = ${target.versionId}
      and "runId" = ${target.runId} and "actorUserId" = ${target.actorUserId}`;
      const database = drizzle(client);
      const atom = new Error("roll back controlled authorization transitions");
      await assert.rejects(
        database.transaction(async (tx) => {
          const [owner] = await tx.execute<{ email: string; name: string }>(sql`
        select u.email, p."displayName" as name from "StudyJourneyProject" p join "User" u on u.id = p."ownerUserId"
        where p.id = ${target.projectId} and u.id = ${target.actorUserId}
      `);
          assert.match(owner.email, /^p16-admission-.*@test\.invalid$/u);
          assert.match(owner.name, /^Phase 16 admission fixture /u);
          const makePersistence = (transaction: typeof tx) =>
            new PostgresProjectDocumentEvidencePersistence(
              transaction as unknown as ConstructorParameters<
                typeof PostgresProjectDocumentEvidencePersistence
              >[0],
              async ({ source }) =>
                source.objectVersionId
                  ? {
                      projectId: source.projectId,
                      versionId: source.versionId,
                      generation: source.generation,
                      objectVersionId: source.objectVersionId,
                      sha256: source.sha256,
                      verdict: "clean",
                      authenticated: true,
                    }
                  : null
            );
          const persistence = makePersistence(tx);
          const publishable = await persistence.readInterpretation(target);
          assert.ok(publishable?.status === "ready");
          assert.equal(publishable.verification.status, "completed");
          await tx.execute(
            sql`update "ProjectDocumentInterpretation" set "proposal" = "proposal" - 'semanticVerification' where ${scope}`
          );
          const legacy = await persistence.readInterpretation(target);
          assert.ok(legacy?.status === "ready");
          assert.deepEqual(legacy.proposal, publishable.proposal);
          assert.equal(legacy.verification.status, "required");
          assert.equal(await persistence.reserveVerification(target), null);

          const first = await persistence.reserveVerification({
            ...target,
            recoveryToken: "required",
          });
          assert.ok(first);
          assert.equal(
            await persistence.reserveVerification({
              ...target,
              recoveryToken: "required",
            }),
            null
          );
          function later(reservation: NonNullable<typeof first>) {
            const { pending, proposal } = reservation;
            return {
              ...target,
              pending,
              result: {
                version: pending.version,
                grantId: pending.grantId,
                candidateDigest: pending.candidateDigest,
                sectionsDigest: pending.sectionsDigest,
                state: "resolved" as const,
                outcomes: proposal.fields.map(() => "supported" as const),
                incomplete: false,
                additions: [],
              },
            };
          }

          const rolledBackRevocation = new Error("roll back revocation branch");
          await assert.rejects(
            tx.transaction(async (grantTx) => {
              await grantTx.execute(sql`update "ProjectDocumentGrant"
              set "revokedAt" = now(), "revision" = "revision" + 1
              where id = ${first.pending.grantId} and "versionId" = ${target.versionId}`);
              const afterRevocation = makePersistence(grantTx);
              assert.equal(
                await afterRevocation.finishVerification(later(first)),
                null
              );
              const revoked = await afterRevocation.readInterpretation(target);
              assert.ok(revoked?.status === "ready");
              assert.equal(revoked.verification.status, "not_authorized");
              throw rolledBackRevocation;
            }),
            (error) => error === rolledBackRevocation
          );
          await tx.execute(sql`update "ProjectDocumentInterpretation"
        set "proposal" = jsonb_set("proposal", '{semanticVerification,requestedAt}', '0'::jsonb)
        where ${scope}`);
          const expired = await persistence.readInterpretation(target);
          assert.ok(expired?.status === "ready");
          assert.equal(expired.verification.status, "interrupted");
          assert.equal(await persistence.reserveVerification(target), null);
          const replacementAttempt = await persistence.reserveVerification({
            ...target,
            recoveryToken: expired.verification.recoveryToken,
          });
          assert.ok(replacementAttempt);
          assert.equal(
            await persistence.finishVerification(later(first)),
            false
          );
          assert.equal(
            await persistence.reserveVerification({
              ...target,
              recoveryToken: expired.verification.recoveryToken,
            }),
            null
          );

          await tx.execute(sql`insert into "ProjectDocumentVersion"
        ("projectId","assetId","versionNumber","storageKey","sha256","byteSize","canonicalMime","originKind","uploadedByUserId")
        select "projectId","assetId","versionNumber" + 1, "storageKey" || '-controlled-replacement',
          "sha256","byteSize","canonicalMime","originKind","uploadedByUserId"
        from "ProjectDocumentVersion" where "projectId" = ${target.projectId} and "versionId" = ${target.versionId}`);
          assert.equal(
            await persistence.finishVerification(later(replacementAttempt)),
            null
          );
          assert.equal(
            await persistence.readInterpretation({
              ...target,
              requireCurrentVersion: true,
            }),
            null
          );
          throw atom;
        }),
        (error) => error === atom
      );
      assert.deepEqual(
        await client`select created_at::text ts, hash from drizzle.__drizzle_migrations order by created_at`,
        ledger
      );
    } finally {
      await client.end();
    }
  }
);
