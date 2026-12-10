import { useCallback, useEffect, useRef, useState } from "react";
import Spline from "@splinetool/react-spline";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import type { Application } from "@splinetool/runtime";
import {
  createFlightChoreography,
  type ComposedPose,
  type FlightChoreographyController,
  type FlightStageMeta,
} from "../../lib/FlightChoreography";
import { dispatchStageChange, onTakeoffBoost } from "../../lib/flightEvents";

gsap.registerPlugin(ScrollTrigger);

const SPLINE_SCENE_URL =
  import.meta.env.VITE_SPLINE_SCENE_URL?.trim() || "";

type InternalSplineApp = Application & {
  disposed?: boolean;
  dispose?: () => void;
  _renderer?: { setPixelRatio?: (ratio: number) => void };
  _scene?: {
    activePage?: {
      setBackgroundColor?: (c: { r: number; g: number; b: number; a: number }) => void;
    };
  };
};

/**
 * Full-viewport 3D stage + Lenis smooth scroll + scroll-linked background
 * transition (#F7F9FC sky-mist -> #0B1221 twilight indigo).
 * Mounted in `fixed inset-0 z-10 pointer-events-none` so page UI stays 100% interactive.
 */
export function PaperplaneStage() {
  const bgRef = useRef<HTMLDivElement>(null);
  const fallbackPlaneRef = useRef<HTMLDivElement>(null);
  const splineAppRef = useRef<InternalSplineApp | null>(null);
  const controllerRef = useRef<FlightChoreographyController | null>(null);

  const [stageMeta, setStageMeta] = useState<FlightStageMeta>({
    id: "takeoff",
    label: "01 · TAKEOFF",
    progress: 0,
    activeWaypoint: 1,
  });
  const [splineLoaded, setSplineLoaded] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [resolvedObjects, setResolvedObjects] = useState<string>("");

  const applyFallbackPose = useCallback((pose: ComposedPose) => {
    const el = fallbackPlaneRef.current;
    if (!el) return;
    el.style.transform = `translate3d(calc(${pose.x}vw - 50%), calc(${pose.y}vh - 50%), ${pose.z}px) scale(${pose.scale}) rotateX(${pose.rx}deg) rotateY(${pose.ry}deg) rotateZ(${pose.rz}deg)`;
  }, []);

  const initChoreography = useCallback(
    (app: Application | null) => {
      controllerRef.current?.destroy();
      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      const isMobile = window.innerWidth < 768;

      controllerRef.current = createFlightChoreography({
        splineApp: app,
        triggerEl: document.documentElement,
        isMobile,
        reducedMotion,
        onStageChange: (meta) => {
          setStageMeta(meta);
          dispatchStageChange(meta);
        },
        onPoseUpdate: applyFallbackPose,
      });
    },
    [applyFallbackPose]
  );

  const handleSplineLoad = useCallback(
    (app: Application) => {
      const internalApp = app as InternalSplineApp;
      // Ignore disposed StrictMode first-mount callbacks before scene finishes/after cleanup
      if (internalApp.disposed) return;

      splineAppRef.current = internalApp;
      setSplineLoaded(true);

      // Cap WebGL pixel ratio at 1.5 without disabling Spline's responsive resize,
      // and ensure transparent canvas background without THREE.Color rgba() warnings
      if (internalApp._scene?.activePage?.setBackgroundColor) {
        internalApp._scene.activePage.setBackgroundColor({ r: 0, g: 0, b: 0, a: 0 });
        app.requestRender?.();
      } else if (typeof app.setBackgroundColor === "function") {
        app.setBackgroundColor("rgba(0,0,0,0)");
      }

      const cappedDpr = Math.min(window.devicePixelRatio || 1, 1.5);
      internalApp._renderer?.setPixelRatio?.(cappedDpr);

      // Verify all 7 required Spline scene objects resolve cleanly (by name or UUID)
      const requiredTargets: [string, string][] = [
        ["PaperPlane_Rig", "928883a8-caad-4452-8ca8-dcbc05c5196c"],
        ["PaperPlane_Mesh", "a8734386-a66a-4fdb-890b-7598e4d323b1"],
        ["FlightPath_Trail", "1448859a-3378-4dd0-a3f7-3bd830577890"],
        ["Waypoint_1", "c9c7c04c-52c9-4c5f-b2d7-778a3343194c"],
        ["Waypoint_2", "1184a0ea-d808-4072-8992-5c9ddeb2a280"],
        ["Waypoint_3", "b0b395a1-7457-4a70-b341-b86b588f0db7"],
        ["LandingPad", "28c44863-4a02-4fda-ba24-3fe4611b198e"],
      ];
      const missing = requiredTargets
        .filter(([name, uuid]) => !(app.findObjectByName(name) ?? app.findObjectById(uuid)))
        .map(([name]) => name);
      if (missing.length > 0 && import.meta.env.DEV) {
        console.warn("[VoyageMind] Missing Spline objects:", missing);
        console.info(
          "[VoyageMind] Available Spline objects:",
          app.getAllObjects().map((o) => `${o.name}:${o.uuid}`)
        );
      }
      setResolvedObjects(
        missing.length === 0 ? "all-7-resolved" : `missing:${missing.join(",")}`
      );

      initChoreography(app);
    },
    [initChoreography]
  );

  useEffect(() => {
    setMounted(true);
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    // 1. Initialize Lenis smooth scroll synced with GSAP ticker
    const lenis = new Lenis({
      duration: reducedMotion ? 0 : 1.15,
      smoothWheel: !reducedMotion,
      touchMultiplier: 1.4,
    });

    lenis.on("scroll", ScrollTrigger.update);

    const updateLenis = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(updateLenis);
    gsap.ticker.lagSmoothing(0);

    // 2. Scroll-linked background shift inside fixed inset-0 z-0 layer (#F7F9FC -> #0B1221)
    const bgEl = bgRef.current;
    let bgTween: gsap.core.Tween | null = null;
    if (bgEl) {
      bgTween = gsap.fromTo(
        bgEl,
        { backgroundColor: "#F7F9FC" },
        {
          backgroundColor: "#0B1221",
          ease: "none",
          scrollTrigger: {
            trigger: document.documentElement,
            start: "28% top",
            end: "82% bottom",
            scrub: 0.8,
          },
        }
      );
    }

    // 3. Initialize choreography immediately for fallback mode (replaced seamlessly if Spline loads)
    if (!SPLINE_SCENE_URL) {
      initChoreography(null);
    }

    // 4. Listen to Hero boost events, pointer parallax, resize, and tab visibility
    const unsubscribeBoost = onTakeoffBoost(() => {
      controllerRef.current?.triggerTakeoffBoost();
    });

    const handlePointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / window.innerWidth - 0.5) * 2;
      const ny = (e.clientY / window.innerHeight - 0.5) * 2;
      controllerRef.current?.setPointer(nx, ny);
    };

    const handleResize = () => {
      controllerRef.current?.setMobile(window.innerWidth < 768);
      ScrollTrigger.refresh();
    };

    const handleVisibility = () => {
      const app = splineAppRef.current;
      if (!app) return;
      if (document.hidden) {
        if (!app.isStopped) {
          app.stop();
        }
      } else if (app.isStopped) {
        app.play();
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("resize", handleResize);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      unsubscribeBoost();
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", handleVisibility);
      bgTween?.scrollTrigger?.kill();
      bgTween?.kill();
      controllerRef.current?.destroy();
      controllerRef.current = null;
      gsap.ticker.remove(updateLenis);
      lenis.destroy();
      document.documentElement.classList.remove(
        "lenis",
        "lenis-smooth",
        "lenis-stopped",
        "lenis-scrolling"
      );
      const app = splineAppRef.current;
      if (app) {
        if (!app.disposed && typeof app.dispose === "function") {
          try {
            app.dispose();
          } catch {
            // Ignore if @splinetool/react-spline already disposed on unmount
          }
        }
        splineAppRef.current = null;
      }
    };
  }, [initChoreography]);

  const isDarkPhase =
    stageMeta.id === "orbit" ||
    stageMeta.id === "approach" ||
    stageMeta.id === "touchdown";

  return (
    <>
      {/* Scroll-linked atmospheric gradient backdrop */}
      <div
        ref={bgRef}
        aria-hidden="true"
        className="fixed inset-0 z-0 transition-colors duration-300"
        style={{ backgroundColor: "#F7F9FC" }}
      >
        {/* Subtle radial aerospace sky glow */}
        <div
          className="absolute -top-40 right-[-10%] h-[520px] w-[520px] rounded-full blur-3xl opacity-45 pointer-events-none"
          style={{
            background:
              "radial-gradient(circle, rgba(37,99,235,0.16) 0%, rgba(249,115,22,0.06) 55%, transparent 75%)",
          }}
        />
      </div>

      {/* Fixed 3D Stage Overlay — pointer-events-none keeps UI 100% interactive */}
      <div
        data-spline-stage
        data-spline-objects={resolvedObjects}
        aria-hidden="true"
        className="fixed inset-0 z-10 pointer-events-none overflow-hidden perspective-stage"
      >
        {/* Live Spline 3D Scene (client-only mount when VITE_SPLINE_SCENE_URL is set) */}
        {SPLINE_SCENE_URL ? (
          mounted ? (
            <div className="absolute inset-0">
              <Spline
                scene={SPLINE_SCENE_URL}
                onLoad={handleSplineLoad}
                renderOnDemand={false}
                style={{ width: "100%", height: "100%" }}
              />
            </div>
          ) : null
        ) : (
          /* Safe Empty-URL Fallback: crisp origami dart SVG driven by FlightChoreography.ts */
          <div
            ref={fallbackPlaneRef}
            className="absolute left-1/2 top-1/2 w-44 h-44 sm:w-60 sm:h-60 will-change-transform"
            style={{ transformStyle: "preserve-3d" }}
          >
            <svg
              viewBox="0 0 260 220"
              className="w-full h-full drop-shadow-[0_24px_30px_rgba(37,99,235,0.22)]"
              fill="none"
            >
              <path
                d="M 24 166 Q 74 146 112 124"
                stroke="#2563EB"
                strokeWidth="2.5"
                strokeDasharray="6 6"
                strokeLinecap="round"
                opacity="0.6"
              />
              {/* Matte off-white wings (#F8FAFC) */}
              <polygon
                points="232,48 52,110 108,130"
                fill="#F8FAFC"
                stroke="#CBD5E1"
                strokeWidth="1"
              />
              <polygon
                points="232,48 108,130 116,158"
                fill="#DBEAFE"
                stroke="#93C5FD"
                strokeWidth="0.8"
              />
              <polygon points="232,48 116,158 134,132" fill="#1E3A8A" />
              <polygon
                points="232,48 134,132 182,166"
                fill="#F8FAFC"
                stroke="#CBD5E1"
                strokeWidth="1"
              />
              {/* Electric Cobalt (#2563EB) wingtip accent edges */}
              <polygon points="232,48 52,110 66,115" fill="#2563EB" />
              <polygon points="232,48 182,166 172,158" fill="#2563EB" />
            </svg>
          </div>
        )}
      </div>

      {/* Bottom-left flight telemetry badge (z-30 keeps it clear above scrolling section cards) */}
      <div
        aria-hidden="true"
        className={`hidden sm:flex fixed bottom-5 left-5 z-30 pointer-events-none items-center gap-2.5 rounded-full px-3.5 py-1.5 font-mono text-[11px] tracking-wide transition-colors duration-300 ${
          isDarkPhase
            ? "glass-dark text-slate-200"
            : "glass-pill text-slate-700"
        }`}
      >
        <span className="h-2 w-2 rounded-full bg-orange-500 animate-pulse" />
        <span>{stageMeta.label}</span>
        <span className="text-slate-400">|</span>
        <span className="text-blue-500 font-semibold">
          {SPLINE_SCENE_URL && splineLoaded ? "SPLINE 3D" : "3D PREVIEW"}
        </span>
      </div>
    </>
  );
}
