import { redirect } from "next/navigation";
import { auth } from "@/app/(auth)/auth";
import { SiteHeader } from "@/components/site-header";
import { SubmissionHandoffAdmin } from "@/components/submission-handoff-admin";
import { guestRegex } from "@/lib/constants";

export default async function CommercialHandoffsPage() {
  const session = await auth();
  if (!session?.user || guestRegex.test(session.user.email ?? "")) {
    redirect("/login");
  }
  if (session.user.role !== "admin") {
    redirect("/ai-workspace");
  }
  return (
    <div className="min-h-dvh bg-slate-50 text-slate-950">
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-5 py-10 lg:px-8">
        <SubmissionHandoffAdmin />
      </main>
    </div>
  );
}
