/**
 * A product's forecast (P6.2.2), headless: what Odoo 20's Forecasted report shows, through the
 * method its own screen calls (`get_report_values` on `stock.forecasted_product_template` or
 * `stock.forecasted_product_product`). Odoo computes every figure, matches each delivery with
 * the receipt or stock that covers it, and formats the dates; NOVI shows them. The warehouse is
 * Odoo's choice (the user's) unless one is given.
 */
import type { Rpc } from "./model/observable.js";

/** The document behind a receipt or a delivery (a transfer, a sale or purchase order…). */
export interface ForecastDocument {
  _name: string;
  id: number;
  name: string;
}

/** One line: a quantity, where it comes from (stock or a receipt) and what uses it. */
export interface ForecastLine {
  product: { id: number; display_name: string };
  document_in: ForecastDocument | false;
  document_out: ForecastDocument | false;
  /** Formatted by Odoo in the user's language. */
  receipt_date: string | false;
  delivery_date: string | false;
  quantity: number;
  uom_id: { display_name: string };
  /** False when nothing covers the delivery yet. */
  replenishment_filled: boolean;
  /** The delivery is due before its receipt arrives. */
  is_late: boolean;
  receipt_late: boolean;
  delivery_late: boolean;
  /** Stock already reserved for the delivery. */
  reservation: unknown;
  in_transit: boolean;
}

/** A variant's totals. */
export interface ForecastTotals {
  uom: string;
  quantity_on_hand: number;
  virtual_available: number;
  free_qty: number;
  incoming_qty: number;
  outgoing_qty: number;
}

export interface Forecast {
  product: Record<string, ForecastTotals>;
  lines: ForecastLine[];
  multiple_product: boolean;
}

export const FORECAST_MODELS = ["product.template", "product.product"] as const;

/** The forecast of products (templates or variants), in a warehouse or the user's own. */
export async function loadForecast(
  rpc: Rpc,
  model: (typeof FORECAST_MODELS)[number],
  ids: number[],
  warehouseId?: number,
): Promise<Forecast> {
  const report =
    model === "product.template" ? "stock.forecasted_product_template" : "stock.forecasted_product_product";
  const res = await rpc<{ docs: Forecast }>(report, "get_report_values", {
    kwargs: { docids: ids, context: warehouseId ? { warehouse_id: warehouseId } : {} },
  });
  return res.docs;
}

/** The totals over all the variants shown (Odoo's report header), in their unit. */
export function forecastTotals(forecast: Forecast): ForecastTotals {
  const all = Object.values(forecast.product);
  const sum = (k: Exclude<keyof ForecastTotals, "uom">) => all.reduce((s, p) => s + p[k], 0);
  return {
    uom: all[0]?.uom ?? "",
    quantity_on_hand: sum("quantity_on_hand"),
    virtual_available: sum("virtual_available"),
    free_qty: sum("free_qty"),
    incoming_qty: sum("incoming_qty"),
    outgoing_qty: sum("outgoing_qty"),
  };
}

/** The warehouses the user can forecast in (the active companies'). */
export function forecastWarehouses(rpc: Rpc) {
  return rpc<{ id: number; display_name: string }[]>("stock.warehouse", "search_read", {
    kwargs: { domain: [], fields: ["display_name"] },
  });
}
