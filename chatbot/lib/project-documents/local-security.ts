import { spawn } from "node:child_process";
import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, open, realpath, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import { MAX_MATTER_DOCUMENT_BYTES } from "@/lib/matter-documents/validation";
import type { ExactProjectDocumentObjectStore } from "./ports";
import type { ScanAttestationExpectation } from "./postgres-repository";

const uuidSegment = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const keyPattern = new RegExp(
  `^project-document/(?:${uuidSegment}/){2}${uuidSegment}$`,
  "u"
);
const cleanTokenPattern = /^local-v1-[a-f0-9]{64}$/u;
export const LOCAL_SCAN_PROVIDER = "local-clamav-v1";
export const LOCAL_DOCUMENT_NOTICE = "local-synthetic-files-v1";

export function documentDigest(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function privateDocumentDirectory(
  root: string,
  repository: string
) {
  const resolved = await realpath(root);
  const pathFromRepository = relative(repository, resolved);
  const info = await lstat(root);
  if (
    resolved !== root ||
    !info.isDirectory() ||
    info.uid !== process.getuid?.() ||
    (info.mode & 0o077) !== 0 ||
    (!pathFromRepository.startsWith("../") &&
      pathFromRepository !== ".." &&
      !isAbsolute(pathFromRepository)) ||
    relative(resolved, repository).startsWith("..") === false
  ) {
    throw new Error("storage_unavailable");
  }
  for (let ancestor = dirname(resolved); ; ancestor = dirname(ancestor)) {
    const parent = await lstat(ancestor);
    if (
      !parent.isDirectory() ||
      (parent.uid !== 0 && parent.uid !== process.getuid?.()) ||
      ((parent.mode & 0o022) !== 0 && (parent.mode & 0o1000) === 0)
    ) {
      throw new Error("storage_unavailable");
    }
    if (ancestor === dirname(ancestor)) {
      break;
    }
  }
  return resolved;
}

export function createLocalProjectDocumentStore(
  directory: () => Promise<string>
): ExactProjectDocumentObjectStore {
  function assertIdentity(key: string, objectVersionId: string) {
    if (!keyPattern.test(key) || key.slice(-36) !== objectVersionId) {
      throw new Error("invalid_object_identity");
    }
  }
  function verify(bytes: Uint8Array, size: number, digest: string) {
    if (
      size < 1 ||
      size > MAX_MATTER_DOCUMENT_BYTES ||
      bytes.byteLength !== size ||
      documentDigest(bytes) !== digest
    ) {
      throw new Error("object_integrity_mismatch");
    }
  }
  return {
    async putNew(input) {
      const objectVersionId = input.key.slice(-36);
      assertIdentity(input.key, objectVersionId);
      verify(input.bytes, input.bytes.byteLength, input.expectedSha256);
      const root = await directory();
      const temporary = join(root, `.upload-${randomUUID()}`);
      const destination = join(root, documentDigest(Buffer.from(input.key)));
      const file = await open(
        temporary,
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_EXCL |
          constants.O_NOFOLLOW,
        0o600
      );
      try {
        try {
          await file.writeFile(input.bytes);
          await file.sync();
        } finally {
          await file.close();
        }
        await link(temporary, destination);
        const parent = await open(
          root,
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
        );
        try {
          await parent.sync();
        } finally {
          await parent.close();
        }
      } finally {
        await unlink(temporary);
      }
      return {
        key: input.key,
        objectVersionId,
        byteSize: input.bytes.byteLength,
        sha256: input.expectedSha256,
      };
    },
    async readVersion(input) {
      assertIdentity(input.key, input.objectVersionId);
      if (
        !Number.isSafeInteger(input.expectedByteSize) ||
        input.expectedByteSize < 1 ||
        input.expectedByteSize > MAX_MATTER_DOCUMENT_BYTES
      ) {
        throw new Error("invalid_object_size");
      }
      const file = await open(
        join(await directory(), documentDigest(Buffer.from(input.key))),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
      );
      try {
        const before = await file.stat();
        if (
          !before.isFile() ||
          before.uid !== process.getuid?.() ||
          before.mode & 0o077 ||
          before.size !== input.expectedByteSize
        ) {
          throw new Error("object_integrity_mismatch");
        }
        const bytes = Buffer.alloc(input.expectedByteSize + 1);
        let offset = 0;
        while (offset < bytes.length) {
          const { bytesRead } = await file.read(
            bytes,
            offset,
            bytes.length - offset,
            offset
          );
          if (!bytesRead) {
            break;
          }
          offset += bytesRead;
        }
        const content = bytes.subarray(0, offset);
        verify(content, input.expectedByteSize, input.expectedSha256);
        return {
          identity: {
            key: input.key,
            objectVersionId: input.objectVersionId,
            byteSize: offset,
            sha256: input.expectedSha256,
          },
          bytes: content,
        };
      } finally {
        await file.close();
      }
    },
  };
}

export type LocalScannerResult = "clean" | "rejected" | "failed";

export async function scanLocalDocument(input: {
  executable: string;
  definitions: string;
  directory: string;
  bytes: Uint8Array;
  timeoutMs?: number;
  maxDefinitionAgeDays?: number;
}): Promise<LocalScannerResult> {
  const path = join(input.directory, `.scan-${randomUUID()}`);
  const file = await open(
    path,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    0o600
  );
  try {
    try {
      await file.writeFile(input.bytes);
    } finally {
      await file.close();
    }
    return await new Promise((resolve) => {
      const child = spawn(
        input.executable,
        [
          "--stdout",
          "--no-summary",
          "--alert-exceeds-max=yes",
          ...(input.maxDefinitionAgeDays === undefined
            ? []
            : [`--fail-if-cvd-older-than=${input.maxDefinitionAgeDays}`]),
          `--database=${input.definitions}`,
          `--tempdir=${input.directory}`,
          "--",
          path,
        ],
        {
          stdio: ["ignore", "pipe", "pipe"],
          env: {
            NODE_ENV: "development",
            LANG: "C",
            LC_ALL: "C",
            PATH: "/usr/bin:/bin",
          },
        }
      );
      let output = "";
      let failed = false;
      const timeout = setTimeout(() => {
        failed = true;
        child.kill("SIGKILL");
      }, input.timeoutMs ?? 15_000);
      function append(chunk: Buffer) {
        if (output.length + chunk.length > 8192) {
          failed = true;
          child.kill("SIGKILL");
          return;
        }
        output += chunk.toString("utf8");
      }
      child.stdout.on("data", append);
      child.stderr.on("data", append);
      child.on("error", () => {
        failed = true;
      });
      child.on("close", (code, signal) => {
        clearTimeout(timeout);
        const lines = output.split("\n");
        if (
          failed ||
          signal ||
          lines.some(
            (line) =>
              !line.startsWith(`${path}: `) &&
              /(?:warning|error|skipped|limit exceeded)/iu.test(line)
          )
        ) {
          resolve("failed");
        } else if (code === 0 && lines.includes(`${path}: OK`)) {
          resolve("clean");
        } else {
          resolve(
            code === 1 &&
              lines.some(
                (line) =>
                  line.startsWith(`${path}: `) &&
                  line.endsWith(" FOUND") &&
                  !line.includes("Heuristics.Limits.Exceeded")
              )
              ? "rejected"
              : "failed"
          );
        }
      });
    });
  } finally {
    await unlink(path);
  }
}

type ScanIdentity = Pick<
  ScanAttestationExpectation,
  | "projectId"
  | "versionId"
  | "generation"
  | "storageKey"
  | "storageObjectVersionId"
  | "sha256"
  | "byteSize"
  | "result"
>;

export function localScanToken(key: string, identity: ScanIdentity): string {
  return `local-v1-${createHmac("sha256", Buffer.from(key, "hex"))
    .update(
      JSON.stringify([
        LOCAL_SCAN_PROVIDER,
        identity.projectId,
        identity.versionId,
        identity.generation,
        identity.storageKey,
        identity.storageObjectVersionId,
        identity.sha256,
        identity.byteSize,
        identity.result,
      ])
    )
    .digest("hex")}`;
}

export function matchesLocalScanToken(
  key: string,
  identity: ScanIdentity,
  token: string | null
) {
  return Boolean(
    token &&
      cleanTokenPattern.test(token) &&
      timingSafeEqual(
        Buffer.from(token),
        Buffer.from(localScanToken(key, identity))
      )
  );
}
