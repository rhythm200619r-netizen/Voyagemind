import { supabase } from '../supabase'

export const API_URL = import.meta.env.DEV
  ? '/api'
  : ((import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000')

async function getAuthToken() {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

export type BookingMode = 'flights' | 'stays' | 'full'

export type SearchPrefill = {
  from?: string | null
  to?: string | null
  departDate?: string | null
  returnDate?: string | null
  checkIn?: string | null
  checkOut?: string | null
  travelers?: number | null
  dates?: {
    depart?: string | null
    return?: string | null
    checkIn?: string | null
    checkOut?: string | null
  } | null
  parentRunId?: string | null
}

export type CreateRunOptions = {
  parentRunId?: string | null
  origin?: string | null
  departDate?: string | null
  returnDate?: string | null
}

export type RunPreviewResponse = {
  origin: string | null
  destination: string | null
  dates: {
    depart?: string
    return?: string
  }
  days: number | null
  travelers: number | null
  missing_fields: string[]
}

export type UserPreferencesResponse = {
  preferences: Record<string, string>
  home_city: string | null
  passport_country: string | null
  trips_count: number
}

export function getUtcTodayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export class ApiHttpError extends Error {
  status: number

  constructor(status: number, bodyText: string) {
    super(`API error: ${status} ${bodyText}`)
    this.name = 'ApiHttpError'
    this.status = status
  }
}

export function isBackendUnreachableError(error: unknown): boolean {
  if (error instanceof ApiHttpError) {
    return error.status >= 500
  }
  return error instanceof TypeError
}

export class CreateRunConflictError extends Error {
  linkedRunId: string

  constructor(message: string, linkedRunId: string) {
    super(message)
    this.name = 'CreateRunConflictError'
    this.linkedRunId = linkedRunId
  }
}

export function normalizeBookingMode(value: unknown): BookingMode {
  if (value === 'flights' || value === 'stays' || value === 'full') {
    return value
  }
  return 'full'
}

export async function createRun(
  prompt: string,
  budget?: number | string | null,
  orchestratorPersona?: string | null,
  mode: BookingMode = 'full',
  options?: CreateRunOptions,
): Promise<{ run_id: string }> {
  let finalPrompt = prompt.trim()
  if (budget) {
    const b = String(budget).trim()
    const hasBudgetAlready = /\$\s*[0-9]/.test(finalPrompt) || /\bunder\b|\bwithin\b|\bbudget\b/i.test(finalPrompt)
    if (!hasBudgetAlready) {
      finalPrompt = `${finalPrompt} under $${b}`
    }
  }

  const token = await getAuthToken()
  if (!token) {
    throw new Error('Please log in to create and save trips.')
  }

  const bodyPayload: Record<string, unknown> = {
    prompt: finalPrompt,
    orchestrator_persona: orchestratorPersona ?? null,
    mode,
  }
  if (options?.parentRunId) {
    bodyPayload.parent_run_id = options.parentRunId
  }
  if (options?.origin?.trim()) {
    bodyPayload.origin = options.origin.trim()
  }
  if (options?.departDate?.trim()) {
    bodyPayload.depart_date = options.departDate.trim()
  }
  if (options?.returnDate?.trim()) {
    bodyPayload.return_date = options.returnDate.trim()
  }

  const resp = await fetch(`${API_URL}/runs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(bodyPayload),
  })

  if (!resp.ok) {
    const text = await resp.text()
    if (resp.status === 409) {
      try {
        const parsed = JSON.parse(text) as { detail?: string; linked_run_id?: string }
        if (typeof parsed.linked_run_id === 'string' && parsed.linked_run_id.trim()) {
          throw new CreateRunConflictError(
            parsed.detail ?? 'This trip already has a linked run.',
            parsed.linked_run_id.trim(),
          )
        }
      } catch (err) {
        if (err instanceof CreateRunConflictError) throw err
      }
    }
    throw new Error(`API error: ${resp.status} ${text}`)
  }

  return (await resp.json()) as { run_id: string }
}

export async function registerNoEmail(email: string, password: string): Promise<{ user_id: string }> {
  const resp = await fetch(`${API_URL}/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as { user_id: string }
}

export async function getRun(runId: string): Promise<{
  id: string
  created_at: string
  prompt: string
  status: string
  metadata?: Record<string, unknown> | null
  booked?: boolean
  booked_at?: string | null
  selected_flight_offer_id?: string | null
  selected_hotel_offer_id?: string | null
}> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Please log in to view trip details.')
  }

  const resp = await fetch(`${API_URL}/runs/${runId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as {
    id: string
    created_at: string
    prompt: string
    status: string
    metadata?: Record<string, unknown> | null
    booked?: boolean
    booked_at?: string | null
    selected_flight_offer_id?: string | null
    selected_hotel_offer_id?: string | null
  }
}

export type FlightOfferRow = {
  id: string
  created_at: string
  provider: string
  provider_offer_id: string
  rank: number
  destination?: string | null
  route?: string | null
  depart_date?: string | null
  return_date?: string | null
  depart_time?: string | null
  arrive_time?: string | null
  carrier?: string | null
  stops?: number | null
  price_usd?: number | null
  currency?: string | null
  raw_payload: Record<string, unknown>
}

export type HotelOfferRow = {
  id: string
  created_at: string
  provider: string
  provider_offer_id: string
  rank: number
  hotel_name?: string | null
  city?: string | null
  area?: string | null
  check_in?: string | null
  check_out?: string | null
  nights?: number | null
  nightly_usd?: number | null
  total_usd?: number | null
  rating?: number | null
  currency?: string | null
  raw_payload: Record<string, unknown>
}

export type RunOffersData = {
  flight_offers: FlightOfferRow[]
  hotel_offers: HotelOfferRow[]
  booked: boolean
  booked_at?: string | null
  selected_flight_offer_id?: string | null
  selected_hotel_offer_id?: string | null
}

export async function getRunOffers(runId: string): Promise<RunOffersData> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Please log in to view trip offers.')
  }

  const resp = await fetch(`${API_URL}/runs/${runId}/offers`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as {
    flight_offers: Array<{
      id: string
      created_at: string
      provider: string
      provider_offer_id: string
      rank: number
      destination?: string | null
      route?: string | null
      depart_date?: string | null
      return_date?: string | null
      depart_time?: string | null
      arrive_time?: string | null
      carrier?: string | null
      stops?: number | null
      price_usd?: number | null
      currency?: string | null
      raw_payload: Record<string, unknown>
    }>
    booked: boolean
    booked_at?: string | null
    selected_flight_offer_id?: string | null
    selected_hotel_offer_id?: string | null
    hotel_offers: Array<{
      id: string
      created_at: string
      provider: string
      provider_offer_id: string
      rank: number
      hotel_name?: string | null
      city?: string | null
      area?: string | null
      check_in?: string | null
      check_out?: string | null
      nights?: number | null
      nightly_usd?: number | null
      total_usd?: number | null
      rating?: number | null
      currency?: string | null
      raw_payload: Record<string, unknown>
    }>
  }
}

export async function bookRun(
  runId: string,
  flightOfferId?: string | null,
  hotelOfferId?: string | null,
): Promise<{
  run_id: string
  booked: boolean
  booked_at?: string | null
  flight_offer_id: string | null
  hotel_offer_id: string | null
}> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Please log in to book a trip.')
  }

  const resp = await fetch(`${API_URL}/runs/${runId}/book`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      flight_offer_id: flightOfferId ?? null,
      hotel_offer_id: hotelOfferId ?? null,
    }),
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as {
    run_id: string
    booked: boolean
    booked_at?: string | null
    flight_offer_id: string | null
    hotel_offer_id: string | null
  }
}

export async function markCrossSellPrompted(runId: string): Promise<{
  run_id: string
  cross_sell_prompted: boolean
}> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Please log in to update trip state.')
  }

  const resp = await fetch(`${API_URL}/runs/${runId}/cross-sell-prompted`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as {
    run_id: string
    cross_sell_prompted: boolean
  }
}

export async function previewRun(params: {
  prompt: string
  mode?: BookingMode
  departDate?: string | null
  returnDate?: string | null
}): Promise<RunPreviewResponse> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Authentication required')
  }

  const body: Record<string, unknown> = {
    prompt: params.prompt,
    mode: params.mode ?? 'full',
  }
  if (params.departDate?.trim()) {
    body.depart_date = params.departDate.trim()
  }
  if (params.returnDate?.trim()) {
    body.return_date = params.returnDate.trim()
  }

  const resp = await fetch(`${API_URL}/runs/preview`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as RunPreviewResponse
}

export async function getUserPreferences(): Promise<UserPreferencesResponse> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Authentication required')
  }

  const resp = await fetch(`${API_URL}/users/me/preferences`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as UserPreferencesResponse
}

export async function updateHomeCity(homeCity: string | null): Promise<{ home_city: string | null }> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Authentication required')
  }

  const resp = await fetch(`${API_URL}/users/me/preferences`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      home_city: homeCity?.trim() ? homeCity.trim() : null,
    }),
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as { home_city: string | null }
}

export type ItineraryDayOption = {
  day: number
  theme: string
  morning: string
  afternoon: string
  evening: string
  food_recommendations: string[]
  practical_tips: string
  daily_budget: number
}

export type ItineraryOption = {
  id: string
  title: string
  pace: string
  theme: string
  summary: string
  highlights: string[]
  days: ItineraryDayOption[]
  estimated_daily_cost: number
}

export type SelectItineraryResponse = {
  run_id: string
  selected_itinerary_id: string
}

export type RefreshItineraryOptionsResponse = {
  run_id: string
  itinerary_options: ItineraryOption[]
  selected_itinerary_id: string
  refresh_count: number
  max_refreshes: number
  remaining_refreshes: number
}

export async function selectItineraryOption(
  runId: string,
  optionId: string,
): Promise<SelectItineraryResponse> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Authentication required')
  }

  const resp = await fetch(`${API_URL}/runs/${encodeURIComponent(runId)}/itinerary-selection`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ option_id: optionId }),
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as SelectItineraryResponse
}

export async function refreshItineraryOptions(
  runId: string,
): Promise<RefreshItineraryOptionsResponse> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Authentication required')
  }

  const resp = await fetch(`${API_URL}/runs/${encodeURIComponent(runId)}/itinerary-options/refresh`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as RefreshItineraryOptionsResponse
}

export type GuideSource = {
  title: string
  url: string
}

export type DestinationGuideData = {
  destination: string
  season: string
  month: number | null
  best_time_and_weather: string
  getting_around: string
  money: string
  safety_and_culture: string
  daily_costs: {
    budget: string
    mid: string
    high: string
  }
  local_tips: string[]
  visa: {
    summary: string
    verification_note: string
    requires_passport_country: boolean
    grounded: boolean
    sources: GuideSource[]
    generated_at: string
  }
  sources: GuideSource[]
  grounded: boolean
  grounding_label: string
  generated_at: string
  cached: boolean
}

export async function updatePassportCountry(
  passportCountry: string | null,
): Promise<{ passport_country: string | null }> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Authentication required')
  }

  const resp = await fetch(`${API_URL}/users/me/preferences`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      passport_country: passportCountry?.trim() ? passportCountry.trim() : null,
    }),
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as { passport_country: string | null }
}

export async function getDestinationGuide(params: {
  destination: string
  month?: number | string | null
  passport?: string | null
}): Promise<DestinationGuideData> {
  const token = await getAuthToken()
  if (!token) {
    throw new Error('Authentication required')
  }

  const qs = new URLSearchParams()
  qs.set('destination', params.destination)
  if (params.month !== undefined && params.month !== null && String(params.month).trim()) {
    qs.set('month', String(params.month).trim())
  }
  if (params.passport?.trim()) {
    qs.set('passport', params.passport.trim())
  }

  const resp = await fetch(`${API_URL}/destinations/guide?${qs.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiHttpError(resp.status, text)
  }

  return (await resp.json()) as DestinationGuideData
}
