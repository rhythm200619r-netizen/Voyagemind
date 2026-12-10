import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'
import { createRun } from '../lib/api'
import { supabase, supabaseConfigError } from '../supabase'

const PENDING_PROMPT_KEY = 'voyagemind.pendingPlanPrompt'
const PENDING_PERSONA_KEY = 'voyagemind.pendingPlanPersona'
const DEFAULT_PLAN_PROMPT = 'Plan a 3-day trip to Tokyo for food and museums under $1200'

export default function PlanPage() {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  const initialPrompt = (location.state as { initialPrompt?: string } | null)?.initialPrompt

  const [prompt, setPrompt] = useState(() => {
    const fromState = initialPrompt?.trim()
    if (fromState) return fromState
    try {
      const stored = window.sessionStorage.getItem(PENDING_PROMPT_KEY)?.trim()
      if (stored) return stored
    } catch {
      // Ignore storage access failures.
    }
    return DEFAULT_PLAN_PROMPT
  })

  const [persona, setPersona] = useState(() => {
    try {
      return window.sessionStorage.getItem(PENDING_PERSONA_KEY)?.trim() ?? ''
    } catch {
      return ''
    }
  })

  const [isStarting, setIsStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const startBtnRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (initialPrompt?.trim()) {
      setPrompt(initialPrompt.trim())
      try {
        window.sessionStorage.removeItem(PENDING_PROMPT_KEY)
        window.sessionStorage.removeItem(PENDING_PERSONA_KEY)
      } catch {
        // Ignore storage access failures.
      }
    }
  }, [initialPrompt])

  useEffect(() => {
    if (user && initialPrompt?.trim()) {
      startBtnRef.current?.focus()
    }
  }, [user, initialPrompt])

  async function startRun() {
    const trimmedPrompt = prompt.trim()
    if (!trimmedPrompt) return

    if (!user) {
      try {
        window.sessionStorage.setItem(PENDING_PROMPT_KEY, trimmedPrompt)
        const trimmedPersona = persona.trim()
        if (trimmedPersona) {
          window.sessionStorage.setItem(PENDING_PERSONA_KEY, trimmedPersona)
        } else {
          window.sessionStorage.removeItem(PENDING_PERSONA_KEY)
        }
      } catch {
        // Ignore storage access failures.
      }
      navigate('/login', { state: { from: { pathname: '/plan' } } })
      return
    }

    if (supabaseConfigError || !supabase) {
      setError(supabaseConfigError ?? 'Supabase client is not configured')
      return
    }

    setIsStarting(true)
    setError(null)

    try {
      const data = await createRun(trimmedPrompt, null, persona.trim() || null, 'full')
      try {
        window.sessionStorage.removeItem(PENDING_PROMPT_KEY)
        window.sessionStorage.removeItem(PENDING_PERSONA_KEY)
      } catch {
        // Ignore storage access failures.
      }
      navigate(`/trips/${data.run_id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setIsStarting(false)
    }
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    void startRun()
  }

  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.24em] text-blue-600 dark:text-blue-400">
          Mission Control
        </div>
        <h1 className="display text-3xl font-bold text-[color:var(--page-text)]">Plan a trip</h1>
        <p className="text-sm text-[color:var(--body-muted)]">
          Describe your route, dates, and budget (INR, USD, EUR, or GBP), then launch your multi-agent run.
        </p>
      </section>

      <form
        onSubmit={handleSubmit}
        className="theme-surface-strong grid gap-4 rounded-3xl border p-5 sm:p-6 shadow-[0_18px_45px_rgba(15,23,42,0.06)] dark:shadow-[0_18px_45px_rgba(0,0,0,0.3)]"
      >
        <label className="grid gap-2">
          <span className="text-sm font-semibold text-[color:var(--page-text)]">Trip prompt</span>
          <textarea
            id="plan-trip-prompt"
            name="tripPrompt"
            className="vm-field min-h-28 p-3.5 text-sm resize-y"
            value={prompt}
            onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setPrompt(e.target.value)}
            placeholder="e.g. 5 days in Kyoto under ₹1.2L"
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

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <button
              ref={startBtnRef}
              type="submit"
              className="vm-primary-button rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
              disabled={isStarting || prompt.trim().length === 0}
            >
              {isStarting ? 'Starting…' : 'Start run'}
            </button>

            {!user ? (
              <span className="font-mono text-xs text-[color:var(--body-muted)]">
                You will be asked to log in before launching your private run.
              </span>
            ) : (
              <span className="font-mono text-xs text-[color:var(--body-muted)]">
                Live agent events and bookings open in Trip Details.
              </span>
            )}
          </div>

          <Link
            to="/my-trips"
            className="text-sm font-semibold text-blue-600 underline decoration-blue-600/30 underline-offset-4 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
          >
            My Trips
          </Link>
        </div>

        {error ? <div className="vm-alert-error p-3 text-sm">{error}</div> : null}
      </form>
    </div>
  )
}
