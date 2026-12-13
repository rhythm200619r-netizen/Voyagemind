import { useCallback, useEffect, useRef, useState } from 'react'

import {
  getDestinationGuide,
  updatePassportCountry,
  type DestinationGuideData,
} from '../lib/api'

interface DestinationGuideCardProps {
  destination: string
  month?: number | null
  isBackendOffline?: boolean
  forceExpandSignal?: number
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export default function DestinationGuideCard({
  destination,
  month = null,
  isBackendOffline = false,
  forceExpandSignal = 0,
}: DestinationGuideCardProps) {
  const containerRef = useRef<HTMLElement | null>(null)
  const [isExpanded, setIsExpanded] = useState(false)
  const [hasTriggeredLoad, setHasTriggeredLoad] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [guide, setGuide] = useState<DestinationGuideData | null>(null)

  const [passportInput, setPassportInput] = useState('')
  const [isSavingPassport, setIsSavingPassport] = useState(false)
  const [passportError, setPassportError] = useState<string | null>(null)

  const loadGuide = useCallback(
    async (overridePassport?: string | null) => {
      if (!destination.trim() || isBackendOffline) return
      setIsLoading(true)
      setError(null)
      try {
        const data = await getDestinationGuide({
          destination: destination.trim(),
          month: month ?? undefined,
          passport: overridePassport ?? undefined,
        })
        setGuide(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load destination guide.')
      } finally {
        setIsLoading(false)
      }
    },
    [destination, isBackendOffline, month],
  )

  useEffect(() => {
    setGuide(null)
    setError(null)
    setHasTriggeredLoad(false)
  }, [destination, month])

  useEffect(() => {
    if (forceExpandSignal > 0) {
      setIsExpanded(true)
      setHasTriggeredLoad(true)
    }
  }, [forceExpandSignal])

  useEffect(() => {
    if (hasTriggeredLoad || isBackendOffline) return
    const el = containerRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setHasTriggeredLoad(true)
          observer.disconnect()
        }
      },
      { rootMargin: '120px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasTriggeredLoad, isBackendOffline])

  useEffect(() => {
    if (!hasTriggeredLoad || guide || isLoading || error || isBackendOffline) return
    void loadGuide()
  }, [error, guide, hasTriggeredLoad, isBackendOffline, isLoading, loadGuide])

  async function handleSavePassport(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = passportInput.trim()
    if (!trimmed) {
      setPassportError('Please enter your passport country.')
      return
    }
    setIsSavingPassport(true)
    setPassportError(null)
    try {
      const updated = await updatePassportCountry(trimmed)
      setPassportInput('')
      await loadGuide(updated.passport_country ?? trimmed)
    } catch (err) {
      setPassportError(err instanceof Error ? err.message : 'Unable to save passport country.')
    } finally {
      setIsSavingPassport(false)
    }
  }

  return (
    <section
      id="destination-guide-section"
      ref={containerRef}
      className="theme-surface-strong grid gap-4 rounded-3xl border p-5 shadow-[0_12px_32px_rgba(15,23,42,0.06)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
            Destination guide
          </div>
          <h2 className="display mt-1 text-lg font-bold text-[color:var(--page-text)]">
            Know before you go · {destination}
          </h2>
        </div>

        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => {
            const next = !isExpanded
            setIsExpanded(next)
            if (next && !hasTriggeredLoad) {
              setHasTriggeredLoad(true)
            }
          }}
          className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--page-text)] transition hover:border-blue-400/60"
        >
          {isExpanded ? 'Hide guide' : 'Show guide'}
        </button>
      </div>

      {isExpanded ? (
        isBackendOffline ? (
          <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3.5 text-xs text-[color:var(--body-muted)]">
            Destination guide is unavailable while live backend services are offline.
          </div>
        ) : isLoading && !guide ? (
          <div className="grid gap-2.5 animate-pulse" aria-label="Loading destination guide">
            <div className="h-14 rounded-2xl bg-slate-200/70 dark:bg-slate-700/40" />
            <div className="h-14 rounded-2xl bg-slate-200/70 dark:bg-slate-700/40" />
            <div className="h-14 rounded-2xl bg-slate-200/70 dark:bg-slate-700/40" />
          </div>
        ) : error && !guide ? (
          <div role="alert" className="vm-alert-error flex flex-wrap items-center justify-between gap-3 p-3.5 text-sm">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadGuide()}
              className="rounded-lg border border-rose-400/50 bg-white/80 px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-white dark:bg-rose-950/40 dark:text-rose-200"
            >
              Retry
            </button>
          </div>
        ) : guide ? (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--body-muted)]">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                    guide.grounded
                      ? 'border-emerald-300/70 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-amber-300/70 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200'
                  }`}
                >
                  {guide.grounding_label}
                </span>
                {guide.season !== 'all' ? (
                  <span className="font-mono capitalize">Season: {guide.season}</span>
                ) : null}
              </div>
              <span className="font-mono text-[11px]">
                Last updated: {new Date(guide.generated_at).toLocaleDateString()}
              </span>
            </div>

            <details open className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3.5 text-sm">
              <summary className="cursor-pointer font-semibold text-[color:var(--page-text)]">
                Best time to visit &amp; weather
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-[color:var(--body-muted)]">
                {guide.best_time_and_weather}
              </p>
            </details>

            <details open className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3.5 text-sm">
              <summary className="cursor-pointer font-semibold text-[color:var(--page-text)]">
                Getting around
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-[color:var(--body-muted)]">
                {guide.getting_around}
              </p>
            </details>

            <details open className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3.5 text-sm">
              <summary className="cursor-pointer font-semibold text-[color:var(--page-text)]">
                Money &amp; rough daily costs
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-[color:var(--body-muted)]">{guide.money}</p>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] px-3 py-2 text-xs">
                  <div className="font-mono text-[10px] uppercase text-[color:var(--body-muted)]">Budget</div>
                  <div className="mt-0.5 font-semibold text-[color:var(--page-text)]">{guide.daily_costs.budget}</div>
                </div>
                <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] px-3 py-2 text-xs">
                  <div className="font-mono text-[10px] uppercase text-[color:var(--body-muted)]">Mid-range</div>
                  <div className="mt-0.5 font-semibold text-[color:var(--page-text)]">{guide.daily_costs.mid}</div>
                </div>
                <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] px-3 py-2 text-xs">
                  <div className="font-mono text-[10px] uppercase text-[color:var(--body-muted)]">High-end</div>
                  <div className="mt-0.5 font-semibold text-[color:var(--page-text)]">{guide.daily_costs.high}</div>
                </div>
              </div>
            </details>

            <details open className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3.5 text-sm">
              <summary className="cursor-pointer font-semibold text-[color:var(--page-text)]">
                Visa &amp; entry basics
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-[color:var(--page-text)]">{guide.visa.summary}</p>
              <p className="mt-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                {guide.visa.verification_note}
              </p>

              {guide.visa.requires_passport_country ? (
                <form onSubmit={handleSavePassport} className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    aria-label="Add your passport country"
                    value={passportInput}
                    onChange={(e) => {
                      setPassportError(null)
                      setPassportInput(e.target.value)
                    }}
                    placeholder="Add your passport country (e.g. India)"
                    maxLength={80}
                    disabled={isSavingPassport}
                    className="vm-field min-w-[220px] flex-1 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={isSavingPassport || !passportInput.trim()}
                    className="vm-primary-button rounded-xl px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    {isSavingPassport ? 'Saving…' : 'Save & check'}
                  </button>
                  {passportError ? (
                    <span role="alert" className="w-full text-xs text-rose-600 dark:text-rose-400">
                      {passportError}
                    </span>
                  ) : null}
                </form>
              ) : null}
            </details>

            <details className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3.5 text-sm">
              <summary className="cursor-pointer font-semibold text-[color:var(--page-text)]">
                Safety &amp; cultural tips
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-[color:var(--body-muted)]">
                {guide.safety_and_culture}
              </p>
            </details>

            <details open className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3.5 text-sm">
              <summary className="cursor-pointer font-semibold text-[color:var(--page-text)]">
                Local tips ({guide.local_tips.length})
              </summary>
              <ul className="mt-2 grid gap-1.5 text-xs text-[color:var(--body-muted)]">
                {guide.local_tips.map((tip, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-blue-500">•</span>
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </details>

            {guide.sources.length > 0 ? (
              <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3.5 text-xs">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--body-muted)]">
                  Sources
                </div>
                <ul className="mt-1.5 grid gap-1">
                  {guide.sources
                    .filter((src) => isSafeHttpUrl(src.url))
                    .map((src, idx) => (
                      <li key={idx}>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 underline decoration-blue-600/30 underline-offset-2 hover:text-blue-700 dark:text-blue-400"
                        >
                          {src.title}
                        </a>
                      </li>
                    ))}
                </ul>
              </div>
            ) : null}

            <p className="text-[11px] text-[color:var(--body-muted)]">
              AI-generated, verify before travel.
            </p>
          </div>
        ) : null
      ) : (
        <p className="text-xs text-[color:var(--body-muted)]">
          Expand for local weather, transit, currency, daily costs, and passport-aware entry guidance.
        </p>
      )}
    </section>
  )
}
