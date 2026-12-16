import type { ButtonNode } from "@novi/odoo-meta";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, useT } from "@novi/ui";
import { useState } from "react";

/**
 * Odoo's `confirm` on a button: pressing it asks first, then runs it. One dialog for form and
 * list header buttons. `press` runs the button, or asks when it has a confirmation.
 */
export function useButtonConfirm(run: (button: ButtonNode) => void) {
  const t = useT();
  const [asking, setAsking] = useState<ButtonNode | null>(null);
  const press = (button: ButtonNode) => (button.confirm ? setAsking(button) : run(button));
  const ui = (
    <Dialog open={!!asking} onOpenChange={(open) => !open && setAsking(null)}>
      <DialogContent size="sm">
        <DialogTitle>{asking?.string ?? t("confirm")}</DialogTitle>
        <DialogDescription>{asking?.confirm}</DialogDescription>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setAsking(null)}>
            {t("cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setAsking(null);
              if (asking) run(asking);
            }}
          >
            {t("ok")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { press, ui };
}
