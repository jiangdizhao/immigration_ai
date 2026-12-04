import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/app/(auth)/auth";
import { SiteHeader } from "@/components/site-header";
import { StaffCopilotWorkspace } from "@/components/staff-copilot-workspace";
import { guestRegex } from "@/lib/constants";
import { normalizeSiteLocale, SITE_LOCALE_COOKIE } from "@/lib/site-locale";
import { staffCopilotEnabled } from "@/lib/staff-copilot/runtime";
import { getWorkspaceCopy } from "@/lib/workspace-copy";

export default function StaffCopilotPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-slate-50" />}>
      <StaffCopilotPageContent />
    </Suspense>
  );
}

async function StaffCopilotPageContent() {
  const session = await auth();
  if (
    !session?.user ||
    session.user.type !== "regular" ||
    guestRegex.test(session.user.email ?? "")
  ) {
    redirect("/login");
  }
  if (session.user.role !== "user") {
    redirect(
      session.user.role === "admin" ? "/admin-portal" : "/lawyer-portal"
    );
  }

  const cookieStore = await cookies();
  const locale = normalizeSiteLocale(
    cookieStore.get(SITE_LOCALE_COOKIE)?.value
  );
  const copy = getWorkspaceCopy(locale).staffCopilot;

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-950">
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
        <StaffCopilotWorkspace
          copy={copy}
          enabled={staffCopilotEnabled()}
          locale={locale}
        />
      </main>
    </div>
  );
}
