/**
 * Files from Odoo, headless: export (P3.5.1) and report files (P3.6.1). Export: Odoo's own export routes, as its client calls them. The field tree from
 * `/web/export/get_fields` (relational fields expand one level at a time), the formats from
 * `/web/export/formats`, saved field lists from `ir.exports` (`/web/export/namelist`), and the file
 * from `/web/export/<format>` (a CSRF-protected form post). Odoo builds the file; NOVI only asks.
 */
import type { OdooContext } from "@novi/odoo-client";
import type { PyValue } from "@novi/odoo-expr";

import type { Rpc } from "./model/observable.js";

/** One field of the tree, as `get_fields` answers it. */
export interface ExportField {
  /** The path, `partner_id/name`. */
  id: string;
  /** The label path, `Customer/Name`. */
  string: string;
  type?: string;
  required?: boolean;
  /** Proposed by Odoo in an import-compatible export. */
  defaultExport?: boolean;
  /** A relation: its fields load on demand (`params`, passed back as Odoo gave them). */
  params?: Record<string, unknown>;
}

export interface ExportFormat {
  tag: string;
  label: string;
  /** Why it can't be used on this server (xlsx without its library). */
  error?: string;
}

export interface ExportTemplate {
  id: number;
  name: string;
}

/** What NOVI needs from the transport: JSON routes and the form post Odoo's download routes take. */
export interface ExportTransport {
  route<T = unknown>(path: string, params?: Record<string, unknown>): Promise<T>;
  postForm(path: string, form: Record<string, string | Blob>): Promise<Response>;
}

/** The records exported: the selection (ids), else everything the search finds (domain). */
export interface ExportTarget {
  model: string;
  ids: number[] | false;
  domain: PyValue[];
  context: OdooContext;
  groupBy?: string[];
}

type RawField = {
  id: string;
  string: string;
  field_type?: string;
  required?: boolean;
  default_export?: boolean;
  children?: boolean;
  relation_field?: string;
  params?: Record<string, unknown>;
};

const toField = (f: RawField): ExportField => ({
  id: f.id,
  string: f.string,
  type: f.field_type,
  required: !!f.required,
  defaultExport: !!f.default_export,
  // a relation's fields are asked with the field itself, as Odoo's client asks them
  params: f.children
    ? {
        ...f.params,
        parent_field_type: f.field_type,
        parent_field: f,
        parent_name: f.string,
        exclude: [f.relation_field],
      }
    : undefined,
});

/** The fields of the model (or of a relation, `parent` its `params`), as Odoo offers them. */
export async function exportFields(
  t: Pick<ExportTransport, "route">,
  target: ExportTarget,
  importCompat: boolean,
  parent?: Record<string, unknown>,
): Promise<ExportField[]> {
  const domain = parent ? [] : target.ids ? [["id", "in", target.ids]] : target.domain;
  const raw = await t.route<RawField[]>("/web/export/get_fields", {
    model: target.model,
    domain,
    import_compat: importCompat,
    ...(parent ?? {}),
  });
  return raw.map(toField);
}

export function exportFormats(t: Pick<ExportTransport, "route">): Promise<ExportFormat[]> {
  return t.route<ExportFormat[]>("/web/export/formats");
}

/** The user's saved field lists for a model (Odoo's `ir.exports`, shared with Odoo's client). */
export function exportTemplates(rpc: Rpc, model: string): Promise<ExportTemplate[]> {
  return rpc<ExportTemplate[]>("ir.exports", "search_read", {
    kwargs: { domain: [["resource", "=", model]], fields: ["name"], order: "name" },
  });
}

/** A saved list's fields, labelled as Odoo labels them. */
export async function templateFields(
  t: Pick<ExportTransport, "route">,
  model: string,
  id: number,
): Promise<ExportField[]> {
  const r = await t.route<{ fields: { id: string; string: string; field_type?: string }[] }>(
    "/web/export/namelist",
    { model, export_id: id },
  );
  return r.fields.map((f) => ({ id: f.id, string: f.string, type: f.field_type }));
}

