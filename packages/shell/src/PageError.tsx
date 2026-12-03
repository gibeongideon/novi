import { describeError } from "@novi/engine";
import { type MessageKey, useT } from "@novi/ui";

/**
 * A screen that couldn't load (P2.15.3): NOVI's own title for the kind of error ("You don't have
 * access to this"…) and Odoo's own message, in place of the screen; never a crash or raw text.
 */
export function PageError({ error, className }: { error: unknown; className?: string }) {
  const t = useT();
  const info = describeError(error);
  return (
    <div role="alert" className={className ?? "grid gap-1 p-6"}>
      <p className="font-medium text-danger">{t(`error.${info.kind}` as MessageKey)}</p>
      {info.message ? <p className="text-sm text-text-muted">{info.message}</p> : null}
    </div>
  );
}
