/**
 * Import dialog (L4, P3.5.2–3): a CSV or spreadsheet file read by Odoo's own `base_import`; each
 * column goes into the field Odoo proposes, or one the user picks; Test checks everything without
 * writing, Import writes. Odoo's errors are shown on their column and rows (P3.5.3). Not offered
 * (D-55): Odoo's formatting options (Odoo detects separator, encoding and date formats itself),
 * saved mappings, images in zip files.
 */
import {
  type ImportMessage,
  type ImportPreview,
  type ImportResult,
  previewImport,
  runImport,
  startImport,
  useFileTransport,
} from "@novi/engine";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Select,
  Skeleton,
  useT,
} from "@novi/ui";
import { CheckCircle2, FileUp, TriangleAlert } from "lucide-react";
import { useState } from "react";

export interface ImportDialogProps {
  model: string;
  context: Record<string, unknown>;
  /** The records were imported (their ids). */
  onDone(ids: number[]): void;
  onClose(): void;
  onError(error: unknown): void;
}

/** File types Odoo reads, when the browser doesn't say. */
const TYPES: Record<string, string> = {
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
};

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",", 2)[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function ImportDialog({ model, context, onDone, onClose, onError }: ImportDialogProps) {
  const t = useT();
  const { rpc } = useFileTransport();
  const [id, setId] = useState<number>();
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<ImportPreview>();
  const [fileError, setFileError] = useState<string>();
  const [result, setResult] = useState<ImportResult & { tested: boolean }>();
  const [busy, setBusy] = useState<false | "reading" | "test" | "import">(false);
  const [progress, setProgress] = useState(0);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy("reading");
    setFileName(file.name);
    setPreview(undefined);
    setResult(undefined);
    setFileError(undefined);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      const importId = await startImport(rpc, model, {
        name: file.name,
        type: file.type || TYPES[ext] || "text/csv",
        base64: await readBase64(file),
      });
      setId(importId);
      setPreview(await previewImport(rpc, importId));
    } catch (e) {
      if (e instanceof Error && e.name === "ImportFileError") setFileError(e.message);
      else onError(e);
    } finally {
      setBusy(false);
    }
  };

  const map = (index: number, field: string) => {
    if (!preview) return;
    setResult(undefined);
    setPreview({
      ...preview,
      columns: preview.columns.map((c) => (c.index === index ? { ...c, field: field || false } : c)),
    });
  };

  const run = async (dryrun: boolean) => {
    if (!preview || id === undefined) return;
    setBusy(dryrun ? "test" : "import");
    setProgress(0);
    try {
      const r = await runImport(rpc, id, preview, { dryrun, context, onBatch: setProgress });
      const failed = r.messages.some((m) => m.type === "error");
      if (!dryrun && !failed) return onDone(r.ids);
      setResult({ ...r, tested: dryrun });
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  const byField = new Map<string, ImportMessage[]>();
  const general: ImportMessage[] = [];
  for (const m of result?.messages ?? []) {
    const column = m.field && preview?.columns.find((c) => c.field === m.field);
    if (column) byField.set(m.field!, [...(byField.get(m.field!) ?? []), m]);
    else general.push(m);
  }
  const where = (m: ImportMessage) =>
    m.rows
      ? m.rows.from === m.rows.to
        ? t("import.row", { n: m.rows.from })
        : t("import.rows", m.rows)
      : "";
  const mapped = preview?.columns.some((c) => c.field);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent size="xl">
        <DialogTitle>{t("import.title")}</DialogTitle>
        <DialogDescription>{t("import.description")}</DialogDescription>
        <label className="flex cursor-pointer items-center gap-3 rounded-md border border-dashed border-border p-4 hover:bg-surface-sunken focus-within:outline-2 focus-within:outline-primary">
          <FileUp aria-hidden className="size-5 text-text-muted" />
          <span className="min-w-0 flex-1 truncate">{fileName || t("import.choose")}</span>
          <input
            type="file"
            accept=".csv,.xlsx,.xls,.ods"
            className="sr-only"
            disabled={!!busy}
            onChange={(e) => void choose(e.target.files?.[0])}
          />
          {preview ? <Badge>{t("import.count", { n: preview.rows })}</Badge> : null}
        </label>
        {fileError ? (
          <p role="alert" className="text-danger">
            {fileError}
          </p>
        ) : null}
        {busy === "reading" ? <Skeleton className="h-40 w-full" /> : null}
        {result ? (
          <div role="status" className="grid gap-1 rounded-md border border-border p-3">
            {result.messages.some((m) => m.type === "error") ? (
              <p className="flex items-center gap-2 font-medium text-danger">
                <TriangleAlert aria-hidden className="size-4" />
                {t("import.failed")}
              </p>
            ) : (
              <p className="flex items-center gap-2 font-medium text-success">
                <CheckCircle2 aria-hidden className="size-4" />
                {t("import.valid")}
              </p>
            )}
            {general.map((m, i) => (
              <p key={i} className={m.type === "error" ? "text-danger" : "text-text-muted"}>
                {[where(m), m.message].filter(Boolean).join(": ")}
              </p>
            ))}
          </div>
        ) : null}
        {preview ? (
          <div className="max-h-96 overflow-auto rounded-md border border-border">
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0 bg-surface-sunken">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    {t("import.column")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    {t("import.field")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {preview.columns.map((c) => {
                  const errors = c.field ? (byField.get(c.field) ?? []) : [];
                  return (
                    <tr key={c.index} className="border-t border-border align-top">
                      <th scope="row" className="px-3 py-2 text-start font-normal">
                        <span className="font-medium">{c.header}</span>
                        <span className="block truncate text-text-muted">
                          {c.examples.slice(0, 2).join(", ")}
                        </span>
                      </th>
                      <td className="grid gap-1 px-3 py-2">
                        <Select
                          aria-label={t("import.fieldFor", { name: c.header })}
                          value={c.field || ""}
                          invalid={errors.some((m) => m.type === "error") ? errors[0]!.message : undefined}
                          onChange={(e) => map(c.index, e.target.value)}
                        >
                          <option value="">{t("import.skip")}</option>
                          {preview.targets.map((f) => (
                            <option key={f.path} value={f.path}>
                              {f.required ? `${f.label} *` : f.label}
                            </option>
                          ))}
                        </Select>
                        {errors.map((m, i) => (
                          <span key={i} className={m.type === "error" ? "text-danger" : "text-text-muted"}>
                            {[where(m), m.message].filter(Boolean).join(": ")}
                          </span>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        <DialogFooter>
          {busy === "test" || busy === "import" ? (
            <span role="status" className="me-auto text-text-muted">
              {progress
                ? t("import.progress", { n: progress })
                : t(busy === "test" ? "import.testing" : "import.importing")}
            </span>
          ) : null}
          <Button variant="ghost" disabled={!!busy} onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button variant="secondary" disabled={!mapped || !!busy} onClick={() => void run(true)}>
            {t("import.test")}
          </Button>
          <Button variant="primary" disabled={!mapped || !!busy} onClick={() => void run(false)}>
            {t("import.run")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
