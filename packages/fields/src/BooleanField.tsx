/**
 * boolean (P2.13.3), and the `boolean_toggle` widget as a switch: one control in every mode;
 * read-only is a disabled control. Also Odoo's favourite star and the switch that confirms (P6.2.1).
 */
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  useT,
} from "@novi/ui";
import { Star } from "lucide-react";
import { useState } from "react";

import type { FieldComponent, FieldProps } from "./contract.js";

function Bool({ toggle, ...p }: FieldProps<boolean> & { toggle: boolean }) {
  const disabled = p.mode === "read" || p.readonly;
  if (!toggle)
    return (
      <input
        id={p.name}
        aria-label={p.label}
        type="checkbox"
        className="size-4 accent-primary"
        checked={!!p.value}
        disabled={disabled}
        onChange={(e) => p.onChange(e.target.checked)}
        onClick={(e) => e.stopPropagation()}
      />
    );
  return (
    <button
      id={p.name}
      type="button"
      role="switch"
      aria-checked={!!p.value}
      aria-label={p.label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        p.onChange(!p.value);
      }}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        p.value ? "bg-primary" : "bg-border",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "inline-block size-4 rounded-full bg-surface shadow transition-transform",
          p.value ? "translate-x-4" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

export const BooleanField: FieldComponent = (p: FieldProps<boolean>) => <Bool {...p} toggle={false} />;
export const ToggleField: FieldComponent = (p: FieldProps<boolean>) => <Bool {...p} toggle />;

/** `boolean_favorite`: a star that marks the record as a favourite (clickable in lists too, as in Odoo). */
export function FavoriteField(p: FieldProps<boolean>) {
  const t = useT();
  return (
    <button
      id={p.name}
      type="button"
      aria-pressed={!!p.value}
      aria-label={p.value ? t("fields.unfavorite") : t("fields.favorite")}
      disabled={p.readonly}
      onClick={(e) => {
        e.stopPropagation();
        p.onChange(!p.value);
      }}
      className={cn("inline-flex disabled:opacity-50", p.value ? "text-warning" : "text-text-muted")}
    >
      <Star aria-hidden className={cn("size-5", p.value && "fill-current")} />
    </button>
  );
}

/**
 * `confirm_boolean` (stock_account's lot valuation): a switch that asks first, because Odoo
 * revalues the product's stock when it changes.
 */
export function ConfirmToggleField(p: FieldProps<boolean>) {
  const t = useT();
  const [asking, setAsking] = useState<boolean | null>(null);
  return (
    <>
      <Bool {...p} toggle onChange={(v) => setAsking(v)} />
      <Dialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <DialogContent size="sm">
          <DialogTitle>{p.label ?? p.meta.string}</DialogTitle>
          <DialogDescription>{t("fields.confirmValuation")}</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAsking(null)}>
              {t("cancel")}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (asking !== null) p.onChange(asking);
                setAsking(null);
              }}
            >
              {t("ok")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
