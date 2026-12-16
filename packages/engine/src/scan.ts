/**
 * Scanning on a transfer (P6.1.4): what a scanned code is, as Odoo's records say — a product
 * (its barcode, then its internal reference) or a lot/serial number — and what the scan does to
 * the transfer open in the form: one more of that product on its line (a new line when it has
 * none), the lot added to its product's line. On a draft transfer a scan adds to the demand; once
 * reserved it counts what is handled (`quantity` with `picked`, from 0 at the first scan, as
 * reserved isn't handled). The form saves and validates as usual; Odoo computes everything else.
 */
import type { Rpc } from "./model/observable.js";
import type { OdooRecord } from "./model/record.js";

export type Scanned =
  | { kind: "product"; id: number; name: string; tracking: string }
  | { kind: "lot"; id: number; name: string; product: { id: number; display_name: string } };

const first = async <T>(rpc: Rpc, model: string, domain: unknown[], fields: string[]) =>
  (await rpc<T[]>(model, "search_read", { kwargs: { domain, fields, limit: 1 } }))[0];

/** The product or lot a code names (exact match), or undefined. */
export async function resolveScan(rpc: Rpc, code: string): Promise<Scanned | undefined> {
  const value = code.trim();
  if (!value) return undefined;
  for (const field of ["barcode", "default_code"]) {
    const p = await first<{ id: number; display_name: string; tracking: string }>(
      rpc,
      "product.product",
      [[field, "=", value]],
      ["display_name", "tracking"],
    );
    if (p) return { kind: "product", id: p.id, name: p.display_name, tracking: p.tracking };
  }
  const lot = await first<{ id: number; display_name: string; product_id: [number, string] }>(
    rpc,
    "stock.lot",
    [["name", "=", value]],
    ["display_name", "product_id"],
  );
  return lot
    ? {
        kind: "lot",
        id: lot.id,
        name: lot.display_name,
        product: { id: lot.product_id[0], display_name: lot.product_id[1] },
      }
    : undefined;
}

export type ScanResult =
  | { ok: true; line: OdooRecord; quantity: number; demand: number }
  | { ok: false; reason: "unknown" | "not-here" | "done" };

const productOf = (line: OdooRecord) => (line.values.product_id as { id: number } | false) || undefined;

/** Applies a scan to the transfer's operations (`move_ids`), as the form's own edits would. */
export async function applyScan(picking: OdooRecord, scanned: Scanned | undefined): Promise<ScanResult> {
  if (!scanned) return { ok: false, reason: "unknown" };
  const state = picking.values.state;
  if (state === "done" || state === "cancel") return { ok: false, reason: "done" };
  const productId = scanned.kind === "product" ? scanned.id : scanned.product.id;
  const lines = picking.list("move_ids");
  let line = lines.records.find((l) => productOf(l)?.id === productId);
  const added = !line;
  if (!line) {
    if (scanned.kind === "lot") return { ok: false, reason: "not-here" };
    line = await lines.addWithDefaults();
    line.update({ product_id: { id: scanned.id, display_name: scanned.name } });
    await picking.idle();
  }
  if (scanned.kind === "lot" && !line.list("lot_ids").records.some((l) => l.id === scanned.id))
    line.list("lot_ids").link({ id: scanned.id, display_name: scanned.name });
  if (state === "draft") {
    // still being prepared: a scan is one more to receive or send
    line.update({ product_uom_qty: added ? 1 : Number(line.values.product_uom_qty || 0) + 1 });
  } else {
    // reserved is not handled: counting starts at the first scan, which marks the line picked
    const counted = line.values.picked ? Number(line.values.quantity || 0) : 0;
    line.update({ quantity: counted + 1, picked: true });
  }
  await picking.idle();
  return {
    ok: true,
    line,
    quantity: Number(line.values.quantity || 0),
    demand: Number(line.values.product_uom_qty || 0),
  };
}
