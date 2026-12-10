import { AnimatePresence, motion } from 'framer-motion'

import InfoPopover from './InfoPopover'
import { AgentOrb } from './3d/AgentOrb'
import { badgeClassForEventType, formatBudgetDisplay, getItinerary, type AgentEvent } from '../lib/agentEvents'

// @copilot: AnimatePresence exit animation, blur out upward

type AgentEventFeedProps = {
  events: AgentEvent[]
  isStreaming: boolean
  agentDescriptions: Record<string, string>
}

function TypingIndicator() {
  return (
    <div className="flex items-center gap-2 text-xs text-[color:var(--body-muted)]">
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.24em] text-blue-600 dark:text-blue-400">Planning</span>
      <span className="flex items-center gap-1">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="h-[6px] w-[6px] rounded-full bg-blue-600 dark:bg-blue-400"
            style={{ animation: 'fadeUp 0.5s ease-in-out infinite', animationDelay: `${index * 80}ms` }}
          />
        ))}
      </span>
    </div>
  )
}

function agentStatusForEvent(event: AgentEvent): 'running' | 'done' | 'failed' | 'pending' {
  if (event.event_type === 'error') return 'failed'
  if (event.event_type === 'run_started') return 'pending'
  if (event.event_type === 'run_completed' || event.event_type === 'result') return 'done'
  if (event.event_type === 'agent_report') return 'done'
  return 'running'
}

function agentNameForEvent(event: AgentEvent): string {
  return event.agent_name || 'Agent'
}

