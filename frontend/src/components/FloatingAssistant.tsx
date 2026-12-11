import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FloatingFocusManager,
  FloatingPortal,
  autoUpdate,
  flip,
  offset,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
} from '@floating-ui/react'
import { AnimatePresence, motion } from 'framer-motion'
import { Compass, X } from 'lucide-react'

import { useAuth } from '../auth/AuthContext'
import {
  createRun,
  getUserPreferences,
  getUtcTodayIso,
  previewRun,
  updateHomeCity,
  type RunPreviewResponse,
} from '../lib/api'
import { detectCurrentCityLabel } from '../lib/nearestCity'

export default function FloatingAssistant() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [isOpen, setIsOpen] = useState(false)
  const [isPlanning, setIsPlanning] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [budget, setBudget] = useState('')
  const [fromCity, setFromCity] = useState('')
  const [hasEditedFrom, setHasEditedFrom] = useState(false)
  const [homeCity, setHomeCity] = useState<string | null>(null)
  const [saveAsHomeCity, setSaveAsHomeCity] = useState(false)
  const [isLocating, setIsLocating] = useState(false)
  const [locationError, setLocationError] = useState<string | null>(null)
  const [preview, setPreview] = useState<RunPreviewResponse | null>(null)
  const [toCity, setToCity] = useState('')
  const [departDate, setDepartDate] = useState('')
  const [returnDate, setReturnDate] = useState('')
  const [promptFocused, setPromptFocused] = useState(false)
  const [budgetFocused, setBudgetFocused] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const minDate = getUtcTodayIso()

  useEffect(() => {
    if (!isOpen || !user) return
    let active = true
    void getUserPreferences()
      .then((res) => {
        if (!active) return
        const fetched = res.home_city?.trim() || null
        setHomeCity(fetched)
        if (fetched && !hasEditedFrom) {
          setFromCity((prev) => (prev.trim() ? prev : fetched))
        }
      })
      .catch(() => {
        // Ignore offline errors.
      })
    return () => {
      active = false
    }
  }, [isOpen, user, hasEditedFrom])

  useEffect(() => {
    const trimmed = prompt.trim()
    if (!isOpen || !user || !trimmed) {
      setPreview(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void previewRun({
        prompt: trimmed,
        mode: 'full',
        departDate: departDate || null,
        returnDate: returnDate || null,
      })
        .then((res) => {
          if (!cancelled) setPreview(res)
        })
        .catch(() => {
          // Ignore preview errors when offline.
        })
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [isOpen, user, prompt, departDate, returnDate])

  const effectiveOrigin = fromCity.trim() || preview?.origin?.trim() || ''
  const effectiveDestination = toCity.trim() || preview?.destination?.trim() || ''
  const effectiveDepart = departDate || preview?.dates?.depart || ''
  const effectiveReturn = returnDate || preview?.dates?.return || ''
  const hasFreeTextDestination = Boolean(prompt.trim() && preview?.destination)

  const missingFields: string[] = []
  if (!effectiveOrigin) missingFields.push('departure')
  if (!effectiveDestination) missingFields.push('destination')
  if (!effectiveDepart) missingFields.push('depart date')
  if (!hasFreeTextDestination && !effectiveReturn) missingFields.push('return date')
  if (effectiveDepart && effectiveReturn && effectiveReturn < effectiveDepart) {
    missingFields.push('valid date range')
  }

  async function handleDetectLocation() {
    setIsLocating(true)
    setLocationError(null)
    try {
      const label = await detectCurrentCityLabel()
      setHasEditedFrom(true)
      setFromCity(label)
    } catch (err) {
      setLocationError(
        err instanceof Error ? err.message : 'Unable to detect your location. Enter departure manually.',
      )
    } finally {
      setIsLocating(false)
    }
  }

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    middleware: [offset(12), flip({ fallbackAxisSideDirection: 'end' }), shift()],
    whileElementsMounted: autoUpdate,
    placement: 'top-end',
  })

  const click = useClick(context)
  const dismiss = useDismiss(context)
  const role = useRole(context)

  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role])

  async function handleRun() {
    if (missingFields.length > 0) return
    if (!user) {
      navigate('/login')
      return
    }

    setIsPlanning(true)
    setError(null)

    try {
      const numericBudget = budget.trim()
      const extra = prompt.trim()
      const useFreeTextBase = hasFreeTextDestination && !toCity.trim()

      let finalPrompt = ''
      if (useFreeTextBase) {
        const freeParts = [extra]
        if (numericBudget) freeParts.push(`under $${numericBudget}`)
        finalPrompt = freeParts.join(' ')
      } else {
        const parts: string[] = ['Plan a trip']
        if (effectiveOrigin) parts.push(`from ${effectiveOrigin}`)
        if (effectiveDestination) parts.push(`to ${effectiveDestination}`)
        if (effectiveDepart) parts.push(`depart ${effectiveDepart}`)
        if (effectiveReturn) parts.push(`return ${effectiveReturn}`)
        if (numericBudget) parts.push(`under $${numericBudget}`)
        if (extra) parts.push(extra)
        finalPrompt = parts.join(' ')
      }

      if (saveAsHomeCity && fromCity.trim()) {
        await updateHomeCity(fromCity.trim())
        setHomeCity(fromCity.trim())
      }

      const data = await createRun(finalPrompt, null, null, 'full', {
        origin: fromCity.trim() || preview?.origin || undefined,
        departDate: departDate || undefined,
        returnDate: returnDate || undefined,
      })
      setIsOpen(false)
      setPrompt('')
      setBudget('')
      setFromCity('')
      setHasEditedFrom(false)
      setSaveAsHomeCity(false)
      setToCity('')
      setDepartDate('')
      setReturnDate('')
      navigate(`/trips/${data.run_id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setIsPlanning(false)
    }
  }

  return (
    <>
      <div className="fixed bottom-6 right-6 z-50 flex items-center justify-center" ref={refs.setReference} {...getReferenceProps()}>
        {!isOpen ? <div className="pointer-events-none absolute inset-0 rounded-full bg-blue-600/20 animate-ping" /> : null}
        <button
          type="button"
          className="vm-primary-button flex h-14 w-14 items-center justify-center rounded-full shadow-lg shadow-blue-600/30"
          aria-label="AI Travel Assistant"
        >
          {isOpen ? <X className="h-5 w-5" /> : <Compass className="h-5 w-5" />}
        </button>
      </div>

      <FloatingPortal>
        <AnimatePresence>
          {isOpen ? (
            <FloatingFocusManager context={context} modal={false}>
              <motion.div
                ref={refs.setFloating}
                style={floatingStyles}
                initial={{ opacity: 0, y: 8, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.95 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="z-50 w-[360px] sm:w-[380px] overflow-hidden rounded-3xl border border-slate-200 bg-white/95 text-slate-900 shadow-[0_24px_70px_rgba(15,23,42,0.18)] backdrop-blur-2xl dark:border-slate-400/20 dark:bg-[#111B33]/95 dark:text-slate-50 dark:shadow-[0_24px_70px_rgba(0,0,0,0.5)]"
                {...getFloatingProps()}
              >
                <div className="relative p-6 space-y-5">
                  <header className="flex items-center justify-between">
                    <div>
                      <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
                        VoyageMind · Quick Planner
                      </div>
                      <h2 className="display mt-1 text-2xl font-bold text-[color:var(--page-text)]">Plan My Trip</h2>
                    </div>
                    <button
                      type="button"
                      aria-label="Close quick planner"
                      onClick={() => setIsOpen(false)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition hover:border-blue-300 hover:text-blue-600 dark:border-slate-400/20 dark:text-slate-400 dark:hover:border-blue-400/40 dark:hover:text-blue-300"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </header>

                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <label className="grid gap-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-[color:var(--body-muted)]">
                            {prompt.trim() && preview?.missing_fields.includes('origin') && !fromCity.trim()
                              ? 'Flying from?'
                              : 'Departure'}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDetectLocation()}
                            disabled={isLocating}
                            className="text-[11px] font-semibold text-blue-600 hover:underline disabled:opacity-50 dark:text-blue-400"
                          >
                            {isLocating ? 'Locating…' : 'Use location'}
                          </button>
                        </div>
                        <input
                          value={fromCity}
                          onChange={(e) => {
                            setHasEditedFrom(true)
                            setLocationError(null)
                            setFromCity(e.target.value)
                          }}
                          placeholder="City / Airport"
                          maxLength={80}
                          className="vm-field px-3.5 py-2.5 text-sm"
                        />
                      </label>

                      <label className="grid gap-1">
                        <span className="text-xs font-semibold text-[color:var(--body-muted)]">Destination</span>
                        <input
                          value={toCity}
                          onChange={(e) => setToCity(e.target.value)}
                          placeholder={preview?.destination ? preview.destination : 'City / Airport'}
                          className="vm-field px-3.5 py-2.5 text-sm"
                        />
                      </label>

                      <label className="grid gap-1">
                        <span className="text-xs font-semibold text-[color:var(--body-muted)]">Depart</span>
                        <input
                          type="date"
                          min={minDate}
                          value={departDate}
                          onChange={(e) => setDepartDate(e.target.value)}
                          className="vm-field px-3 py-2.5 text-sm"
                        />
                      </label>

                      <label className="grid gap-1">
                        <span className="text-xs font-semibold text-[color:var(--body-muted)]">Return</span>
                        <input
                          type="date"
                          min={departDate || minDate}
                          value={returnDate}
                          onChange={(e) => setReturnDate(e.target.value)}
                          className="vm-field px-3 py-2.5 text-sm"
                        />
                      </label>
                    </div>

                    {locationError ? (
                      <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                        {locationError}
                      </p>
                    ) : null}

                    {user && fromCity.trim().length >= 2 && fromCity.trim().toLowerCase() !== (homeCity ?? '').trim().toLowerCase() ? (
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[color:var(--body-muted)]">
                        <input
                          type="checkbox"
                          checked={saveAsHomeCity}
                          onChange={(e) => setSaveAsHomeCity(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>Save &ldquo;{fromCity.trim()}&rdquo; as my home city</span>
                      </label>
                    ) : null}

                    <div className="relative">
                      <textarea
                        autoFocus
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        onFocus={() => setPromptFocused(true)}
                        onBlur={() => setPromptFocused(false)}
                        rows={3}
                        placeholder=""
                        className="vm-field min-h-[112px] resize-none px-4 pb-3 pt-7 text-sm"
                      />
                      <span className={`vm-floating-label ${promptFocused || prompt.trim().length > 0 ? 'is-active' : ''}`}>
                        Your travel prompt
                      </span>
                    </div>

                    <div className="relative">
                      <input
                        type="number"
                        value={budget}
                        onChange={(e) => setBudget(e.target.value)}
                        onFocus={() => setBudgetFocused(true)}
                        onBlur={() => setBudgetFocused(false)}
                        placeholder=""
                        className="vm-field pl-8 pr-4 pb-3 pt-7 text-sm"
                      />
                      <span className={`vm-floating-label ${budgetFocused || budget.trim().length > 0 ? 'is-active' : ''}`}>
                        Total budget
                      </span>
                      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[color:var(--body-muted)]">$</span>
                    </div>

                    {error ? (
                      <div className="vm-alert-error animate-[errorShake_300ms_ease-in-out] p-3 text-xs">
                        {error}
                      </div>
                    ) : null}

                    {missingFields.length > 0 ? (
                      <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3 text-xs text-[color:var(--body-muted)]">
                        Add {missingFields.join(', ')} to plan.
                      </div>
                    ) : null}

                    <button
                      type="button"
                      disabled={isPlanning || missingFields.length > 0}
                      onClick={handleRun}
                      className={`vm-primary-button w-full py-3.5 text-sm font-semibold disabled:opacity-60 ${isPlanning ? 'is-loading' : ''}`}
                    >
                      {isPlanning ? 'Planning…' : 'Plan My Trip'}
                    </button>
                  </div>
                </div>
              </motion.div>
            </FloatingFocusManager>
          ) : null}
        </AnimatePresence>
      </FloatingPortal>
    </>
  )
}
