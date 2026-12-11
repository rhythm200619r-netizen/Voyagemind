import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Sparkles,
  PlaneTakeoff,
  Terminal,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { dispatchTakeoffBoost } from "../../lib/flightEvents";
import { useAuth } from "../../auth/AuthContext";
import { MissingTripFields } from "../MissingTripFields";
import {
  getUserPreferences,
  getUtcTodayIso,
  previewRun,
  type RunPreviewResponse,
} from "../../lib/api";

const PRESET_CHIPS = [
  "5 days in Kyoto under ₹1.2L",
  "Weekend workation in Goa with fast Wi-Fi",
  "4 days in Leh-Ladakh under ₹55K",
];

interface TraceStep {
  code: string;
  label: string;
  fare?: string;
}

const TRACE_BY_QUERY: Record<string, TraceStep[]> = {
  "5 days in Kyoto under ₹1.2L": [
    { code: "FLT-NH828", label: "DEL → KIX round-trip locked (flex fare)", fare: "₹54,200" },
    { code: "STY-HIG04", label: "Machiya boutique ryokan · Higashiyama", fare: "₹41,500" },
    { code: "PAS-JR05", label: "Haruka Express + ICOCA pass bundled", fare: "₹8,900" },
  ],
  "Weekend workation in Goa with fast Wi-Fi": [
    { code: "FLT-6E214", label: "BLR → GOX morning direct slot", fare: "₹9,400" },
    { code: "STY-ASS12", label: "Assagao villa · verified 240 Mbps fiber", fare: "₹14,800" },
    { code: "GRD-TRN", label: "EV scooter + co-working day pass", fare: "₹3,200" },
  ],
};

interface HeroSectionProps {
  prompt: string;
  onPromptChange: (next: string) => void;
}

