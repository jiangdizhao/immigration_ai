export function actionProposalSameOrigin(
  request: Request,
  publicUrl: string | undefined
): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    return false;
  }
  try {
    const supplied = new URL(origin);
    const expected = new URL(publicUrl?.trim() || request.url);
    return (
      (supplied.protocol === "https:" || supplied.protocol === "http:") &&
      supplied.origin === origin &&
      supplied.origin === expected.origin
    );
  } catch {
    return false;
  }
}
