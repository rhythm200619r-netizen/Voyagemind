import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'
import SearchCard from '../components/SearchCard'
import { createRun, CreateRunConflictError, getUserPreferences, type SearchPrefill } from '../lib/api'
import { supabase, supabaseConfigError } from '../supabase'

export default function FlightsPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const [isStarting, setIsStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [homeCity, setHomeCity] = useState<string | null>(null)

  const prefill = (location.state as SearchPrefill | null) ?? undefined
  const parentRunId =
    typeof prefill?.parentRunId === 'string' && prefill.parentRunId.trim() ? prefill.parentRunId.trim() : null

  useEffect(() => {
    if (!user || prefill?.from?.trim()) return
    let active = true
    void getUserPreferences()
      .then((res) => {
        if (!active) return
        const fetched = res.home_city?.trim() || null
        if (fetched) setHomeCity(fetched)
      })
      .catch(() => {
        // Ignore offline errors.
      })
    return () => {
      active = false
    }
  }, [user, prefill?.from])

  const effectivePrefill = useMemo<SearchPrefill | undefined>(() => {
    if (prefill?.from?.trim()) return prefill
    if (!homeCity) return prefill
    return { ...(prefill ?? {}), from: homeCity }
  }, [prefill, homeCity])

  async function handleSearch(params: { mode: 'flights' | 'stays'; prompt: string }) {
    if (!user) {
      navigate('/login')
      return
    }

    if (supabaseConfigError || !supabase) {
      setError(supabaseConfigError ?? 'Supabase client is not configured')
      return
    }

    setIsStarting(true)
    setError(null)

    try {
      const data = await createRun(
        params.prompt,
        null,
        null,
        'flights',
        parentRunId ? { parentRunId } : undefined,
      )
      navigate(`/trips/${data.run_id}`)
    } catch (e) {
      if (e instanceof CreateRunConflictError) {
        navigate(`/trips/${e.linkedRunId}`)
        return
      }
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setIsStarting(false)
    }
  }

  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.24em] text-blue-600 dark:text-blue-400">
          Flight Dispatch
        </div>
        <h1 className="display text-3xl font-bold text-[color:var(--page-text)]">Flights</h1>
        <p className="text-sm text-[color:var(--body-muted)]">Search flights (MVP starts an AI planning run).</p>
      </section>

      <div className="theme-surface-strong rounded-3xl border p-4 sm:p-6 shadow-[0_18px_45px_rgba(15,23,42,0.06)] dark:shadow-[0_18px_45px_rgba(0,0,0,0.3)]">
        <SearchCard
          modes={['flights']}
          defaultMode="flights"
          initialValues={effectivePrefill}
          onSearch={handleSearch}
          isLoading={isStarting}
        />
        {error ? <div className="vm-alert-error mt-4 p-3 text-sm">{error}</div> : null}
      </div>
    </div>
  )
}
