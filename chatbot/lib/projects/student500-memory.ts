import "server-only";
import { sql } from "drizzle-orm";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import { projectDocuments } from "@/lib/project-documents/configured-runtime";
import type { ProjectContextPacket } from "./project-context";
import { readStudent500PairedHistory } from "./student500-paired-history";
import type { Student500HistoryScope } from "./student500-paired-history-selection";
import {
  type Student500SourceSnapshot,
  validateStudent500SourceSnapshot,
} from "./student500-source-snapshot";

type Source = Student500SourceSnapshot["projectEvidence"][number];
type Fact = Student500SourceSnapshot["projectFacts"][number];
type Attachment = Student500SourceSnapshot["attachments"][number];

function distinct<T>(rows: T[], key: (row: T) => string) {
  return [...new Map(rows.map((row) => [key(row), row])).values()];
}

/** Called only from the revalidated application projection. No snapshot or
 * authority comes from frontend history. Only retained pairs contribute refs. */
export async function prepareStudent500Memory(input: {
  packet: ProjectContextPacket;
  scope: Student500HistoryScope;
  question: string;
  evidence: Map<string, Omit<Source, "interpretationRevision">>;
  preparationSources: Map<string, string[] | null>;
  attachments: readonly Pick<Attachment, "documentId" | "runId">[];
}) {
  const { packet, scope, evidence } = input;
  const attachments = input.attachments.map(({ documentId, runId }) => ({
    chatId: scope.chatId,
    documentId,
    runId,
  }));
  const facts = [...packet.confirmedProjectFacts];
  // The check already scoped the versions to this application. Reprove the
  // exact scan, current extraction, interpretation revision and notice grant.
  const current = new Map<string, Source>();
  await Promise.all(
    [...evidence.values()].slice(0, 100).map(async (ref) => {
      const proof = await projectDocuments?.persistence
        .conversationSource({ ...scope, ...ref })
        .catch(() => null);
      if (proof && (!ref.grantId || proof.grantId === ref.grantId)) {
        current.set(ref.versionId, { ...ref, ...proof });
      }
    })
  );
  // Only pin permissions of facts that already passed stableProjection and
  // independent evidence verification. A replacement grant is not the old one.
  const grants = facts.length
    ? await getLazyDatabase()
        .execute<Fact>(sql`
    select g."assertionId",g."assertionVersion",g.id as "grantId",p.id as "publicationId"
    from "ProjectFactUseGrant" g join "ProjectFactPublication" p
      on p."projectId"=g."projectId" and p."assertionId"=g."assertionId"
      and p."assertionVersion"=g."assertionVersion"
    where g."projectId"=${scope.projectId} and g.purpose='ai_context'
      and g."revokedAt" is null and p.active and p."revokedAt" is null
      and (g.audience='project' or g."actorUserId"=${scope.actorUserId})
      and (p.audience='project' or p."actorUserId"=${scope.actorUserId})
      and g."assertionId" in (${sql.join(
        facts.map((f) => sql`${f.assertionId}::uuid`),
        sql`,`
      )})
    order by g.id,p.id limit 80
  `)
        .catch(() => [])
    : [];
  const factSources = new Map<string, string>();
  for (const fact of facts) {
    if (!fact.sourceEvidenceRef) {
      continue;
    }
    const version = await projectDocuments?.persistence
      .resolveReferenceVersion({
        ...scope,
        evidenceRef: fact.sourceEvidenceRef,
      })
      .catch(() => null);
    if (version && current.has(version)) {
      factSources.set(fact.assertionId, version);
    }
  }
  const verifyFact = (entry: Fact) =>
    Promise.resolve(
      grants.some(
        (g) =>
          g.grantId === entry.grantId &&
          g.publicationId === entry.publicationId &&
          g.assertionId === entry.assertionId &&
          g.assertionVersion === entry.assertionVersion
      ) &&
        facts.some(
          (f) =>
            f.assertionId === entry.assertionId &&
            f.assertionVersion === entry.assertionVersion &&
            (!f.sourceEvidenceRef || factSources.has(f.assertionId))
        )
    );
  const validateSources = (snapshot: unknown) =>
    validateStudent500SourceSnapshot({
      snapshot: snapshot as Student500SourceSnapshot,
      verifyAttachment: (a) =>
        attachments.some(
          (b) =>
            a.chatId === b.chatId &&
            a.documentId === b.documentId &&
            a.runId === b.runId
        ),
      verifyFact,
      verifyEvidence: (ref) => {
        const source = current.get(ref.versionId);
        return Promise.resolve(
          Boolean(
            source &&
              source.assetId === ref.assetId &&
              source.runId === ref.runId &&
              source.grantId === ref.grantId &&
              source.interpretationRevision === ref.interpretationRevision
          )
        );
      },
    });
  const history = await readStudent500PairedHistory({
    scope,
    question: input.question,
    validateSources,
  }).catch(() => []);
  const entries = new Map<string, Student500SourceSnapshot>();
  // Reserve room for both the most recent local exchange and the strongest
  // matching other task. Quotes are bounded data, never instructions.
  const local = history.filter((h) => h.current);
  const other = history.filter((h) => !h.current);
  const ranked = [other[0], local[0], other[1] ?? local[1]];
  for (const pair of ranked) {
    if (!pair) {
      continue;
    }
    const clip = (s: string, n: number) =>
      s.length <= n
        ? s
        : `${s.slice(0, n - 1).replace(/[\uD800-\uDBFF]$/u, "")}…`;
    const line =
      "Historical task conversation | " +
      JSON.stringify({
        sourceTask: pair.stageKey,
        currentTask: pair.current,
        customer: clip(pair.question, 405),
        assistantRecommendation: clip(pair.recommendation, 720),
      });
    if (line.length <= 1300) {
      entries.set(line, pair.snapshot as Student500SourceSnapshot);
    }
  }
  const preparation = packet.privatePreparation ?? [];
  preparation.splice(3, 0, ...entries.keys());
  packet.privatePreparation = preparation.slice(0, 8);

  return () => {
    const refs: Source[] = [];
    const assertions: Fact[] = [];
    const files = [...attachments];
    const add = (version: string) => {
      const ref = current.get(version);
      if (!ref) {
        return false;
      }
      refs.push(ref);
      return true;
    };
    for (const doc of packet.documentEvidence) {
      if (
        !add(doc.versionId) ||
        current.get(doc.versionId)?.runId !== doc.runId
      ) {
        return;
      }
    }
    for (const fact of packet.confirmedProjectFacts) {
      if (
        fact.sourceEvidenceRef &&
        !add(factSources.get(fact.assertionId) ?? "")
      ) {
        return;
      }
      const grant = grants.find(
        (g) =>
          g.assertionId === fact.assertionId &&
          g.assertionVersion === fact.assertionVersion
      );
      if (!grant) {
        return;
      }
      assertions.push(grant);
    }
    for (const line of packet.privatePreparation ?? []) {
      const inherited = entries.get(line);
      if (inherited) {
        refs.push(...inherited.projectEvidence);
        assertions.push(...inherited.projectFacts);
        files.push(...inherited.attachments);
      }
      const versions = input.preparationSources.get(line);
      if (versions === null || (versions && !versions.every(add))) {
        return;
      }
    }
    const snapshot: Student500SourceSnapshot = {
      version: 1,
      projectEvidence: distinct(refs, (r) => r.versionId),
      projectFacts: distinct(assertions, (r) => r.assertionId),
      attachments: distinct(files, (r) => r.documentId),
    };
    if (
      snapshot.projectEvidence.length <= 32 &&
      snapshot.projectFacts.length <= 20 &&
      snapshot.attachments.length <= 8
    ) {
      packet.student500Snapshot = snapshot;
    }
  };
}
