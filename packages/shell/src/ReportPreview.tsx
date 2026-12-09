import { type ActionDescriptor, downloadReport, useFileTransport } from "@novi/engine";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Skeleton, useT } from "@novi/ui";
import { Download } from "lucide-react";
import { useEffect, useState } from "react";

type Report = Extract<ActionDescriptor, { kind: "report" }>;

/** Saves a file the browser holds (a report, an export). */
export function saveFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * A printed report (P3.6.1): the PDF Odoo prints (`/report/download`, as Odoo's client), shown in
 * the browser's own PDF viewer inside NOVI, with its download under Odoo's file name.
 */
export function ReportPreview({
  report,
  onClose,
  onError,
}: {
  report: Report;
  onClose(): void;
  onError(error: unknown): void;
}) {
  const t = useT();
  const io = useFileTransport();
  const [file, setFile] = useState<{ blob: Blob; filename: string; url: string }>();

  useEffect(() => {
    let url: string | undefined;
    let live = true;
    downloadReport(io, report).then(
      ({ blob, filename }) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setFile({ blob, filename, url });
      },
      (e: unknown) => {
        onClose();
        onError(e);
      },
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [io, report, onClose, onError]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="xl" className="grid gap-3">
        <div className="flex items-center gap-3 pe-8">
          <DialogTitle className="min-w-0 flex-1 truncate">{file?.filename ?? report.name}</DialogTitle>
          <Button
            variant="primary"
            size="sm"
            disabled={!file}
            onClick={() => file && saveFile(file.blob, file.filename)}
          >
            <Download aria-hidden />
            {t("download")}
          </Button>
        </div>
        <DialogDescription className="sr-only">{t("report.preview")}</DialogDescription>
        {file ? (
          <iframe
            title={file.filename}
            src={file.url}
            className="h-[75vh] w-full rounded-md border border-border"
          />
        ) : (
          <Skeleton className="h-[75vh] w-full" />
        )}
      </DialogContent>
    </Dialog>
  );
}
