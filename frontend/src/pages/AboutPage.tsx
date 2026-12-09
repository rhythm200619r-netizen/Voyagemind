export default function AboutPage() {
  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.24em] text-blue-600 dark:text-blue-400">
          Architecture
        </div>
        <h1 className="display text-3xl font-bold text-[color:var(--page-text)]">About</h1>
        <p className="text-sm text-[color:var(--body-muted)]">What this MVP is (and isn’t).</p>
      </section>

      <section className="theme-surface-strong grid gap-4 rounded-3xl border p-6 text-sm leading-relaxed text-[color:var(--page-text)] shadow-[0_18px_45px_rgba(15,23,42,0.06)] dark:shadow-[0_18px_45px_rgba(0,0,0,0.3)]">
        <p>
          VoyageMind is a minimal scaffold: the backend creates a run and writes append-only agent events into Supabase.
          The frontend subscribes to those events using Supabase Realtime.
        </p>
        <p className="text-[color:var(--body-muted)]">
          The “agents” are placeholder logic meant to demonstrate the plumbing. You can replace the orchestrator with real
          tools/providers (flights, hotels, maps) and a real multi-agent framework.
        </p>
      </section>
    </div>
  )
}
