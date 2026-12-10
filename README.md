# VoyageMind

AI-powered travel planning platform with multi-agent orchestration, deterministic constraint parsing, long-term vector memory, authenticated runs, interactive travel assistant chat, and live event streaming.

VoyageMind lets a user describe a trip in plain English (or use the structured search forms) and automatically generates:
- **Budget-aware flight options** (via Sky Scrapper / Skyscanner RapidAPI with caching, 429 exponential-backoff retries, and route-preserving estimated fallbacks)
- **Budget-aware hotel options** (via Booking.com RapidAPI with caching, 429 exponential-backoff retries, and estimated fallbacks)
- **Day-by-day rich itinerary** curated to traveler preferences and pace
- **Travel DNA & Long-term Memory** (stored in Supabase `pgvector` with MiniLM embeddings, automatically remembered for future trip planning)
- **Interactive AI Travel Assistant** (floating chat widget connected to `POST /chat` backed by local Ollama `phi3:mini`)
- **Live agent updates streamed in real-time** via Supabase Realtime + polling fallback
- **User-scoped trip history, booking selection & preferences** protected with Supabase Auth

---

## Architecture & Features

### 1. Multi-Agent Pipeline
- **Prompt Profiler** (`PromptProfiler` + `prompt_parser.py` + `budget_parser.py`): Deterministically extracts `from X to Y`, `depart`/`return`/`check-in`/`check-out` dates, computed trip duration (`days`), traveler/guest count, `focused on ...` / `with vibes: ...` interests, and multi-currency budgets (`INR`/`USD`/`EUR`/`GBP` including `K`/`L`/`Cr` shorthand). Deterministic values always take precedence; the LLM fills remaining gaps.
- **Memory Retrieval**: Pulls the user's past travel preferences and cosine-similar vector memories from previous trips to contextualize constraints.
- **Trip Planner**: Generates execution plans and computes budget allocations across flights, stays, and daily spending.
- **Specialist Agents**:
  - `FlightAction`: Resolves airport/city codes (`_resolve_sky_id`) and searches Sky Scrapper with `searchIncomplete` polling, in-memory TTL caching (`provider_cache.py`), and `429` exponential backoff (`rapidapi_retry.py`). Falls back to route-preserving estimated offers when RapidAPI is unavailable or quota-limited.
  - `HotelAction`: Resolves destination cities and searches Booking.com hotels with caching and `429` exponential backoff, falling back to estimated options when unavailable.
  - `ItineraryAction`: Synthesizes full multi-day itineraries with daily highlights, food picks, and practical tips.
