/**
 * Scan mode for transfers (P6.1.4, L5 slot on `stock.picking`'s operations): a large input that
 * keeps the focus for a handheld scanner (it types the code and Enter), above Odoo's operations
 * table. Each scan adds one of the product, or the lot, through the engine (`applyScan`); the
 * last scanned line shows big −/+ buttons for fingers. Saving and Validate stay the form's own.
 * Reason: Odoo's barcode screen is its own JavaScript app; this gives warehouse staff scanning
 * on NOVI's form without it. Owner: inventory pilot.
 */
import { applyScan, resolveScan, type Rpc, type ScanResult } from "@novi/engine";
import { Badge, Button, Input, useT } from "@novi/ui";
import type { SlotOverrideProps } from "@novi/views";
import { Minus, Plus, ScanLine } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

export function ScanBox({ record, readonly, children }: SlotOverrideProps & { children?: ReactNode }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ code: string; result: ScanResult } | undefined>();
  const state = record.values.state;
  // the scanner types into the box: it keeps the focus after every scan
  useEffect(() => {
    if (!busy) input.current?.focus();
  }, [busy]);
  const open = !readonly && state !== "done" && state !== "cancel";

  const scan = async (value: string) => {
    setBusy(true);
    try {
      const result = await applyScan(record, await resolveScan(record.rpc as Rpc, value));
      setLast({ code: value, result });
    } finally {
      setBusy(false);
      setCode("");
    }
  };
  const step = (by: 1 | -1) => {
    if (!last?.result.ok) return;
    const line = last.result.line;
    const field = state === "draft" ? "product_uom_qty" : "quantity";
    const next = Math.max(0, Number(line.values[field] || 0) + by);
    line.update(field === "quantity" ? { quantity: next, picked: true } : { product_uom_qty: next });
    setLast({ ...last, result: { ...last.result, [field === "quantity" ? "quantity" : "demand"]: next } });
    input.current?.focus();
  };

  const scannedProduct = last?.result.ok ? last.result.line.values.product_id : false;
  const product =
    scannedProduct && typeof scannedProduct === "object"
      ? String((scannedProduct as { display_name?: string }).display_name ?? "")
      : "";
  return (
    <div className="grid gap-3">
      {open ? (
        <div className="grid gap-2 rounded-lg border border-border bg-surface-sunken p-3">
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim() && !busy) void scan(code.trim());
            }}
          >
            <ScanLine aria-hidden className="size-6 text-text-muted" />
            <Input
              ref={input}
              autoFocus
              value={code}
              disabled={busy}
              aria-label={t("scan.label")}
              placeholder={t("scan.placeholder")}
              className="h-12 text-lg"
              onChange={(e) => setCode(e.target.value)}
            />
          </form>
          {last ? (
            last.result.ok ? (
              <div className="flex flex-wrap items-center gap-3" aria-live="polite">
                <span className="text-lg font-medium">{product}</span>
                <Badge tone={last.result.quantity >= last.result.demand ? "success" : "info"}>
                  {t("scan.count", { done: last.result.quantity, demand: last.result.demand })}
                </Badge>
                <span className="ms-auto flex gap-2">
                  <Button size="lg" aria-label={t("scan.less")} onClick={() => step(-1)}>
                    <Minus aria-hidden />
                  </Button>
                  <Button size="lg" aria-label={t("scan.more")} onClick={() => step(1)}>
                    <Plus aria-hidden />
                  </Button>
                </span>
              </div>
            ) : (
              <p role="alert" className="text-danger">
                {t(`scan.${last.result.reason}`, { code: last.code })}
              </p>
            )
          ) : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}
