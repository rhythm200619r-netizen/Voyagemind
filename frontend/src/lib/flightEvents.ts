import type { FlightStageMeta } from "./FlightChoreography";

const BOOST_EVENT = "voyagemind:takeoff-boost";
const STAGE_EVENT = "voyagemind:stage-change";

export function dispatchTakeoffBoost(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(BOOST_EVENT));
}

export function onTakeoffBoost(handler: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(BOOST_EVENT, handler);
  return () => window.removeEventListener(BOOST_EVENT, handler);
}

export function dispatchStageChange(meta: FlightStageMeta): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<FlightStageMeta>(STAGE_EVENT, { detail: meta }));
}

export function onStageChangeEvent(
  handler: (meta: FlightStageMeta) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (e: Event) => {
    const custom = e as CustomEvent<FlightStageMeta>;
    if (custom.detail) handler(custom.detail);
  };
  window.addEventListener(STAGE_EVENT, listener);
  return () => window.removeEventListener(STAGE_EVENT, listener);
}
