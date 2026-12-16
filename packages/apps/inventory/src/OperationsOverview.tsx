/**
 * Inventory's overview (P6.4.1): one card per operation type (Receipts, Delivery Orders,
 * Internal Transfers…) with Odoo's own counts — ready to process, waiting, late, backorders.
 * Odoo's card is a QWeb template with labels chosen per kind of operation; NOVI draws the same
 * figures in its own card. Every link runs the operation type's own Odoo method (the button
 * Odoo's card has), so each opens exactly the transfers Odoo counts.
 */
import type { OdooRecord, RecordList } from "@novi/engine";
import { Button, cn, useT } from "@novi/ui";
import type { RecordsOverrideProps } from "@novi/views";

type ButtonNode = Parameters<RecordsOverrideProps["onButton"]>[1];
const method = (name: string): ButtonNode => ({ type: "button", kind: "object", name });

/** Odoo's label for the ready count: what this kind of operation does with ready transfers. */
const READY = { incoming: "inventory.toReceive", outgoing: "inventory.toDeliver" } as const;

const LINKS = [
  ["count_picking_waiting", "get_action_picking_tree_waiting", "inventory.waiting"],
  ["count_picking_late", "get_action_picking_tree_late", "inventory.late"],
  ["count_picking_backorders", "get_action_picking_tree_backorder", "inventory.backorders"],
] as const;

export function OperationsOverview({ data, onButton }: RecordsOverrideProps) {
  const t = useT();
  const records = ((data.list as RecordList).records ?? []).filter(
    (r) => r.values.show_picking_type !== false,
  );
  const warehouses = new Set(records.map((r) => warehouseName(r))).size > 1;
  if (!records.length) return <p className="text-text-muted">{t("inventory.noOperations")}</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {records.map((r) => {
        const v = r.values;
        const ready = Number(v.count_picking_ready ?? 0);
        const code = String(v.code ?? "");
        return (
          <section
            key={r.id}
            aria-label={String(v.name ?? "")}
            className="grid content-start gap-3 rounded-md border border-border bg-surface p-4"
          >
            <header>
              <button
                type="button"
                className="text-left font-semibold hover:text-primary"
                onClick={() => onButton(r, method("get_stock_picking_action_picking_type"))}
              >
                {String(v.name ?? "")}
              </button>
              {warehouses && <p className="text-xs text-text-muted">{warehouseName(r)}</p>}
            </header>
            <div className="flex items-start justify-between gap-3">
              <Button
                size="sm"
                variant={ready ? "primary" : "secondary"}
                onClick={() => onButton(r, method("get_action_picking_tree_ready"))}
              >
                {ready
                  ? t(READY[code as keyof typeof READY] ?? "inventory.toProcess", { n: ready })
                  : t("inventory.open")}
              </Button>
              <ul className="grid min-w-32 gap-1 text-sm">
                {LINKS.filter(([count]) => Number(v[count] ?? 0) > 0).map(([count, name, label]) => (
                  <li key={name}>
                    <button
                      type="button"
                      onClick={() => onButton(r, method(name))}
                      className={cn(
                        "flex w-full justify-between gap-3 rounded px-1 py-0.5 text-left hover:bg-surface-sunken",
                        count === "count_picking_late" && "text-danger",
                      )}
                    >
                      <span>{t(label)}</span>
                      <span className="tabular-nums">{Number(v[count])}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function warehouseName(r: OdooRecord): string {
  const w = r.values.warehouse_id as { display_name?: string } | false | undefined;
  return w ? String(w.display_name ?? "") : "";
}
