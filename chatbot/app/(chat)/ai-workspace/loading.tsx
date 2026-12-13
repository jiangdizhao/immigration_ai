export default function AIWorkspaceLoading() {
  return (
    <main
      className="flex min-h-screen items-center justify-center bg-slate-50 p-6"
      role="status"
      aria-live="polite"
    >
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-slate-700 shadow-sm">
        <p className="font-semibold">Opening your workspace…</p>
        <p className="mt-2 text-sm">正在加载工作区…</p>
      </div>
    </main>
  );
}
