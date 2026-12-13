import type { ReactNode } from 'react'

import type { ItineraryItem } from '../lib/agentEvents'
import type { FlightOfferRow, HotelOfferRow, ItineraryOption, RunOffersData } from '../lib/api'

export type StepperStep = 1 | 2 | 3 | 4

type FullTripStepperProps = {
  activeStep: StepperStep
  hasItineraryStep: boolean
  offers: RunOffersData | null
  selectedFlightOffer: FlightOfferRow | null
  selectedHotelOffer: HotelOfferRow | null
  itineraryOptions: ItineraryOption[]
  selectedItineraryOption: ItineraryOption | null
  itineraryRefreshCount: number
  maxItineraryRefreshes?: number
  isSelectingItinerary?: boolean
  isRefreshingItinerary?: boolean
  isItineraryDegraded?: boolean
  itineraryError?: string | null
  isRunInProgress: boolean
  isBooking: boolean
  isBackendOffline?: boolean
  offlineTooltip?: string
  budgetDisplay: string | null
  budgetUsd: number | null
  planSummary: string | null
  itinerary: ItineraryItem[] | null
  destination?: string | null
  onOpenDestinationGuide?: () => void
  renderFlightCard: (offer: FlightOfferRow) => ReactNode
  renderHotelCard: (offer: HotelOfferRow) => ReactNode
  onSelectItinerary: (optionId: string) => void
  onRefreshItinerary: () => void
  onStepChange: (step: StepperStep) => void
  onConfirmBooking: () => void
}

function getValidPrice(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed) && parsed >= 0) return parsed
  }
  return null
}

function getFlightPriceUsd(offer: FlightOfferRow): number | null {
  return getValidPrice(offer.price_usd) ?? getValidPrice(offer.raw_payload?.price_usd)
}

function getHotelTotalUsd(offer: HotelOfferRow): number | null {
  return getValidPrice(offer.total_usd) ?? getValidPrice(offer.raw_payload?.total_usd)
}