- **Memory Store & Travel DNA**: Extracts structured preferences (using Groq) and generates 384-dim vector embeddings (using Hugging Face's inference API), persisting them into `user_memories` (`vector(384)`) and `user_preferences`.

### 2. LLM Provider & Automatic Fallback (`llm_client.py`)
- Calls **Google Gemini** (`GEMINI_MODEL`, default `gemini-2.5-flash`) via the OpenAI-compatible endpoint in JSON mode.
- If Gemini fails (missing key, non-2xx HTTP status, network error, or invalid JSON), logs the provider, status, and response body and automatically retries the same request via **Groq** (`GROQ_MODEL`, default `openai/gpt-oss-20b`).

### 3. Interactive AI Travel Assistant
- Embedded floating chat widget available across the app.
- Chat endpoint (`POST /chat`) connects to a local Ollama instance (`http://localhost:11434`, `phi3:mini`) for quick travel Q&A.

### 4. Realtime Streaming & Resilience
- Live agent step-by-step progress streamed directly to the frontend via Supabase Realtime WebSocket channels.
- Automatic polling fallback ensures zero missed events if WebSocket connectivity fluctuates.
- Estimated fallback offers are clearly badged `"Estimated — live prices unavailable"` in the Trip Manifest UI.

---

## Tech Stack

- **Frontend**: React 18, TypeScript, Tailwind CSS, Supabase JS, Lucide Icons, Spline, Vite
- **Backend**: Python 3.10+, FastAPI, Pydantic / pydantic-settings, HTTPX, python-dotenv
- **LLM & Inference**:
  - Google Gemini API (`GEMINI_MODEL`, default `gemini-2.5-flash`)
  - Groq API (`GROQ_MODEL`, default `openai/gpt-oss-20b` — used as automatic fallback and for Travel DNA extraction)
  - Hugging Face Inference API (`sentence-transformers/all-MiniLM-L6-v2`)
  - Ollama (`phi3:mini`) for `POST /chat`
- **Data & Vector Store**: Supabase Postgres with `pgvector` extension and Row-Level Security (RLS)
- **Live Travel APIs**: RapidAPI (Sky Scrapper + Booking.com)

---

## Project Structure

- [`backend/`](backend) — FastAPI application, multi-agent modules, deterministic parsers, provider cache/retry helpers, API routers, and pytest suite
- [`frontend/`](frontend) — React application, UI components, realtime subscriptions, and ChatWidget
- [`supabase/schema.sql`](supabase/schema.sql) — Postgres schema, RLS policies, tables (`agent_runs`, `agent_events`, `flight_offers`, `hotel_offers`, `user_memories`, `user_preferences`), and `match_user_memories` vector RPC function
- [`run.ps1`](run.ps1) — One-command startup script for Windows (includes port `8000` conflict check)

---

## Getting Started

### Prerequisites
- Node.js 18+ (Node.js 20+ recommended)
- Python 3.10+ (Python 3.11+ recommended)
- A Supabase project with `pgvector` enabled

---

### 1) Supabase Setup
1. Create a Supabase project.
2. Run [`supabase/schema.sql`](supabase/schema.sql) in your Supabase SQL Editor.
3. Enable realtime for the `agent_events` table:

```sql
alter publication supabase_realtime add table public.agent_events;
```

*(Optional: also add `agent_runs` if you want realtime run state updates)*
```sql
alter publication supabase_realtime add table public.agent_runs;
```

4. Verify RLS policies are active. The provided schema automatically configures RLS policies based on `auth.uid()`.

---

### 2) Backend Setup

From the `backend/` directory:

1. Create and activate a Python virtual environment:
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

2. Install dependencies (use `requirements-dev.txt` to also include `pytest` and `pytest-asyncio`):
```powershell
pip install -r requirements.txt
# or for development & tests:
pip install -r requirements-dev.txt
```

3. Create your `.env` configuration file:
- Copy `backend/.env.example` to `backend/.env`
- Configure your API keys and options:
  - `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY`
  - `GEMINI_API_KEY` & `GEMINI_MODEL` (default `gemini-2.5-flash`)
  - `GROQ_API_KEY` & `GROQ_MODEL` (default `openai/gpt-oss-20b`)
  - `HF_TOKEN`
  - `RAPIDAPI_KEY`
  - Optional FX rates: `FX_INR_PER_USD`, `FX_EUR_PER_USD`, `FX_GBP_PER_USD`

4. Run the FastAPI server:
```powershell
uvicorn app.main:app --app-dir . --reload --port 8000
```

#### Backend Endpoints
- `GET /health` — Health check
- `POST /auth/register` — Create a confirmed email/password user for local dev
- `POST /runs` — Create and kick off a new multi-agent trip planning run (requires `Authorization: Bearer <supabase_token>`)
- `GET /runs` — List runs created by the authenticated user
- `GET /runs/{run_id}` — Get single run details and working state
- `GET /runs/{run_id}/offers` — Get flight and hotel offers generated for a run
- `POST /runs/{run_id}/book` — Lock in selected flight and hotel offers for a run
- `GET /users/me/preferences` — Fetch accumulated Travel DNA preferences and booked trip count
- `POST /search/flights` — Direct authenticated flight search (rate-limited, cached, with estimated fallback)
- `POST /search/hotels` — Direct authenticated hotel search (rate-limited, cached, with estimated fallback)
- `POST /chat` — AI Travel Assistant chat endpoint (Ollama `phi3:mini`)
- `POST /mock/ingest` — Mock ingestion utility for testing

---

### 3) Frontend Setup

From the `frontend/` directory:

1. Install dependencies:
```powershell
npm install
```

2. Create your `.env` configuration file:
- Copy `frontend/.env.example` to `frontend/.env`
- Set:
  - `VITE_API_URL=/api` (proxied to `http://localhost:8000` by `vite.config.ts`)
  - `VITE_SUPABASE_URL=https://your-project.supabase.co`
  - `VITE_SUPABASE_ANON_KEY=your-supabase-anon-key`
  - `VITE_SPLINE_SCENE_URL=` (optional custom Spline scene URL)

3. Run the development server:
```powershell
npm run dev
```

The application will be running at `http://localhost:5173`.

---

### 4) One-Command Startup (Windows)

Once both `.env` files are configured, launch everything simultaneously:

```powershell
powershell -ExecutionPolicy Bypass -File .\run.ps1
```

If port `8000` is already in use, `run.ps1` prints the owning PID and exits to prevent duplicate backend servers.

---

## Testing & Build

From `backend/`:
```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

From `frontend/`:
```powershell
npm run build
```

---

## Frontend Routes

- `/` — Home (Hero prompt input, quick start templates, destination showcases)
- `/plan` — Trip planner prompt page
- `/trips/:runId` — Trip Manifest with live streaming event log, flight/hotel cards, and full itinerary
- `/my-trips` — History of past generated trips (protected)
- `/personal-info` — User profile & Travel DNA preferences (protected)
- `/flights` — Flight search & inspiration
- `/stays` — Accommodations search & inspiration
- `/holidays` — Curated holiday packages
- `/offers` — Featured deals
- `/support` / `/about` — Support and platform information
- `/login` / `/signup` / `/forgot-password` / `/reset-password` — Supabase authentication

---

## Live Event Tracking & Memory Architecture

```
User Prompt
    │
    ▼
PromptProfiler (Deterministic prompt & budget parsers + LLM gap-filling)
    │
    ├─► Reads past user_preferences & vector similarity from user_memories
    ▼
TripPlanner (Budget Allocation & Execution Graph)
    │
    ├──► FlightAction Agent ──► Sky Scrapper (cache + 429 backoff) / Estimated Fallback ──► flight_offers table
    ├──► HotelAction Agent  ──► Booking.com (cache + 429 backoff) / Estimated Fallback  ──► hotel_offers table
    └──► ItineraryAction    ──► Daily Itinerary Generator (Gemini -> Groq fallback)
            │
            ▼
    Result Payload Formed
            │
            ├─► Emits live status to public.agent_events (Realtime stream to UI)
            ├─► Groq extracts Travel DNA preferences ──► user_preferences
            └─► HuggingFace generates MiniLM embedding ──► user_memories (pgvector)
```

---

## Troubleshooting

- **Realtime events not updating**: Verify `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `backend/.env`, check that `agent_events` is added to the `supabase_realtime` publication, and check browser console for Supabase WebSocket connection.
- **LLM errors (`llm_error` events)**: Verify `GEMINI_API_KEY` (Google AI Studio `AIza...` key) and `GEMINI_MODEL` in `backend/.env`. If Gemini fails, `GROQ_API_KEY` + `GROQ_MODEL` (`openai/gpt-oss-20b` by default) handles automatic fallback. Check backend logs for exact `provider`, `status`, and `body` details.
- **Empty user memories or preferences**: Ensure `GROQ_API_KEY` and `HF_TOKEN` are populated in `backend/.env`.
- **Live flight/hotel search shows "Estimated — live prices unavailable"**: Verify `RAPIDAPI_KEY` has active subscriptions and remaining quota on Sky Scrapper and Booking.com (`429` quota exhaustion triggers automatic fallback while preserving the real route).
- **Auth Errors**: Ensure `VITE_SUPABASE_URL` matches `SUPABASE_URL` on the backend.
