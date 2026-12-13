import { customerOpenTestAccess } from "@/lib/customer-open-test-access";
import "server-only";

import { constants } from "node:fs";
import { access, mkdtemp, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  GetBucketVersioningCommand,
  GetObjectCommand,
  GetPublicAccessBlockCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { sql } from "drizzle-orm";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import { validateProjectDocumentAwsIdentityConfig } from "./aws/config";
import {
  createProjectDocumentS3ObjectStore,
  type ProjectDocumentS3Client,
} from "./aws/s3-object-store";
import {
  AWS_SCAN_PROVIDER,
  awsScanToken,
  matchesAwsScanToken,
} from "./aws/scan-proof";
import {
  LOCAL_DOCUMENT_NOTICE,
  type LocalScannerResult,
  scanLocalDocument,
} from "./local-security";

const scannerState = globalThis as typeof globalThis & {
  projectDocumentScanner?: {
    busy: boolean;
    directory?: Promise<string>;
    probe?: { signature: string; until: number; result: Promise<boolean> };
  };
};
scannerState.projectDocumentScanner ??= { busy: false };
const scanner = scannerState.projectDocumentScanner;
const executable = "/usr/bin/clamscan";
const definitions = "/var/lib/clamav";
const maximumSignatureAgeDays = 7;

async function scan(bytes: Uint8Array): Promise<LocalScannerResult> {
  // ClamAV loads roughly 1 GiB of signatures into memory per process.
  if (scanner.busy) {
    throw new Error("scanner_busy");
  }
  scanner.busy = true;
  try {
    scanner.directory ??= mkdtemp(join("/tmp", "project-document-scan-"));
    return await scanLocalDocument({
      executable,
      definitions,
      directory: await scanner.directory,
      bytes,
      timeoutMs: 45_000,
      maxDefinitionAgeDays: maximumSignatureAgeDays,
    });
  } finally {
    scanner.busy = false;
  }
}

async function scannerReady() {
  await access(executable, constants.X_OK);
  const main = await stat(join(definitions, "main.cvd")).catch(() =>
    stat(join(definitions, "main.cld"))
  );
  const daily = await stat(join(definitions, "daily.cld")).catch(() =>
    stat(join(definitions, "daily.cvd"))
  );
  if (
    !main.isFile() ||
    !daily.isFile() ||
    Date.now() - daily.mtimeMs > maximumSignatureAgeDays * 86_400_000
  ) {
    return false;
  }
  const signature = `${main.ino}:${main.mtimeMs}:${daily.ino}:${daily.mtimeMs}`;
  const probe = scanner.probe;
  if (probe?.signature === signature && Date.now() < probe.until) {
    return probe.result;
  }
  const result = scan(Buffer.from("Project document scanner readiness\n"))
    .then((value) => value === "clean")
    .catch(() => false);
  const next = { signature, until: Date.now() + 45_000, result };
  scanner.probe = next;
  return result.then((ready) => {
    next.until = Date.now() + (ready ? 3_600_000 : 3000);
    return ready;
  });
}

type StorageClient = ProjectDocumentS3Client & {
  publicAccessBlocked(input: {
    bucket: string;
    accountId: string;
  }): Promise<boolean>;
};

function createTaskRoleS3(region: string): StorageClient {
  const sdk = new S3Client({
    region,
    maxAttempts: 2,
    ignoreConfiguredEndpointUrls: true,
  });
  const options = () => ({ abortSignal: AbortSignal.timeout(15_000) });
  return {
    region,
    send(command) {
      if (command instanceof GetBucketVersioningCommand) {
        return sdk.send(command, options());
      }
      if (command instanceof HeadObjectCommand) {
        return sdk.send(command, options());
      }
      if (command instanceof GetObjectCommand) {
        return sdk.send(command, options());
      }
      return sdk.send(new PutObjectCommand(command.input), options());
    },
    async publicAccessBlocked({ bucket, accountId }) {
      const { PublicAccessBlockConfiguration: config } = await sdk.send(
        new GetPublicAccessBlockCommand({
          Bucket: bucket,
          ExpectedBucketOwner: accountId,
        }),
        options()
      );
      return Boolean(
        config?.BlockPublicAcls &&
          config.IgnorePublicAcls &&
          config.BlockPublicPolicy &&
          config.RestrictPublicBuckets
      );
    },
  };
}

/** A command sender can be injected by integration tests. Deployment always uses the SDK. */
export function createAwsDocumentBackend(
  env: NodeJS.ProcessEnv,
  createS3: (region: string) => StorageClient = createTaskRoleS3
) {
  if (
    env.NODE_ENV !== "production" ||
    !env.ECS_CONTAINER_METADATA_URI_V4 ||
    !/^\/v2\/credentials\/[a-f0-9-]+$/u.test(
      env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI ?? ""
    ) ||
    env.AWS_ACCESS_KEY_ID ||
    env.AWS_SECRET_ACCESS_KEY ||
    env.AWS_PROFILE ||
    env.AWS_WEB_IDENTITY_TOKEN_FILE ||
    env.PHASE15_PROJECT_DOCUMENTS_AWS_ENABLED !== "true" ||
    env.PHASE13_PROJECT_DOCUMENTS_ENABLED !== "true" ||
    env.PHASE13_PROJECT_DOCUMENT_AWS_ADAPTERS_ENABLED !== "true"
  ) {
    return null;
  }
  const publicOrigin = env.AUTH_URL || env.NEXTAUTH_URL;
  try {
    if (!publicOrigin || new URL(publicOrigin).protocol !== "https:") {
      return null;
    }
  } catch {
    return null;
  }
  const key = env.PHASE15_PROJECT_DOCUMENTS_AWS_PROOF_KEY;
  const noticeVersion = env.PHASE15_PROJECT_DOCUMENTS_AWS_NOTICE_VERSION;
  const noticeEn = env.PHASE15_PROJECT_DOCUMENTS_AWS_NOTICE_EN;
  const noticeZh = env.PHASE15_PROJECT_DOCUMENTS_AWS_NOTICE_ZH;
  const ids = (env.PHASE15_PROJECT_DOCUMENTS_AWS_TEST_USER_IDS ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const openCustomerAccess = customerOpenTestAccess(env);
  if (
    !key ||
    !/^[a-f0-9]{64}$/u.test(key) ||
    !noticeVersion ||
    noticeVersion === LOCAL_DOCUMENT_NOTICE ||
    !/^[a-zA-Z0-9._-]{1,64}$/u.test(noticeVersion) ||
    !noticeEn?.trim() ||
    !noticeZh?.trim() ||
    (!openCustomerAccess &&
      (!ids.length ||
        !ids.every((id) =>
          /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id)
        )))
  ) {
    return null;
  }
  let identity: ReturnType<typeof validateProjectDocumentAwsIdentityConfig>;
  try {
    identity = validateProjectDocumentAwsIdentityConfig({
      accountId: env.PHASE15_PROJECT_DOCUMENTS_AWS_ACCOUNT_ID,
      region: env.PHASE15_PROJECT_DOCUMENTS_AWS_REGION,
      bucket: env.PHASE15_PROJECT_DOCUMENTS_AWS_BUCKET,
    });
  } catch {
    return null;
  }
  const client = createS3(identity.region);
  const store = createProjectDocumentS3ObjectStore({
    client,
    config: identity,
    env,
  });
  let cached:
    | Promise<
        | "available"
        | "database_unavailable"
        | "schema_unavailable"
        | "storage_unavailable"
        | "scanner_unavailable"
      >
    | undefined;
  let expires = 0;
  const readiness = () => {
    if (cached && Date.now() < expires) {
      return cached;
    }
    expires = Date.now() + 30_000;
    cached = (async () => {
      try {
        const [schema] = await getLazyDatabase().execute<{ ready: boolean }>(
          sql`select to_regclass('public."ProjectDocumentAsset"') is not null and to_regclass('public."ProjectDocumentVersion"') is not null and to_regclass('public."ProjectDocumentGrant"') is not null and to_regclass('public."ProjectDocumentIntent"') is not null and to_regclass('public."ProjectDocumentProcessingRun"') is not null and to_regclass('public."ProjectDocumentEvidenceUnit"') is not null and to_regclass('public."ProjectEvidenceRef"') is not null and to_regclass('public."ProjectDocumentDisplayName"') is not null and to_regclass('public."ProjectDocumentInterpretation"') is not null as ready`
        );
        if (!schema?.ready) {
          return "schema_unavailable" as const;
        }
      } catch {
        return "database_unavailable" as const;
      }
      try {
        const versioning = (await client.send(
          new GetBucketVersioningCommand({
            Bucket: identity.bucket,
            ExpectedBucketOwner: identity.accountId,
          })
        )) as { Status?: string };
        if (
          versioning.Status !== "Enabled" ||
          !(await client.publicAccessBlocked(identity))
        ) {
          return "storage_unavailable" as const;
        }
      } catch {
        return "storage_unavailable" as const;
      }
      try {
        if (!(await scannerReady())) {
          return "scanner_unavailable" as const;
        }
      } catch {
        return "scanner_unavailable" as const;
      }
      return "available" as const;
    })();
    return cached;
  };
  return {
    store,
    readiness,
    scan,
    providerCode: AWS_SCAN_PROVIDER,
    publicOrigin,
    noticeVersion,
    noticeEn,
    noticeZh,
    allowUser: (id: string) => openCustomerAccess || ids.includes(id),
    scanToken: (input: Parameters<typeof awsScanToken>[1]) =>
      awsScanToken(key, input),
    matchesScanToken: (
      input: Parameters<typeof awsScanToken>[1],
      token: string | null
    ) => matchesAwsScanToken(key, input, token),
  };
}
