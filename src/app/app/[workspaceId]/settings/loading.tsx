export default function Loading() {
  return (
    <main className="mx-auto max-w-5xl p-6" aria-busy="true">
      <p role="status">Loading workspace settings…</p>
      <div
        aria-hidden="true"
        className="mt-6 h-48 animate-pulse rounded-xl bg-slate-200"
      />
    </main>
  );
}
