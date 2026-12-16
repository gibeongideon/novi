import { describeError, useActionManager } from "@novi/engine";
import { Button, type MessageKey, useT } from "@novi/ui";

import { useActionRunner } from "./useActionRunner";

const noRefresh = () => undefined;

/**
 * A screen that couldn't load (P2.15.3): NOVI's own title for the kind of error ("You don't have
 * access to this"…) and Odoo's own message, in place of the screen; never a crash or raw text. A
 * RedirectWarning keeps its button: the screen Odoo suggests instead (a plain user opening an
 * employee gets the public profiles).
 */
export function PageError({ error, className }: { error: unknown; className?: string }) {
  const t = useT();
  const am = useActionManager();
  const runner = useActionRunner(noRefresh);
  const info = describeError(error);
  const redirect = info.redirect;
  return (
    <div role="alert" className={className ?? "grid gap-1 p-6"}>
      <p className="font-medium text-danger">{t(`error.${info.kind}` as MessageKey)}</p>
      {info.message ? <p className="whitespace-pre-line text-sm text-text-muted">{info.message}</p> : null}
      {redirect ? (
        <div className="mt-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() =>
              void runner.guard(() => am.resolve(redirect.action as never, { context: redirect.context }))
            }
          >
            {redirect.buttonText ?? t("ok")}
          </Button>
        </div>
      ) : null}
      {runner.ui}
    </div>
  );
}
