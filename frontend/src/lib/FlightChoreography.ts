import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type { Application, SPEObject } from "@splinetool/runtime";

gsap.registerPlugin(ScrollTrigger);

export type FlightChapterId =
  | "takeoff"
  | "cruise"
  | "orbit"
  | "approach"
  | "touchdown";

export interface FlightStageMeta {
  id: FlightChapterId;
  label: string;
  progress: number;
  activeWaypoint: 1 | 2 | 3;
}

export interface ComposedPose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
}

interface BaselineTransform {
  px: number;
  py: number;
  pz: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
}

export interface FlightChoreographyController {
  triggerTakeoffBoost: () => void;
  setPointer: (nx: number, ny: number) => void;
  setMobile: (isMobile: boolean) => void;
  destroy: () => void;
}

export interface FlightChoreographyOptions {
  splineApp?: Application | null;
  triggerEl: HTMLElement;
  isMobile: boolean;
  reducedMotion: boolean;
  onStageChange?: (meta: FlightStageMeta) => void;
  onPoseUpdate?: (pose: ComposedPose, progress: number) => void;
}

const DEG_TO_RAD = Math.PI / 180;

function readBaseline(obj: SPEObject | undefined): BaselineTransform | null {
  if (!obj) return null;
  return {
    px: obj.position.x,
    py: obj.position.y,
    pz: obj.position.z,
    rx: obj.rotation.x,
    ry: obj.rotation.y,
    rz: obj.rotation.z,
    sx: obj.scale.x,
    sy: obj.scale.y,
    sz: obj.scale.z,
  };
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function smoothWindow(progress: number, inStart: number, inEnd: number, outStart: number, outEnd: number): number {
  if (progress <= inStart || progress >= outEnd) return 0;
  if (progress < inEnd) return clamp01((progress - inStart) / (inEnd - inStart));
  if (progress > outStart) return clamp01((outEnd - progress) / (outEnd - outStart));
  return 1;
}

function getChapterMeta(progress: number): FlightStageMeta {
  if (progress < 0.2) {
    return { id: "takeoff", label: "01 · TAKEOFF", progress, activeWaypoint: 1 };
  }
  if (progress < 0.45) {
    return { id: "cruise", label: "02 · CLIMB & CRUISE", progress, activeWaypoint: 1 };
  }
  if (progress < 0.7) {
    const wp: 1 | 2 | 3 = progress < 0.53 ? 1 : progress < 0.62 ? 2 : 3;
    return { id: "orbit", label: "03 · WAYPOINT ORBIT", progress, activeWaypoint: wp };
  }
  if (progress < 0.88) {
    return { id: "approach", label: "04 · FINAL APPROACH", progress, activeWaypoint: 3 };
  }
  return { id: "touchdown", label: "05 · TOUCHDOWN", progress, activeWaypoint: 3 };
}

/**
 * Coordinates 5-chapter ScrollTrigger flight path, idle sine bobbing,
 * pointer parallax, and interactive takeoff boosts using isolated state
 * objects composed inside a single gsap.ticker callback.
 */
export function createFlightChoreography(
  options: FlightChoreographyOptions
): FlightChoreographyController {
  const { splineApp, triggerEl, reducedMotion, onStageChange, onPoseUpdate } = options;
  let mobileMode = options.isMobile;

  // Bind Spline objects by exact hierarchy names (with exact scene UUID fallback)
  const bindSplineObject = (name: string, uuid: string) =>
    splineApp?.findObjectByName(name) ?? splineApp?.findObjectById(uuid);

  const rigObj = bindSplineObject(
    "PaperPlane_Rig",
    "928883a8-caad-4452-8ca8-dcbc05c5196c"
  );
  const meshObj = bindSplineObject(
    "PaperPlane_Mesh",
    "a8734386-a66a-4fdb-890b-7598e4d323b1"
  );
  const trailObj = bindSplineObject(
    "FlightPath_Trail",
    "1448859a-3378-4dd0-a3f7-3bd830577890"
  );
  const wp1Obj = bindSplineObject(
    "Waypoint_1",
    "c9c7c04c-52c9-4c5f-b2d7-778a3343194c"
  );
  const wp2Obj = bindSplineObject(
    "Waypoint_2",
    "1184a0ea-d808-4072-8992-5c9ddeb2a280"
  );
  const wp3Obj = bindSplineObject(
    "Waypoint_3",
    "b0b395a1-7457-4a70-b341-b86b588f0db7"
  );
  const landingPadObj = bindSplineObject(
    "LandingPad",
    "28c44863-4a02-4fda-ba24-3fe4611b198e"
  );
  const cloud1Obj = bindSplineObject(
    "Cloud_Cluster_1",
    "fd8690af-d183-492a-b2bd-915c9d353db9"
  );
  const cloud2Obj = bindSplineObject(
    "Cloud_Cluster_2",
    "c1e33905-ce4a-4cdb-bc12-d0c096043350"
  );

  const rigBase = readBaseline(rigObj);
  const meshBase = readBaseline(meshObj);
  const trailBase = readBaseline(trailObj);
  const wp1Base = readBaseline(wp1Obj);
  const wp2Base = readBaseline(wp2Obj);
  const wp3Base = readBaseline(wp3Obj);
  const padBase = readBaseline(landingPadObj);
  const cloud1Base = readBaseline(cloud1Obj);
  const cloud2Base = readBaseline(cloud2Obj);

  // Target world coordinate for LandingPad at 100% Touchdown (upper-center cleanly above CTA card)
  const TOUCHDOWN_PAD_X = 0;
  const TOUCHDOWN_PAD_Y = 160;
  const TOUCHDOWN_PAD_Z = 40;

  // Isolated state channels — never mutated directly on target objects in parallel
  // Normalized world-space deltas relative to scene center
  const scrollState = {
    x: 24,   // Hero: hovers cleanly right-of-center away from left H1
    y: -10,
    z: 0,
    rx: -6,
    ry: -20,
    rz: 10,
    scale: 1,
  };

  const idleState = {
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
  };

  const parallaxTarget = { nx: 0, ny: 0 };
  const parallaxState = {
    x: 0,
    y: 0,
    rx: 0,
    ry: 0,
  };

  const boostState = {
    y: 0,
    z: 0,
    rx: 0,
    rz: 0,
    scale: 0,
  };

  let scrollProgress = 0;
  let lastStageId: FlightChapterId | null = null;
  let lastWaypoint: 1 | 2 | 3 = 1;
  let elapsedTime = 0;
  let boostTimeline: gsap.core.Timeline | null = null;

  const notifyStage = (progress: number) => {
    const meta = getChapterMeta(progress);
    if (meta.id !== lastStageId || meta.activeWaypoint !== lastWaypoint) {
      lastStageId = meta.id;
      lastWaypoint = meta.activeWaypoint;
      onStageChange?.(meta);
    }
  };

  // ScrollTrigger timeline across the 5 chapters
  let scrollTl: gsap.core.Timeline | null = null;
  if (!reducedMotion) {
    scrollTl = gsap.timeline({
      scrollTrigger: {
        trigger: triggerEl,
        start: "top top",
        end: "bottom bottom",
        scrub: 1.2,
        onUpdate: (self) => {
          scrollProgress = self.progress;
          notifyStage(self.progress);
        },
      },
    });

    // 0% -> 20% Takeoff -> Climb
    scrollTl
      .to(scrollState, {
        x: 6,
        y: -16,
        z: 30,
        rx: -14,
        ry: -35,
        rz: 12,
        scale: 0.96,
        duration: 0.2,
        ease: "power1.inOut",
      })
      // 20% -> 45% Climb & Cruise (banks left across viewport, leaving right clear for Agent Stack)
      .to(scrollState, {
        x: -28,
        y: -6,
        z: 15,
        rx: -8,
        ry: 42,
        rz: -16,
        scale: 0.94,
        duration: 0.25,
        ease: "power1.inOut",
      })
      // 45% -> 70% Waypoint Orbit (arcs right around Waypoint_1..3, away from left Itinerary card)
      .to(scrollState, {
        x: 18,
        y: 2,
        z: 10,
        rx: 8,
        ry: -28,
        rz: 14,
        scale: 0.9,
        duration: 0.25,
        ease: "power1.inOut",
      })
      // 70% -> 88% Final Approach (levels wings & descends cleanly above Guardrails)
      .to(scrollState, {
        x: 2,
        y: -16,
        z: 15,
        rx: 10,
        ry: -6,
        rz: 2,
        scale: 0.88,
        duration: 0.18,
        ease: "power2.inOut",
      })
      // 88% -> 100% Touchdown (settles directly onto LandingPad above CTA card)
      .to(scrollState, {
        x: 0,
        y: -11,
        z: 40,
        rx: 0,
        ry: 18,
        rz: 0,
        scale: 0.85,
        duration: 0.12,
        ease: "back.out(1.6)",
      });
  } else {
    notifyStage(0);
  }

  const applyUniformScale = (
    obj: SPEObject | undefined,
    base: BaselineTransform | null,
    factor: number
  ) => {
    if (!obj || !base) return;
    const safeFactor = Math.max(0.001, factor);
    obj.scale.x = base.sx * safeFactor;
    obj.scale.y = base.sy * safeFactor;
    obj.scale.z = base.sz * safeFactor;
  };

  // Single composed ticker callback — the only place transforms are written
  const tick = (_time: number, deltaTime: number) => {
    const dt = Math.min(deltaTime / 1000, 0.05);
    elapsedTime += dt;

    const sweepFactor = mobileMode ? 0.36 : 1;
    const mobileHeroLift = mobileMode && scrollProgress < 0.25 ? -24 : 0;

    // Fade idle bobbing out cleanly as the plane lands (82% -> 100%)
    const idleEnvelope = reducedMotion
      ? 0
      : Math.max(0, 1 - Math.max(0, (scrollProgress - 0.82) / 0.18));

    idleState.y = Math.sin(elapsedTime * 1.9) * 2.0 * idleEnvelope;
    idleState.rx = Math.cos(elapsedTime * 1.4) * 2.2 * idleEnvelope;
    idleState.rz = Math.sin(elapsedTime * 1.1) * 2.6 * idleEnvelope;

    // Smoothly lerp parallax toward pointer target
    const parallaxScale = reducedMotion || mobileMode ? 0 : idleEnvelope;
    const lerpAlpha = 1 - Math.exp(-6 * dt);
    parallaxState.x += (parallaxTarget.nx * 3.0 * parallaxScale - parallaxState.x) * lerpAlpha;
    parallaxState.y += (parallaxTarget.ny * 2.0 * parallaxScale - parallaxState.y) * lerpAlpha;
    parallaxState.ry += (parallaxTarget.nx * 7 * parallaxScale - parallaxState.ry) * lerpAlpha;
    parallaxState.rx += (-parallaxTarget.ny * 5 * parallaxScale - parallaxState.rx) * lerpAlpha;

    const composed: ComposedPose = {
      x: scrollState.x * sweepFactor + idleState.x + parallaxState.x,
      y: scrollState.y + mobileHeroLift + idleState.y + parallaxState.y + boostState.y,
      z: scrollState.z + idleState.z + boostState.z,
      rx: scrollState.rx + idleState.rx + parallaxState.rx + boostState.rx,
      ry: scrollState.ry + idleState.ry + parallaxState.ry,
      rz: scrollState.rz + idleState.rz + boostState.rz,
      scale: scrollState.scale + boostState.scale,
    };

    onPoseUpdate?.(composed, scrollProgress);

    // 1. Drive PaperPlane_Rig & PaperPlane_Mesh
    if (rigObj && rigBase) {
      // Blend toward exact LandingPad touchdown coordinates during 82% -> 100%
      const landBlend = clamp01((scrollProgress - 0.82) / 0.16);
      const flightX = composed.x * 10.5;
      const flightY = 55 - composed.y * 5.2;
      const flightZ = rigBase.pz + composed.z;

      const targetLandX = TOUCHDOWN_PAD_X;
      const targetLandY = TOUCHDOWN_PAD_Y + 34 - boostState.y * 4;
      const targetLandZ = TOUCHDOWN_PAD_Z + 12;

      rigObj.position.x = flightX * (1 - landBlend) + targetLandX * landBlend;
      rigObj.position.y = flightY * (1 - landBlend) + targetLandY * landBlend;
      rigObj.position.z = flightZ * (1 - landBlend) + targetLandZ * landBlend;
    }

    if (meshObj && meshBase) {
      // Neutralize initial mesh rotation baseline so composed angles map predictably
      meshObj.rotation.x = composed.rx * DEG_TO_RAD;
      meshObj.rotation.y = composed.ry * DEG_TO_RAD;
      meshObj.rotation.z = composed.rz * DEG_TO_RAD;
      applyUniformScale(meshObj, meshBase, composed.scale);
    }

    // 2. Stage-scoped visibility for FlightPath_Trail (visible during Chapters 2 & 3)
    const trailVisibility = smoothWindow(scrollProgress, 0.16, 0.28, 0.68, 0.78);
    applyUniformScale(trailObj, trailBase, trailVisibility);
    if (trailObj && trailBase) {
      trailObj.position.y = trailBase.py + Math.sin(elapsedTime * 1.2) * 2;
    }

    // 3. Stage-scoped visibility & sequential pulse for Waypoint_1..3 (Chapter 3: 40%–72%)
    const wpChapterScale = smoothWindow(scrollProgress, 0.36, 0.45, 0.68, 0.75);
    const pulseWave = (center: number) => {
      const dist = Math.abs(scrollProgress - center);
      const proximity = Math.max(0, 1 - dist / 0.1);
      return wpChapterScale * (1 + proximity * (0.3 + Math.sin(elapsedTime * 4) * 0.06));
    };

    applyUniformScale(wp1Obj, wp1Base, pulseWave(0.49));
    applyUniformScale(wp2Obj, wp2Base, pulseWave(0.57));
    applyUniformScale(wp3Obj, wp3Base, pulseWave(0.65));
    if (wp1Obj && wp1Base) wp1Obj.position.x = wp1Base.px + (mobileMode ? 10 : 110);
    if (wp2Obj && wp2Base) wp2Obj.position.x = wp2Base.px + (mobileMode ? 0 : 70);
    if (wp3Obj && wp3Base) wp3Obj.position.x = wp3Base.px + (mobileMode ? 10 : 100);

    // 4. Gently clear clouds before Touchdown so they never overlap the CTA card
    const cloudScale = smoothWindow(scrollProgress, -0.1, 0.0, 0.78, 0.9);
    applyUniformScale(cloud1Obj, cloud1Base, cloudScale);
    applyUniformScale(cloud2Obj, cloud2Base, cloudScale);

    // 5. Stage-scoped LandingPad reveal & alignment (Chapters 4 & 5: 68%–100%)
    if (landingPadObj && padBase) {
      const padAppear = clamp01((scrollProgress - 0.68) / 0.16);
      applyUniformScale(landingPadObj, padBase, padAppear);
      landingPadObj.position.x = TOUCHDOWN_PAD_X;
      landingPadObj.position.y = TOUCHDOWN_PAD_Y - (1 - padAppear) * 90;
      landingPadObj.position.z = TOUCHDOWN_PAD_Z;
    }
  };

  gsap.ticker.add(tick);

  const triggerTakeoffBoost = () => {
    if (reducedMotion) return;
    boostTimeline?.kill();
    boostTimeline = gsap.timeline();
    boostTimeline
      .to(boostState, {
        y: -5,
        z: 35,
        rx: -16,
        rz: -8,
        scale: 0.07,
        duration: 0.32,
        ease: "power2.out",
      })
      .to(boostState, {
        y: 0,
        z: 0,
        rx: 0,
        rz: 0,
        scale: 0,
        duration: 0.72,
        ease: "elastic.out(1, 0.55)",
      });
  };

  const setPointer = (nx: number, ny: number) => {
    parallaxTarget.nx = Math.max(-1, Math.min(1, nx));
    parallaxTarget.ny = Math.max(-1, Math.min(1, ny));
  };

  const setMobile = (nextMobile: boolean) => {
    mobileMode = nextMobile;
  };

  const destroy = () => {
    gsap.ticker.remove(tick);
    boostTimeline?.kill();
    scrollTl?.scrollTrigger?.kill();
    scrollTl?.kill();
  };

  return {
    triggerTakeoffBoost,
    setPointer,
    setMobile,
    destroy,
  };
}
