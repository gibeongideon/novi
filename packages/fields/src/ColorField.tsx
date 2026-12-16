/** `color` on a char field (P2.13.10): a hex colour as a swatch and its code; picked with the platform's colour input. */
import { cn, useT } from "@novi/ui";

import type { FieldProps } from "./contract.js";

const HEX = /^#[0-9a-f]{6}$/i;

export function ColorField({ name, value, mode, readonly, onChange, label }: FieldProps<string | false>) {
  const hex = value && HEX.test(value) ? value : undefined;
  if (mode === "edit" && !readonly)
    return (
      <input
        id={name}
        type="color"
        aria-label={label}
        className="h-8 w-12 cursor-pointer rounded-md border border-border bg-surface"
        value={hex ?? ""} // empty: the browser shows its default
        onChange={(e) => onChange(e.target.value)}
      />
    );
  return hex ? (
    <span className="inline-flex items-center gap-2">
      <svg className="size-4 rounded-sm" viewBox="0 0 1 1" aria-hidden>
        <rect width="1" height="1" fill={hex} />
      </svg>
      <span className="font-mono text-xs">{hex}</span>
    </span>
  ) : null;
}

/** Odoo's colour index (1–11; 0 = none) on NOVI's own 8-colour palette (tags, colour pickers). */
export const colorHue = (color: unknown): number | undefined =>
  typeof color === "number" && color > 0 ? ((color - 1) % 8) + 1 : undefined;

const PALETTE = [0, 1, 2, 3, 4, 5, 6, 7, 8];

function Swatch({ index, className }: { index: number; className?: string }) {
  const hue = colorHue(index);
  return (
    <span
      aria-hidden
      data-tone={hue}
      className={cn(
        "block size-5 rounded-full border",
        hue ? "novi-tag bg-[var(--tag)]" : "border-dashed border-border",
        className,
      )}
    />
  );
}

/**
 * `color_picker` / `kanban_color_picker` on an integer (a department's, a tag's colour): Odoo's
 * colour index as a swatch of NOVI's palette; edited by picking a swatch (no colour, or one of 8).
 */
export function ColorIndexField({ value, mode, readonly, onChange, label }: FieldProps<number | false>) {
  const t = useT();
  const current = typeof value === "number" ? value : 0;
  const name = (i: number) => (i ? t("fields.colorN", { n: i }) : t("fields.noColor"));
  if (mode !== "edit" || readonly)
    return (
      <span title={name(current)}>
        <Swatch index={current} />
      </span>
    );
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {PALETTE.map((i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={colorHue(current) === colorHue(i)}
          aria-label={name(i)}
          title={name(i)}
          className={cn(
            "rounded-full p-0.5 outline-none ring-offset-1 focus-visible:ring-2 focus-visible:ring-primary",
            colorHue(current) === colorHue(i) && "ring-2 ring-text",
          )}
          onClick={() => onChange(i)}
        >
          <Swatch index={i} />
        </button>
      ))}
    </div>
  );
}
