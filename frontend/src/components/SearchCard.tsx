import { useEffect, useMemo, useState } from 'react'

import type { SearchPrefill } from '../lib/api'

type SearchMode = 'flights' | 'stays'

type Props = {
  defaultMode?: SearchMode
  modes?: SearchMode[]
  initialValues?: SearchPrefill
  onSearch: (params: { mode: SearchMode; prompt: string }) => void
  isLoading?: boolean
}

function resolvePrefill(initialValues?: SearchPrefill) {
  const travelers =
    typeof initialValues?.travelers === 'number' && Number.isFinite(initialValues.travelers) && initialValues.travelers >= 1
      ? Math.min(9, Math.round(initialValues.travelers))
      : 2

  return {
    from: initialValues?.from?.trim() ?? '',
    to: initialValues?.to?.trim() ?? '',
    departDate: initialValues?.departDate ?? initialValues?.dates?.depart ?? '',
    returnDate: initialValues?.returnDate ?? initialValues?.dates?.return ?? '',
    checkIn: initialValues?.checkIn ?? initialValues?.departDate ?? initialValues?.dates?.checkIn ?? initialValues?.dates?.depart ?? '',
    checkOut: initialValues?.checkOut ?? initialValues?.returnDate ?? initialValues?.dates?.checkOut ?? initialValues?.dates?.return ?? '',
    travelers,
  }
}

function tabClass(isActive: boolean) {
  return isActive
    ? 'rounded-xl border border-blue-500/30 bg-blue-50 px-3.5 py-2 text-sm font-semibold text-blue-700 dark:border-blue-400/30 dark:bg-blue-500/15 dark:text-blue-300'
    : 'rounded-xl border border-transparent px-3.5 py-2 text-sm font-semibold text-[color:var(--body-muted)] hover:border-[var(--surface-border)] hover:bg-[var(--surface-soft)] hover:text-[color:var(--page-text)]'
}

