/**
 * A record's discussion (P3.7.2): its messages newest first, with author, time and Odoo's own
 * body (field changes included, Odoo 20 renders them into it), sanitized before showing. Older
 * messages on request. NOVI's own look (D-23).
 */
import { type ChatterThread, loadThread, useFileTransport, useFormat } from "@novi/engine";
import { sanitizeHtml } from "@novi/fields";
import { Button, cn, Skeleton, useT } from "@novi/ui";
import { MessageSquare } from "lucide-react";
import { useEffect, useState } from "react";

export interface MessagesProps {
  model: string;
  id: number;
}

const PAGE = 30;

export function Messages({ model, id }: MessagesProps) {
  const t = useT();
  const fmt = useFormat();
  const io = useFileTransport();
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState<ChatterThread>();
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => setLimit(PAGE), [model, id]);
  useEffect(() => {
    setUnavailable(false);
    loadThread(io, model, id, limit).then(setData, () => setUnavailable(true));
  }, [io, model, id, limit]);

  return (
    <section
      aria-label={t("discussion")}
      className="grid gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <h2 className="flex items-center gap-2 font-semibold">
        <MessageSquare aria-hidden className="size-4" />
        {t("discussion")}
      </h2>
      {unavailable ? (
        <p className="text-sm text-text-muted">{t("chatter.unavailable")}</p>
      ) : !data ? (
        <Skeleton className="h-16" />
      ) : !data.messages.length ? (
        <p className="text-sm text-text-muted">{t("chatter.empty")}</p>
      ) : (
        <ol className="grid gap-4">
          {data.messages.map((m) => {
            const body = sanitizeHtml(m.body);
            const quiet = m.type !== "comment" && m.type !== "email";
            return (
              <li key={m.id} className="flex gap-3">
                {m.author ? (
                  <img
                    src={m.author.avatar}
                    alt=""
                    className="size-8 shrink-0 rounded-full bg-surface-sunken"
                  />
                ) : (
                  <span aria-hidden className="size-8 shrink-0 rounded-full bg-surface-sunken" />
                )}
                <div className="grid min-w-0 gap-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="font-medium">{m.author?.name ?? t("chatter.system")}</span>
                    <time dateTime={m.date.replace(" ", "T") + "Z"} className="text-xs text-text-muted">
                      {fmt.datetime(m.date)}
                    </time>
                  </p>
                  {body && (
                    <div
                      className={cn("prose-sm break-words text-sm", quiet && "text-text-muted")}
                      dangerouslySetInnerHTML={{ __html: body }}
                    />
                  )}
                  {m.subtype && quiet && <p className="text-xs text-text-muted">{m.subtype}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {data && data.messages.length >= limit && (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
            {t("chatter.older")}
          </Button>
        </div>
      )}
    </section>
  );
}
