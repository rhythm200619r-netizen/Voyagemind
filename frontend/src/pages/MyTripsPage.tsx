import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'

import { useAuth } from '../auth/AuthContext'
import Tooltip from '../components/Tooltip'
import TravelDNACard from '../components/TravelDNACard'
import { TripCard3D } from '../components/3d/TripCard3D'
import { normalizeBookingMode } from '../lib/api'
import { supabase, supabaseConfigError } from '../supabase'

type AgentRunRow = {
  id: string
  created_at: string
  prompt: string
  status: string
  metadata?: Record<string, unknown> | null
}

const containerVariants = {
  hidden: {},
  show: {
    transition: { staggerChildren: 0.07 },
  },
}

const itemVariants = {
  hidden: { opacity: 0, y: 30 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] as any },
  },
}

function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase()

  if (normalized === 'running') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-700 dark:border-blue-400/25 dark:bg-blue-500/15 dark:text-blue-300">
        <span className="h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400 animate-[orbPulse_2s_ease-in-out_infinite]" />
        Running
      </span>
    )
  }

  if (normalized === 'completed' || normalized === 'complete') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-300">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 13l4 4L19 7" style={{ strokeDasharray: '24', strokeDashoffset: 24, animation: 'drawCheck 0.45s ease forwards' }} />
        </svg>
        Complete
      </span>
    )
  }

  if (normalized === 'failed') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-red-700 dark:border-red-400/25 dark:bg-red-500/15 dark:text-red-300">
        Failed
      </span>
    )
  }

  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-600 dark:border-slate-500/25 dark:bg-slate-800/70 dark:text-slate-300">
      Pending
    </span>
  )
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function getLinkedRunId(run: AgentRunRow): string | null {
  return asNonEmptyString(run.metadata?.linked_run_id) ?? asNonEmptyString(run.metadata?.parent_run_id)
}

function ModeBadge({ mode }: { mode: unknown }) {
  const normalized = normalizeBookingMode(mode)
  const label = normalized === 'flights' ? 'Flight' : normalized === 'stays' ? 'Stay' : 'Full trip'
  const style =
    normalized === 'flights'
      ? 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/25 dark:bg-sky-500/15 dark:text-sky-300'
      : normalized === 'stays'
        ? 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-400/25 dark:bg-violet-500/15 dark:text-violet-300'
        : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-500/25 dark:bg-slate-800/70 dark:text-slate-300'

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] ${style}`}
    >
      {label}
    </span>
  )
}

export default function MyTripsPage() {
  const { user } = useAuth()
  const [runs, setRuns] = useState<AgentRunRow[]>([])
  const [bookedIds, setBookedIds] = useState<Set<string>>(() => new Set())
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canRead = supabaseConfigError === null && supabase !== null

  const sorted = useMemo(() => {
    return [...runs].sort((a, b) => b.created_at.localeCompare(a.created_at))
  }, [runs])

  useEffect(() => {
    async function load() {
      if (!canRead) {
        setError(supabaseConfigError ?? 'Supabase client is not configured')
        return
      }
      if (!user) {
        setRuns([])
        return
      }
      const sb = supabase
      if (!sb) {
        setError('Supabase client is not configured')
        return
      }

      setIsLoading(true)
      setError(null)
      try {
        const { data, error: fetchErr } = await sb
          .from('agent_runs')
          .select('id,created_at,prompt,status,metadata')
          .eq('user_id', user.id)
          .eq('booked', true)
          .order('created_at', { ascending: false })
          .limit(20)

        if (fetchErr) throw fetchErr
        const loadedRuns = (data ?? []) as AgentRunRow[]
        const nextBookedIds = new Set(loadedRuns.map((r) => r.id))

        const missingLinkedIds = Array.from(
          new Set(
            loadedRuns
              .map((r) => getLinkedRunId(r))
              .filter((id): id is string => Boolean(id && !nextBookedIds.has(id))),
          ),
        )

        if (missingLinkedIds.length > 0) {
          const { data: linkedRows } = await sb
            .from('agent_runs')
            .select('id')
            .eq('user_id', user.id)
            .eq('booked', true)
            .in('id', missingLinkedIds)

          for (const row of linkedRows ?? []) {
            if (typeof row.id === 'string') {
              nextBookedIds.add(row.id)
            }
          }
        }

        setBookedIds(nextBookedIds)
        setRuns(loadedRuns)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setIsLoading(false)
      }
    }

    load()
  }, [canRead, user])

  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.24em] text-blue-600 dark:text-blue-400">
          Flight Logbook
        </div>
        <h1 className="display text-3xl font-bold text-[color:var(--page-text)]">My Trips</h1>
        <p className="max-w-2xl text-sm text-[color:var(--body-muted)]">Confirmed bookings only. Generated runs stay in Trip details until you lock your booking.</p>
      </section>

      {error ? <div className="vm-alert-error p-3 text-sm">{error}</div> : null}

      <TravelDNACard />

      <motion.div variants={containerVariants} initial="hidden" animate="show" className="grid gap-3">
        {isLoading ? (
          <div className="text-sm text-[color:var(--body-muted)]">Loading…</div>
        ) : sorted.length === 0 ? (
          <div className="theme-surface-strong rounded-3xl border p-6 text-sm text-[color:var(--body-muted)]">
            No booked trips yet.
          </div>
        ) : (
          sorted.map((run) => {
            const linkedRunId = getLinkedRunId(run)
            const hasBookedLink = Boolean(linkedRunId && bookedIds.has(linkedRunId))
            const normalizedMode = normalizeBookingMode(run.metadata?.mode)
            const linkedLabel =
              normalizedMode === 'flights'
                ? 'View linked stay'
                : normalizedMode === 'stays'
                  ? 'View linked flight'
                  : 'View linked trip'

            return (
              <motion.div key={run.id} variants={itemVariants}>
                <TripCard3D className="h-full">
                  <div className="theme-surface-strong rounded-3xl border p-5 shadow-[0_14px_40px_rgba(15,23,42,0.06)] dark:shadow-[0_14px_40px_rgba(0,0,0,0.3)]">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 space-y-3">
                        <Tooltip label={run.prompt} placement="top">
                          <div className="display truncate text-base font-semibold text-[color:var(--page-text)]">{run.prompt}</div>
                        </Tooltip>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-[color:var(--body-muted)]">
                          <span className="font-mono">{new Date(run.created_at).toLocaleString()}</span>
                          {hasBookedLink && linkedRunId ? (
                            <>
                              <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-indigo-700 dark:border-indigo-400/25 dark:bg-indigo-500/15 dark:text-indigo-300">
                                Flight + Stay
                              </span>
                              <Link
                                to={`/trips/${linkedRunId}`}
                                className="font-mono text-[11px] font-semibold text-blue-600 underline decoration-blue-600/30 underline-offset-4 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                              >
                                {linkedLabel}
                              </Link>
                            </>
                          ) : (
                            <ModeBadge mode={run.metadata?.mode} />
                          )}
                          <StatusBadge status={run.status} />
                          <Tooltip label={run.id} placement="top">
                            <span className="cursor-help font-mono text-[color:var(--page-text)] underline decoration-dotted decoration-blue-500/40 underline-offset-4">
                              {run.id.slice(0, 8)}...
                            </span>
                          </Tooltip>
                        </div>
                      </div>

                      <Link
                        to={`/trips/${run.id}`}
                        className="vm-primary-button shrink-0 px-4 py-2 text-xs font-semibold"
                      >
                        Open
                      </Link>
                    </div>
                  </div>
                </TripCard3D>
              </motion.div>
            )
          })
        )}
      </motion.div>
    </div>
  )
}
