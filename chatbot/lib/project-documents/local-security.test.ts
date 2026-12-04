import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createLocalProjectDocumentStore,
  documentDigest,
  localScanToken,
  matchesLocalScanToken,
  privateDocumentDirectory,
  scanLocalDocument,
} from "./local-security";

const projectId = "11111111-1111-4111-8111-111111111111";
const assetId = "22222222-2222-4222-8222-222222222222";
const versionId = "33333333-3333-4333-8333-333333333333";
const key = `project-document/${projectId}/${assetId}/${versionId}`;
const bytes = Buffer.from("Synthetic PDF bytes for immutable store testing");
const expected = {
  key,
  objectVersionId: versionId,
  expectedByteSize: bytes.byteLength,
  expectedSha256: documentDigest(bytes),
};

test("the local store persists real private bytes and refuses overwrite and identity changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "phase15-document-store-"));
  try {
    const store = createLocalProjectDocumentStore(() =>
      privateDocumentDirectory(root, process.cwd())
    );
    const request = {
      key,
      bytes,
      expectedSha256: expected.expectedSha256,
      contentType: "application/pdf",
    };
    const stored = await store.putNew(request);
    assert.equal(stored.objectVersionId, versionId);
    assert.deepEqual((await store.readVersion(expected)).bytes, bytes);
    await assert.rejects(store.putNew(request));
    await assert.rejects(store.putNew({ ...request, key: `../${versionId}` }));
    await assert.rejects(
      store.readVersion({ ...expected, objectVersionId: assetId })
    );
    await assert.rejects(
      store.readVersion({ ...expected, expectedSha256: "a".repeat(64) })
    );
    await assert.rejects(
      store.readVersion({ ...expected, key: key.replace(projectId, assetId) })
    );
    const objectPath = join(root, documentDigest(Buffer.from(key)));
    assert.deepEqual(await readFile(objectPath), bytes);
    await rm(objectPath);
    await symlink(join(root, "other"), objectPath);
    await assert.rejects(store.readVersion(expected));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("durable local scan signatures bind verdict, project, object version and bytes", () => {
  const identity = {
    projectId,
    versionId,
    generation: 1,
    storageKey: key,
    storageObjectVersionId: versionId,
    sha256: expected.expectedSha256,
    byteSize: expected.expectedByteSize,
    result: "clean" as const,
  };
  const secret = "83".repeat(32);
  const token = localScanToken(secret, identity);
  assert.equal(matchesLocalScanToken(secret, { ...identity }, token), true);
  assert.equal(
    matchesLocalScanToken(secret, { ...identity, projectId: assetId }, token),
    false
  );
  assert.equal(
    matchesLocalScanToken(secret, { ...identity, generation: 2 }, token),
    false
  );
  assert.equal(
    matchesLocalScanToken(secret, { ...identity, result: "rejected" }, token),
    false
  );
  assert.equal(
    matchesLocalScanToken(
      secret,
      { ...identity, storageObjectVersionId: assetId },
      token
    ),
    false
  );
  assert.equal(
    matchesLocalScanToken(
      secret,
      { ...identity, sha256: "1".repeat(64) },
      token
    ),
    false
  );
  assert.equal(matchesLocalScanToken("12".repeat(32), identity, token), false);
  assert.equal(matchesLocalScanToken(secret, identity, "aws-event"), false);
});

test("scanner subprocess handling fails closed for threats, scanner errors and deadline expiry", async () => {
  const root = await mkdtemp(join(tmpdir(), "phase15-scanner-protocol-"));
  try {
    const scanner = join(root, "protocol-fixture");
    const invoke = (timeoutMs?: number) =>
      scanLocalDocument({
        executable: scanner,
        directory: root,
        definitions: root,
        bytes,
        timeoutMs,
      });
    await writeFile(
      scanner,
      '#!/bin/sh\nfor argument do path="$argument"; done\nprintf "%s: simulated detection FOUND\\n" "$path"\nexit 1\n',
      { mode: 0o700 }
    );
    assert.equal(await invoke(), "rejected");
    await writeFile(
      scanner,
      '#!/bin/sh\nprintf "ERROR: definitions unavailable\\n"\nexit 2\n'
    );
    assert.equal(await invoke(), "failed");
    await writeFile(scanner, "#!/bin/sh\nexit 0\n");
    assert.equal(await invoke(), "failed");
    await writeFile(scanner, "#!/bin/sh\nexec /bin/sleep 3\n");
    assert.equal(await invoke(50), "failed");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
