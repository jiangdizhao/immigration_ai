"use client";

import {
  CalendarDays,
  Clock3,
  Languages,
  MapPin,
  Search,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { z } from "zod";
import {
  type CatalogueMatch,
  type CatalogueScope,
  catalogueIdSchema,
  catalogueQuerySchema,
  catalogueScopeSchema,
} from "@/lib/course-catalogue/catalogue";

import { CourseResultRow, courseRowLinkClass } from "./course-result-row";

type CataloguePage = {
  scope: CatalogueScope;
  researchScope: string;
  snapshotDate: string;
  attribution: string;
  catalogueUrl: string;
  registerUrl: string;
  licence: string;
  total: number;
  pageSize: number;
  courses: CatalogueMatch[];
  restored: CatalogueMatch[];
  qualifications: string[];
  fields: string[];
};

const savedCatalogue = z.object({
  scope: catalogueScopeSchema,
  page: z.number().int().min(0).max(2500),
  pinned: z.array(catalogueIdSchema).max(24),
});

export async function courseCatalogueRequest<T>(
  projectId: string,
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<T> {
  const response = await fetch(`/api/projects/${projectId}/course-catalogue`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? "catalogue_unavailable");
  }
  return (await response.json()) as T;
}

export function useCourseCatalogue(
  projectId: string,
  viewerId: string | undefined,
  taskId: string
) {
  const storageKey = viewerId
    ? JSON.stringify(["cricos-course-view-v1", viewerId, projectId, taskId])
    : null;
  const [result, setResult] = useState<CataloguePage | null>(null);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);
  const load = useCallback(
    async (
      scope: Pick<CatalogueScope, "query"> & { snapshot?: string },
      pageNumber: number,
      restore: string[] = []
    ) => {
      controller.current?.abort();
      const request = new AbortController();
      controller.current = request;
      setBusy(true);
      setError(null);
      try {
        const data = await courseCatalogueRequest<CataloguePage>(
          projectId,
          {
            action: "search",
            ...scope,
            page: pageNumber,
            restore,
          },
          request.signal
        );
        if (request.signal.aborted) {
          return false;
        }
        setResult(data);
        setPage(pageNumber);
        setPinned(
          restore.filter((id) => data.restored.some((item) => item.id === id))
        );
        return true;
      } catch (cause) {
        if (!request.signal.aborted) {
          setError(
            cause instanceof Error ? cause.message : "catalogue_unavailable"
          );
        }
        return false;
      } finally {
        if (!request.signal.aborted) {
          setBusy(false);
        }
      }
    },
    [projectId]
  );

  useEffect(() => {
    if (storageKey) {
      try {
        const existing = savedCatalogue.safeParse(
          JSON.parse(sessionStorage.getItem(storageKey) ?? "null")
        );
        if (existing.success) {
          const { scope, page, pinned } = existing.data;
          load(scope, page, pinned).catch(() => undefined);
        }
      } catch {
        // Browser storage may be disabled. Catalogue search still works.
      }
    }
    return () => controller.current?.abort();
  }, [load, storageKey]);

  useEffect(() => {
    if (storageKey && result) {
      try {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({ scope: result.scope, page, pinned })
        );
      } catch {
        // Browsing state is optional.
      }
    }
  }, [page, pinned, result, storageKey]);

  return { result, page, busy, error, load, setPinned };
}