function labelForEventType(eventType: string): string {
  switch (eventType) {
    case 'run_started':
      return 'Started'
    case 'agent_task':
      return 'Preparing'
    case 'agent_report':
      return 'Ready'
    case 'agent_decision':
      return 'Updated'
    case 'flight_strategy_ready':
      return 'Flights'
    case 'hotel_strategy_ready':
      return 'Hotels'
    case 'run_completed':
    case 'result':
      return 'Complete'
    case 'error':
      return 'Needs attention'
    default:
      return 'Update'
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function getString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function getNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function getStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

function formatCurrency(value: number | null | undefined): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return `$${value.toLocaleString()}`
}

function FlightOptions({ payload }: { payload: Record<string, unknown> }) {
  const options = Array.isArray(payload.flight_options) ? payload.flight_options : []
  if (!options.length) return null

  return (
    <section className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <h4 className="display text-sm font-semibold text-[color:var(--page-text)]">Flight options</h4>
        <span className="font-mono text-xs text-[color:var(--body-muted)]">{options.length} option{options.length === 1 ? '' : 's'}</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {options.slice(0, 6).map((raw, index) => {
          const option = asRecord(raw)
          if (!option) return null

          const carrier = getString(option.carrier) ?? 'Airline'
          const route = getString(option.route) ?? 'Route'
          const departTime = getString(option.depart_time)
          const arriveTime = getString(option.arrive_time)
          const stops = getNumber(option.stops)
          const price = getNumber(option.price_usd)

          return (
            <div key={`${carrier}-${index}`} className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="display truncate text-sm font-semibold text-[color:var(--page-text)]">{carrier}</div>
                  <div className="mt-1 font-mono text-xs text-[color:var(--body-muted)]">{route}</div>
                </div>
                {formatCurrency(price) ? (
                  <div className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-orange-700 dark:border-orange-400/25 dark:bg-orange-500/15 dark:text-orange-300">
                    {formatCurrency(price)}
                  </div>
                ) : null}
              </div>

              <div className="mt-3 flex flex-wrap gap-2 font-mono text-[11px] text-[color:var(--body-muted)]">
                {departTime || arriveTime ? <span>{departTime ?? '—'} to {arriveTime ?? '—'}</span> : null}
                {stops !== null ? <span>{stops === 0 ? 'Non-stop' : `${stops} stop${stops === 1 ? '' : 's'}`}</span> : null}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function HotelOptions({ payload }: { payload: Record<string, unknown> }) {
  const options = Array.isArray(payload.hotel_options) ? payload.hotel_options : []
  if (!options.length) return null

  return (
    <section className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <h4 className="display text-sm font-semibold text-[color:var(--page-text)]">Hotel options</h4>
        <span className="font-mono text-xs text-[color:var(--body-muted)]">{options.length} option{options.length === 1 ? '' : 's'}</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {options.slice(0, 6).map((raw, index) => {
          const option = asRecord(raw)
          if (!option) return null

          const name = getString(option.name) ?? 'Hotel'
          const area = getString(option.area)
          const rating = getNumber(option.rating)
          const nightly = getNumber(option.nightly_usd)
          const total = getNumber(option.total_usd)
          const perks = getStringArray(option.perks)

          return (
            <div key={`${name}-${index}`} className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="display truncate text-sm font-semibold text-[color:var(--page-text)]">{name}</div>
                  <div className="mt-1 text-xs text-[color:var(--body-muted)]">
                    {area ? <span>{area}</span> : null}
                    {area && rating !== null ? <span> • </span> : null}
                    {rating !== null ? <span>{rating.toFixed(1)} rating</span> : null}
                  </div>
                </div>
                {formatCurrency(total) ? (
                  <div className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-blue-700 dark:border-blue-400/25 dark:bg-blue-500/15 dark:text-blue-300">
                    {formatCurrency(total)} total
                  </div>
                ) : null}
              </div>

              <div className="mt-3 flex flex-wrap gap-2 text-xs text-[color:var(--body-muted)]">
                {formatCurrency(nightly) ? <span className="font-mono">{formatCurrency(nightly)} / night</span> : null}
                {perks.length ? <span>{perks.join(' • ')}</span> : null}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

export default function AgentEventFeed({ events, isStreaming, agentDescriptions }: AgentEventFeedProps) {
  const sortedEvents = [...events].sort((a, b) => a.created_at.localeCompare(b.created_at))

  const latestResult = [...sortedEvents].reverse().find((event) => event.event_type === 'result' && event.payload)
  const latestResultPayload = asRecord(latestResult?.payload)
  const itinerary = getItinerary(latestResultPayload)

  return (
    <div className="grid gap-3">
      {latestResult ? (
        <div className="theme-surface-strong grid gap-3 rounded-2xl border p-4 shadow-[0_10px_28px_rgba(15,23,42,0.06)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.28)]">
          <div className="flex items-center justify-between gap-3">
            <div className="display text-sm font-semibold text-[color:var(--page-text)]">Trip plan</div>
            {latestResult.event_type === 'result' ? (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-300">
                Complete
              </span>
            ) : null}
          </div>

          {latestResultPayload ? (() => {
            const formattedBudget = formatBudgetDisplay({
              budgetUsd: getNumber(latestResultPayload.budget_usd) ?? getNumber(latestResultPayload.budget),
              budgetAmount: getNumber(latestResultPayload.budget_amount),
              budgetCurrency: getString(latestResultPayload.budget_currency),
            })
            return (
              <div className="grid gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3 text-sm text-[color:var(--page-text)]">
                <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-[color:var(--body-muted)]">
                  {getString(latestResultPayload.destination) ? <span>Destination: {getString(latestResultPayload.destination)}</span> : null}
                  {getNumber(latestResultPayload.days) ? <span>{getNumber(latestResultPayload.days)} days</span> : null}
                  {formattedBudget ? <span>Budget: {formattedBudget}</span> : null}
                </div>
                {getStringArray(latestResultPayload.interests).length ? (
                  <div className="text-xs text-[color:var(--body-muted)]">
                    Interests: {getStringArray(latestResultPayload.interests).join(', ')}
                  </div>
                ) : null}
              </div>
            )
          })() : null}

          {itinerary ? (
            <div className="grid gap-2">
              {itinerary.map((item) => (
                <div
                  key={item.day}
                  className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-3 text-sm text-[color:var(--page-text)]"
                >
                  <div className="font-semibold text-[color:var(--page-text)]">
                    Day {item.day}
                    {item.title ? ` — ${item.title}` : ''}
                  </div>
                  {item.notes ? <div className="mt-1 text-sm text-[color:var(--body-muted)]">{item.notes}</div> : null}
                </div>
              ))}
            </div>
          ) : null}

          {latestResultPayload ? (
            <div className="grid gap-4">
              <FlightOptions payload={latestResultPayload} />
              <HotelOptions payload={latestResultPayload} />
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between">
        <h3 className="display text-sm font-semibold text-[color:var(--page-text)]">Planner timeline</h3>
        {isStreaming ? <TypingIndicator /> : null}
      </div>

      <AnimatePresence mode="popLayout">
        {sortedEvents.map((event) => {
          const agentName = agentNameForEvent(event)
          const status = agentStatusForEvent(event)
          const description = agentDescriptions[agentName] ?? 'Planning activity'
          const content = event.content ?? ''

          return (
            <motion.div
              key={event.id}
              layout
              initial={{ opacity: 0, x: -20, scale: 0.97 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -20, scale: 0.97 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="theme-surface-strong grid gap-3 rounded-2xl border p-4 shadow-[0_8px_20px_rgba(15,23,42,0.05)] dark:shadow-[0_8px_20px_rgba(0,0,0,0.22)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <AgentOrb status={status} />
                  <div className="min-w-0">
                    <InfoPopover title={agentName} badge="Planner" description={description}>
                      <span className="display cursor-help text-sm font-semibold text-[color:var(--page-text)] underline decoration-dotted decoration-blue-500/60 underline-offset-4">
                        {agentName}
                      </span>
                    </InfoPopover>
                    <div className="mt-1 font-mono text-[11px] text-[color:var(--body-muted)]">
                      {new Date(event.created_at).toLocaleTimeString()}
                    </div>
                  </div>
                </div>
                <span className={`rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] ring-1 ${badgeClassForEventType(event.event_type)}`}>
                  {labelForEventType(event.event_type)}
                </span>
              </div>

              {content ? (
                <div className="border-l-2 border-blue-500/30 pl-3 text-sm leading-relaxed text-[color:var(--page-text)]">
                  {content}
                </div>
              ) : null}

              {(() => {
                const evPayload = asRecord(event.payload)
                if (!evPayload) return null
                const eventBudget = formatBudgetDisplay({
                  budgetUsd: getNumber(evPayload.budget_usd) ?? getNumber(evPayload.budget),
                  budgetAmount: getNumber(evPayload.budget_amount),
                  budgetCurrency: getString(evPayload.budget_currency),
                })
                if (!eventBudget) return null
                return (
                  <div className="font-mono text-xs text-[color:var(--body-muted)]">
                    Budget: <span className="font-semibold text-[color:var(--page-text)]">{eventBudget}</span>
                  </div>
                )
              })()}
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
