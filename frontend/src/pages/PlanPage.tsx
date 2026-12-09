import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { Link, useLocation } from 'react-router-dom'

import { supabase, supabaseConfigError } from '../supabase'
import { badgeClassForEventType, getItinerary, type AgentEvent } from '../lib/agentEvents'

type InsertPayload<T> = {
  new: T
}

const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000'

export default function PlanPage() {
  const location = useLocation()
  const initialPrompt = (location.state as { initialPrompt?: string } | null)?.initialPrompt
  const [prompt, setPrompt] = useState(
    () => initialPrompt?.trim() || 'Plan a 3-day trip to Tokyo for food and museums under $1200'
  )
  const [persona, setPersona] = useState('')
  const [runId, setRunId] = useState<string | null>(null)
  const [events, setEvents] = useState<AgentEvent[]>([])
  const [isStarting, setIsStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const channelRef = useRef<RealtimeChannel | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const canStream = supabaseConfigError === null && supabase !== null

  const sortedEvents = useMemo(() => {
    return [...events].sort((a, b) => a.created_at.localeCompare(b.created_at))
  }, [events])

  useEffect(() => {
    if (initialPrompt?.trim()) {
      setPrompt(initialPrompt.trim())
    }
  }, [initialPrompt])

  useEffect(() => {
    return () => {
      if (channelRef.current && supabase) {
        supabase.removeChannel(channelRef.current)
        channelRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [sortedEvents.length])

  async function startRun() {
    if (!canStream) {
      setError(supabaseConfigError ?? 'Supabase client is not configured')
      return
    }

    const sb = supabase
    if (!sb) {
      setError('Supabase client is not configured')
      return
    }

    setIsStarting(true)
    setError(null)
    setEvents([])
    setRunId(null)

    if (channelRef.current) {
      await sb.removeChannel(channelRef.current)
      channelRef.current = null
    }

    try {
      const resp = await fetch(`${API_URL}/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          orchestrator_persona: persona || null,
        }),
      })

      if (!resp.ok) {
        const text = await resp.text()
        throw new Error(`API error: ${resp.status} ${text}`)
      }

      const data = (await resp.json()) as { run_id: string }
      setRunId(data.run_id)

      const upsertEvent = (next: AgentEvent) => {
        setEvents((prev: AgentEvent[]) => {
          if (prev.some((e: AgentEvent) => e.id === next.id)) return prev
          return [...prev, next]
        })
      }

      const channel = sb
        .channel(`agent-events-${data.run_id}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'agent_events',
            filter: `run_id=eq.${data.run_id}`,
          },
          (payload: InsertPayload<AgentEvent>) => {
            upsertEvent(payload.new)
          },
        )
        .subscribe()

      channelRef.current = channel

      const { data: existing, error: fetchErr } = await sb
        .from('agent_events')
        .select('*')
        .eq('run_id', data.run_id)
        .order('id', { ascending: true })

      if (fetchErr) throw fetchErr
      for (const ev of (existing as AgentEvent[]) ?? []) upsertEvent(ev)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setIsStarting(false)
    }
  }

  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.24em] text-blue-600 dark:text-blue-400">
          Mission Control
        </div>
        <h1 className="display text-3xl font-bold text-[color:var(--page-text)]">Plan a trip</h1>
        <p className="text-sm text-[color:var(--body-muted)]">Start a run and watch agent events stream live.</p>
      </section>

      <section className="theme-surface-strong grid gap-4 rounded-3xl border p-5 sm:p-6 shadow-[0_18px_45px_rgba(15,23,42,0.06)] dark:shadow-[0_18px_45px_rgba(0,0,0,0.3)]">
        <label className="grid gap-2">
          <span className="text-sm font-semibold text-[color:var(--page-text)]">Trip prompt</span>
          <textarea
            id="plan-trip-prompt"
            name="tripPrompt"
            className="vm-field min-h-24 p-3.5 text-sm resize-y"
            value={prompt}
            onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setPrompt(e.target.value)}
          />
        </label>

        <label className="grid gap-2">
          <span className="text-sm font-semibold text-[color:var(--page-text)]">Orchestrator persona (optional)</span>
          <input
            id="plan-persona"
            name="orchestratorPersona"
            className="vm-field px-3.5 py-2.5 text-sm"
            value={persona}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setPersona(e.target.value)}
            placeholder="e.g. concise, luxury-focused, budget-friendly"
          />
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            className="vm-primary-button rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
            onClick={startRun}
            disabled={!canStream || isStarting || prompt.trim().length === 0}
          >
            {isStarting ? 'Starting…' : 'Start run'}
          </button>

          <div className="font-mono text-xs text-[color:var(--body-muted)]">
            {runId ? (
              <span>
                Run ID: <span className="font-semibold text-[color:var(--page-text)]">{runId}</span>
              </span>
            ) : (
              <span>Not running</span>
            )}
          </div>

          {runId ? (
            <Link
              to={`/runs/${runId}`}
              className="text-sm font-semibold text-blue-600 underline decoration-blue-600/30 underline-offset-4 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
            >
              Open details
            </Link>
          ) : null}
        </div>

        {error ? <div className="vm-alert-error p-3 text-sm">{error}</div> : null}
      </section>

      <section className="theme-surface-strong rounded-3xl border shadow-[0_18px_45px_rgba(15,23,42,0.06)] dark:shadow-[0_18px_45px_rgba(0,0,0,0.3)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--surface-border)] px-5 py-4">
          <h2 className="display text-sm font-bold text-[color:var(--page-text)]">Live agent events</h2>
          <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
            Streaming via Supabase Realtime
          </span>
        </div>

        <div className="max-h-[60vh] overflow-auto p-5">
          {sortedEvents.length === 0 ? (
            <div className="text-sm text-[color:var(--body-muted)]">No events yet.</div>
          ) : (
            <ul className="grid gap-3">
              {sortedEvents.map((ev) => (
                <li
                  key={ev.id}
                  className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3.5"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-xs font-semibold text-[color:var(--page-text)]">{ev.agent_name}</span>
                    <span className="font-mono text-[11px] text-[color:var(--body-muted)]">
                      {new Date(ev.created_at).toLocaleTimeString()}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ring-1 ${badgeClassForEventType(ev.event_type)}`}>
                      {ev.event_type}
                    </span>
                  </div>
                  {ev.content ? <div className="mt-2 whitespace-pre-wrap text-sm text-[color:var(--page-text)]">{ev.content}</div> : null}

                  {ev.event_type === 'result' && ev.payload ? (() => {
                    const itinerary = getItinerary(ev.payload)
                    if (!itinerary) {
                      return (
                        <pre className="mt-2 overflow-auto rounded-xl border border-[var(--surface-border)] bg-[var(--surface-strong)] p-3 font-mono text-xs text-[color:var(--page-text)]">
                          {JSON.stringify(ev.payload, null, 2)}
                        </pre>
                      )
                    }

                    const destination = typeof ev.payload.destination === 'string' ? ev.payload.destination : null
                    const days = typeof ev.payload.days === 'number' ? ev.payload.days : null
                    const budget = typeof ev.payload.budget_usd === 'number' ? ev.payload.budget_usd : null

                    return (
                      <div className="mt-3 grid gap-2">
                        <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-strong)] p-3">
                          <div className="font-mono text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                            Itinerary summary
                          </div>
                          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[color:var(--body-muted)]">
                            {destination ? <span>Destination: {destination}</span> : null}
                            {days ? <span>Days: {days}</span> : null}
                            {budget ? <span>Budget: ${budget}</span> : null}
                          </div>
                        </div>
                        {itinerary.map((item) => (
                          <div key={item.day} className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-strong)] p-3">
                            <div className="text-sm font-semibold text-[color:var(--page-text)]">
                              Day {item.day}{item.title ? ` — ${item.title}` : ''}
                            </div>
                            {item.notes ? <div className="mt-1 text-sm text-[color:var(--body-muted)]">{item.notes}</div> : null}
                          </div>
                        ))}
                      </div>
                    )
                  })() : null}
                </li>
              ))}
            </ul>
          )}
          <div ref={bottomRef} />
        </div>
      </section>
    </div>
  )
}
