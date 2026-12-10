-- Booking modes: allow booking with flight-only, hotel-only, or both offers selected.
-- Apply in Supabase SQL editor.

alter table public.agent_runs
  drop constraint if exists agent_runs_booked_requires_selected_offers;

alter table public.agent_runs
  add constraint agent_runs_booked_requires_selected_offers
  check (
    not booked
    or selected_flight_offer_id is not null
    or selected_hotel_offer_id is not null
  );
