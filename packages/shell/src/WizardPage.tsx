import { useActionManager, type WindowAction } from "@novi/engine";
import { useLocation, useNavigate } from "react-router-dom";

import { FormDialog } from "./FormDialog";
import { useActionRunner } from "./useActionRunner";

/**
 * A wizard (`target: "new"`) opened from a menu (P5.6: Lock Dates…): Odoo shows it as a dialog,
 * not a page. When it closes, or its button is done, the user goes back where they were.
 */
export function WizardPage({ action }: { action: WindowAction }) {
  const navigate = useNavigate();
  const { key } = useLocation();
  const am = useActionManager();
  const leave = () => (key === "default" ? navigate("/") : navigate(-1));
  const runner = useActionRunner(() => undefined);
  return (
    <>
      <FormDialog
        action={action}
        onClose={leave}
        onButton={(record, button) =>
          void runner.guard(async () => {
            const d = await am.executeButton(record, button);
            if (d.kind === "close" || d.kind === "none") return leave();
            return d;
          })
        }
      />
      {runner.ui}
    </>
  );
}
