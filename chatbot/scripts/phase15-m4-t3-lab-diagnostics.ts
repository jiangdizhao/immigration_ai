import { ServiceEngagementError } from "../lib/service-engagement/errors";
import {
  SUBMISSION_AUTHORIZATION_ERROR_CODES,
  SubmissionAuthorizationError,
} from "../lib/submission-authorization/contracts";

type ErrorRecord = {
  readonly cause?: unknown;
  readonly code?: unknown;
  readonly constraint?: unknown;
  readonly constraint_name?: unknown;
  readonly message?: unknown;
};

const SAFE_TYPE_NAME =
  "(?:character varying|character|varchar|text|integer|bigint|smallint|numeric|boolean|date|timestamp(?: with(?:out)? time zone)?|uuid|jsonb?|bytea|record|unknown|name|oid|real|double precision|[A-Za-z_][A-Za-z0-9_.]{0,63})";
const SAFE_TYPE = `${SAFE_TYPE_NAME}(?:\\[\\])?`;
const SAFE_FUNCTION_DIAGNOSTIC = new RegExp(
  `^function ([A-Za-z_][A-Za-z0-9_.]{0,127})\\((?:${SAFE_TYPE}(?:, ${SAFE_TYPE}){0,7})?\\) does not exist$`,
  "u"
);
const SAFE_OPERATOR_DIAGNOSTIC = new RegExp(
  `^operator does not exist: (${SAFE_TYPE}) (<=|>=|<>|!=|=|<|>|@>|<@|&&|\\|\\||[+*/%-]) (${SAFE_TYPE})$`,
  "u"
);
const SAFE_COLUMN_DIAGNOSTIC =
  /^column "([A-Za-z_][A-Za-z0-9_]{0,62})" does not exist$/u;
const SAFE_RELATION_DIAGNOSTIC =
  /^relation "([A-Za-z_][A-Za-z0-9_]{0,62})" does not exist$/u;
const SAFE_RECORD_FIELD_DIAGNOSTIC =
  /^record "([A-Za-z_][A-Za-z0-9_]{0,62})" has no field "([A-Za-z_][A-Za-z0-9_]{0,62})"$/u;

function errorChain(error: unknown): ErrorRecord[] {
  const chain: ErrorRecord[] = [];
  const seen = new Set<object>();
  let current: unknown = error;

  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== "object" || current === null || seen.has(current)) {
      break;
    }
    seen.add(current);
    const record = current as ErrorRecord;
    chain.push(record);
    current = record.cause;
  }
  return chain;
}

function safePostgresDiagnostic(message: string): string | undefined {
  const firstLine = message.split(/\r?\n/u, 1)[0]?.trim() ?? "";
  const functionMatch = firstLine.match(SAFE_FUNCTION_DIAGNOSTIC);
  if (functionMatch) {
    return firstLine;
  }

  const operatorMatch = firstLine.match(SAFE_OPERATOR_DIAGNOSTIC);
  if (operatorMatch) {
    return `operator does not exist: ${operatorMatch[1]} ${operatorMatch[2]} ${operatorMatch[3]}`;
  }

  const columnMatch = firstLine.match(SAFE_COLUMN_DIAGNOSTIC);
  if (columnMatch) {
    return `column "${columnMatch[1]}" does not exist`;
  }

  const relationMatch = firstLine.match(SAFE_RELATION_DIAGNOSTIC);
  if (relationMatch) {
    return `relation "${relationMatch[1]}" does not exist`;
  }

  const recordMatch = firstLine.match(SAFE_RECORD_FIELD_DIAGNOSTIC);
  if (recordMatch) {
    return `record "${recordMatch[1]}" has no field "${recordMatch[2]}"`;
  }
  return undefined;
}

/** Exposes only bounded PostgreSQL identity and allowlisted error metadata. */
export function sanitizedRepositoryFailure(error: unknown) {
  const chain = errorChain(error);
  const sqlstate = chain
    .map((entry) => entry.code)
    .find(
      (value): value is string =>
        typeof value === "string" && /^[0-9A-Z]{5}$/u.test(value)
    );
  const serviceError = chain.find(
    (entry) => entry instanceof ServiceEngagementError
  );
  const repositoryCode = serviceError
    ? serviceError.code
    : chain
        .map((entry) => entry.code)
        .find(
          (value): value is string =>
            typeof value === "string" && /^[a-z][a-z0-9_]{0,47}$/u.test(value)
        );
  const constraint = chain
    .flatMap((entry) => [entry.constraint_name, entry.constraint])
    .find(
      (value): value is string =>
        typeof value === "string" && /^[A-Za-z0-9_]{1,63}$/u.test(value)
    );
  const postgresDiagnostic = chain
    .map((entry) => entry.message)
    .find(
      (value): value is string =>
        typeof value === "string" && safePostgresDiagnostic(value) !== undefined
    );

  return {
    ...(sqlstate ? { sqlstate } : {}),
    ...(repositoryCode ? { repositoryCode } : {}),
    ...(constraint ? { constraint } : {}),
    ...(postgresDiagnostic
      ? { postgresDiagnostic: safePostgresDiagnostic(postgresDiagnostic) }
      : {}),
    errorType:
      sqlstate !== undefined
        ? "postgres_error"
        : serviceError !== undefined
          ? "service_engagement_error"
          : "repository_error",
  } as const;
}

/** Retains only a known M8 application code; never exposes the error message. */
export function sanitizedSubmissionAuthorizationErrorCode(
  error: unknown
): string | undefined {
  if (
    error instanceof SubmissionAuthorizationError &&
    SUBMISSION_AUTHORIZATION_ERROR_CODES.includes(error.code)
  ) {
    return error.code;
  }
  return undefined;
}
