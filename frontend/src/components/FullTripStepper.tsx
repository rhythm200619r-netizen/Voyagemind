import type { ReactNode } from 'react'

import type { ItineraryItem } from '../lib/agentEvents'
import type { FlightOfferRow, HotelOfferRow, RunOffersData } from '../lib/api'

export type StepperStep = 1 | 2 | 3

type FullTripStepperProps = {
  activeStep: StepperStep
  offers: RunOffersData | null
  selectedFlightOffer: FlightOfferRow | null
  selectedHotelOffer: HotelOfferRow | null
  isRunInProgress: boolean
  isBooking: boolean
  isBackendOffline?: boolean
  offlineTooltip?: string
  budgetDisplay: string | null
  budgetUsd: number | null
  planSummary: string | null
  itinerary: ItineraryItem[] | null
  renderFlightCard: (offer: FlightOfferRow) => ReactNode
  renderHotelCard: (offer: HotelOfferRow) => ReactNode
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

const STEPS: Array<{ step: StepperStep; label: string }> = [
  { step: 1, label: 'Choose flight' },
  { step: 2, label: 'Choose stay' },
  { step: 3, label: 'Review & confirm' },
]

export default function FullTripStepper({
  activeStep,
  offers,
  selectedFlightOffer,
  selectedHotelOffer,
  isRunInProgress,
  isBooking,
  isBackendOffline = false,
  offlineTooltip,
  budgetDisplay,
  budgetUsd,
  planSummary,
  itinerary,
  renderFlightCard,
  renderHotelCard,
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

  return (
    <div className="grid gap-5">
      <nav aria-label="Booking steps">
        <ol className="grid gap-2.5 sm:grid-cols-3">
          {STEPS.map((item) => {
            const isActive = activeStep === item.step
            const isCompleted =
              item.step === 1
                ? Boolean(selectedFlightOffer)
                : item.step === 2
                  ? Boolean(selectedHotelOffer)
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
              Next: review & confirm
            </button>
          </div>
        </div>
      ) : null}

      {activeStep === 3 ? (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
              Step 3 · Review & confirm
            </div>
            <div className="text-xs text-[color:var(--body-muted)]">Verify your flight, stay, and total before locking</div>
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

          {planSummary || (itinerary && itinerary.length > 0) ? (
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

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
            <button
              type="button"
              disabled={isBooking}
              onClick={() => onStepChange(2)}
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