function formatUsd(amount: number): string {
  return Number.isInteger(amount)
    ? `$${amount.toLocaleString('en-US')}`
    : `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export default function FullTripStepper({
  activeStep,
  hasItineraryStep,
  offers,
  selectedFlightOffer,
  selectedHotelOffer,
  itineraryOptions,
  selectedItineraryOption,
  itineraryRefreshCount,
  maxItineraryRefreshes = 5,
  isSelectingItinerary = false,
  isRefreshingItinerary = false,
  isItineraryDegraded = false,
  itineraryError = null,
  isRunInProgress,
  isBooking,
  isBackendOffline = false,
  offlineTooltip,
  budgetDisplay,
  budgetUsd,
  planSummary,
  itinerary,
  destination = null,
  onOpenDestinationGuide,
  renderFlightCard,
  renderHotelCard,
  onSelectItinerary,
  onRefreshItinerary,
  onStepChange,
  onConfirmBooking,
}: FullTripStepperProps) {
  const flightPrice = selectedFlightOffer ? getFlightPriceUsd(selectedFlightOffer) : null
  const hotelTotal = selectedHotelOffer ? getHotelTotalUsd(selectedHotelOffer) : null
  const hasBothPrices = flightPrice !== null && hotelTotal !== null
  const hasAnyPrice = flightPrice !== null || hotelTotal !== null
  const combinedTotalUsd = hasBothPrices ? Math.round((flightPrice + hotelTotal) * 100) / 100 : null
  const isOverBudget =
    combinedTotalUsd !== null && budgetUsd !== null && budgetUsd > 0 && combinedTotalUsd > budgetUsd
  const overageUsd = isOverBudget && combinedTotalUsd !== null && budgetUsd !== null ? combinedTotalUsd - budgetUsd : 0

  const hasFlightOffers = Boolean(offers && offers.flight_offers.length > 0)
  const hasHotelOffers = Boolean(offers && offers.hotel_offers.length > 0)
  const hasItineraryOptions = itineraryOptions.length > 0
  const isItineraryBusy = isSelectingItinerary || isRefreshingItinerary
  const remainingRefreshes = Math.max(0, maxItineraryRefreshes - itineraryRefreshCount)
  const isRefreshCapped = remainingRefreshes <= 0

  const reviewStep: StepperStep = hasItineraryStep ? 4 : 3
  const steps: Array<{ step: StepperStep; label: string }> = hasItineraryStep
    ? [
        { step: 1, label: 'Choose flight' },
        { step: 2, label: 'Choose stay' },
        { step: 3, label: 'Choose itinerary' },
        { step: 4, label: 'Review & confirm' },
      ]
    : [
        { step: 1, label: 'Choose flight' },
        { step: 2, label: 'Choose stay' },
        { step: 3, label: 'Review & confirm' },
      ]

  return (
    <div className="grid gap-5">
      <nav aria-label="Booking steps">
        <ol className={`grid gap-2.5 ${hasItineraryStep ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
          {steps.map((item) => {
            const isActive = activeStep === item.step
            const isCompleted =
              item.step === 1
                ? Boolean(selectedFlightOffer)
                : item.step === 2
                  ? Boolean(selectedHotelOffer)
                  : item.step === 3 && hasItineraryStep
                    ? Boolean(selectedItineraryOption)
                    : false
            const isClickable = isCompleted && !isActive

            return (
              <li key={item.step}>
                <button
                  type="button"
                  disabled={!isClickable}
                  aria-current={isActive ? 'step' : undefined}
                  onClick={() => {
                    if (isClickable) onStepChange(item.step)
                  }}
                  className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                    isActive
                      ? 'border-blue-600 bg-blue-50/80 text-blue-800 dark:border-blue-400 dark:bg-blue-500/15 dark:text-blue-200'
                      : isCompleted
                        ? 'cursor-pointer border-emerald-400/50 bg-emerald-50/60 text-emerald-800 hover:border-blue-500/60 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-200'
                        : 'cursor-not-allowed border-[var(--surface-border)] bg-[var(--surface-soft)] text-[color:var(--body-muted)] opacity-75'
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                      isActive
                        ? 'bg-blue-600 text-white dark:bg-blue-500'
                        : isCompleted
                          ? 'bg-emerald-600 text-white dark:bg-emerald-500'
                          : 'border border-slate-400/60 text-[color:var(--body-muted)]'
                    }`}
                  >
                    {isCompleted && !isActive ? '✓' : item.step}
                  </span>
                  <div className="min-w-0">
                    <div className="font-mono text-[10px] uppercase tracking-[0.18em] opacity-80">
                      Step {item.step}
                    </div>
                    <div className="truncate text-sm font-semibold">{item.label}</div>
                  </div>
                </button>
              </li>
            )
          })}
        </ol>
      </nav>

      {activeStep === 1 ? (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
              Step 1 · Choose flight
            </div>
            <div className="text-xs text-[color:var(--body-muted)]">Pick one flight option to continue</div>
          </div>

          {!offers ? (
            <div className="text-sm text-[color:var(--body-muted)]">
              Options will appear here as soon as planning finishes.
            </div>
          ) : hasFlightOffers ? (
            <div className="grid gap-2.5">{offers.flight_offers.map((offer) => renderFlightCard(offer))}</div>
          ) : (
            <div className="rounded-2xl border border-[var(--surface-border)] p-3.5 text-sm text-[color:var(--body-muted)]">
              Flight options are still being prepared for this trip.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
            <div className="text-xs text-[color:var(--body-muted)]">
              {selectedFlightOffer
                ? `Selected: ${selectedFlightOffer.carrier ?? selectedFlightOffer.provider_offer_id}`
                : isRunInProgress && !hasFlightOffers
                  ? 'Waiting for flight options...'
                  : 'Select a flight to continue.'}
            </div>
            <button
              type="button"
              disabled={!selectedFlightOffer || !hasFlightOffers}
              onClick={() => onStepChange(2)}
              className="vm-primary-button shrink-0 px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              Next: choose stay
            </button>
          </div>
        </div>
      ) : null}

      {activeStep === 2 ? (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
              Step 2 · Choose stay
            </div>
            <div className="text-xs text-[color:var(--body-muted)]">Pick one stay option to continue</div>
          </div>

          {selectedFlightOffer ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] px-3.5 py-2.5 text-xs">
              <span className="text-[color:var(--body-muted)]">
                Selected flight:{' '}
                <span className="font-semibold text-[color:var(--page-text)]">
                  {selectedFlightOffer.carrier ?? selectedFlightOffer.provider_offer_id}
                </span>
                {selectedFlightOffer.route ? ` (${selectedFlightOffer.route.replace(/\s*->\s*/g, ' → ')})` : ''}
              </span>
              <span className="font-mono font-semibold text-[color:var(--page-text)]">
                {flightPrice !== null ? `${formatUsd(flightPrice)} ${selectedFlightOffer.currency ?? 'USD'}` : 'Price unavailable'}
              </span>
            </div>
          ) : null}

          {!offers ? (
            <div className="text-sm text-[color:var(--body-muted)]">
              Options will appear here as soon as planning finishes.
            </div>
          ) : hasHotelOffers ? (
            <div className="grid gap-2.5">{offers.hotel_offers.map((offer) => renderHotelCard(offer))}</div>
          ) : (
            <div className="rounded-2xl border border-[var(--surface-border)] p-3.5 text-sm text-[color:var(--body-muted)]">
              Stay options are still being prepared for this trip.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
            <button
              type="button"
              onClick={() => onStepChange(1)}
              className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold text-[color:var(--page-text)] transition hover:border-blue-400/50"
            >
              Back
            </button>
            <button
              type="button"
              disabled={!selectedHotelOffer || !hasHotelOffers}
              onClick={() => onStepChange(3)}
              className="vm-primary-button shrink-0 px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {hasItineraryStep ? 'Next: choose itinerary' : 'Next: review & confirm'}
            </button>
          </div>
        </div>
      ) : null}

      {hasItineraryStep && activeStep === 3 ? (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
                Step 3 · Choose itinerary
              </div>
              <div className="mt-0.5 text-xs text-[color:var(--body-muted)]">
                Compare pace and themes, or refresh for a different set.
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xs text-[color:var(--body-muted)]">
                {remainingRefreshes} of {maxItineraryRefreshes} refreshes left
              </span>
              <button
                type="button"
                onClick={onRefreshItinerary}
                disabled={isItineraryBusy || isBackendOffline || isRefreshCapped || isRunInProgress}
                title={isBackendOffline ? offlineTooltip : undefined}
                className="rounded-xl border border-blue-300 bg-blue-50/70 px-3.5 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/50"
              >
                {isRefreshingItinerary ? 'Refreshing options…' : 'Show me different options'}
              </button>
            </div>
          </div>

          {isRefreshCapped ? (
            <div className="rounded-2xl border border-amber-300/70 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/20 dark:text-amber-200">
              You&apos;ve reached the limit of {maxItineraryRefreshes} refreshes for this trip. Pick one of the plans below to continue.
            </div>
          ) : null}

          {isItineraryDegraded && !isRunInProgress ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/70 bg-amber-50/80 p-3.5 text-sm text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/25 dark:text-amber-100"
            >
              <span>We couldn&apos;t generate multiple plans right now. Try again</span>
              <button
                type="button"
                onClick={onRefreshItinerary}
                disabled={isItineraryBusy || isBackendOffline}
                className="rounded-xl border border-amber-400/60 bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 dark:border-amber-500/40 dark:bg-amber-900/40 dark:text-amber-100"
              >
                {isRefreshingItinerary ? 'Retrying…' : 'Try again'}
              </button>
            </div>
          ) : null}

          {itineraryError && !isItineraryDegraded ? (
            <div role="alert" className="vm-alert-error flex flex-wrap items-center justify-between gap-3 p-3.5 text-sm">
              <span>{itineraryError}</span>
              {!isRefreshCapped && !isBackendOffline && !isRunInProgress ? (
                <button
                  type="button"
                  onClick={onRefreshItinerary}
                  disabled={isItineraryBusy}
                  className="rounded-lg border border-rose-400/50 bg-white/80 px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-white disabled:opacity-50 dark:bg-rose-950/40 dark:text-rose-200"
                >
                  Retry
                </button>
              ) : null}
            </div>
          ) : null}

          {isRunInProgress && !hasItineraryOptions ? (
            <div className="grid gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-5 animate-pulse">
              <div className="text-sm font-medium text-[color:var(--page-text)]">
                Generating 3 tailored itinerary options for your trip…
              </div>
              <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-700/40" />
              <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-700/40" />
            </div>
          ) : hasItineraryOptions ? (
            <div className="grid gap-3 md:grid-cols-3">
              {itineraryOptions.map((option) => {
                const isSelected = selectedItineraryOption?.id === option.id
                return (
                  <article
                    key={option.id}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70 shadow-sm dark:border-blue-400 dark:bg-blue-500/15'
                        : 'border-[var(--surface-border)] bg-[var(--surface-soft)]'
                    }`}
                  >
                    <div className="grid gap-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full border border-blue-300/60 bg-blue-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-blue-700 dark:border-blue-500/40 dark:bg-blue-950/50 dark:text-blue-300">
                          {option.pace}
                        </span>
                        <span className="rounded-full border border-emerald-300/60 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300">
                          {option.theme}
                        </span>
                      </div>

                      <h3 className="text-sm font-bold text-[color:var(--page-text)]">{option.title}</h3>
                      <p className="text-xs leading-relaxed text-[color:var(--body-muted)]">{option.summary}</p>

                      <div className="font-mono text-xs font-semibold text-[color:var(--page-text)]">
                        Est. daily cost: ~{formatUsd(option.estimated_daily_cost)} / day
                      </div>

                      {option.highlights.length > 0 ? (
                        <ul className="grid gap-1 text-xs text-[color:var(--body-muted)]">
                          {option.highlights.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <span className="text-blue-500">•</span>
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}

                      <details className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] p-2.5 text-xs">
                        <summary className="cursor-pointer font-semibold text-blue-600 dark:text-blue-400">
                          View day-by-day ({option.days.length} {option.days.length === 1 ? 'day' : 'days'})
                        </summary>
                        <div className="mt-2.5 grid gap-2.5">
                          {option.days.map((day) => (
                            <div key={day.day} className="border-t border-[var(--surface-border)] pt-2 first:border-t-0 first:pt-0">
                              <div className="font-semibold text-[color:var(--page-text)]">
                                Day {day.day} — {day.theme}
                              </div>
                              <div className="mt-1 grid gap-1 text-[color:var(--body-muted)]">
                                <div><strong className="text-[color:var(--page-text)]">Morning:</strong> {day.morning}</div>
                                <div><strong className="text-[color:var(--page-text)]">Afternoon:</strong> {day.afternoon}</div>
                                <div><strong className="text-[color:var(--page-text)]">Evening:</strong> {day.evening}</div>
                                {day.food_recommendations.length > 0 ? (
                                  <div><strong className="text-[color:var(--page-text)]">Food:</strong> {day.food_recommendations.join(', ')}</div>
                                ) : null}
                                <div><strong className="text-[color:var(--page-text)]">Tips:</strong> {day.practical_tips}</div>
                                <div className="font-mono text-[11px]">Daily budget: {formatUsd(day.daily_budget)}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </details>
                    </div>

                    <button
                      type="button"
                      disabled={isItineraryBusy || isBackendOffline}
                      onClick={() => onSelectItinerary(option.id)}
                      className={`mt-1 w-full rounded-xl px-4 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        isSelected
                          ? 'bg-blue-600 text-white dark:bg-blue-500'
                          : 'border border-[var(--surface-border)] bg-[var(--surface)] text-[color:var(--page-text)] hover:border-blue-400/60'
                      }`}
                    >
                      {isSelected ? 'Selected' : 'Select this plan'}
                    </button>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--surface-border)] p-4 text-sm text-[color:var(--body-muted)]">
              Itinerary options could not be loaded for this trip. Try refreshing above.
            </div>
          )}

          <p className="text-xs text-[color:var(--body-muted)]">
            AI-generated suggestions. Check opening hours and bookings before you go.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
            <button
              type="button"
              disabled={isItineraryBusy}
              onClick={() => onStepChange(2)}
              className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold text-[color:var(--page-text)] transition hover:border-blue-400/50 disabled:opacity-60"
            >
              Back
            </button>
            <button
              type="button"
              disabled={!selectedItineraryOption || !hasItineraryOptions || isItineraryBusy}
              onClick={() => onStepChange(4)}
              className="vm-primary-button shrink-0 px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              Next: review &amp; confirm
            </button>
          </div>
        </div>
      ) : null}

      {activeStep === reviewStep ? (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
              Step {reviewStep} · Review &amp; confirm
            </div>
            <div className="text-xs text-[color:var(--body-muted)]">
              Verify your flight, stay, itinerary, and total before locking
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                  Flight
                </span>
                <button
                  type="button"
                  disabled={isBooking}
                  onClick={() => onStepChange(1)}
                  className="text-xs font-semibold text-blue-600 underline decoration-blue-600/30 underline-offset-4 hover:text-blue-700 disabled:opacity-60 dark:text-blue-400"
                >
                  Change
                </button>
              </div>
              {selectedFlightOffer ? (
                <div className="mt-2 grid gap-1 text-sm">
                  <div className="font-semibold text-[color:var(--page-text)]">
                    {selectedFlightOffer.carrier ?? selectedFlightOffer.provider_offer_id}
                  </div>
                  <div className="font-mono text-xs text-[color:var(--body-muted)]">
                    {(selectedFlightOffer.route ?? 'Flight option').replace(/\s*->\s*/g, ' → ')}
                  </div>
                  <div className="font-mono text-xs text-[color:var(--body-muted)]">
                    {[
                      selectedFlightOffer.depart_date,
                      selectedFlightOffer.depart_time && selectedFlightOffer.arrive_time
                        ? `${selectedFlightOffer.depart_time} - ${selectedFlightOffer.arrive_time}`
                        : null,
                      typeof selectedFlightOffer.stops === 'number'
                        ? `${selectedFlightOffer.stops} stop${selectedFlightOffer.stops === 1 ? '' : 's'}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-[color:var(--page-text)]">
                    {flightPrice !== null
                      ? `${formatUsd(flightPrice)} ${selectedFlightOffer.currency ?? 'USD'}`
                      : 'Price unavailable'}
                  </div>
                </div>
              ) : (
                <div className="mt-2 text-sm text-[color:var(--body-muted)]">No flight selected</div>
              )}
            </div>

            <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                  Stay
                </span>
                <button
                  type="button"
                  disabled={isBooking}
                  onClick={() => onStepChange(2)}
                  className="text-xs font-semibold text-blue-600 underline decoration-blue-600/30 underline-offset-4 hover:text-blue-700 disabled:opacity-60 dark:text-blue-400"
                >
                  Change
                </button>
              </div>
              {selectedHotelOffer ? (
                <div className="mt-2 grid gap-1 text-sm">
                  <div className="font-semibold text-[color:var(--page-text)]">
                    {selectedHotelOffer.hotel_name ?? selectedHotelOffer.provider_offer_id}
                  </div>
                  <div className="text-xs text-[color:var(--body-muted)]">{selectedHotelOffer.area ?? 'Stay option'}</div>
                  <div className="font-mono text-xs text-[color:var(--body-muted)]">
                    {[
                      typeof selectedHotelOffer.nights === 'number' && selectedHotelOffer.nights > 0
                        ? `${selectedHotelOffer.nights} night${selectedHotelOffer.nights === 1 ? '' : 's'}`
                        : null,
                      selectedHotelOffer.check_in && selectedHotelOffer.check_out
                        ? `${selectedHotelOffer.check_in} - ${selectedHotelOffer.check_out}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-[color:var(--page-text)]">
                    {hotelTotal !== null
                      ? `${formatUsd(hotelTotal)} ${selectedHotelOffer.currency ?? 'USD'} total`
                      : 'Price unavailable'}
                  </div>
                </div>
              ) : (
                <div className="mt-2 text-sm text-[color:var(--body-muted)]">No stay selected</div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                  Trip total
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-[color:var(--page-text)]">
                  {combinedTotalUsd !== null
                    ? `${formatUsd(combinedTotalUsd)} USD`
                    : hasAnyPrice
                      ? 'Partial total'
                      : 'Price unavailable'}
                </div>
              </div>
              {budgetDisplay ? (
                <div className="text-right font-mono text-xs text-[color:var(--body-muted)]">
                  <div>Budget</div>
                  <div className="mt-0.5 text-sm font-semibold text-[color:var(--page-text)]">{budgetDisplay}</div>
                </div>
              ) : null}
            </div>
          </div>

          {isOverBudget ? (
            <div
              role="status"
              className="rounded-2xl border border-amber-400/50 bg-amber-500/10 p-3.5 text-sm text-amber-800 dark:border-amber-400/35 dark:text-amber-200"
            >
              Over budget by {formatUsd(overageUsd)} USD — your flight + stay total ({formatUsd(combinedTotalUsd!)} USD)
              exceeds your {budgetDisplay ?? `${formatUsd(budgetUsd!)} USD`} budget. You can still confirm this booking or
              go back to pick another option.
            </div>
          ) : null}

          {selectedItineraryOption ? (
            <div className="grid gap-2.5 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                    Chosen itinerary
                  </span>
                  <span className="rounded-full border border-blue-300/60 bg-blue-50 px-2 py-0.5 font-mono text-[11px] text-blue-700 dark:border-blue-500/40 dark:bg-blue-950/50 dark:text-blue-300">
                    {selectedItineraryOption.pace}
                  </span>
                  <span className="rounded-full border border-emerald-300/60 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300">
                    {selectedItineraryOption.theme}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isBooking}
                  onClick={() => onStepChange(3)}
                  className="text-xs font-semibold text-blue-600 underline decoration-blue-600/30 underline-offset-4 hover:text-blue-700 disabled:opacity-60 dark:text-blue-400"
                >
                  Change
                </button>
              </div>
              <div className="text-sm font-bold text-[color:var(--page-text)]">{selectedItineraryOption.title}</div>
              <p className="text-xs text-[color:var(--body-muted)]">{selectedItineraryOption.summary}</p>
              <div className="grid gap-2">
                {selectedItineraryOption.days.map((day) => (
                  <div
                    key={day.day}
                    className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-[color:var(--page-text)]">
                      Day {day.day} — {day.theme}
                    </span>
                    <div className="mt-1 text-[color:var(--body-muted)]">
                      {day.morning} · {day.afternoon} · {day.evening}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : planSummary || (itinerary && itinerary.length > 0) ? (
            <div className="grid gap-2.5 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                Itinerary summary
              </div>
              {planSummary ? <p className="text-sm text-[color:var(--page-text)]">{planSummary}</p> : null}
              {itinerary && itinerary.length > 0 ? (
                <div className="grid gap-2">
                  {itinerary.map((day) => (
                    <div
                      key={day.day}
                      className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-[color:var(--page-text)]">
                        Day {day.day}
                        {day.title ? ` — ${day.title}` : ''}
                      </span>
                      {day.notes ? <div className="mt-1 text-[color:var(--body-muted)]">{day.notes}</div> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {destination && onOpenDestinationGuide ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                  Destination guide
                </div>
                <div className="mt-0.5 text-xs text-[color:var(--body-muted)]">
                  Know before you go for {destination}: weather, transit, currency, daily costs &amp; entry basics.
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenDestinationGuide}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[color:var(--page-text)] transition hover:border-blue-400/60"
              >
                View destination guide
              </button>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
            <button
              type="button"
              disabled={isBooking}
              onClick={() => onStepChange(hasItineraryStep ? 3 : 2)}
              className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold text-[color:var(--page-text)] transition hover:border-blue-400/50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Back
            </button>
            <button
              type="button"
              disabled={isBooking || isBackendOffline || !selectedFlightOffer || !selectedHotelOffer}
              title={isBackendOffline ? offlineTooltip : undefined}
              onClick={onConfirmBooking}
              className="vm-primary-button shrink-0 px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isBooking ? 'Booking...' : 'Confirm booking'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
