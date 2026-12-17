import { type OdooRecord, useActionManager, type WindowAction } from "@novi/engine";
import { type RelatedRecord, type RelationalActions, RelationalContext } from "@novi/fields";
import { useLatest } from "@novi/ui";
import { type ReactNode, useMemo, useState } from "react";

import { FormDialog } from "./FormDialog";
import { useActionRunner } from "./useActionRunner";

/** A related record's form, as a dialog (Odoo's many2one "open" and "create and edit"). */
const recordForm = (model: string, title: string, resId?: number, context = {}): WindowAction => ({
  name: title,
  model,
  resId,
  views: [[false, "form"]],
  searchViewId: false,
  viewType: "form",
  domain: [],
  context,
  target: "new",
});

/**
 * Gives the relational widgets of a screen their dialogs (P2.13.6): open a related record, or
 * create one with its full form and hand it back to the field once saved.
 */
export function RelationalHost({ children }: { children: ReactNode }) {
  const am = useActionManager();
  const runner = useActionRunner(() => undefined);
  const latest = useLatest({ runner, am });
  const [dialog, setDialog] = useState<{
    action: WindowAction;
    resolve?(r: RelatedRecord | undefined): void;
  } | null>(null);
  const actions = useMemo<RelationalActions>(
    () => ({
      open: (model, id, title) =>
        new Promise((resolve) => setDialog({ action: recordForm(model, title, id), resolve })),
      createAndEdit: (model, context, title) =>
        new Promise((resolve) =>
          setDialog({ action: recordForm(model, title, undefined, context), resolve }),
        ),
      runAction: (action, context) =>
        void latest.current.runner.guard(() => latest.current.am.resolve(action, { context })),
    }),
    [latest],
  );
  const close = (r?: OdooRecord) => {
    dialog?.resolve?.(r?.id ? { id: r.id, display_name: String(r.values.display_name ?? "") } : undefined);
    setDialog(null);
  };
  return (
    <RelationalContext.Provider value={actions}>
      {children}
      {dialog ? (
        <FormDialog
          key={JSON.stringify([dialog.action.model, dialog.action.resId, dialog.action.context])}
          action={dialog.action}
          onClose={() => close()}
          onSaved={close}
          onError={(e) => void runner.guard(() => Promise.reject(e))}
          onButton={(record, button) => void runner.guard(() => am.executeButton(record, button))}
        />
      ) : null}
      {runner.ui}
    </RelationalContext.Provider>
  );
}
