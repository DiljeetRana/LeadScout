"use client";
import Link from "next/link";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-6 py-14">
      <h1 className="text-2xl font-bold">Workspace unavailable</h1>
      <p className="my-5 text-slate-600">
        This workspace may be unavailable or your access may have changed.
        Choose one of your workspaces or try again.
      </p>
      <button
        onClick={reset}
        className="mr-5 rounded-lg bg-emerald-700 px-4 py-2 text-white"
      >
        Try again
      </button>
      <Link href="/app" className="text-emerald-700 underline">
        My workspaces
      </Link>
    </main>
  );
}
