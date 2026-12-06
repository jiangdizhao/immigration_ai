import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  type CatalogueRows,
  type CatalogueScope,
  createCatalogueIndex,
} from "./catalogue";
import manifest from "./data/cricos-manifest.json";

let index: Promise<ReturnType<typeof createCatalogueIndex>> | undefined;

export function readCatalogue() {
  index ??= readFile(
    join(process.cwd(), "lib/course-catalogue/data/cricos.json.gz")
  )
    .then((blob) => {
      if (
        createHash("sha256").update(blob).digest("hex") !==
        manifest.artifactSha256
      ) {
        throw new Error("CRICOS catalogue checksum mismatch");
      }
      const data = JSON.parse(
        gunzipSync(blob, { maxOutputLength: 24_000_000 }).toString("utf8")
      ) as CatalogueRows;
      if (
        manifest.schemaVersion !== 1 ||
        data.courses.length !== manifest.counts.includedCourses
      ) {
        throw new Error("Invalid CRICOS catalogue manifest");
      }
      return createCatalogueIndex(data);
    })
    .catch((error) => {
      index = undefined;
      throw error;
    });
  return index;
}

export const catalogueManifest = manifest;

export function catalogueScopeKey(scope: CatalogueScope): string {
  const { keywords, location, qualification, field, maximumCost } = scope.query;
  return createHash("sha256")
    .update(
      JSON.stringify([
        scope.snapshot,
        keywords,
        location,
        qualification,
        field,
        maximumCost ?? null,
      ])
    )
    .digest("hex");
}
