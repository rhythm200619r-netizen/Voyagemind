export type AgentEvent = {
  id: number
  created_at: string
  run_id: string
  agent_name: string
  event_type: string
  content: string | null
  payload: Record<string, unknown>
}

export type ItineraryItem = {
  day: number
  title?: string
  notes?: string
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
}

export function formatBudgetDisplay(params: {
  budgetUsd?: number | null
  budgetAmount?: number | null
  budgetCurrency?: string | null
}): string | null {
  const { budgetUsd, budgetAmount, budgetCurrency } = params
  const normalizedCur =
    typeof budgetCurrency === 'string' && budgetCurrency.trim()
      ? budgetCurrency.trim().toUpperCase()
      : null

  if (
    normalizedCur &&
    normalizedCur !== 'USD' &&
    typeof budgetAmount === 'number' &&
    Number.isFinite(budgetAmount) &&
    budgetAmount > 0
  ) {
    const locale = normalizedCur === 'INR' ? 'en-IN' : 'en-US'
    const formattedNative = new Intl.NumberFormat(locale).format(Math.round(budgetAmount))
    const symbol = CURRENCY_SYMBOLS[normalizedCur]
    const nativeStr = symbol ? `${symbol}${formattedNative}` : `${normalizedCur} ${formattedNative}`

    if (typeof budgetUsd === 'number' && Number.isFinite(budgetUsd) && budgetUsd > 0) {
      const formattedUsd = new Intl.NumberFormat('en-US').format(Math.round(budgetUsd))
      return `${nativeStr} (~$${formattedUsd})`
    }
    return nativeStr
  }

  const usdValue =
    typeof budgetUsd === 'number' && Number.isFinite(budgetUsd) && budgetUsd > 0
      ? budgetUsd
      : typeof budgetAmount === 'number' && Number.isFinite(budgetAmount) && budgetAmount > 0
        ? budgetAmount
        : null

  if (usdValue !== null) {
    return `$${new Intl.NumberFormat('en-US').format(Math.round(usdValue))}`
  }

  return null
}

export function getItinerary(payload: Record<string, unknown> | null | undefined): ItineraryItem[] | null {
  if (!payload) return null
  const raw = payload['itinerary']
  if (!Array.isArray(raw)) return null
  const items: ItineraryItem[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const obj = entry as Record<string, unknown>
    const day = typeof obj.day === 'number' ? obj.day : Number(obj.day)
    if (!Number.isFinite(day)) continue
    const title =
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : typeof obj.theme === 'string' && obj.theme.trim()
          ? obj.theme.trim()
          : undefined
    const scheduleNotes = [obj.morning, obj.afternoon, obj.evening]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
      .map((part) => part.trim())
      .join(' · ')
    const notes =
      typeof obj.notes === 'string' && obj.notes.trim()
        ? obj.notes.trim()
        : scheduleNotes || undefined
    items.push({
      day,
      title,
      notes,
    })
  }
  return items.length ? items : null
}

export function badgeClassForEventType(eventType: string): string {
  switch (eventType) {
    case 'agent_task':
      return 'bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/25'
    case 'agent_report':
      return 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/25'
    case 'agent_decision':
      return 'bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-400/25'
    case 'thinking':
      return 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-700/40 dark:text-slate-300 dark:ring-slate-500/30'
    case 'synthesis':
      return 'bg-slate-900 text-white ring-slate-900 dark:bg-blue-600 dark:text-white dark:ring-blue-500'
    case 'result':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/25'
    case 'run_started':
      return 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/25'
    case 'run_completed':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/25'
    case 'error':
      return 'bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-400/25'
    default:
      return 'bg-slate-50 text-slate-700 ring-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:ring-slate-600/40'
  }
}
