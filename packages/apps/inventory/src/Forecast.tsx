/**
 * Odoo's Forecasted report for a product (P6.2.2), for the `stock_forecasted` client action that
 * the product's Forecasted button opens. Odoo computes the lines (each delivery with the stock
 * or receipt that covers it) and the totals, and formats the dates; NOVI lays them out: the
 * product's totals, then one row per line, its documents opening their records. Without a
 * product (opened from a menu), it says where to open it from.
 */
import {
  type Forecast as ForecastData,
  FORECAST_MODELS,
  type ForecastDocument,
  type ForecastLine,
  forecastTotals,
  forecastWarehouses,
  loadForecast,
  useFileTransport,
  useFormat,
} from "@novi/engine";
import { Badge, cn, Select, Skeleton, StatTile, useT } from "@novi/ui";
import type { ClientActionProps } from "@novi/views";
import { useEffect, useState } from "react";

const TOTALS = ["quantity_on_hand", "virtual_available", "free_qty", "incoming_qty", "outgoing_qty"] as const;

export function Forecast({ context, onAction, onError }: ClientActionProps) {
  const t = useT();
  const fmt = useFormat();
  const { rpc } = useFileTransport();
  const model = FORECAST_MODELS.find((m) => m === context.active_model);
  const ids =
    (context.active_ids as number[] | undefined) ?? (context.active_id ? [Number(context.active_id)] : []);
  const [warehouses, setWarehouses] = useState<{ id: number; display_name: string }[]>([]);
  const [warehouse, setWarehouse] = useState<number>();
  const [data, setData] = useState<ForecastData>();

  useEffect(() => {
    forecastWarehouses(rpc).then(setWarehouses).catch(onError);
  }, [rpc, onError]);

  useEffect(() => {
    if (!model || !ids.length) return;
    setData(undefined);
    loadForecast(rpc, model, ids, warehouse).then(setData).catch(onError);
    // ids come from the action's context: stable for this screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rpc, model, ids.join(), warehouse, onError]);

  if (!model || !ids.length) return <p className="text-text-muted">{t("forecast.noProduct")}</p>;
  if (!data) return <Skeleton className="h-96" />;

  const totals = forecastTotals(data);
  const qty = (n: number) => fmt.float(n);
  const open = (doc: ForecastDocument) =>
    onAction({
      type: "ir.actions.act_window",
      res_model: doc._name,
      res_id: doc.id,
      views: [[false, "form"]],
    });
  const document = (doc: ForecastDocument | false, fallback: string) =>
    doc ? (
      <button type="button" className="text-primary hover:underline" onClick={() => open(doc)}>
        {doc.name}
      </button>
    ) : (
      <span className="text-text-muted">{fallback}</span>
    );
  const source = (l: ForecastLine) =>
    l.in_transit
      ? t("forecast.inTransit")
      : l.replenishment_filled
        ? t("forecast.inStock")
        : t("forecast.notAvailable");

  return (
    <div className="grid gap-4">
      {warehouses.length > 1 && (
        <Select
          className="w-auto justify-self-start"
          aria-label={t("forecast.warehouse")}
          value={warehouse ?? ""}
          onChange={(e) => setWarehouse(e.target.value ? Number(e.target.value) : undefined)}
        >
          <option value="">{t("forecast.myWarehouse")}</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.display_name}
            </option>
          ))}
        </Select>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {TOTALS.map((k) => (
          <StatTile
            key={k}
            label={t(`forecast.${k}`)}
            value={`${qty(totals[k])} ${totals.uom}`}
            negative={k === "virtual_available" && totals[k] < 0}
          />
        ))}
      </div>
      <div className="overflow-auto rounded-md border border-border bg-surface">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface-sunken">
            <tr>
              {data.multiple_product && (
                <th className="px-3 py-2 text-left font-semibold">{t("forecast.product")}</th>
              )}
              <th className="px-3 py-2 text-left font-semibold">{t("forecast.replenishment")}</th>
              <th className="px-3 py-2 text-left font-semibold">{t("forecast.receiptDate")}</th>
              <th className="px-3 py-2 text-left font-semibold">{t("forecast.usedBy")}</th>
              <th className="px-3 py-2 text-left font-semibold">{t("forecast.deliveryDate")}</th>
              <th className="px-3 py-2 text-right font-semibold">{t("forecast.quantity")}</th>
            </tr>
          </thead>
          <tbody>
            {data.lines.length ? (
              data.lines.map((l, i) => (
                <tr key={i} className="border-t border-border">
                  {data.multiple_product && <td className="px-3 py-1.5">{l.product.display_name}</td>}
                  <td className="px-3 py-1.5">
                    <span className="inline-flex items-center gap-2">
                      {document(l.document_in, source(l))}
                      {l.reservation ? <Badge tone="info">{t("forecast.reserved")}</Badge> : null}
                    </span>
                  </td>
                  <td className={cn("px-3 py-1.5", l.receipt_late && "text-danger")}>
                    {l.receipt_date || ""}
                  </td>
                  <td className="px-3 py-1.5">{document(l.document_out, t("forecast.free"))}</td>
                  <td className={cn("px-3 py-1.5", l.delivery_late && "text-danger")}>
                    <span className="inline-flex items-center gap-2">
                      {l.delivery_date || ""}
                      {l.is_late && <Badge tone="warning">{t("forecast.late")}</Badge>}
                    </span>
                  </td>
                  <td
                    className={cn(
                      "px-3 py-1.5 text-right tabular-nums",
                      !l.replenishment_filled && "text-danger",
                    )}
                  >
                    {qty(l.quantity)} {l.uom_id.display_name}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-text-muted">
                  {t("forecast.empty")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
