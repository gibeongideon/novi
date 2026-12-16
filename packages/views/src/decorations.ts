/**
 * Odoo's `decoration-*` attributes (rows and fields): which hold for a record, as NOVI's own
 * classes for text, or as the one tone a widget colours its value with (badges).
 */
import type { Decoration } from "@novi/fields";
import { evaluateBool } from "@novi/odoo-expr";

/** Odoo decoration names → NOVI's own tokens (meaning kept, look ours). */
const CLASS: Record<string, string> = {
  danger: "text-danger",
  warning: "text-warning",
  success: "text-success",
  info: "text-info",
  primary: "text-primary",
  muted: "text-text-muted",
  bf: "font-semibold",
  it: "italic",
};

/** An arch expression for a record; one we can't evaluate never hides or styles data. */
export const holds = (expr: string | boolean | undefined, ctx: Record<string, unknown>): boolean => {
  if (typeof expr !== "string") return !!expr;
  try {
    return evaluateBool(expr, ctx as never);
  } catch {
    return false;
  }
};

/** The classes of the decorations that hold. */
export const decorationClasses = (decs: Record<string, string> | undefined, ctx: Record<string, unknown>) =>
  Object.entries(decs ?? {})
    .filter(([, expr]) => holds(expr, ctx))
    .map(([name]) => CLASS[name]);

const TONES: Decoration[] = ["danger", "warning", "success", "info", "primary", "muted"];

/** The colour a widget shows its value in: the first colour decoration that holds. */
export const decorationTone = (decs: Record<string, string> | undefined, ctx: Record<string, unknown>) =>
  decs ? TONES.find((d) => d in decs && holds(decs[d], ctx)) : undefined;
