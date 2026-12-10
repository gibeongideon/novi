/** @novi/realtime: Odoo bus (websocket) client and query invalidation. */
export { Bus, type BusNotification, type BusOptions, type BusState } from "./bus.js";
export { type BusEffects, effectsOf, touches } from "./effects.js";
export { RealtimeProvider, useBusEffects } from "./RealtimeProvider.js";