export default function SearchCard({ defaultMode = 'flights', modes, initialValues, onSearch, isLoading }: Props) {
  const availableModes = (modes && modes.length ? modes : ['flights', 'stays']) as SearchMode[]
  const initialMode: SearchMode = availableModes.includes(defaultMode) ? defaultMode : availableModes[0] ?? 'flights'
  const initialPrefill = resolvePrefill(initialValues)

  const [mode, setMode] = useState<SearchMode>(initialMode)
  const [fromCity, setFromCity] = useState(initialPrefill.from)
  const [toCity, setToCity] = useState(initialPrefill.to)
  const [departDate, setDepartDate] = useState(initialPrefill.departDate)
  const [returnDate, setReturnDate] = useState(initialPrefill.returnDate)
  const [checkIn, setCheckIn] = useState(initialPrefill.checkIn)
  const [checkOut, setCheckOut] = useState(initialPrefill.checkOut)
  const [travelers, setTravelers] = useState(initialPrefill.travelers)
  const [budget, setBudget] = useState('')
  const [interests, setInterests] = useState('food, museums')

  useEffect(() => {
    if (!initialValues) return
    const next = resolvePrefill(initialValues)
    setFromCity(next.from)
    setToCity(next.to)
    setDepartDate(next.departDate)
    setReturnDate(next.returnDate)
    setCheckIn(next.checkIn)
    setCheckOut(next.checkOut)
    setTravelers(next.travelers)
  }, [initialValues])

  const missingFields = useMemo(() => {
    const missing: string[] = []

    if (mode === 'flights') {
      if (!fromCity.trim()) missing.push('From')
      if (!toCity.trim()) missing.push('To')
      if (!departDate) missing.push('Depart')
      if (!returnDate) missing.push('Return')
      if (departDate && returnDate && returnDate < departDate) missing.push('valid date range')
      return missing
    }

    if (!toCity.trim()) missing.push('City')
    if (!checkIn) missing.push('Check-in')
    if (!checkOut) missing.push('Check-out')
    if (checkIn && checkOut && checkOut < checkIn) missing.push('valid date range')
    return missing
  }, [checkIn, checkOut, departDate, fromCity, mode, returnDate, toCity])

  const canSearch = missingFields.length === 0

  const prompt = useMemo(() => {
    if (mode === 'flights') {
      const parts: string[] = []
      parts.push('Plan a trip')
      if (fromCity) parts.push(`from ${fromCity}`)
      if (toCity) parts.push(`to ${toCity}`)
      if (departDate) parts.push(`depart ${departDate}`)
      if (returnDate) parts.push(`return ${returnDate}`)
      if (travelers) parts.push(`for ${travelers} travelers`)
      if (budget) parts.push(`under $${budget}`)
      if (interests.trim()) parts.push(`focused on ${interests.trim()}`)
      return parts.join(' ')
    }

    const parts: string[] = []
    parts.push('Find stays')
    if (toCity) parts.push(`in ${toCity}`)
    if (checkIn) parts.push(`check-in ${checkIn}`)
    if (checkOut) parts.push(`check-out ${checkOut}`)
    if (travelers) parts.push(`for ${travelers} guests`)
    if (budget) parts.push(`under $${budget}`)
    if (interests.trim()) parts.push(`with vibes: ${interests.trim()}`)
    return parts.join(' ')
  }, [mode, fromCity, toCity, travelers, budget, interests, checkIn, checkOut, departDate, returnDate])

  const cta = mode === 'flights' ? 'Search flights' : 'Search stays'
  const showTabs = availableModes.length > 1
  const fieldClass = 'vm-field min-w-0 rounded-xl px-3.5 py-2.5 text-sm'
  const labelClass = 'text-xs font-semibold text-[color:var(--body-muted)]'

  return (
    <div className="theme-surface rounded-3xl border p-4 sm:p-5 shadow-[0_18px_45px_rgba(15,23,42,0.08)] dark:shadow-[0_18px_45px_rgba(0,0,0,0.3)]">
      {showTabs ? (
        <div className="mb-4 flex items-center gap-2">
          {availableModes.includes('flights') ? (
            <button type="button" className={tabClass(mode === 'flights')} onClick={() => setMode('flights')}>
              Flights
            </button>
          ) : null}
          {availableModes.includes('stays') ? (
            <button type="button" className={tabClass(mode === 'stays')} onClick={() => setMode('stays')}>
              Stays
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="theme-surface-strong grid gap-4 rounded-2xl border p-4 sm:p-5">
        {mode === 'flights' ? (
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className="grid min-w-0 gap-1.5">
                <span className={labelClass}>From</span>
                <input
                  className={fieldClass}
                  value={fromCity}
                  onChange={(e) => setFromCity(e.target.value)}
                  placeholder="City / Airport"
                />
              </label>
              <label className="grid min-w-0 gap-1.5">
                <span className={labelClass}>To</span>
                <input
                  className={fieldClass}
                  value={toCity}
                  onChange={(e) => setToCity(e.target.value)}
                  placeholder="City / Airport"
                />
              </label>
              <label className="grid min-w-0 gap-1.5">
                <span className={labelClass}>Depart</span>
                <input
                  className={fieldClass}
                  type="date"
                  value={departDate}
                  onChange={(e) => setDepartDate(e.target.value)}
                />
              </label>
              <label className="grid min-w-0 gap-1.5">
                <span className={labelClass}>Return</span>
                <input
                  className={fieldClass}
                  type="date"
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                />
              </label>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <label className="grid gap-1.5">
                <span className={labelClass}>Travelers</span>
                <input
                  className={fieldClass}
                  type="number"
                  min={1}
                  max={9}
                  value={travelers}
                  onChange={(e) => setTravelers(Number(e.target.value))}
                />
              </label>
              <label className="grid gap-1.5">
                <span className={labelClass}>Budget (USD)</span>
                <input
                  className={fieldClass}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="1200"
                />
              </label>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="grid min-w-0 gap-1.5">
              <span className={labelClass}>City</span>
              <input
                className={fieldClass}
                value={toCity}
                onChange={(e) => setToCity(e.target.value)}
                placeholder="Where are you staying?"
              />
            </label>
            <label className="grid min-w-0 gap-1.5">
              <span className={labelClass}>Check-in</span>
              <input
                className={fieldClass}
                type="date"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
              />
            </label>
            <label className="grid min-w-0 gap-1.5">
              <span className={labelClass}>Check-out</span>
              <input
                className={fieldClass}
                type="date"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
              />
            </label>
            <label className="grid min-w-0 gap-1.5">
              <span className={labelClass}>Guests</span>
              <input
                className={fieldClass}
                type="number"
                min={1}
                max={9}
                value={travelers}
                onChange={(e) => setTravelers(Number(e.target.value))}
              />
            </label>
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
          <label className="grid min-w-0 gap-1.5">
            <span className={labelClass}>Interests / vibe</span>
            <input
              className={fieldClass}
              value={interests}
              onChange={(e) => setInterests(e.target.value)}
              placeholder="food, museums, nightlife…"
            />
          </label>

          <button
            type="button"
            className="vm-primary-button rounded-xl px-6 py-2.5 text-sm font-semibold disabled:opacity-60"
            onClick={() => onSearch({ mode, prompt })}
            disabled={Boolean(isLoading) || !canSearch}
          >
            {isLoading ? 'Starting…' : cta}
          </button>
        </div>

        <div className="font-mono text-[11px] text-[color:var(--body-muted)]">
          {canSearch ? 'This MVP turns your search into an AI prompt and streams results.' : `Add ${missingFields.join(', ')} to continue.`}
        </div>
      </div>
    </div>
  )
}
