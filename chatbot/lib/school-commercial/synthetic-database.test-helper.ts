// biome-ignore-all lint/suspicious/noExplicitAny: this offline double models Drizzle's fluent transaction API.
// biome-ignore-all lint/suspicious/noThenProperty: Drizzle query builders are thenable.
import { randomUUID } from "node:crypto";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

type Row = Record<string, any>;
const dialect = new PgDialect();
function project(selection: Record<string, unknown> | undefined, row: Row) {
  return selection
    ? Object.fromEntries(
        Object.keys(selection).map((key) => [key, row[key] ?? null])
      )
    : structuredClone(row);
}
function matches(table: string, row: Row, where?: SQL) {
  if (!where) {
    return true;
  }
  const query = dialect.sqlToQuery(where);
  for (const match of query.sql.matchAll(
    /"([^"]+)"\."([^"]+)"\s*=\s*\$(\d+)/gu
  )) {
    if (
      match[1] === table &&
      row[match[2] ?? ""] !== query.params[Number(match[3]) - 1]
    ) {
      return false;
    }
  }
  return true;
}
/** In-memory transaction double; never evidence for database constraints or locks. */
export function syntheticDatabase(
  initial: Record<string, Row[]>,
  options: { execute?: (statement: SQL) => Promise<unknown> } = {}
) {
  let state = structuredClone(initial);
  const transaction = async <T>(run: (tx: any) => Promise<T>) => {
    const rows = structuredClone(state);
    const tx = {
      select(selection?: Record<string, unknown>) {
        let table = "";
        let where: SQL | undefined;
        let limit = Number.POSITIVE_INFINITY;
        let descendingColumn: string | null = null;
        const q: any = {
          from(value: any) {
            table = getTableName(value);
            return q;
          },
          where(value: SQL) {
            where = value;
            return q;
          },
          for() {
            return q;
          },
          orderBy(value: SQL) {
            const order = dialect
              .sqlToQuery(value)
              .sql.match(/"[^"]+"\."([^"]+)"\s+desc/iu);
            descendingColumn = order?.[1] ?? null;
            return q;
          },
          limit(value: number) {
            limit = value;
            return q;
          },
          then(
            resolve: (value: Row[]) => unknown,
            reject: (error: unknown) => unknown
          ) {
            const matching = (rows[table] ?? []).filter((row) =>
              matches(table, row, where)
            );
            if (descendingColumn) {
              const column = descendingColumn;
              matching.sort((a, b) => Number(b[column]) - Number(a[column]));
            }
            const out = matching
              .slice(0, limit)
              .map((row) => project(selection, row));
            return Promise.resolve(out).then(resolve, reject);
          },
        };
        return q;
      },
      insert(value: any) {
        const table = getTableName(value);
        let values: Row[] = [];
        let conflict = false;
        const save = () => {
          const inserted: Row[] = [];
          for (const value of values) {
            rows[table] ??= [];
            if (
              conflict &&
              rows[table].some(
                (row) =>
                  row.actorUserId === value.actorUserId &&
                  row.operationType === value.operationType &&
                  row.operationId === value.operationId
              )
            ) {
              continue;
            }
            const row = { id: randomUUID(), ...structuredClone(value) };
            rows[table].push(row);
            inserted.push(row);
          }
          return inserted;
        };
        const q: any = {
          values(value: Row | Row[]) {
            values = Array.isArray(value) ? value : [value];
            return q;
          },
          onConflictDoNothing() {
            conflict = true;
            return q;
          },
          returning(selection?: Record<string, unknown>) {
            return Promise.resolve(
              save().map((row) => project(selection, row))
            );
          },
          then(
            resolve: (value: Row[]) => unknown,
            reject: (error: unknown) => unknown
          ) {
            return Promise.resolve(save()).then(resolve, reject);
          },
        };
        return q;
      },
      update(value: any) {
        const table = getTableName(value);
        let changes: Row = {};
        let condition: SQL | undefined;
        const save = () =>
          (rows[table] ?? [])
            .filter((row) => matches(table, row, condition))
            .map((row) => {
              Object.assign(row, structuredClone(changes));
              return row;
            });
        const q: any = {
          set(value: Row) {
            changes = value;
            return q;
          },
          where(value: SQL) {
            condition = value;
            return q;
          },
          returning(selection?: Record<string, unknown>) {
            return Promise.resolve(
              save().map((row) => project(selection, row))
            );
          },
          then(
            resolve: (value: Row[]) => unknown,
            reject: (error: unknown) => unknown
          ) {
            return Promise.resolve(save()).then(resolve, reject);
          },
        };
        return q;
      },
      execute(statement: SQL) {
        if (!options.execute) {
          throw new Error("unexpected synthetic raw query");
        }
        return options.execute(statement);
      },
    };
    const result = await run(tx);
    state = rows;
    return result;
  };
  return {
    execute(statement: SQL) {
      if (!options.execute) {
        throw new Error("unexpected synthetic raw query");
      }
      return options.execute(statement);
    },
    transaction,
    inspect: () => structuredClone(state),
    append: (table: string, row: Row) => {
      state[table] ??= [];
      state[table].push(structuredClone(row));
    },
    change: (table: string, id: string, changes: Row) => {
      const row = state[table]?.find((item) => item.id === id);
      if (!row) {
        throw new Error("missing synthetic row");
      }
      Object.assign(row, structuredClone(changes));
    },
  };
}
