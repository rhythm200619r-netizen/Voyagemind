import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'
import AgentEventFeed from '../components/AgentEventFeed'
import CrossSellModal from '../components/CrossSellModal'
import DestinationGuideCard from '../components/DestinationGuideCard'
import FullTripStepper, { type StepperStep } from '../components/FullTripStepper'
import {
  bookRun,
  createRun,
  CreateRunConflictError,
  getRun,
  getRunOffers,
  getUserPreferences,
  getUtcTodayIso,
  isBackendUnreachableError,
  markCrossSellPrompted,
  normalizeBookingMode,
  refreshItineraryOptions,
  selectItineraryOption,
  type BookingMode,
  type ItineraryOption,
  type RunOffersData,
} from '../lib/api'
import { detectCurrentCityLabel } from '../lib/nearestCity'
import { supabase, supabaseConfigError } from '../supabase'
import { formatBudgetDisplay, getItinerary, type AgentEvent } from '../lib/agentEvents'

type AgentRunRow = {
  id: string
  created_at: string
  prompt: string | Record<string, unknown>
  status: string
  metadata?: Record<string, unknown> | null
  booked: boolean
  booked_at: string | null
  selected_flight_offer_id: string | null
  selected_hotel_offer_id: string | null
}

type RunOffers = RunOffersData

type InsertPayload<T> = {
  new: T
}

