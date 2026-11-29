import {
  ArrowRight,
  BriefcaseBusiness,
  ClipboardCheck,
  Newspaper,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/app/(auth)/auth";
import { AdminVipPricing } from "@/components/admin-vip-pricing";
import { ConsultationStaffNavigation } from "@/components/consultation-staff-navigation";
import { LawyerAccountManagement } from "@/components/lawyer-account-management";
import { SiteHeader } from "@/components/site-header";
import { guestRegex } from "@/lib/constants";

export default function AdminPortalPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-slate-50" />}>
      <AdminPortalPageContent />
    </Suspense>
  );
}

async function AdminPortalPageContent() {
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
      <main className="px-6 py-16">
        <div className="mx-auto max-w-3xl rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
            Administration
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">
            Admin portal
          </h1>
          <p className="mt-3 text-slate-600">
            Choose the environment you want to enter with your administrator
            access.
          </p>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            <Link
              className="group rounded-3xl border border-slate-200 bg-slate-50 p-6 transition hover:-translate-y-0.5 hover:border-cyan-300 hover:bg-cyan-50"
              href="/ai-workspace"
            >
              <BriefcaseBusiness className="size-7 text-cyan-700" />
              <h2 className="mt-5 text-xl font-semibold">Customer Website</h2>
              <p className="mt-2 min-h-12 text-sm leading-6 text-slate-600">
                Use the normal customer AI workspace for functional testing.
              </p>
              <span className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-cyan-800">
                Enter customer website
                <ArrowRight className="size-4 transition group-hover:translate-x-1" />
              </span>
            </Link>
            <Link
              className="group rounded-3xl border border-slate-200 bg-slate-50 p-6 transition hover:-translate-y-0.5 hover:border-violet-300 hover:bg-violet-50"
              href="/lawyer-review"
            >
              <ClipboardCheck className="size-7 text-violet-700" />
              <h2 className="mt-5 text-xl font-semibold">Lawyer Audit</h2>
              <p className="mt-2 min-h-12 text-sm leading-6 text-slate-600">
                Review AI conversations, traces, and lawyer feedback.
              </p>
              <span className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-violet-800">
                Enter lawyer audit
                <ArrowRight className="size-4 transition group-hover:translate-x-1" />
              </span>
            </Link>
            <Link
              className="group rounded-3xl border border-slate-200 bg-slate-50 p-6 transition hover:-translate-y-0.5 hover:border-emerald-300 hover:bg-emerald-50"
              href="/admin/policy-intelligence"
            >
              <Newspaper className="size-7 text-emerald-700" />
              <h2 className="mt-5 text-xl font-semibold">
                Policy Intelligence
              </h2>
              <p className="mt-2 min-h-12 text-sm leading-6 text-slate-600">
                Archive or restore durable public policy items.
              </p>
              <span className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-emerald-800">
                Manage policies
                <ArrowRight className="size-4 transition group-hover:translate-x-1" />
              </span>
            </Link>
            <Link
              className="group rounded-3xl border border-slate-200 bg-slate-50 p-6 transition hover:-translate-y-0.5 hover:border-amber-300 hover:bg-amber-50"
              href="/admin-portal/commercial-registry"
            >
              <BriefcaseBusiness className="size-7 text-amber-700" />
              <h2 className="mt-5 text-xl font-semibold">
                Commercial registry
              </h2>
              <p className="mt-2 min-h-12 text-sm leading-6 text-slate-600">
                Inspect approved registry availability and exact M4 authority
                state.
              </p>
              <span className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-amber-800">
                View M4 status
                <ArrowRight className="size-4 transition group-hover:translate-x-1" />
              </span>
            </Link>
            <Link
              className="group rounded-3xl border border-slate-200 bg-slate-50 p-6 transition hover:-translate-y-0.5 hover:border-indigo-300 hover:bg-indigo-50"
              href="/admin-portal/commercial-handoffs"
            >
              <ClipboardCheck className="size-7 text-indigo-700" />
              <h2 className="mt-5 text-xl font-semibold">
                Commercial handoffs
              </h2>
              <p className="mt-2 min-h-12 text-sm leading-6 text-slate-600">
                Record only server-authorized internal handoff and
                human-reported external observations.
              </p>
              <span className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-indigo-800">
                Open handoff records
                <ArrowRight className="size-4" />
              </span>
            </Link>
            <ConsultationStaffNavigation actorRole="admin" variant="card" />
          </div>
          <LawyerAccountManagement />
          <AdminVipPricing />
        </div>
      </main>
    </div>
  );
}
