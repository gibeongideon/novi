import {
  type ActionDescriptor,
  downloadReport,
  encodeStack,
  useActionManager,
  useFileTransport,
  type WindowAction,
} from "@novi/engine";
import { saveFile, toast } from "@novi/ui";
import { type ReactNode, useCallback, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { ErrorDialog } from "./ErrorDialog";
import { FormDialog } from "./FormDialog";
import { ReportPreview } from "./ReportPreview";

/**
 * Carries out what an action resolved to (P2.8): open a screen or a record on top of the current
 * action stack (P2.10.12), a wizard in a dialog (`target: "new"`), a link or a report, show a
 * notification, or refresh the current screen. `ui` holds the dialogs (wizard, error): render it.
 */
export function useActionRunner(refresh: () => unknown): {
  run(d: ActionDescriptor): Promise<void>;
  guard(step: () => Promise<ActionDescriptor | void>): Promise<void>;
  ui: ReactNode;
} {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const am = useActionManager();
  const [error, setError] = useState<unknown>(null);
  const [dialog, setDialog] = useState<WindowAction | null>(null);
  const [report, setReport] = useState<Extract<ActionDescriptor, { kind: "report" }> | null>(null);
  const files = useFileTransport();
  // a new screen goes on top of the current action stack (breadcrumbs), else starts one
  const stack = pathname.startsWith("/action/") ? pathname : "";

  const run = useCallback(
    async (d: ActionDescriptor): Promise<void> => {
      switch (d.kind) {
        case "window": {
          const a = d.action;
          setDialog(a.target === "new" ? a : null);
          if (a.target === "new") return;
          const ref = a.ref ?? a.id; // an action Odoo returned is stashed as it came (its domain and context)
          if (ref) navigate(`${stack}${encodeStack([{ action: ref, resId: a.resId }])}${search}`);
          else if (a.resId) navigate(`/record/${a.model}/${a.resId}`);
          return;
        }
        case "url":
          window.open(d.url, d.target === "self" ? "_self" : "_blank", "noopener");
          return;
        case "report":
          // HTML opens as Odoo shows it; a PDF previews in NOVI; text downloads
          if (d.reportType === "qweb-html") window.open(d.url, "_blank", "noopener");
          else if (d.reportType === "qweb-pdf") setReport(d);
          else {
            const { blob, filename } = await downloadReport(files, d);
            saveFile(blob, filename);
          }
          return;
        case "client":
          // on top of the current screen, like a window action (breadcrumbs lead back)
          if (d.ref) navigate(`${stack}${encodeStack([{ action: d.ref }])}${search}`);
          return;
        case "notification": {
          const show =
            d.type === "danger"
              ? toast.error
              : d.type === "warning"
                ? toast.warning
                : d.type === "success"
                  ? toast.success
                  : toast.info;
          show(d.message, { description: d.title });
          if (d.next) await run(d.next);
          return;
        }
        case "reload":
          if (d.full) window.location.reload();
          else await refresh();
          return;
        case "close":
          setDialog(null);
          await refresh();
          return;
        default:
          await refresh();
      }
    },
    [navigate, refresh, stack, search, files],
  );

  /** Runs an async step that yields an action; any error opens the error dialog. */
  const guard = useCallback(
    async (step: () => Promise<ActionDescriptor | void>) => {
      try {
        const d = await step();
        if (d) await run(d);
      } catch (e) {
        setError(e);
      }
    },
    [run],
  );

  const closeReport = useCallback(() => setReport(null), []);
  const ui = (
    <>
      {dialog ? (
        <FormDialog
          key={JSON.stringify([dialog.id, dialog.model, dialog.resId, dialog.context])}
          action={dialog}
          onClose={() => setDialog(null)}
          onButton={(record, button) => void guard(() => am.executeButton(record, button))}
        />
      ) : null}
      {report ? <ReportPreview report={report} onClose={closeReport} onError={setError} /> : null}
      <ErrorDialog
        error={error}
        onClose={() => setError(null)}
        onRedirect={(target) => void guard(() => am.resolve(target as never))}
      />
    </>
  );

  return { run, guard, ui };
}
