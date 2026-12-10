/**
 * Export dialog (L4, P3.5.1): pick fields from Odoo's own tree (`/web/export/get_fields`, relations
 * open one level at a time), a format Odoo offers, and download the file Odoo builds. Starts with the
 * list's columns (and, import-compatible, the fields Odoo proposes). Saved field lists are Odoo's
 * `ir.exports`, shared with Odoo's client. Not offered (D-54): the export language, drag reordering.
 */
import {
  deleteTemplate,
  downloadExport,
  type ExportField,
  exportFields,
  type ExportFormat,
  exportFormats,
  type ExportTarget,
  type ExportTemplate,
  exportTemplates,
  saveTemplate,
  templateFields,
  useFileTransport,
} from "@novi/engine";
import type { ListSchema } from "@novi/odoo-meta";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Input,
  Select,
  Skeleton,
  useLatest,
  useT,
} from "@novi/ui";
import { ChevronDown, ChevronRight, Download, Plus, Trash2, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { useOptionalColumns, visibleColumns } from "./ListView.js";

export interface ExportDialogProps {
  target: ExportTarget;
  /** The list exported from: its visible columns (as the user chose them) are chosen at first. */
  list?: { schema: ListSchema; evalContext: Record<string, unknown>; storageKey?: string };
  onClose(): void;
  onError(error: unknown): void;
}

export function ExportDialog({ target, list, onClose, onError }: ExportDialogProps) {
  const t = useT();
  const { shown } = useOptionalColumns(list?.schema, list?.storageKey);
  const defaults = list
    ? visibleColumns(list.schema, list.evalContext, shown).flatMap((c) =>
        c.type === "field"
          ? [c.name]
          : c.type === "column"
            ? c.children.flatMap((x) => (x.type === "field" ? [x.name] : []))
            : [],
      )
    : [];
  const io = useFileTransport();
  const [compat, setCompat] = useState(false);
  const [formats, setFormats] = useState<ExportFormat[]>([]);
  const [format, setFormat] = useState("xlsx");
  const [root, setRoot] = useState<ExportField[]>();
  const [open, setOpen] = useState<Record<string, ExportField[] | undefined>>({});
  const [chosen, setChosen] = useState<ExportField[]>([]);
  const [query, setQuery] = useState("");
  const [templates, setTemplates] = useState<ExportTemplate[]>([]);
  const [template, setTemplate] = useState<number>();
  const [naming, setNaming] = useState<string>();
  const [busy, setBusy] = useState(false);

  const failed = useLatest(onError);
  useEffect(() => {
    const onError = (e: unknown) => failed.current(e);
    exportFormats(io).then((f) => {
      setFormats(f);
      setFormat((cur) =>
        f.some((x) => x.tag === cur && !x.error) ? cur : (f.find((x) => !x.error)?.tag ?? cur),
      );
    }, onError);
    exportTemplates(io.rpc, target.model).then(setTemplates, onError);
  }, [io, target.model, failed]);

  // the tree, again when the mode changes (Odoo offers other fields); the choice starts over
  useEffect(() => {
    let live = true;
    setRoot(undefined);
    setOpen({});
    exportFields(io, target, compat).then((fields) => {
      if (!live) return;
      setRoot(fields);
      const byId = new Map(fields.map((f) => [f.id, f]));
      const first = defaults.map((d) => byId.get(d)).filter((f): f is ExportField => !!f);
      const proposed = compat ? fields.filter((f) => f.defaultExport) : [];
      setChosen([...new Map([...first, ...proposed].map((f) => [f.id, f])).values()]);
      setTemplate(undefined);
    }, onError);
    return () => {
      live = false;
    };
    // target and defaults are fixed for the dialog's life
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [io, compat]);

  const has = useMemo(() => new Set(chosen.map((f) => f.id)), [chosen]);
  const add = (f: ExportField) => !has.has(f.id) && setChosen((c) => [...c, f]);
  const toggle = (f: ExportField) => {
    if (open[f.id]) return setOpen((o) => ({ ...o, [f.id]: undefined }));
    exportFields(io, target, compat, f.params).then(
      (kids) => setOpen((o) => ({ ...o, [f.id]: kids })),
      onError,
    );
  };
  const pick = (id: string) => {
    const tid = Number(id) || undefined;
    setTemplate(tid);
    if (tid) templateFields(io, target.model, tid).then(setChosen, onError);
  };
  const save = async () => {
    const name = naming?.trim();
    if (!name) return;
    try {
      const id = await saveTemplate(io.rpc, target.model, name, chosen);
      setTemplates((ts) => [...ts, { id, name }].sort((a, b) => a.name.localeCompare(b.name)));
      setTemplate(id);
      setNaming(undefined);
    } catch (e) {
      onError(e);
    }
  };
  const remove = async () => {
    if (!template) return;
    try {
      await deleteTemplate(io.rpc, template);
      setTemplates((ts) => ts.filter((x) => x.id !== template));
      setTemplate(undefined);
    } catch (e) {
      onError(e);
    }
  };
  const run = async () => {
    setBusy(true);
    try {
      const { blob, filename } = await downloadExport(io, target, chosen, compat, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onClose();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  // searching looks through every field loaded so far, like Odoo's dialog
  const q = query.trim().toLowerCase();
  const found = q
    ? [...(root ?? []), ...Object.values(open).flatMap((x) => x ?? [])].filter((f) =>
        f.string.toLowerCase().includes(q),
      )
    : undefined;

  const row = (f: ExportField): ReactNode => (
    <li key={f.id}>
      <div className="group/f flex items-center gap-1 rounded-sm hover:bg-surface-sunken">
        {f.params && !found ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            aria-expanded={!!open[f.id]}
            aria-label={t(open[f.id] ? "export.collapse" : "export.expand", { name: f.string })}
            onClick={() => toggle(f)}
          >
            {open[f.id] ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
          </Button>
        ) : (
          <span className="size-6 shrink-0" />
        )}
        <button
          type="button"
          className="min-w-0 flex-1 truncate py-1 text-start disabled:text-text-muted"
          disabled={has.has(f.id)}
          onClick={() => add(f)}
          aria-label={t("export.add", { name: f.string })}
        >
          {found ? f.string : (f.string.split("/").at(-1) ?? f.string)}
          {f.required ? <span className="text-danger"> *</span> : null}
        </button>
        {!has.has(f.id) ? (
          <Plus aria-hidden className="me-1 size-4 text-text-muted opacity-0 group-hover/f:opacity-100" />
        ) : null}
      </div>
      {!found && open[f.id] ? <ul className="ps-5">{open[f.id]!.map(row)}</ul> : null}
    </li>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="xl">
        <DialogTitle>{t("export.title")}</DialogTitle>
        <DialogDescription>
          {target.ids ? t("export.selected", { n: target.ids.length }) : t("export.all")}
        </DialogDescription>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <fieldset className="flex items-center gap-4">
            <legend className="sr-only">{t("export.format")}</legend>
            {formats.map((f) => (
              <label key={f.tag} className="flex items-center gap-1.5" title={f.error}>
                <input
                  type="radio"
                  name="export-format"
                  value={f.tag}
                  checked={format === f.tag}
                  disabled={!!f.error}
                  onChange={() => setFormat(f.tag)}
                  className="accent-primary"
                />
                {f.label}
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={compat}
              onChange={(e) => setCompat(e.target.checked)}
              className="accent-primary"
            />
            {t("export.compat")}
          </label>
        </div>
        <div className="grid min-h-0 gap-4 md:grid-cols-2">
          <section className="grid min-h-0 content-start gap-2" aria-label={t("export.available")}>
            <Input
              type="search"
              value={query}
              placeholder={t("export.search")}
              aria-label={t("export.search")}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="h-80 overflow-auto rounded-md border border-border p-1 text-sm">
              {!root ? <Skeleton className="h-full w-full" /> : <ul>{(found ?? root).map(row)}</ul>}
            </div>
          </section>
          <section className="grid min-h-0 content-start gap-2" aria-label={t("export.chosen")}>
            <div className="flex items-center gap-2">
              {naming === undefined ? (
                <>
                  <Select
                    aria-label={t("export.template")}
                    value={template ?? ""}
                    onChange={(e) => pick(e.target.value)}
                  >
                    <option value="">{t("export.noTemplate")}</option>
                    {templates.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </Select>
                  {template ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("export.deleteTemplate")}
                      onClick={() => void remove()}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!chosen.length}
                    onClick={() => setNaming("")}
                  >
                    {t("export.saveTemplate")}
                  </Button>
                </>
              ) : (
                <form
                  className="flex w-full items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save();
                  }}
                >
                  <Input
                    autoFocus
                    value={naming}
                    aria-label={t("export.templateName")}
                    placeholder={t("export.templateName")}
                    onChange={(e) => setNaming(e.target.value)}
                  />
                  <Button type="submit" size="sm" disabled={!naming.trim()}>
                    {t("save")}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setNaming(undefined)}>
                    {t("cancel")}
                  </Button>
                </form>
              )}
            </div>
            <ol className="h-80 overflow-auto rounded-md border border-border p-1 text-sm">
              {chosen.length ? (
                chosen.map((f) => (
                  <li key={f.id} className="flex items-center gap-1 rounded-sm px-2 hover:bg-surface-sunken">
                    <span className="min-w-0 flex-1 truncate py-1">{f.string}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-6"
                      aria-label={t("export.remove", { name: f.string })}
                      onClick={() => setChosen((c) => c.filter((x) => x.id !== f.id))}
                    >
                      <X aria-hidden />
                    </Button>
                  </li>
                ))
              ) : (
                <li className="p-4 text-center text-text-muted">{t("export.none")}</li>
              )}
            </ol>
          </section>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button variant="primary" disabled={!chosen.length || busy} onClick={() => void run()}>
            <Download aria-hidden />
            {t("export.download")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