/** Saves the chosen fields under a name; returns the new list's id. */
export async function saveTemplate(
  rpc: Rpc,
  model: string,
  name: string,
  fields: ExportField[],
): Promise<number> {
  const [saved] = await rpc<{ id: number }[]>("ir.exports", "web_save", {
    ids: [],
    kwargs: {
      vals: {
        name,
        resource: model,
        export_fields: fields.map((f, i) => [0, 0, { name: f.id, sequence: (i + 1) * 10 }]),
      },
      specification: {},
    },
  });
  return saved!.id;
}

export function deleteTemplate(rpc: Rpc, id: number): Promise<unknown> {
  return rpc("ir.exports", "unlink", { ids: [id] });
}

/** Odoo builds the file; returns it with the name Odoo gives it. */
export async function downloadExport(
  t: Pick<ExportTransport, "postForm">,
  target: ExportTarget,
  fields: ExportField[],
  importCompat: boolean,
  format: string,
): Promise<{ blob: Blob; filename: string }> {
  const exported = fields.map((f) => ({ name: f.id, label: f.string, type: f.type }));
  // an import-compatible file starts with the records' External ID, so a re-import updates them
  if (importCompat && !exported.some((f) => f.name === "id"))
    exported.unshift({ name: "id", label: "External ID", type: undefined });
  const res = await t.postForm(`/web/export/${format}`, {
    data: JSON.stringify({
      import_compat: importCompat,
      context: target.context,
      domain: target.domain,
      fields: exported,
      groupby: target.groupBy ?? [],
      ids: target.ids,
      model: target.model,
    }),
  });
  return fileFrom(res, `${target.model}.${format}`);
}

/**
 * The pivot's table as Odoo's `/web/pivot/export_xlsx` takes it (P3.2.4): the header rows, the
 * measure row and the body as the screen shows them. Odoo writes the workbook and names it.
 */
export interface PivotSheet {
  title: string;
  model: string;
  measure_count: number;
  col_group_headers: { title: string; width: number; height: number }[][];
  measure_headers: { title: string; is_bold: boolean }[];
  rows: { title: string; indent: number; values: { value: number | string; is_bold: boolean }[] }[];
}

export async function downloadPivot(
  t: Pick<ExportTransport, "postForm">,
  sheet: PivotSheet,
): Promise<{ blob: Blob; filename: string }> {
  const res = await t.postForm("/web/pivot/export_xlsx", { data: JSON.stringify(sheet) });
  return fileFrom(res, `${sheet.title}.xlsx`);
}

/** A downloaded file, named as Odoo names it (its `Content-Disposition`). */
export async function fileFrom(res: Response, fallback: string): Promise<{ blob: Blob; filename: string }> {
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const filename =
    decodeURIComponent(/filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1] ?? "") ||
    /filename="?([^";]+)"?/i.exec(disposition)?.[1] ||
    fallback;
  return { blob: await res.blob(), filename };
}

/**
 * A report's file (P3.6.1), as Odoo's client gets it: `/report/download` with the report's URL and
 * the user's context, so it is the same file, with the same name, as Odoo prints.
 */
export async function downloadReport(
  t: Pick<ExportTransport, "postForm">,
  report: { url: string; reportType: string; name: string; context: OdooContext },
): Promise<{ blob: Blob; filename: string }> {
  const res = await t.postForm("/report/download", {
    data: JSON.stringify([report.url, report.reportType]),
    context: JSON.stringify(report.context),
  });
  // Odoo answers a failed render with its error as JSON, not a file
  if (res.headers.get("Content-Type")?.includes("json")) {
    const body = (await res.json()) as { message?: string; data?: { message?: string } };
    throw new Error(body.data?.message || body.message || "The report could not be printed");
  }
  return fileFrom(res, `${report.name}.${report.reportType === "qweb-text" ? "txt" : "pdf"}`);
}
