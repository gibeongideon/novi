/** `color` on a char field (P2.13.10): a hex colour as a swatch and its code; picked with the platform's colour input. */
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