const OFFLINE_BANNER_TEXT = 'Live services offline — viewing saved trip. Start the backend to book.'

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function formatErrorMessage(value: unknown) {
  if (value instanceof Error) return value.message
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function formatPrompt(prompt: AgentRunRow['prompt']) {
  if (typeof prompt === 'string') return prompt
  if (prompt && typeof prompt === 'object') {
    const record = prompt as Record<string, unknown>
    return (typeof record.prompt === 'string' && record.prompt) || (typeof record.text === 'string' && record.text) || JSON.stringify(record)
  }
  return String(prompt)
}

const agentDescriptions: Record<string, string> = {
  'Flight Negotiator': 'Searches and ranks flight options by price, duration, and comfort',
  'Accommodation Scout': 'Finds hotels and rentals matching your style and budget',
  'Local Itinerary Expert': 'Builds a day-by-day schedule with timing and logistics',
  'Budget Analyst': 'Monitors spend across all bookings against your total budget',
  Orchestrator: 'Coordinates the trip plan and combines all agent outputs',
  'Prompt Parser': 'Extracts trip details, dates, budget, and intent from your prompt',
  'run_started': 'Signals that planning has begun',
}

export default function TripDetailsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const params = useParams<{ runId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const runId = params.runId ?? ''

  const [run, setRun] = useState<AgentRunRow | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'not_found'>('loading')
  const [events, setEvents] = useState<AgentEvent[]>([])
  const [offers, setOffers] = useState<RunOffers | null>(null)
  const [offersError, setOffersError] = useState<string | null>(null)
  const [selectedFlightOfferId, setSelectedFlightOfferId] = useState<string | null>(null)
  const [selectedHotelOfferId, setSelectedHotelOfferId] = useState<string | null>(null)
  const [bookingError, setBookingError] = useState<string | null>(null)
  const [bookingMessage, setBookingMessage] = useState<string | null>(null)
  const [isBooking, setIsBooking] = useState(false)
  const [isCrossSellOpen, setIsCrossSellOpen] = useState(false)
  const [isCrossSellBusy, setIsCrossSellBusy] = useState(false)
  const [crossSellError, setCrossSellError] = useState<string | null>(null)
  const [isBackendOffline, setIsBackendOffline] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [addOriginInput, setAddOriginInput] = useState('')
  const [hasEditedAddOrigin, setHasEditedAddOrigin] = useState(false)
  const [addOriginDepartDate, setAddOriginDepartDate] = useState('')
  const [isCreatingOriginRun, setIsCreatingOriginRun] = useState(false)
  const [isLocatingOrigin, setIsLocatingOrigin] = useState(false)
  const [addOriginError, setAddOriginError] = useState<string | null>(null)
  const [isSelectingItinerary, setIsSelectingItinerary] = useState(false)
  const [isRefreshingItinerary, setIsRefreshingItinerary] = useState(false)
  const [itineraryActionError, setItineraryActionError] = useState<string | null>(null)
  const [forceGuideExpandSignal, setForceGuideExpandSignal] = useState(0)

  const channelRef = useRef<RealtimeChannel | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const canRead = supabaseConfigError === null && supabase !== null

  useEffect(() => {
    return () => {
      if (channelRef.current && supabase) {
        supabase.removeChannel(channelRef.current)
        channelRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [events.length])

  useEffect(() => {
    let cancelled = false
    let intervalId: number | undefined

    async function load() {
      if (!runId) {
        setLoadState('not_found')
        return
      }
      if (!canRead) {
        setError(supabaseConfigError ?? 'Supabase client is not configured')
        setLoadState('not_found')
        return
      }
      if (!user) {
        setRun(null)
        setEvents([])
        setLoadState('not_found')
        return
      }

      const sb = supabase
      if (!sb) {
        setError('Supabase client is not configured')
        setLoadState('not_found')
        return
      }

      setLoadState('loading')
      setError(null)
      setRun(null)
      setEvents([])
      setOffers(null)
      setOffersError(null)
      setSelectedFlightOfferId(null)
      setSelectedHotelOfferId(null)
      setBookingError(null)
      setBookingMessage(null)
      setIsCrossSellOpen(false)
      setIsCrossSellBusy(false)
      setCrossSellError(null)
      setIsBackendOffline(false)

      if (channelRef.current) {
        await sb.removeChannel(channelRef.current)
        channelRef.current = null
      }

      const upsertEvent = (next: AgentEvent) => {
        setEvents((prev) => {
          if (prev.some((event) => event.id === next.id)) return prev
          return [...prev, next]
        })
      }

      const fetchRunAndEvents = async (): Promise<{ run: AgentRunRow | null; offline: boolean }> => {
        let foundRun: AgentRunRow | null = null
        let usedFallback = false
        try {
          foundRun = (await getRun(runId)) as AgentRunRow
        } catch (runErr) {
          if (!isBackendUnreachableError(runErr)) {
            throw runErr
          }
          usedFallback = true
          const { data: sbRun, error: sbRunErr } = await sb
            .from('agent_runs')
            .select('*')
            .eq('id', runId)
            .eq('user_id', user.id)
            .maybeSingle()
          if (sbRunErr) throw sbRunErr
          foundRun = (sbRun as AgentRunRow | null) ?? null
        }

        if (cancelled) return { run: null, offline: usedFallback }
        setIsBackendOffline(usedFallback)
        setRun(foundRun)
        setLoadState(foundRun ? 'ready' : 'not_found')
        setSelectedFlightOfferId(foundRun?.selected_flight_offer_id ?? null)
        setSelectedHotelOfferId(foundRun?.selected_hotel_offer_id ?? null)
        if (!foundRun) {
          setEvents([])
          return { run: null, offline: usedFallback }
        }

        const { data: eventRows, error: eventErr } = await sb
          .from('agent_events')
          .select('*')
          .eq('run_id', runId)
          .order('id', { ascending: true })

        if (eventErr) throw eventErr

        for (const event of (eventRows as AgentEvent[]) ?? []) upsertEvent(event)
        return { run: foundRun, offline: usedFallback }
      }

      const fetchOffers = async (resolvedRun?: AgentRunRow | null, runOffline = false) => {
        try {
          const nextOffers = await getRunOffers(runId)
          if (cancelled) return
          setOffers(nextOffers)
          setOffersError(null)
          if (!runOffline) setIsBackendOffline(false)
        } catch (offerErr) {
          if (!isBackendUnreachableError(offerErr)) {
            if (cancelled) return
            setOffersError(offerErr instanceof Error ? offerErr.message : String(offerErr))
            setOffers({ flight_offers: [], hotel_offers: [], booked: false })
            return
          }
          setIsBackendOffline(true)
          try {
            const [flightsRes, hotelsRes] = await Promise.all([
              sb
                .from('flight_offers')
                .select(
                  'id,created_at,provider,provider_offer_id,rank,destination,route,depart_date,return_date,depart_time,arrive_time,carrier,stops,price_usd,currency,raw_payload',
                )
                .eq('run_id', runId)
                .eq('user_id', user.id)
                .order('rank', { ascending: true }),
              sb
                .from('hotel_offers')
                .select(
                  'id,created_at,provider,provider_offer_id,rank,hotel_name,city,area,check_in,check_out,nights,nightly_usd,total_usd,rating,currency,raw_payload',
                )
                .eq('run_id', runId)
                .eq('user_id', user.id)
                .order('rank', { ascending: true }),
            ])
            if (flightsRes.error) throw flightsRes.error
            if (hotelsRes.error) throw hotelsRes.error
            if (cancelled) return
            setOffers({
              flight_offers: (flightsRes.data ?? []) as RunOffers['flight_offers'],
              hotel_offers: (hotelsRes.data ?? []) as RunOffers['hotel_offers'],
              booked: Boolean(resolvedRun?.booked),
              booked_at: resolvedRun?.booked_at ?? null,
              selected_flight_offer_id: resolvedRun?.selected_flight_offer_id ?? null,
              selected_hotel_offer_id: resolvedRun?.selected_hotel_offer_id ?? null,
            })
            setOffersError(null)
          } catch {
            if (cancelled) return
            setOffersError(offerErr instanceof Error ? offerErr.message : String(offerErr))
            setOffers({ flight_offers: [], hotel_offers: [], booked: false })
          }
        }
      }

      try {
        const runLookup = await sb
          .from('agent_runs')
          .select('id')
          .eq('id', runId)
          .eq('user_id', user.id)
          .limit(1)

        if (runLookup.error) throw runLookup.error
        if (!runLookup.data?.length) {
          setRun(null)
          setEvents([])
          setLoadState('not_found')
          return
        }

        const channel = sb
          .channel(`agent-events-${runId}`)
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'agent_events',
              filter: `run_id=eq.${runId}`,
            },
            (payload: InsertPayload<AgentEvent>) => upsertEvent(payload.new),
          )
          .subscribe()

        channelRef.current = channel

        await new Promise<void>((resolve) => {
          const timeout = window.setTimeout(() => resolve(), 1200)
          channel.subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              window.clearTimeout(timeout)
              resolve()
            }
          })
        })

        const initialResult = await fetchRunAndEvents()
        await fetchOffers(initialResult.run, initialResult.offline)

        intervalId = window.setInterval(async () => {
          if (cancelled) return
          try {
            const polledResult = await fetchRunAndEvents()
            await fetchOffers(polledResult.run, polledResult.offline)
            const latestStatus = (await sb.from('agent_runs').select('status').eq('id', runId).limit(1)).data?.[0]
              ?.status as string | undefined
            if (latestStatus && latestStatus !== 'running' && latestStatus !== 'queued') {
              if (intervalId) window.clearInterval(intervalId)
            }
          } catch {
            // Ignore transient network issues.
          }
        }, 1200)
      } catch (e) {
        setError(formatErrorMessage(e))
        setLoadState((prev) => (prev === 'ready' ? 'ready' : 'not_found'))
      }
    }

    void load()

    return () => {
      cancelled = true
      if (intervalId) window.clearInterval(intervalId)
    }
  }, [canRead, runId, user])

  const isBooked = Boolean(run?.booked)
  const bookingMode: BookingMode = normalizeBookingMode(run?.metadata?.mode)
  const isFullStepperMode = Boolean(run && bookingMode === 'full' && !isBooked)
  const isRunInProgress = Boolean(run && (run.status === 'running' || run.status === 'queued'))
  const showFlights = bookingMode !== 'stays'
  const showHotels = bookingMode !== 'flights'

  const rawStepParam = searchParams.get('step')
  const urlFlightParam = asNonEmptyString(searchParams.get('flight'))
  const urlHotelParam = asNonEmptyString(searchParams.get('hotel'))
  const urlItinParam = asNonEmptyString(searchParams.get('itin'))

  const rawMetadataOptions = run?.metadata?.itinerary_options
  const itineraryOptions: ItineraryOption[] = Array.isArray(rawMetadataOptions)
    ? (rawMetadataOptions.filter(
        (opt): opt is ItineraryOption =>
          Boolean(opt && typeof opt === 'object' && typeof (opt as ItineraryOption).id === 'string'),
      ))
    : []
  const metadataSelectedItinId = asNonEmptyString(run?.metadata?.selected_itinerary_id)
  const itineraryRefreshCount =
    typeof run?.metadata?.itinerary_refresh_count === 'number' && Number.isFinite(run.metadata.itinerary_refresh_count)
      ? Math.max(0, Math.floor(run.metadata.itinerary_refresh_count))
      : 0
  const itineraryGenError = asNonEmptyString(run?.metadata?.itinerary_generation_error)
  const isItineraryDegraded = Boolean(
    run?.metadata?.itinerary_is_degraded ||
      itineraryGenError ||
      (!isRunInProgress && itineraryOptions.length === 1),
  )
  const rawBookedItinerary = run?.metadata?.booked_itinerary
  const bookedItineraryOption: ItineraryOption | null =
    rawBookedItinerary && typeof rawBookedItinerary === 'object' && typeof (rawBookedItinerary as ItineraryOption).id === 'string'
      ? (rawBookedItinerary as ItineraryOption)
      : itineraryOptions.find((opt) => opt.id === metadataSelectedItinId) ?? null

  const hasItineraryStep = Boolean(bookingMode === 'full' && (itineraryOptions.length > 0 || isRunInProgress))

  const urlMatchedFlightOffer =
    isFullStepperMode && urlFlightParam
      ? offers?.flight_offers.find((offer) => offer.id === urlFlightParam) ?? null
      : null
  const urlMatchedHotelOffer =
    isFullStepperMode && urlHotelParam
      ? offers?.hotel_offers.find((offer) => offer.id === urlHotelParam) ?? null
      : null
  const urlMatchedItineraryOption =
    isFullStepperMode && urlItinParam
      ? itineraryOptions.find((opt) => opt.id === urlItinParam) ?? null
      : null

  const effectiveFlightOfferId = isFullStepperMode ? (urlMatchedFlightOffer?.id ?? null) : selectedFlightOfferId
  const effectiveHotelOfferId = isFullStepperMode ? (urlMatchedHotelOffer?.id ?? null) : selectedHotelOfferId

  const hasRequiredSelections =
    (!showFlights || Boolean(effectiveFlightOfferId)) && (!showHotels || Boolean(effectiveHotelOfferId))
  const selectedFlightOffer = isFullStepperMode
    ? urlMatchedFlightOffer
    : offers?.flight_offers.find((offer) => offer.id === selectedFlightOfferId) ?? null
  const selectedHotelOffer = isFullStepperMode
    ? urlMatchedHotelOffer
    : offers?.hotel_offers.find((offer) => offer.id === selectedHotelOfferId) ?? null
  const selectedItineraryOption = isFullStepperMode ? urlMatchedItineraryOption : bookedItineraryOption

  const stepperFlightReady = Boolean(offers && offers.flight_offers.length > 0 && selectedFlightOffer)
  const stepperHotelReady = Boolean(offers && offers.hotel_offers.length > 0 && selectedHotelOffer)
  const stepperItinReady = Boolean(itineraryOptions.length > 0 && selectedItineraryOption)
  const parsedRequestedStep: StepperStep =
    rawStepParam === '4' && hasItineraryStep
      ? 4
      : rawStepParam === '3'
        ? 3
        : rawStepParam === '2'
          ? 2
          : 1
  const stepperActiveStep: StepperStep = hasItineraryStep
    ? parsedRequestedStep === 4 && stepperFlightReady && stepperHotelReady && stepperItinReady
      ? 4
      : parsedRequestedStep >= 3 && stepperFlightReady && stepperHotelReady
        ? 3
        : parsedRequestedStep >= 2 && stepperFlightReady
          ? 2
          : 1
    : parsedRequestedStep === 3 && stepperFlightReady && stepperHotelReady
      ? 3
      : parsedRequestedStep >= 2 && stepperFlightReady
        ? 2
        : 1

  const updateStepperParams = useCallback(
    (
      next: { step?: StepperStep; flight?: string | null; hotel?: string | null; itin?: string | null },
      options?: { pushHistory?: boolean },
    ) => {
      setSearchParams(
        (prev) => {
          const nextParams = new URLSearchParams(prev)
          if (next.step !== undefined) {
            nextParams.set('step', String(next.step))
          }
          if (next.flight !== undefined) {
            if (next.flight) nextParams.set('flight', next.flight)
            else nextParams.delete('flight')
          }
          if (next.hotel !== undefined) {
            if (next.hotel) nextParams.set('hotel', next.hotel)
            else nextParams.delete('hotel')
          }
          if (next.itin !== undefined) {
            if (next.itin) nextParams.set('itin', next.itin)
            else nextParams.delete('itin')
          }
          return nextParams
        },
        { replace: !options?.pushHistory },
      )
    },
    [setSearchParams],
  )

  useEffect(() => {
    if (!isFullStepperMode || !offers || isRunInProgress) return

    const hasFlightList = offers.flight_offers.length > 0
    const hasHotelList = offers.hotel_offers.length > 0
    const hasItinList = itineraryOptions.length > 0

    const validFlight = hasFlightList
      ? offers.flight_offers.some((offer) => offer.id === urlFlightParam)
        ? urlFlightParam
        : null
      : urlFlightParam

    const validHotel = hasHotelList
      ? offers.hotel_offers.some((offer) => offer.id === urlHotelParam)
        ? urlHotelParam
        : null
      : urlHotelParam

    const validItin = hasItinList
      ? urlItinParam
        ? itineraryOptions.some((opt) => opt.id === urlItinParam)
          ? urlItinParam
          : null
        : metadataSelectedItinId && itineraryOptions.some((opt) => opt.id === metadataSelectedItinId)
          ? metadataSelectedItinId
          : itineraryOptions[0].id
      : urlItinParam

    const flightReady = hasFlightList && Boolean(validFlight)
    const hotelReady = hasHotelList && Boolean(validHotel)
    const itinReady = !hasItineraryStep || (hasItinList && Boolean(validItin))

    const earliestIncomplete: StepperStep = !flightReady
      ? 1
      : !hotelReady
        ? 2
        : hasItineraryStep && !itinReady
          ? 3
          : hasItineraryStep
            ? 3
            : 3

    const parsedStep: StepperStep | null =
      rawStepParam === '1'
        ? 1
        : rawStepParam === '2'
          ? 2
          : rawStepParam === '3'
            ? 3
            : rawStepParam === '4' && hasItineraryStep
              ? 4
              : null

    const isStepReachable = hasItineraryStep
      ? parsedStep === 1 ||
        (parsedStep === 2 && flightReady) ||
        (parsedStep === 3 && flightReady && hotelReady) ||
        (parsedStep === 4 && flightReady && hotelReady && itinReady)
      : parsedStep === 1 || (parsedStep === 2 && flightReady) || (parsedStep === 3 && flightReady && hotelReady)

    const flightWasDropped = Boolean(urlFlightParam && !validFlight)
    const hotelWasDropped = Boolean(urlHotelParam && !validHotel)
    const itinWasDropped = Boolean(urlItinParam && !validItin)

    const targetStep: StepperStep =
      parsedStep !== null &&
      isStepReachable &&
      !flightWasDropped &&
      !(parsedStep >= 3 && hotelWasDropped) &&
      !(parsedStep === 4 && itinWasDropped)
        ? parsedStep
        : earliestIncomplete

    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('step', String(targetStep))
    if (validFlight) nextParams.set('flight', validFlight)
    else nextParams.delete('flight')
    if (validHotel) nextParams.set('hotel', validHotel)
    else nextParams.delete('hotel')
    if (hasItineraryStep && validItin) nextParams.set('itin', validItin)
    else if (hasItinList && !validItin) nextParams.delete('itin')

    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true })
    }
  }, [
    hasItineraryStep,
    isFullStepperMode,
    isRunInProgress,
    itineraryOptions,
    metadataSelectedItinId,
    offers,
    rawStepParam,
    searchParams,
    setSearchParams,
    urlFlightParam,
    urlHotelParam,
    urlItinParam,
  ])

  const profilingEvent = [...events].reverse().find((ev) => ev.event_type === 'profiling_complete' && ev.payload)
  const profilingPayload = profilingEvent?.payload as Record<string, unknown> | undefined
  const profilingDates =
    profilingPayload?.dates && typeof profilingPayload.dates === 'object'
      ? (profilingPayload.dates as Record<string, unknown>)
      : undefined
  const resultEvent = [...events].reverse().find((ev) => ev.event_type === 'result' && ev.payload)
  const resultPayload = resultEvent?.payload as Record<string, unknown> | undefined
  const itineraryEvent = [...events].reverse().find((ev) => ev.event_type === 'itinerary_drafted' && ev.payload)
  const planningEvent = [...events].reverse().find((ev) => ev.event_type === 'planning_complete')

  const crossSellDestination =
    asNonEmptyString(profilingPayload?.destination) ??
    asNonEmptyString(selectedFlightOffer?.destination) ??
    asNonEmptyString(selectedHotelOffer?.city) ??
    asNonEmptyString(resultPayload?.destination) ??
    asNonEmptyString(offers?.flight_offers[0]?.destination) ??
    asNonEmptyString(offers?.hotel_offers[0]?.city)

  const crossSellDepartDate =
    asNonEmptyString(profilingDates?.depart) ??
    asNonEmptyString(profilingDates?.check_in) ??
    asNonEmptyString(selectedFlightOffer?.depart_date) ??
    asNonEmptyString(selectedHotelOffer?.check_in) ??
    asNonEmptyString(offers?.flight_offers[0]?.depart_date) ??
    asNonEmptyString(offers?.hotel_offers[0]?.check_in)

  const crossSellReturnDate =
    asNonEmptyString(profilingDates?.return) ??
    asNonEmptyString(profilingDates?.check_out) ??
    asNonEmptyString(selectedFlightOffer?.return_date) ??
    asNonEmptyString(selectedHotelOffer?.check_out) ??
    asNonEmptyString(offers?.flight_offers[0]?.return_date) ??
    asNonEmptyString(offers?.hotel_offers[0]?.check_out)

  const rawTravelers = profilingPayload?.travelers
  const crossSellTravelers =
    typeof rawTravelers === 'number' && Number.isFinite(rawTravelers) && rawTravelers >= 1
      ? Math.round(rawTravelers)
      : 1

  const crossSellDateSummary = [
    crossSellDepartDate && crossSellReturnDate
      ? `${crossSellDepartDate} → ${crossSellReturnDate}`
      : crossSellDepartDate
        ? `Check-in ${crossSellDepartDate}`
        : null,
    `${crossSellTravelers} ${bookingMode === 'flights' ? 'guest' : 'traveler'}${crossSellTravelers === 1 ? '' : 's'}`,
  ]
    .filter(Boolean)
    .join(' · ')

  const isOriginMissing = Boolean(
    run &&
      !isBooked &&
      !isRunInProgress &&
      !isBackendOffline &&
      (bookingMode === 'flights' || bookingMode === 'full') &&
      !asNonEmptyString(profilingPayload?.origin) &&
      !asNonEmptyString(run.metadata?.origin) &&
      offers &&
      offers.flight_offers.length > 0 &&
      offers.flight_offers.some((offer) => {
        const p = offer.raw_payload as Record<string, unknown>
        const routeLower = (offer.route ?? '').toLowerCase()
        const isEst =
          offer.provider === 'estimated' ||
          offer.provider_offer_id.startsWith('estimated-') ||
          p.is_estimated === true
        const pOrigin = asNonEmptyString(p.origin)
        return isEst && (routeLower.includes('origin not specified') || pOrigin === 'Origin TBD' || !pOrigin)
      }),
  )

  const utcToday = getUtcTodayIso()
  const validExistingDepart =
    crossSellDepartDate && crossSellDepartDate >= utcToday ? crossSellDepartDate : ''
  const validExistingReturn =
    crossSellReturnDate && validExistingDepart && crossSellReturnDate >= validExistingDepart
      ? crossSellReturnDate
      : undefined
  const effectiveAddOriginDepart = addOriginDepartDate.trim() || validExistingDepart

  useEffect(() => {
    if (!isOriginMissing || !user || hasEditedAddOrigin) return
    let active = true
    void getUserPreferences()
      .then((res) => {
        if (!active) return
        const fetched = res.home_city?.trim() || ''
        if (fetched) {
          setAddOriginInput((prev) => (prev.trim() ? prev : fetched))
        }
      })
      .catch(() => {
        // Leave input blank for manual entry.
      })
    return () => {
      active = false
    }
  }, [isOriginMissing, user, hasEditedAddOrigin])

  async function handleLocateForAddOrigin() {
    setIsLocatingOrigin(true)
    setAddOriginError(null)
    try {
      const label = await detectCurrentCityLabel()
      setHasEditedAddOrigin(true)
      setAddOriginInput(label)
    } catch (err) {
      setAddOriginError(
        err instanceof Error ? err.message : 'Unable to detect your location. Enter a city manually.',
      )
    } finally {
      setIsLocatingOrigin(false)
    }
  }

  async function handleCreateOriginRun() {
    if (!run || isCreatingOriginRun) return
    const cleanOrigin = addOriginInput.trim()
    if (!cleanOrigin) {
      setAddOriginError('Please enter a departure city or airport.')
      return
    }
    setIsCreatingOriginRun(true)
    setAddOriginError(null)
    try {
      const persona = asNonEmptyString((run as Record<string, unknown>).orchestrator_persona)
      const created = await createRun(
        formatPrompt(run.prompt),
        null,
        persona,
        bookingMode,
        {
          origin: cleanOrigin,
          departDate: effectiveAddOriginDepart || undefined,
          returnDate: validExistingReturn,
        },
      )
      navigate(`/trips/${created.run_id}`)
    } catch (err) {
      setAddOriginError(formatErrorMessage(err))
    } finally {
      setIsCreatingOriginRun(false)
    }
  }

  const budgetEvent = [...events]
    .reverse()
    .find(
      (ev) =>
        ev.payload &&
        (typeof ev.payload.budget_amount === 'number' ||
          typeof ev.payload.budget_usd === 'number' ||
          typeof ev.payload.budget === 'number'),
    )
  const budgetUsd =
    typeof budgetEvent?.payload?.budget_usd === 'number'
      ? budgetEvent.payload.budget_usd
      : typeof budgetEvent?.payload?.budget === 'number'
        ? budgetEvent.payload.budget
        : typeof resultPayload?.budget_usd === 'number'
          ? resultPayload.budget_usd
          : typeof resultPayload?.budget === 'number'
            ? resultPayload.budget
            : null

  const itinerarySummary =
    getItinerary(resultPayload) ?? getItinerary(itineraryEvent?.payload as Record<string, unknown> | undefined)
  const planSummary =
    asNonEmptyString(resultPayload?.plan_summary) ?? asNonEmptyString(planningEvent?.content)

  const budgetDisplay = budgetEvent?.payload
    ? formatBudgetDisplay({
        budgetUsd:
          typeof budgetEvent.payload.budget_usd === 'number'
            ? budgetEvent.payload.budget_usd
            : typeof budgetEvent.payload.budget === 'number'
              ? budgetEvent.payload.budget
              : null,
        budgetAmount: typeof budgetEvent.payload.budget_amount === 'number' ? budgetEvent.payload.budget_amount : null,
        budgetCurrency: typeof budgetEvent.payload.budget_currency === 'string' ? budgetEvent.payload.budget_currency : null,
      })
    : null

  async function handleBookTrip() {
    if (!run || isBackendOffline) return
    if (!hasRequiredSelections) {
      setBookingError(
        bookingMode === 'flights'
          ? 'Select a flight before booking.'
          : bookingMode === 'stays'
            ? 'Select a stay before booking.'
            : 'Select one flight and one hotel before booking.',
      )
      return
    }

    setIsBooking(true)
    setBookingError(null)
    setBookingMessage(null)

    try {
      const result = await bookRun(
        runId,
        showFlights ? effectiveFlightOfferId : null,
        showHotels ? effectiveHotelOfferId : null,
      )
      const chosenItinOption =
        isFullStepperMode && selectedItineraryOption
          ? selectedItineraryOption
          : itineraryOptions.find((o) => o.id === metadataSelectedItinId) ?? itineraryOptions[0] ?? null

      setRun((prev) =>
        prev
          ? {
              ...prev,
              booked: true,
              booked_at: result.booked_at ?? prev.booked_at,
              selected_flight_offer_id: result.flight_offer_id,
              selected_hotel_offer_id: result.hotel_offer_id,
              metadata: chosenItinOption
                ? {
                    ...(prev.metadata ?? {}),
                    selected_itinerary_id: chosenItinOption.id,
                    booked_itinerary: chosenItinOption,
                  }
                : prev.metadata,
            }
          : prev,
      )
      setOffers((prev) =>
        prev
          ? {
              ...prev,
              booked: true,
              booked_at: result.booked_at ?? prev.booked_at,
              selected_flight_offer_id: result.flight_offer_id,
              selected_hotel_offer_id: result.hotel_offer_id,
            }
          : prev,
      )
      setSelectedFlightOfferId(result.flight_offer_id)
      setSelectedHotelOfferId(result.hotel_offer_id)
      if (isFullStepperMode) {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev)
            next.delete('step')
            next.delete('flight')
            next.delete('hotel')
            next.delete('itin')
            return next
          },
          { replace: true },
        )
      }
      setBookingMessage('Trip booked successfully. My Trips will now show this booking only.')

      const alreadyPrompted = Boolean(run.metadata?.cross_sell_prompted)
      const alreadyLinked = Boolean(
        asNonEmptyString(run.metadata?.linked_run_id) || asNonEmptyString(run.metadata?.parent_run_id),
      )
      if ((bookingMode === 'flights' || bookingMode === 'stays') && !alreadyPrompted && !alreadyLinked) {
        setCrossSellError(null)
        setIsCrossSellOpen(true)
      }
    } catch (e) {
      setBookingError(formatErrorMessage(e))
    } finally {
      setIsBooking(false)
    }
  }

  const handleSelectItinerary = useCallback(
    async (optionId: string) => {
      if (!run || isSelectingItinerary || isRefreshingItinerary || isBackendOffline) return
      setIsSelectingItinerary(true)
      setItineraryActionError(null)
      try {
        const res = await selectItineraryOption(runId, optionId)
        setRun((prev) =>
          prev
            ? {
                ...prev,
                metadata: { ...(prev.metadata ?? {}), selected_itinerary_id: res.selected_itinerary_id },
              }
            : prev,
        )
        updateStepperParams({ itin: res.selected_itinerary_id })
      } catch (err) {
        setItineraryActionError(formatErrorMessage(err))
      } finally {
        setIsSelectingItinerary(false)
      }
    },
    [isBackendOffline, isRefreshingItinerary, isSelectingItinerary, run, runId, updateStepperParams],
  )

  const handleRefreshItinerary = useCallback(async () => {
    if (!run || isSelectingItinerary || isRefreshingItinerary || isBackendOffline) return
    setIsRefreshingItinerary(true)
    setItineraryActionError(null)
    try {
      const res = await refreshItineraryOptions(runId)
      setRun((prev) =>
        prev
          ? {
              ...prev,
              metadata: {
                ...(prev.metadata ?? {}),
                itinerary_options: res.itinerary_options,
                selected_itinerary_id: res.selected_itinerary_id,
                itinerary_refresh_count: res.refresh_count,
                itinerary_is_degraded: false,
                itinerary_generation_error: null,
              },
            }
          : prev,
      )
      updateStepperParams({ itin: res.selected_itinerary_id })
    } catch (err) {
      setItineraryActionError(formatErrorMessage(err))
    } finally {
      setIsRefreshingItinerary(false)
    }
  }, [isBackendOffline, isRefreshingItinerary, isSelectingItinerary, run, runId, updateStepperParams])

  const handleDismissCrossSell = useCallback(async () => {
    if (!run || isCrossSellBusy) return
    setIsCrossSellBusy(true)
    setCrossSellError(null)
    try {
      await markCrossSellPrompted(runId)
      setRun((prev) =>
        prev
          ? {
              ...prev,
              metadata: { ...(prev.metadata ?? {}), cross_sell_prompted: true },
            }
          : prev,
      )
      setIsCrossSellOpen(false)
    } catch (e) {
      setCrossSellError(formatErrorMessage(e))
    } finally {
      setIsCrossSellBusy(false)
    }
  }, [isCrossSellBusy, run, runId])

  const handleAcceptCrossSell = useCallback(async () => {
    if (!run || isCrossSellBusy) return

    const existingLinkedId = asNonEmptyString(run.metadata?.linked_run_id)
    if (existingLinkedId) {
      setIsCrossSellOpen(false)
      navigate(`/trips/${existingLinkedId}`)
      return
    }

    setIsCrossSellBusy(true)
    setCrossSellError(null)

    try {
      if (bookingMode === 'flights') {
        if (crossSellDestination && crossSellDepartDate && crossSellReturnDate) {
          const staysPrompt = `Find stays in ${crossSellDestination} check-in ${crossSellDepartDate} check-out ${crossSellReturnDate} for ${crossSellTravelers} guests`
          const created = await createRun(staysPrompt, null, null, 'stays', { parentRunId: runId })
          setRun((prev) =>
            prev
              ? {
                  ...prev,
                  metadata: {
                    ...(prev.metadata ?? {}),
                    linked_run_id: created.run_id,
                    cross_sell_prompted: true,
                  },
                }
              : prev,
          )
          setIsCrossSellOpen(false)
          navigate(`/trips/${created.run_id}`)
          return
        }

        await markCrossSellPrompted(runId)
        setRun((prev) =>
          prev
            ? {
                ...prev,
                metadata: { ...(prev.metadata ?? {}), cross_sell_prompted: true },
              }
            : prev,
        )
        setIsCrossSellOpen(false)
        navigate('/stays', {
          state: {
            to: crossSellDestination ?? '',
            checkIn: crossSellDepartDate ?? '',
            travelers: crossSellTravelers,
            parentRunId: runId,
          },
        })
        return
      }

      if (bookingMode === 'stays') {
        await markCrossSellPrompted(runId)
        setRun((prev) =>
          prev
            ? {
                ...prev,
                metadata: { ...(prev.metadata ?? {}), cross_sell_prompted: true },
              }
            : prev,
        )
        setIsCrossSellOpen(false)
        navigate('/flights', {
          state: {
            to: crossSellDestination ?? '',
            departDate: crossSellDepartDate ?? '',
            returnDate: crossSellReturnDate ?? '',
            travelers: crossSellTravelers,
            parentRunId: runId,
          },
        })
      }
    } catch (e) {
      if (e instanceof CreateRunConflictError) {
        setRun((prev) =>
          prev
            ? {
                ...prev,
                metadata: {
                  ...(prev.metadata ?? {}),
                  linked_run_id: e.linkedRunId,
                  cross_sell_prompted: true,
                },
              }
            : prev,
        )
        setIsCrossSellOpen(false)
        navigate(`/trips/${e.linkedRunId}`)
        return
      }
      setCrossSellError(formatErrorMessage(e))
    } finally {
      setIsCrossSellBusy(false)
    }
  }, [
    bookingMode,
    crossSellDepartDate,
    crossSellDestination,
    crossSellReturnDate,
    crossSellTravelers,
    isCrossSellBusy,
    navigate,
    run,
    runId,
  ])

  function renderFlightCard(offer: RunOffers['flight_offers'][number]) {
    const payload = offer.raw_payload as Record<string, unknown>
    const carrier = offer.carrier ?? String(payload.carrier ?? offer.provider_offer_id)
    const rawRoute = offer.route ?? String(payload.route ?? 'Flight option')
    const route = rawRoute.replace(/\s*->\s*/g, ' → ')
    const isEstimated =
      offer.provider === 'estimated' ||
      offer.provider_offer_id.startsWith('estimated-') ||
      payload.is_estimated === true ||
      (offer.provider === 'mock' && !offer.provider_offer_id.startsWith('sky-flight-'))
    const price = offer.price_usd ?? Number(payload.price_usd ?? NaN)
    const currency = offer.currency ?? 'USD'
    const stopsText = typeof offer.stops === 'number' ? `${offer.stops} stop${offer.stops === 1 ? '' : 's'}` : null
    const timeText = offer.depart_time && offer.arrive_time ? `${offer.depart_time} - ${offer.arrive_time}` : null
    const selected = effectiveFlightOfferId === offer.id
    const disabled = isBooked

    return (
      <button
        key={offer.id}
        type="button"
        disabled={disabled}
        aria-pressed={selected}
        onClick={() => {
          if (isFullStepperMode) {
            updateStepperParams({ step: stepperActiveStep, flight: offer.id })
          } else {
            setSelectedFlightOfferId(offer.id)
          }
          setBookingError(null)
          setBookingMessage(null)
        }}
        className={`rounded-2xl border p-4 text-left transition ${
          selected
            ? 'border-blue-600 bg-blue-50/75 shadow-sm dark:border-blue-400 dark:bg-blue-500/15'
            : 'border-[var(--surface-border)] bg-[var(--surface-soft)] hover:border-blue-400/50'
        } ${disabled ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[color:var(--page-text)]">{carrier}</div>
            <div className="mt-1 font-mono text-xs text-[color:var(--body-muted)]">{route}</div>
          </div>
          <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
            <span
              className={`h-2.5 w-2.5 rounded-full border ${
                selected ? 'border-blue-600 bg-blue-600 dark:border-blue-400 dark:bg-blue-400' : 'border-slate-400 bg-transparent dark:border-slate-500'
              }`}
            />
            {selected ? 'Selected' : 'Select'}
          </div>
        </div>
        {isEstimated ? (
          <div className="mt-2 inline-flex rounded-full border border-amber-400/40 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-amber-700 dark:text-amber-300">
            Estimated — live prices unavailable
          </div>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-[color:var(--body-muted)]">
          {timeText ? <span>{timeText}</span> : null}
          {offer.depart_date ? <span>{offer.depart_date}</span> : null}
          {stopsText ? <span>{stopsText}</span> : null}
        </div>
        <div className="mt-2 font-mono text-sm font-semibold text-[color:var(--page-text)]">
          {Number.isFinite(price) ? `$${price} ${currency}` : 'Price unavailable'}
        </div>
      </button>
    )
  }

  function renderHotelCard(offer: RunOffers['hotel_offers'][number]) {
    const payload = offer.raw_payload as Record<string, unknown>
    const name = offer.hotel_name ?? String(payload.name ?? offer.provider_offer_id)
    const area = offer.area ?? String(payload.area ?? 'Stay option')
    const isEstimated =
      offer.provider === 'estimated' ||
      offer.provider_offer_id.startsWith('estimated-') ||
      payload.is_estimated === true ||
      (offer.provider === 'mock' && !offer.provider_offer_id.startsWith('booking-hotel-'))
    const total = offer.total_usd ?? Number(payload.total_usd ?? NaN)
    const nightly = offer.nightly_usd ?? Number(payload.nightly_usd ?? NaN)
    const nightsText = typeof offer.nights === 'number' && offer.nights > 0 ? `${offer.nights} night${offer.nights === 1 ? '' : 's'}` : null
    const ratingText = typeof offer.rating === 'number' ? `Rating ${offer.rating.toFixed(1)}` : null
    const currency = offer.currency ?? 'USD'
    const selected = effectiveHotelOfferId === offer.id
    const disabled = isBooked

    return (
      <button
        key={offer.id}
        type="button"
        disabled={disabled}
        aria-pressed={selected}
        onClick={() => {
          if (isFullStepperMode) {
            updateStepperParams({ step: stepperActiveStep, hotel: offer.id })
          } else {
            setSelectedHotelOfferId(offer.id)
          }
          setBookingError(null)
          setBookingMessage(null)
        }}
        className={`rounded-2xl border p-4 text-left transition ${
          selected
            ? 'border-blue-600 bg-blue-50/75 shadow-sm dark:border-blue-400 dark:bg-blue-500/15'
            : 'border-[var(--surface-border)] bg-[var(--surface-soft)] hover:border-blue-400/50'
        } ${disabled ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[color:var(--page-text)]">{name}</div>
            <div className="mt-1 text-xs text-[color:var(--body-muted)]">{area}</div>
          </div>
          <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
            <span
              className={`h-2.5 w-2.5 rounded-full border ${
                selected ? 'border-blue-600 bg-blue-600 dark:border-blue-400 dark:bg-blue-400' : 'border-slate-400 bg-transparent dark:border-slate-500'
              }`}
            />
            {selected ? 'Selected' : 'Select'}
          </div>
        </div>
        {isEstimated ? (
          <div className="mt-2 inline-flex rounded-full border border-amber-400/40 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-amber-700 dark:text-amber-300">
            Estimated — live prices unavailable
          </div>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-[color:var(--body-muted)]">
          {nightsText ? <span>{nightsText}</span> : null}
          {ratingText ? <span>{ratingText}</span> : null}
          {offer.check_in && offer.check_out ? <span>{offer.check_in} - {offer.check_out}</span> : null}
        </div>
        <div className="mt-2 font-mono text-sm font-semibold text-[color:var(--page-text)]">
          {Number.isFinite(total) ? `$${total} ${currency} total` : 'Total unavailable'}
          {Number.isFinite(nightly) ? ` · $${nightly}/night` : ''}
        </div>
      </button>
    )
  }

  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.24em] text-blue-600 dark:text-blue-400">
              Trip Manifest
            </div>
            <h1 className="display mt-1 text-3xl font-bold text-[color:var(--page-text)]">Your trip plan</h1>
          </div>
          <Link
            to="/my-trips"
            className="text-sm font-semibold text-blue-600 underline decoration-blue-600/30 underline-offset-4 transition hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
          >
            My Trips
          </Link>
        </div>
        <div className="text-sm text-[color:var(--body-muted)]">
          {!run
            ? loadState === 'loading'
              ? 'Loading trip details...'
              : 'Trip details unavailable.'
            : bookingMode === 'flights'
              ? 'Compare flight options and lock your booking.'
              : bookingMode === 'stays'
                ? 'Review the itinerary, compare stay options, and lock your booking.'
                : 'Review the itinerary, compare options, and lock your booking.'}
        </div>
      </section>

      {error ? <div className="vm-alert-error p-3 text-sm">{error}</div> : null}

      {isBackendOffline && run ? (
        <div
          role="status"
          className="rounded-2xl border border-amber-400/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:border-amber-400/35 dark:text-amber-200"
        >
          {OFFLINE_BANNER_TEXT}
        </div>
      ) : null}

      <section className="theme-surface-strong grid gap-3 rounded-3xl border p-5 shadow-[0_12px_32px_rgba(15,23,42,0.06)] transition hover:border-blue-400/40 dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
        {loadState === 'loading' && !run ? (
          <div className="grid gap-2.5 animate-pulse" aria-label="Loading trip request">
            <div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-3 w-1/2 rounded bg-slate-200 dark:bg-slate-700" />
          </div>
        ) : run ? (
          <>
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
              Trip request
            </div>
            <div className="whitespace-pre-wrap text-sm text-[color:var(--page-text)]">{formatPrompt(run.prompt)}</div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-[color:var(--body-muted)]">
              <span>{new Date(run.created_at).toLocaleString()}</span>
              <span>{run.status === 'completed' ? 'Plan ready' : run.status === 'failed' ? 'Needs attention' : 'Preparing plan'}</span>
              {budgetDisplay ? <span>Budget: {budgetDisplay}</span> : null}
            </div>
          </>
        ) : (
          <div className="text-sm text-[color:var(--body-muted)]">Trip not found (or not readable).</div>
        )}
      </section>

      {run ? (
        <details className="theme-surface-strong rounded-3xl border shadow-[0_10px_28px_rgba(15,23,42,0.05)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.25)]">
          <summary className="cursor-pointer list-none p-5 text-sm font-semibold text-[color:var(--page-text)]">
            Planning progress
            <span className="ml-3 font-mono text-xs font-normal text-[color:var(--body-muted)]">
              {run.status === 'running' || run.status === 'queued' ? 'Preparing now' : 'View preparation steps'}
            </span>
          </summary>

          <div className="border-t border-[var(--surface-border)] p-5">
            <AgentEventFeed
              events={events}
              isStreaming={Boolean(run.status === 'running' || run.status === 'queued')}
              agentDescriptions={agentDescriptions}
            />
            <div ref={bottomRef} />
          </div>
        </details>
      ) : null}

      {loadState === 'loading' && !run ? (
        <section
          aria-label="Loading trip options"
          className="theme-surface-strong grid gap-4 rounded-3xl border p-5 shadow-[0_12px_32px_rgba(15,23,42,0.06)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)] animate-pulse"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="h-5 w-44 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-3 w-36 rounded bg-slate-200 dark:bg-slate-700" />
          </div>
          <div className="h-24 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)]" />
          <div className="h-20 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)]" />
          <div className="h-20 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)]" />
        </section>
      ) : run ? (
        <section className="theme-surface-strong grid gap-4 rounded-3xl border p-5 shadow-[0_12px_32px_rgba(15,23,42,0.06)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="display text-lg font-bold text-[color:var(--page-text)]">
            {bookingMode === 'flights'
              ? 'Choose your flight'
              : bookingMode === 'stays'
                ? 'Choose your stay'
                : isFullStepperMode
                  ? 'Book your trip'
                  : 'Choose flights and stay'}
          </h2>
          <span className="font-mono text-xs text-[color:var(--body-muted)]">
            {bookingMode === 'flights'
              ? 'Select a flight to continue'
              : bookingMode === 'stays'
                ? 'Select a stay to continue'
                : isFullStepperMode
                  ? 'Complete each step to confirm'
                  : 'Select one of each to continue'}
          </span>
        </div>

        {run?.booked ? (
          <div className="vm-alert-success p-3.5 text-sm">
            This trip is booked and locked. The selections below are read-only.
            {run.booked_at ? <div className="mt-1 font-mono text-xs opacity-80">Booked at {new Date(run.booked_at).toLocaleString()}</div> : null}
          </div>
        ) : null}

        {offersError ? (
          <div className="vm-alert-error p-3.5 text-sm">
            Could not load options yet: {offersError}
          </div>
        ) : null}

        {bookingError ? (
          <div className="vm-alert-error p-3.5 text-sm">
            {bookingError}
          </div>
        ) : null}

        {bookingMessage ? (
          <div className="vm-alert-success p-3.5 text-sm">
            {bookingMessage}
          </div>
        ) : null}

        {isOriginMissing ? (
          <div className="grid gap-3 rounded-2xl border border-amber-300/70 bg-amber-50/70 p-4 dark:border-amber-500/30 dark:bg-amber-950/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                  Add departure city to get live flights
                </div>
                <p className="mt-0.5 text-xs text-amber-800 dark:text-amber-200/80">
                  This trip had no departure city, so only estimated flight placeholders are shown.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleLocateForAddOrigin()}
                disabled={isLocatingOrigin || isCreatingOriginRun}
                className="rounded-lg border border-amber-400/50 bg-white/80 px-2.5 py-1 text-xs font-semibold text-amber-900 transition hover:bg-white disabled:opacity-50 dark:border-amber-500/40 dark:bg-amber-900/40 dark:text-amber-100"
              >
                {isLocatingOrigin ? 'Locating…' : 'Use my current location'}
              </button>
            </div>

            <div className={`grid gap-2.5 ${!validExistingDepart ? 'sm:grid-cols-2' : ''}`}>
              <input
                type="text"
                aria-label="Departure city or airport"
                value={addOriginInput}
                onChange={(e) => {
                  setHasEditedAddOrigin(true)
                  setAddOriginError(null)
                  setAddOriginInput(e.target.value)
                }}
                placeholder="e.g. Delhi (DEL) or Mumbai"
                maxLength={80}
                disabled={isCreatingOriginRun}
                className="vm-field px-3.5 py-2 text-sm"
              />
              {!validExistingDepart ? (
                <input
                  type="date"
                  aria-label="Departure date"
                  min={utcToday}
                  value={addOriginDepartDate}
                  onChange={(e) => {
                    setAddOriginError(null)
                    setAddOriginDepartDate(e.target.value)
                  }}
                  disabled={isCreatingOriginRun}
                  className="vm-field px-3.5 py-2 text-sm"
                />
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              {addOriginError ? (
                <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                  {addOriginError}
                </p>
              ) : (
                <span className="text-xs text-amber-800 dark:text-amber-200/80">
                  Launches a new trip run using your same brief and destination.
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleCreateOriginRun()}
                disabled={isCreatingOriginRun || !addOriginInput.trim()}
                className="vm-primary-button rounded-xl px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isCreatingOriginRun ? 'Creating trip…' : 'Create new trip with this departure city'}
              </button>
            </div>
          </div>
        ) : null}

        {isFullStepperMode ? (
          <FullTripStepper
            activeStep={stepperActiveStep}
            hasItineraryStep={hasItineraryStep}
            offers={offers}
            selectedFlightOffer={selectedFlightOffer}
            selectedHotelOffer={selectedHotelOffer}
            itineraryOptions={itineraryOptions}
            selectedItineraryOption={selectedItineraryOption}
            itineraryRefreshCount={itineraryRefreshCount}
            maxItineraryRefreshes={5}
            isSelectingItinerary={isSelectingItinerary}
            isRefreshingItinerary={isRefreshingItinerary}
            isItineraryDegraded={isItineraryDegraded}
            itineraryError={itineraryActionError ?? itineraryGenError}
            isRunInProgress={isRunInProgress}
            isBooking={isBooking}
            isBackendOffline={isBackendOffline}
            offlineTooltip={OFFLINE_BANNER_TEXT}
            budgetDisplay={budgetDisplay}
            budgetUsd={budgetUsd}
            planSummary={planSummary}
            itinerary={itinerarySummary}
            destination={crossSellDestination}
            onOpenDestinationGuide={() => {
              setForceGuideExpandSignal((n) => n + 1)
              window.setTimeout(() => {
                document.getElementById('destination-guide-section')?.scrollIntoView({ behavior: 'smooth' })
              }, 50)
            }}
            renderFlightCard={renderFlightCard}
            renderHotelCard={renderHotelCard}
            onSelectItinerary={(optionId) => {
              void handleSelectItinerary(optionId)
            }}
            onRefreshItinerary={() => {
              void handleRefreshItinerary()
            }}
            onStepChange={(nextStep) => {
              setBookingError(null)
              updateStepperParams({ step: nextStep }, { pushHistory: true })
            }}
            onConfirmBooking={() => {
              void handleBookTrip()
            }}
          />
        ) : (
          <>
            <div className="grid gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
                    Selection
                  </div>
                  <div className="mt-1 text-sm text-[color:var(--page-text)]">
                    {bookingMode === 'flights'
                      ? 'Pick a flight, then confirm.'
                      : bookingMode === 'stays'
                        ? 'Pick a stay, then confirm.'
                        : 'Pick one flight and one stay, then confirm.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleBookTrip}
                  disabled={isBooked || isBooking || isBackendOffline || !hasRequiredSelections}
                  title={isBackendOffline ? OFFLINE_BANNER_TEXT : undefined}
                  className="vm-primary-button shrink-0 px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isBooked ? 'Booked' : isBooking ? 'Booking...' : 'Confirm booking'}
                </button>
              </div>

              <div className={`grid gap-2 text-sm text-[color:var(--body-muted)] ${bookingMode === 'full' ? 'sm:grid-cols-2' : ''}`}>
                {showFlights ? (
                  <div>
                    Flight: <span className="font-medium text-[color:var(--page-text)]">{selectedFlightOffer ? selectedFlightOffer.carrier ?? selectedFlightOffer.provider_offer_id : 'Select a flight'}</span>
                  </div>
                ) : null}
                {showHotels ? (
                  <div>
                    Hotel: <span className="font-medium text-[color:var(--page-text)]">{selectedHotelOffer ? selectedHotelOffer.hotel_name ?? selectedHotelOffer.provider_offer_id : 'Select a hotel'}</span>
                  </div>
                ) : null}
              </div>

              {!hasRequiredSelections ? (
                <div className="font-mono text-xs text-[color:var(--body-muted)]">
                  {bookingMode === 'flights'
                    ? 'Confirm booking turns on after a flight is selected.'
                    : bookingMode === 'stays'
                      ? 'Confirm booking turns on after a stay is selected.'
                      : 'Confirm booking turns on after both selections are made.'}
                </div>
              ) : null}

              {run?.booked_at ? (
                <div className="font-mono text-xs text-emerald-700 dark:text-emerald-300">
                  Booked at {new Date(run.booked_at).toLocaleString()}
                </div>
              ) : null}
            </div>

            {offers ? (
              <div className="grid gap-5">
                {showFlights ? (
                  <div className="grid gap-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
                        Flights
                      </div>
                      <div className="text-xs text-[color:var(--body-muted)]">Pick one flight option</div>
                    </div>
                    {offers.flight_offers.length > 0 ? (
                      <div className="grid gap-2.5">
                        {offers.flight_offers.map((offer) => renderFlightCard(offer))}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-[var(--surface-border)] p-3.5 text-sm text-[color:var(--body-muted)]">
                        Flight options are still being prepared for this trip.
                      </div>
                    )}
                  </div>
                ) : null}

                {showHotels ? (
                  <div className="grid gap-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
                        Hotels
                      </div>
                      <div className="text-xs text-[color:var(--body-muted)]">Pick one stay option</div>
                    </div>
                    {offers.hotel_offers.length > 0 ? (
                      <div className="grid gap-2.5">
                        {offers.hotel_offers.map((offer) => renderHotelCard(offer))}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-[var(--surface-border)] p-3.5 text-sm text-[color:var(--body-muted)]">
                        Stay options are still being prepared for this trip.
                      </div>
                    )}
                  </div>
                ) : null}

                {isBooked && bookedItineraryOption ? (
                  <div className="grid gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-soft)] p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
                        Chosen itinerary
                      </span>
                      <span className="rounded-full border border-blue-300/60 bg-blue-50 px-2 py-0.5 font-mono text-[11px] text-blue-700 dark:border-blue-500/40 dark:bg-blue-950/50 dark:text-blue-300">
                        {bookedItineraryOption.pace}
                      </span>
                      <span className="rounded-full border border-emerald-300/60 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300">
                        {bookedItineraryOption.theme}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-[color:var(--page-text)]">{bookedItineraryOption.title}</div>
                    <p className="text-xs text-[color:var(--body-muted)]">{bookedItineraryOption.summary}</p>
                    <div className="grid gap-2">
                      {bookedItineraryOption.days.map((day) => (
                        <div
                          key={day.day}
                          className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] px-3 py-2 text-xs"
                        >
                          <div className="font-semibold text-[color:var(--page-text)]">
                            Day {day.day} — {day.theme}
                          </div>
                          <div className="mt-1 text-[color:var(--body-muted)]">
                            Morning: {day.morning} · Afternoon: {day.afternoon} · Evening: {day.evening}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="grid gap-2 rounded-2xl border border-[var(--surface-border)] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400">
                      Selections
                    </div>
                    <div className="text-xs text-[color:var(--body-muted)]">
                      {bookingMode === 'flights'
                        ? 'Your selected flight appears above'
                        : bookingMode === 'stays'
                          ? 'Your selected stay appears above'
                          : 'Your selected flight and stay appear above'}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-sm text-[color:var(--body-muted)]">Options will appear here as soon as planning finishes.</div>
            )}
          </>
        )}
      </section>
      ) : null}

      {run && crossSellDestination ? (
        <DestinationGuideCard
          destination={crossSellDestination}
          month={(() => {
            const match = crossSellDepartDate ? /^\d{4}-(\d{2})-\d{2}/.exec(crossSellDepartDate) : null
            return match ? Number(match[1]) : null
          })()}
          isBackendOffline={isBackendOffline}
          forceExpandSignal={forceGuideExpandSignal}
        />
      ) : null}

      {bookingMode === 'flights' || bookingMode === 'stays' ? (
        <CrossSellModal
          isOpen={isCrossSellOpen}
          mode={bookingMode}
          destination={crossSellDestination}
          dateSummary={crossSellDateSummary}
          isBusy={isCrossSellBusy}
          isOffline={isBackendOffline}
          offlineTooltip={OFFLINE_BANNER_TEXT}
          error={crossSellError}
          onAccept={handleAcceptCrossSell}
          onDismiss={handleDismissCrossSell}
        />
      ) : null}
    </div>
  )
}
