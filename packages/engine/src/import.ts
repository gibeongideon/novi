/**
 * Import (P3.5.2), headless: Odoo's own `base_import.import`, through ordinary calls. The file goes
 * into the import record (`web_save`, no upload route), `parse_preview` reads its columns and
 * proposes a field for each, `execute_import` tests (`dryrun`) or imports it in batches, resuming
 * where the last batch stopped (`nextrow`). Odoo parses, matches, validates and writes; NOVI shows.
 */
import type { OdooContext } from "@novi/odoo-client";

import type { Rpc } from "./model/observable.js";

/** A field a column can be imported into (a path, `country_id/id`), with its label path. */
export interface ImportTarget {
  path: string;
  label: string;
  required: boolean;
  type: string;
}

/** One column of the file: its header, examples, and the field Odoo proposes for it. */
export interface ImportColumn {
  index: number;
  header: string;
  examples: string[];
  /** The field it goes into (`false`: not imported). */
  field: string | false;
}

export interface ImportPreview {
  columns: ImportColumn[];
  /** Every field of the model a column can go into, as Odoo's tree lists them (relations nested). */
  targets: ImportTarget[];
  rows: number;
  /** The options Odoo settled on (the separator it detected …): sent back as they are. */
  options: ImportOptions;
}

/** An error or warning Odoo found: on records (counted from 1, the header line not counted) or on the file. */
export interface ImportMessage {
  type: "error" | "warning" | "info";
  message: string;
  /** The column's field, when the message is about one. */
  field?: string;
  rows?: { from: number; to: number };
}

export interface ImportResult {
  ids: number[];
  messages: ImportMessage[];
}

export type ImportOptions = Record<string, unknown>;

/** Odoo's client's starting options (CSV formatting guessed by Odoo, headers on, batches of 2000). */
export const DEFAULT_IMPORT_OPTIONS: ImportOptions = {
  encoding: "",
  separator: "",
  quoting: '"',
  date_format: "",
  datetime_format: "",
  float_thousand_separator: ",",
  float_decimal_separator: ".",
  advanced: true,
  has_headers: true,
  keep_matches: false,
  limit: 2000,
  sheets: [],
  sheet: "",
  skip: 0,
  tracking_disable: true,
  import_skip_records: [],
  import_set_empty_fields: [],
  fallback_values: {},
  name_create_enabled_fields: {},
};

type TreeField = { name: string; string: string; required?: boolean; type: string; fields?: TreeField[] };

/** Odoo's tree as one list of paths (relations one level deep, as Odoo's "advanced" mode). */
function flatten(tree: TreeField[], prefix: TreeField[] = []): ImportTarget[] {
  return tree.flatMap((f) => {
    const chain = [...prefix, f];
    const self: ImportTarget = {
      path: chain.map((x) => x.name).join("/"),
      label: chain.map((x) => x.string).join(" / "),
      required: !prefix.length && !!f.required,
      type: f.type,
    };
    return [self, ...flatten(f.fields ?? [], chain)];
  });
}

/** Puts the file in a new import record for `model`; returns its id. */
export async function startImport(
  rpc: Rpc,
  model: string,
  file: { name: string; type: string; base64: string },
): Promise<number> {
  const [saved] = await rpc<{ id: number }[]>("base_import.import", "web_save", {
    ids: [],
    kwargs: {
      vals: { res_model: model, file: file.base64, file_name: file.name, file_type: file.type },
      specification: {},
    },
  });
  return saved!.id;
}

/** Odoo reads the file: its columns, examples and proposed fields. Throws Odoo's parse error. */
export async function previewImport(
  rpc: Rpc,
  id: number,
  options: ImportOptions = DEFAULT_IMPORT_OPTIONS,
): Promise<ImportPreview> {
  const r = await rpc<{
    error?: string;
    fields: TreeField[];
    matches: Record<string, string[]> | false;
    headers: string[] | false;
    preview: string[][];
    num_rows: number;
    options: ImportOptions;
  }>("base_import.import", "parse_preview", { ids: [id], kwargs: { options } });
  if (r.error) throw new ImportFileError(r.error);
  const headers = r.headers || r.preview.map((_, i) => String(i + 1));
  return {
    columns: headers.map((header, index) => ({
      index,
      header,
      examples: r.preview[index] ?? [],
      field: r.matches && r.matches[index] ? r.matches[index]!.join("/") : false,
    })),
    targets: flatten(r.fields),
    // Odoo counts the header line among the rows
    rows: r.num_rows - (r.headers ? 1 : 0),
    options: { ...options, ...r.options },
  };
}

/** The file can't be read (Odoo's message): shown on the file, not as a crash. */
export class ImportFileError extends Error {
  override name = "ImportFileError";
}

/**
 * Tests (`dryrun`) or imports the columns into their fields, batch by batch until Odoo says it is
 * done or finds errors (then nothing of that batch is written). `onBatch` reports the next row.
 */
export async function runImport(
  rpc: Rpc,
  id: number,
  preview: ImportPreview,
  opts: { dryrun: boolean; context?: OdooContext; onBatch?(nextRow: number): void },
): Promise<ImportResult> {
  const fields = preview.columns.map((c) => c.field);
  const columns = preview.columns.map((c) => c.header);
  const ids: number[] = [];
  let skip = 0;
  for (;;) {
    const r = await rpc<{
      ids?: number[] | false;
      messages?: (Omit<ImportMessage, "field"> & { field?: string; field_path?: string[] })[];
      nextrow?: number | false;
    }>("base_import.import", "execute_import", {
      ids: [id],
      kwargs: {
        fields,
        columns,
        options: { ...preview.options, skip },
        dryrun: opts.dryrun,
        context: { ...opts.context, tracking_disable: true },
      },
    });
    ids.push(...(r.ids || []));
    const messages = (r.messages ?? []).map((m) => ({
      type: m.type,
      message: m.message,
      field: m.field_path?.join("/") ?? m.field,
      rows: m.rows ? { from: m.rows.from + 1, to: m.rows.to + 1 } : undefined,
    }));
    if (messages.some((m) => m.type === "error") || !r.nextrow) return { ids, messages };
    skip = r.nextrow;
    opts.onBatch?.(skip);
  }
}
