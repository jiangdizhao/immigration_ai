import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import type { ScanAttestationExpectation } from "../postgres-repository";

export const AWS_SCAN_PROVIDER = "aws-clamav-v1";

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

/** Server-only attestation, bound to a specific stored object and scan verdict. */
export function awsScanToken(key: string, identity: ScanIdentity): string {
  if (!/^[a-f0-9]{64}$/u.test(key)) {
    throw new Error("invalid_scan_proof_key");
  }
  const digest = createHmac("sha256", Buffer.from(key, "hex"))
    .update(
      JSON.stringify([
        AWS_SCAN_PROVIDER,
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
    .digest("hex");
  return `aws-v1-${digest}`;
}

export function matchesAwsScanToken(
  key: string,
  identity: ScanIdentity,
  token: string | null
): boolean {
  if (!token || !/^aws-v1-[a-f0-9]{64}$/u.test(token)) {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(token),
    Buffer.from(awsScanToken(key, identity))
  );
}
