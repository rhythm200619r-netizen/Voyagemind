import { useEffect, useState } from "react";
import { MapPin, Clock, Sun } from "lucide-react";
import { onStageChangeEvent } from "../../lib/flightEvents";

interface DayPlan {
  waypoint: 1 | 2 | 3;
  dayLabel: string;
  code: string;
  title: string;
  budget: string;
  weather: string;
  stops: { time: string; place: string; note: string }[];
}

const ITINERARY_DAYS: DayPlan[] = [
  {
    waypoint: 1,
    dayLabel: "Day 1",
    code: "WP-01 · KIX → KYOTO",
    title: "Higashiyama Dawn & Machiya Check-in",
    budget: "₹18,400",
    weather: "18°C Clear",
    stops: [
      { time: "08:15", place: "Haruka Express Arrival", note: "ICOCA synced to Apple Wallet" },
      { time: "10:30", place: "Kiyomizu-dera & Ninenzaka", note: "Low-crowd morning slot" },
      { time: "16:00", place: "Private Uji Matcha Tasting", note: "Confirmed reservation" },
    ],
  },
  {
    waypoint: 2,
    dayLabel: "Day 3",
    code: "WP-02 · ARASHIYAMA",
    title: "Bamboo Grove & Katsura River Glide",
    budget: "₹14,900",
    weather: "19°C Breezy",
    stops: [
      { time: "07:10", place: "Arashiyama Bamboo Path", note: "Sunrise window before tour buses" },
      { time: "11:00", place: "Tenryu-ji Zen Gardens", note: "Timed entry QR attached" },
      { time: "18:30", place: "Pontocho Riverside Kaiseki", note: "Dietary preferences applied" },
    ],
  },
  {
    waypoint: 3,
    dayLabel: "Day 5",
    code: "WP-03 · FUSHIMI → KIX",
    title: "Fushimi Inari Ridge & Express Return",
    budget: "₹16,200",
    weather: "17°C Golden",
    stops: [
      { time: "07:45", place: "Fushimi Inari Upper Loop", note: "Luggage forwarded to KIX T1" },
      { time: "13:00", place: "Nishiki Market Craft Stop", note: "20-min transit buffer" },
      { time: "17:20", place: "Kansai Terminal Lounge", note: "Boarding gate alerts armed" },
    ],
  },
];

export function ItinerarySection() {
  const [selectedWp, setSelectedWp] = useState<1 | 2 | 3>(1);

  useEffect(() => {
    return onStageChangeEvent((meta) => {
      if (meta.id === "orbit") {
        setSelectedWp(meta.activeWaypoint);
      }
    });
  }, []);

  const activePlan =
    ITINERARY_DAYS.find((d) => d.waypoint === selectedWp) ?? ITINERARY_DAYS[0];

  return (
    <section
      id="orbit"
      className="relative z-20 min-h-screen flex items-center py-24 px-6 max-w-6xl mx-auto"
    >
      <div className="max-w-xl w-full">
        <span className="font-mono text-xs uppercase tracking-widest text-orange-400">
          Chapter 03 · Waypoint Orbit
        </span>
        <h2 className="mt-3 text-3xl sm:text-5xl font-bold tracking-tight text-white">
          Dynamic itineraries synced to every pin.
        </h2>
        <p className="mt-4 text-slate-300 text-base sm:text-lg leading-relaxed">
          As the paperplane orbits Waypoint 1, 2, and 3, each day expands with
          transit buffers, timed tickets, and live rupee spend tracking.
        </p>

        {/* Interactive Day 1 / Day 3 / Day 5 Boarding-Pass Card */}
        <div className="mt-8 glass-dark rounded-3xl p-6 text-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/70 pb-4">
            <div className="flex items-center gap-2">
              {ITINERARY_DAYS.map((day) => {
                const isActive = day.waypoint === selectedWp;
                return (
                  <button
                    key={day.dayLabel}
                    type="button"
                    onClick={() => setSelectedWp(day.waypoint)}
                    className={`rounded-full px-3.5 py-1.5 font-mono text-xs font-semibold transition-all cursor-pointer ${
                      isActive
                        ? "bg-blue-600 text-white shadow-sm shadow-blue-500/40"
                        : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {day.dayLabel}
                  </button>
                );
              })}
            </div>
            <span className="font-mono text-xs font-semibold text-orange-400">
              {activePlan.budget}
            </span>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-blue-400">
              {activePlan.code}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-800/80 px-2.5 py-0.5 text-[11px] text-slate-300">
              <Sun className="h-3 w-3 text-orange-400" />
              {activePlan.weather}
            </span>
          </div>

          <h3 className="mt-2 text-xl font-bold text-white">
            {activePlan.title}
          </h3>

          <ul className="mt-4 space-y-3">
            {activePlan.stops.map((stop) => (
              <li
                key={stop.time}
                className="flex items-start gap-3 rounded-2xl bg-slate-900/55 border border-slate-800 px-3.5 py-2.5"
              >
                <span className="font-mono text-xs font-semibold text-blue-400 pt-0.5 shrink-0">
                  {stop.time}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                    <MapPin className="h-3.5 w-3.5 text-orange-400 shrink-0" />
                    <span className="truncate">{stop.place}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">{stop.note}</p>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex items-center gap-2 font-mono text-[11px] text-slate-400">
            <Clock className="h-3.5 w-3.5 text-blue-400" />
            <span>Waypoint telemetry synced · 15m transfer buffers active</span>
          </div>
        </div>
      </div>
    </section>
  );
}
