import type { ProjectJourney } from "@/lib/workspace/project-journey";

export function ProjectPreparationProgress({
  journey,
  locale,
}: {
  journey: ProjectJourney;
  locale: string;
}) {
  const zh = locale.startsWith("zh");
  const active = journey.nodes.filter(
    ({ kind, progress }) => kind !== "route_entry" && progress !== "archived"
  );
  const students = active.flatMap(({ record }) =>
    record && "entryRoute" in record ? [record] : []
  );
  const schools = active.flatMap(({ record }) =>
    record && "institution" in record ? [record] : []
  );
  const admissions = active.flatMap(({ record }) =>
    record && "outcomes" in record ? [record] : []
  );
  const source = (key: string) =>
    journey.sources.some(
      (entry) => entry.key === key && entry.state === "available"
    );
  const count = (available: boolean, value: number) =>
    available ? String(value) : zh ? "未知或不可用" : "Unknown or unavailable";
  const rows = [
    [
      zh
        ? "签证基本资料已记录"
        : "Visa records with basic information recorded",
      count(
        source("student500"),
        students.filter((record) => !record.missingInformationCodes.length)
          .length
      ),
    ],
    [
      zh ? "当前学校准备材料包" : "Current School preparation packages",
      count(
        source("schoolApplications"),
        schools.filter((record) => record.package?.usable).length
      ),
    ],
    [
      zh ? "当前已确认的入学草稿" : "Current confirmed Admissions drafts",
      count(
        source("schoolAdmissions"),
        admissions.filter(
          (record) => record.preparationConfirmed && !record.preparationStale
        ).length
      ),
    ],
    [
      zh
        ? "当前 GS 草稿与准备摘要"
        : "Current GS drafts and preparation summaries",
      count(
        source("student500Preparation"),
        students.reduce(
          (sum, record) =>
            sum +
            Number(record.preparation.drafts.at(-1)?.stale === false) +
            Number(record.preparation.snapshots.at(-1)?.stale === false),
          0
        )
      ),
    ],
    [
      zh ? "仍需复核的当前版本" : "Latest versions requiring review",
      count(
        source("student500Preparation") &&
          source("schoolApplications") &&
          source("schoolAdmissions"),
        schools.filter((record) => record.package && !record.package.usable)
          .length +
          admissions.filter((record) => record.preparationStale).length +
          students.reduce(
            (sum, record) =>
              sum +
              Number(record.preparation.drafts.at(-1)?.stale === true) +
              Number(record.preparation.snapshots.at(-1)?.stale === true),
            0
          )
      ),
    ],
    [
      zh
        ? "录取或 CoE 结果已记录（包括自述）"
        : "Recorded Offer or CoE outcomes (including self-reports)",
      count(
        source("schoolAdmissions"),
        admissions.flatMap((record) =>
          record.outcomes.filter((outcome) => !outcome.superseded)
        ).length
      ),
    ],
  ];
  return (
    <section
      className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm"
      data-testid="project-preparation-progress"
    >
      <h3 className="font-semibold">
        {zh ? "已记录的项目准备进展" : "Recorded preparation progress"}
      </h3>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
        {rows.map(([label, value]) => (
          <div className="contents" key={label}>
            <dt>{label}</dt>
            <dd className="text-right font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p>
        {zh
          ? "这些是已记录的准备事项及结果。法律或专业核验、外部结果及实际递交请参见各事项的来源和状态。"
          : "See the source and status of each matter for legal or professional verification, external decisions, and actual submission."}
      </p>
    </section>
  );
}
