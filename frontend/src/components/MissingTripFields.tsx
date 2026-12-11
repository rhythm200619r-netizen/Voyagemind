import { useState } from 'react'

import { detectCurrentCityLabel } from '../lib/nearestCity'

interface MissingTripFieldsProps {
  needsOrigin: boolean
  needsDepartDate: boolean
  showReturnDate?: boolean
  origin: string
  onOriginChange: (value: string) => void
  departDate: string
  onDepartDateChange: (value: string) => void
  returnDate?: string
  onReturnDateChange?: (value: string) => void
  prefilledHomeCity?: string | null
  saveAsHomeCity: boolean
  onSaveAsHomeCityChange: (checked: boolean) => void
  isSignedIn: boolean
  minDate: string
  compact?: boolean
}

export function MissingTripFields({
  needsOrigin,
  needsDepartDate,
  showReturnDate = true,
  origin,
  onOriginChange,
  departDate,
  onDepartDateChange,
  returnDate = '',
  onReturnDateChange,
  prefilledHomeCity,
  saveAsHomeCity,
  onSaveAsHomeCityChange,
  isSignedIn,
  minDate,
  compact = false,
}: MissingTripFieldsProps) {
  const [isLocating, setIsLocating] = useState(false)
  const [locationError, setLocationError] = useState<string | null>(null)

  if (!needsOrigin && !needsDepartDate) return null

  const trimmedOrigin = origin.trim()
  const trimmedHome = (prefilledHomeCity ?? '').trim()
  const canOfferSaveHomeCity =
    needsOrigin &&
    isSignedIn &&
    trimmedOrigin.length >= 2 &&
    trimmedOrigin.toLowerCase() !== trimmedHome.toLowerCase()

  async function handleUseCurrentLocation() {
    setIsLocating(true)
    setLocationError(null)
    try {
      const label = await detectCurrentCityLabel()
      onOriginChange(label)
    } catch (err) {
      setLocationError(
        err instanceof Error ? err.message : 'Unable to detect your location. Please enter a city manually.',
      )
    } finally {
      setIsLocating(false)
    }
  }

  return (
    <div
      className={`theme-surface-muted grid gap-3 rounded-2xl border ${compact ? 'p-3' : 'p-4'}`}
      aria-label="Additional trip details needed"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-600 dark:text-blue-400">
          Flight details needed
        </span>
        <span className="text-xs text-[color:var(--body-muted)]">
          Used to find real flight routes &amp; fares
        </span>
      </div>

      {needsOrigin ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={compact ? 'floating-missing-origin' : 'plan-missing-origin'}
              className="text-sm font-semibold text-[color:var(--page-text)]"
            >
              Where are you flying from?
            </label>
            <button
              type="button"
              onClick={() => void handleUseCurrentLocation()}
              disabled={isLocating}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/50"
            >
              {isLocating ? 'Locating…' : 'Use my current location'}
            </button>
          </div>

          <input
            id={compact ? 'floating-missing-origin' : 'plan-missing-origin'}
            type="text"
            className="vm-field px-3.5 py-2 text-sm"
            value={origin}
            onChange={(e) => {
              setLocationError(null)
              onOriginChange(e.target.value)
            }}
            placeholder="e.g. Delhi (DEL) or Mumbai"
            maxLength={80}
          />

          {locationError ? (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {locationError}
            </p>
          ) : null}

          {canOfferSaveHomeCity ? (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[color:var(--body-muted)]">
              <input
                type="checkbox"
                checked={saveAsHomeCity}
                onChange={(e) => onSaveAsHomeCityChange(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Save &ldquo;{trimmedOrigin}&rdquo; as my home city</span>
            </label>
          ) : null}
        </div>
      ) : null}

      {needsDepartDate ? (
        <div className={`grid gap-3 ${showReturnDate && onReturnDateChange ? 'sm:grid-cols-2' : ''}`}>
          <label className="grid gap-1.5">
            <span className="text-xs font-semibold text-[color:var(--page-text)]">
              Depart date <span className="text-rose-500">*</span>
            </span>
            <input
              type="date"
              min={minDate}
              className="vm-field px-3 py-2 text-sm"
              value={departDate}
              onChange={(e) => onDepartDateChange(e.target.value)}
            />
          </label>

          {showReturnDate && onReturnDateChange ? (
            <label className="grid gap-1.5">
              <span className="text-xs font-semibold text-[color:var(--page-text)]">
                Return date <span className="font-normal text-[color:var(--body-muted)]">(optional)</span>
              </span>
              <input
                type="date"
                min={departDate || minDate}
                className="vm-field px-3 py-2 text-sm"
                value={returnDate}
                onChange={(e) => onReturnDateChange(e.target.value)}
              />
            </label>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
