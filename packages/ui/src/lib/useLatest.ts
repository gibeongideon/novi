import { useRef } from "react";

/**
 * The latest value in a ref, for callbacks an effect calls but must not re-run for: a parent's
 * inline `onError={(e) => …}` is a new function every render, and as an effect dependency it
 * re-runs the effect (a load, a state change, a render) forever.
 */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