export function CourseCatalogueSearch({
  locale,
  catalogue,
  onSearch,
}: {
  locale: string;
  catalogue: ReturnType<typeof useCourseCatalogue>;
  onSearch: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const zh = locale.startsWith("zh");
  const { result, busy, error } = catalogue;
  const query = result?.scope.query;
  const input =
    "min-h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm";
  return (
    <section className="space-y-2" data-testid="course-catalogue">
      <form
        className="space-y-2"
        key={result?.researchScope ?? "new"}
        onSubmit={onSearch}
      >
        <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-1">
          <label className="flex min-w-0 flex-1 items-center gap-2 pl-2">
            <span className="sr-only">
              {zh ? "搜索 CRICOS 课程目录" : "Search the CRICOS catalogue"}
            </span>
            <Search
              aria-hidden="true"
              className="size-4 shrink-0 text-slate-500"
            />
            <input
              className="min-h-8 min-w-0 flex-1 bg-transparent px-0.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              data-testid="course-catalogue-keywords"
              defaultValue={query?.keywords}
              maxLength={160}
              name="keywords"
              placeholder={
                zh
                  ? "搜索学校、专业或 CRICOS 代码"
                  : "Search schools, courses or CRICOS codes"
              }
            />
          </label>
          <button
            className="min-h-8 shrink-0 rounded-md bg-blue-700 px-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            data-testid="course-catalogue-submit"
            disabled={busy}
            type="submit"
          >
            {busy
              ? zh
                ? "正在搜索…"
                : "Searching…"
              : zh
                ? "搜索目录"
                : "Search catalogue"}
          </button>
        </div>
        <details className="group">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-1.5 text-xs">
            {query?.location ||
            query?.qualification ||
            query?.field ||
            query?.maximumCost ||
            query?.sort === "cost" ? (
              <span className="flex flex-wrap items-center gap-1 text-blue-900">
                {[
                  query.location,
                  query.qualification === "Masters Degree" && zh
                    ? "硕士"
                    : query.qualification,
                  query.field,
                  query.maximumCost
                    ? `≤ ${catalogueAmount(query.maximumCost * 100, locale)}`
                    : null,
                  query.sort === "cost"
                    ? zh
                      ? "费用排序"
                      : "Cost order"
                    : null,
                ]
                  .filter(Boolean)
                  .map((value, index) => (
                    <span
                      className="rounded-full bg-blue-50 px-2.5 py-1"
                      key={`${index}:${value}`}
                    >
                      {value}
                    </span>
                  ))}
              </span>
            ) : null}
            <span className="inline-flex min-h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 font-semibold text-slate-700 group-open:border-blue-300">
              <SlidersHorizontal aria-hidden="true" className="size-3.5" />
              {zh ? "筛选条件" : "Search filters"}
            </span>
          </summary>
          <div className="mt-2 grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-2">
            <label className="grid gap-1 text-xs">
              {zh ? "州或校区地点" : "State or campus"}
              <input
                className={input}
                defaultValue={query?.location}
                maxLength={100}
                name="location"
                placeholder={zh ? "例如 NSW 或 Sydney" : "e.g. NSW or Sydney"}
              />
            </label>
            <label className="grid gap-1 text-xs">
              {zh ? "学历层级" : "Course level"}
              <select
                className={input}
                defaultValue={query?.qualification ?? ""}
                name="qualification"
              >
                <option value="">{zh ? "不限" : "Any"}</option>
                <option value="Masters Degree">
                  {zh ? "硕士" : "Master’s"}
                </option>
                <option value="Bachelor">{zh ? "学士" : "Bachelor’s"}</option>
                <option value="Diploma">{zh ? "文凭" : "Diploma"}</option>
                <option value="Graduate Certificate">
                  {zh ? "研究生证书" : "Graduate certificate"}
                </option>
                <option value="Doctoral Degree">
                  {zh ? "博士" : "Doctorate"}
                </option>
                {(result?.qualifications ?? [])
                  .filter(
                    (value) =>
                      value !== "Graduate Certificate" &&
                      value !== "Doctoral Degree" &&
                      value !== "Diploma"
                  )
                  .map((value) => (
                    <option key={value}>{value}</option>
                  ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs">
              {zh
                ? "教育领域或类别代码"
                : "Field of education or category code"}
              <input
                className={input}
                defaultValue={query?.field}
                list="cricos-education-fields"
                maxLength={100}
                name="field"
              />
              <datalist id="cricos-education-fields">
                {(result?.fields ?? []).map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
            </label>
            <label className="grid gap-1 text-xs">
              {zh
                ? "全课程最高总费用（澳元）"
                : "Maximum total course cost (AUD)"}
              <input
                className={input}
                defaultValue={query?.maximumCost}
                max="100000000"
                min="1"
                name="maximumCost"
                type="number"
              />
            </label>
            <label className="grid gap-1 text-xs">
              {zh ? "排序" : "Sort by"}
              <select
                className={input}
                defaultValue={query?.sort ?? "relevance"}
                name="sort"
              >
                <option value="relevance">{zh ? "相关性" : "Relevance"}</option>
                <option value="cost">
                  {zh ? "全课程总费用" : "Total course cost"}
                </option>
              </select>
            </label>
          </div>
        </details>
      </form>
      {error ? (
        <p className="text-xs text-amber-900" role="alert">
          {error === "catalogue_snapshot_changed"
            ? zh
              ? "目录已更新，请重新搜索。"
              : "The snapshot has changed. Run a new catalogue search."
            : zh
              ? "目录暂时不可用。"
              : "The catalogue is temporarily unavailable."}
        </p>
      ) : null}
    </section>
  );
}

export function queryFromCatalogueForm(form: HTMLFormElement) {
  const data = new FormData(form);
  return catalogueQuerySchema.parse({
    keywords: data.get("keywords"),
    location: data.get("location"),
    qualification: data.get("qualification"),
    field: data.get("field"),
    sort: data.get("sort"),
    maximumCost: data.get("maximumCost")
      ? Number(data.get("maximumCost"))
      : undefined,
  });
}

export function catalogueAmount(amount: number | null, locale: string) {
  return amount === null
    ? locale.startsWith("zh")
      ? "未知"
      : "Unknown"
    : new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "AUD",
        currencyDisplay: "code",
        maximumFractionDigits: 2,
      }).format(amount / 100);
}

export function CatalogueCourseCard({
  course,
  searchLocation,
  locale,
  source,
  shortlisted,
  compared,
  onShortlist,
  onCompare,
  onPrepare,
  selectedForPreparation,
  prepareBusy,
}: {
  course: CatalogueMatch;
  searchLocation: string;
  locale: string;
  source: Pick<
    CataloguePage,
    "catalogueUrl" | "registerUrl" | "licence" | "snapshotDate" | "attribution"
  >;
  shortlisted: boolean;
  compared: boolean;
  onShortlist: () => void;
  onCompare: () => void;
  onPrepare: (() => void) | null;
  selectedForPreparation: boolean;
  prepareBusy: boolean;
}) {
  const zh = locale.startsWith("zh");
  const unknown = zh ? "未收录" : "Unavailable";
  const locations = [
    ...new Set(
      course.locations.map(([, city, state]) =>
        [city, state].filter(Boolean).join(", ")
      )
    ),
  ].filter(Boolean);
  const searchPlace = searchLocation.trim().toLowerCase();
  const primaryLocation =
    (searchPlace
      ? locations.find((location) =>
          location.toLowerCase().split(", ").includes(searchPlace)
        )
      : undefined) ?? locations[0];
  const location =
    primaryLocation && locations.length > 1
      ? `${primaryLocation} +${locations.length - 1}`
      : primaryLocation;
  return (
    <CourseResultRow
      badge={
        course.match === "direct"
          ? "CRICOS"
          : zh
            ? "相关教育领域"
            : "Related education field"
      }
      compared={compared}
      course={course.title}
      facts={[
        {
          icon: Clock3,
          label: zh ? "学制" : "Duration",
          value: course.weeks
            ? zh
              ? `${course.weeks} 周`
              : `${course.weeks} weeks`
            : unknown,
        },
        {
          icon: MapPin,
          label: zh ? "地点" : "Location",
          value: location ?? unknown,
        },
        {
          icon: Wallet,
          label: zh ? "全程费用" : "Total cost",
          value:
            course.cost === null
              ? unknown
              : catalogueAmount(course.cost, locale),
        },
        { icon: CalendarDays, label: zh ? "入学" : "Intake", value: unknown },
        { icon: Languages, label: zh ? "英语" : "English", value: unknown },
      ]}
      locale={locale}
      onCompare={onCompare}
      onShortlist={onShortlist}
      preparation={
        onPrepare ? (
          <button
            aria-pressed={selectedForPreparation}
            className={courseRowLinkClass}
            disabled={prepareBusy}
            onClick={onPrepare}
            type="button"
          >
            {selectedForPreparation
              ? zh
                ? "已选择课程"
                : "Course selected"
              : zh
                ? "选择此课程"
                : "Choose this course"}
          </button>
        ) : null
      }
      provider={course.institution}
      shortlisted={shortlisted}
      subtitle={course.qualification}
      testId="catalogue-course-card"
    >
      <dl className="mt-2 grid gap-1.5 text-xs text-slate-700">
        <div>
          CRICOS · {course.courseCode} · {course.providerCode}
        </div>
        <div>
          {zh ? "全课程学费" : "Reported tuition for the course"} ·{" "}
          {catalogueAmount(course.tuition, locale)}
        </div>
        <div>
          {zh ? "全课程非学费费用" : "Reported non-tuition costs"} ·{" "}
          {catalogueAmount(course.nonTuition, locale)}
        </div>
        <div>
          {zh ? "授课地点" : "Delivery locations"} ·{" "}
          {course.locations.length || (zh ? "未知" : "Unknown")}
        </div>
        {course.locations.length ? (
          <ul className="max-h-44 space-y-1 overflow-y-auto">
            {course.locations.map(([name, city, state, type]) => (
              <li key={JSON.stringify([name, city, state])}>
                {[name, city, state, type].filter(Boolean).join(" · ")}
              </li>
            ))}
          </ul>
        ) : null}
        <div>
          {zh ? "教育类别" : "Fields of education"} ·{" "}
          {course.fields.join(" · ") || (zh ? "未知" : "Unknown")}
        </div>
        <div>
          {zh
            ? "目录未提供当前批次、学术或英语入学要求。"
            : "Current intake, academic and English requirements are unavailable in the snapshot."}
        </div>
      </dl>
      <details className="mt-2 rounded border border-slate-200 p-2 text-xs">
        <summary className="cursor-pointer font-semibold">
          {zh ? "来源与限制" : "Sources and limitations"}
        </summary>
        <p className="my-1">
          {source.attribution} · {source.snapshotDate}
        </p>
        <p>
          {zh
            ? "目录登记信息。录取和签证资格需另行确认。"
            : "Registration snapshot. Admission and visa eligibility require separate confirmation."}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <a
            className="text-blue-800 underline"
            href={source.registerUrl}
            rel="noreferrer"
            target="_blank"
          >
            {zh ? "查阅官方 CRICOS 登记册" : "Check official CRICOS register"}
          </a>
          {course.website ? (
            <a
              className="text-blue-800 underline"
              href={course.website}
              rel="noreferrer"
              target="_blank"
            >
              {zh ? "学校网站" : "Provider website"}
            </a>
          ) : null}
          <a
            className="text-blue-800 underline"
            href={source.catalogueUrl}
            rel="noreferrer"
            target="_blank"
          >
            CRICOS CSV
          </a>
          <a
            className="text-blue-800 underline"
            href={source.licence}
            rel="noreferrer"
            target="_blank"
          >
            CC BY 2.5 AU
          </a>
        </div>
      </details>
    </CourseResultRow>
  );
}
