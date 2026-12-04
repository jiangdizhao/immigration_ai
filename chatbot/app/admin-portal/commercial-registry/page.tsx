import { redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/app/(auth)/auth";
import { CommercialRegistryAdmin } from "@/components/commercial-registry-admin";
import { SiteHeader } from "@/components/site-header";
import { guestRegex } from "@/lib/constants";

export default function CommercialRegistryPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-slate-50" />}>
      <CommercialRegistryPageContent />
    </Suspense>
  );
}

async function CommercialRegistryPageContent() {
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
      <CommercialRegistryAdmin />
    </div>
  );
}