export function HeroSection({ prompt, onPromptChange }: HeroSectionProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [traceOpen, setTraceOpen] = useState(false);
  const [traceSteps, setTraceSteps] = useState<TraceStep[]>([]);
  const [isTracing, setIsTracing] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [heroPreview, setHeroPreview] = useState<RunPreviewResponse | null>(null);
  const [heroOrigin, setHeroOrigin] = useState("");
  const [hasEditedOrigin, setHasEditedOrigin] = useState(false);
  const [heroHomeCity, setHeroHomeCity] = useState<string | null>(null);
  const [heroDepartDate, setHeroDepartDate] = useState("");
  const [heroReturnDate, setHeroReturnDate] = useState("");
  const [saveAsHomeCity, setSaveAsHomeCity] = useState(false);
  const [heroError, setHeroError] = useState<string | null>(null);

  const launchTimerRef = useRef<number | null>(null);
  const traceTimerRef = useRef<number | null>(null);
  const minDate = getUtcTodayIso();

  useEffect(() => {
    let active = true;
    async function loadHomeCity() {
      if (!user) {
        setHeroHomeCity(null);
        return;
      }
      try {
        const res = await getUserPreferences();
        if (!active) return;
        const fetched = res.home_city?.trim() || null;
        setHeroHomeCity(fetched);
        if (fetched && !hasEditedOrigin) {
          setHeroOrigin((prev) => (prev.trim() ? prev : fetched));
        }
      } catch {
        // Optional prefill; ignore when offline.
      }
    }
    void loadHomeCity();
    return () => {
      active = false;
    };
  }, [user, hasEditedOrigin]);

  useEffect(() => {
    setHeroPreview(null);
    setHeroError(null);
  }, [prompt]);

  useEffect(() => {
    return () => {
      if (launchTimerRef.current !== null) {
        window.clearTimeout(launchTimerRef.current);
      }
      if (traceTimerRef.current !== null) {
        window.clearTimeout(traceTimerRef.current);
      }
    };
  }, []);

  const runAgentTrace = (queryText: string) => {
    dispatchTakeoffBoost();
    setTraceOpen(true);
    setIsTracing(true);

    const steps =
      TRACE_BY_QUERY[queryText] ?? [
        { code: "FLT-VM101", label: `Optimal fare route matched for "${queryText.slice(0, 36)}"`, fare: "₹38,600" },
        { code: "STY-VM204", label: "Curated boutique stay · high-speed Wi-Fi", fare: "₹22,400" },
        { code: "GRD-SAFE", label: "Approval-before-pay hold active (24h)", fare: "₹0 fee" },
      ];

    setTraceSteps(steps);
    if (traceTimerRef.current !== null) {
      window.clearTimeout(traceTimerRef.current);
    }
    traceTimerRef.current = window.setTimeout(() => setIsTracing(false), 650);
  };

  const handleChipClick = (chip: string) => {
    onPromptChange(chip);
    runAgentTrace(chip);
  };

  const navigateToPlan = (trimmed: string) => {
    dispatchTakeoffBoost();
    setIsLaunching(true);
    launchTimerRef.current = window.setTimeout(() => {
      navigate("/plan", {
        state: {
          initialPrompt: trimmed,
          initialOrigin: heroOrigin.trim() || undefined,
          initialDepartDate: heroDepartDate.trim() || undefined,
          initialReturnDate: heroReturnDate.trim() || undefined,
          saveAsHomeCity,
        },
      });
    }, 350);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || isLaunching) return;

    setHeroError(null);
    if (user) {
      try {
        const preview = await previewRun({
          prompt: trimmed,
          mode: "full",
          departDate: heroDepartDate.trim() || null,
          returnDate: heroReturnDate.trim() || null,
        });
        setHeroPreview(preview);

        const missingOrigin = preview.missing_fields.includes("origin");
        const missingDepart = preview.missing_fields.includes("depart_date");

        if (
          (missingOrigin && !heroOrigin.trim()) ||
          (missingDepart && !heroDepartDate.trim())
        ) {
          return;
        }
        if (heroDepartDate && heroReturnDate && heroReturnDate < heroDepartDate) {
          setHeroError("Return date must be on or after depart date.");
          return;
        }
      } catch {
        // Fall through to PlanPage if preview fails.
      }
    }

    navigateToPlan(trimmed);
  };

  return (
    <section
      id="takeoff"
      className="relative z-20 min-h-screen flex flex-col justify-center pt-28 pb-16 px-6 max-w-6xl mx-auto"
    >
      <div className="max-w-2xl">
        <div className="inline-flex items-center gap-2 rounded-full glass-pill px-4 py-1.5 text-xs font-medium text-blue-700 mb-6">
          <Sparkles className="h-3.5 w-3.5 text-orange-500" />
          <span className="font-mono uppercase tracking-wider text-[11px]">
            Chapter 01 · Autonomous Takeoff
          </span>
        </div>

        <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-slate-900 leading-[1.06]">
          Say where.{" "}
          <span className="bg-gradient-to-r from-blue-600 via-indigo-600 to-orange-500 bg-clip-text text-transparent">
            Your AI travel agent books the rest.
          </span>
        </h1>

        <p className="mt-5 text-base sm:text-xl text-slate-600 leading-relaxed max-w-xl">
          One natural-language brief triggers multi-agent fare scanning,
          verified boutique stays, and timeline-safe bookings—with zero hidden
          markups.
        </p>

        {/* Agentic Trip Prompt Bar */}
        <form
          onSubmit={handleSubmit}
          className="mt-8 glass-light rounded-2xl p-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
        >
          <div className="flex items-center gap-3 px-3 py-2 flex-1">
            <PlaneTakeoff className="h-5 w-5 text-blue-600 shrink-0" />
            <input
              id="trip-prompt"
              name="tripPrompt"
              type="text"
              value={prompt}
              onChange={(e) => onPromptChange(e.target.value)}
              aria-label="Trip prompt"
              placeholder="e.g., 5 days in Kyoto under ₹1.2L"
              className="w-full bg-transparent text-sm sm:text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isLaunching || !prompt.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-blue-600/25 hover:bg-blue-700 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-75"
          >
            {isLaunching ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Launching…</span>
              </>
            ) : (
              <span>Launch Agent</span>
            )}
          </button>
        </form>

        {user && heroPreview && (heroPreview.missing_fields.includes("origin") || heroPreview.missing_fields.includes("depart_date")) ? (
          <div className="mt-3">
            <MissingTripFields
              compact
              needsOrigin={heroPreview.missing_fields.includes("origin")}
              needsDepartDate={!heroPreview.dates.depart || heroPreview.missing_fields.includes("depart_date")}
              showReturnDate={!heroPreview.dates.return || Boolean(heroReturnDate)}
              origin={heroOrigin}
              onOriginChange={(val) => {
                setHasEditedOrigin(true);
                setHeroOrigin(val);
                setHeroError(null);
              }}
              departDate={heroDepartDate}
              onDepartDateChange={(val) => {
                setHeroDepartDate(val);
                setHeroError(null);
              }}
              returnDate={heroReturnDate}
              onReturnDateChange={(val) => {
                setHeroReturnDate(val);
                setHeroError(null);
              }}
              prefilledHomeCity={heroHomeCity}
              saveAsHomeCity={saveAsHomeCity}
              onSaveAsHomeCityChange={setSaveAsHomeCity}
              isSignedIn={Boolean(user)}
              minDate={minDate}
            />
            {heroError ? (
              <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-400">
                {heroError}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Clickable Preset Chips */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] uppercase tracking-wider text-slate-500 mr-1">
            Presets:
          </span>
          {PRESET_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => handleChipClick(chip)}
              className="rounded-full bg-white/80 hover:bg-white border border-slate-200/80 px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:border-blue-300 hover:text-blue-700 transition-colors cursor-pointer"
            >
              {chip}
            </button>
          ))}
        </div>

        {/* Live Mock Agent Trace */}
        {traceOpen && (
          <div
            role="status"
            aria-live="polite"
            className="mt-6 glass-light rounded-2xl p-4 sm:p-5 border border-blue-200/70"
          >
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-2.5 mb-3">
              <div className="flex items-center gap-2 text-xs font-mono font-semibold text-slate-800">
                <Terminal className="h-3.5 w-3.5 text-blue-600" />
                <span>AGENT TRACE · LIVE DISPATCH</span>
              </div>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-blue-600">
                {isTracing ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>ROUTING...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                    <span className="text-emerald-700">HOLD READY</span>
                  </>
                )}
              </span>
            </div>
            <ul className="space-y-2">
              {traceSteps.map((step) => (
                <li
                  key={step.code}
                  className="flex items-center justify-between gap-3 text-xs sm:text-sm"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-700 shrink-0">
                      {step.code}
                    </span>
                    <span className="text-slate-700 truncate">{step.label}</span>
                  </div>
                  {step.fare && (
                    <span className="font-mono text-xs font-semibold text-slate-900 shrink-0">
                      {step.fare}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
