/** Apply an optional exact-version scope to provider-facing check inputs. */
export function scopeDocumentVersions<T>(
  values: readonly T[],
  allowed: readonly string[] | undefined,
  versionOf: (value: T) => string
): T[] {
  if (allowed === undefined) return [...values];
  const versions = new Set(allowed);
  return values.filter((value) => versions.has(versionOf(value)));
}
