/**
 * A record's discussion (P3.7): its messages newest first (author, time, Odoo's own body with
 * field changes, sanitized), a composer to send a message or log a note, the followers, and on
 * each message reactions, a star, and edit/delete for one's own. NOVI's own look (D-23).
 */
import {
  cancelActivity,
  type ChatterMessage,
  chatterReader,
  type ChatterThread,
  deleteMessage,
  editActivityAction,
  editMessage,
  fullComposerAction,
  loadThread,
  markActivityDone,
  type RawAction,
  react,
  scheduleActivityAction,
  setStarred,
  useFileTransport,
  useFormat,
  useSession,
} from "@novi/engine";
import { ActivityList, sanitizeHtml } from "@novi/fields";
import { touches, useBusEffects } from "@novi/realtime";
import {
  Avatar,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Skeleton,
  Textarea,
  useLatest,
  useT,
} from "@novi/ui";
import { CalendarClock, MessageSquare, Pencil, SmilePlus, Star, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Composer } from "./Composer.js";
import { Followers } from "./Followers.js";

export interface ChatterProps {
  model: string;
  id: number;
  /** Changes when the host reloaded the record (a button, a dialog): the discussion reloads too. */
  version?: number;
  /** Runs an action (Odoo's full composer) — the host's action runner. */
  onAction(action: RawAction): void;
  onError(error: unknown): void;
}

const PAGE = 30;
const REACTIONS = ["👍", "❤️", "😂", "🎉", "🙏", "👀"];

export function Chatter({ model, id, version, onAction, onError }: ChatterProps) {
  const t = useT();
  const io = useFileTransport();
  const { info, status } = useSession();
  const me = useMemo(() => chatterReader(info), [info]);
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState<ChatterThread>();
  const [unavailable, setUnavailable] = useState(false);
  const [mode, setMode] = useState<"message" | "note" | null>(null);
  const [removing, setRemoving] = useState<ChatterMessage>();
  const fail = useLatest(onError);

  useEffect(() => setLimit(PAGE), [model, id]);
  const reload = useCallback(
    () =>
      loadThread(io, model, id, limit, me).then(
        (d) => {
          setUnavailable(false);
          setData(d);
        },
        () => setUnavailable(true),
      ),
    [io, model, id, limit, me],
  );
  // wait for the session: it says which messages are the user's and which are notes
  useEffect(() => {
    if (status !== "loading") void reload();
  }, [reload, status, version]);
  // live: a message on this record reached the user, or one was edited or deleted (P3.8.4)
  useBusEffects((e) => {
    if (touches(e, model, id) || e.invalidate.includes("my-activities")) void reload();
  });

  const act = (step: () => Promise<unknown>) => step().then(reload, (e) => fail.current(e));

  return (
    <section
      aria-label={t("discussion")}
      className="grid gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <MessageSquare aria-hidden className="size-4" />
          {t("discussion")}
        </h2>
        {data && (
          <Followers
            model={model}
            id={id}
            thread={data}
            partnerId={me.partnerId}
            onChanged={() => void reload()}
            onError={(e) => fail.current(e)}
          />
        )}
      </div>
      {data?.canPost && (
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("chatter.write")}>
          <Button
            size="sm"
            variant={mode === "message" ? "primary" : "secondary"}
            aria-pressed={mode === "message"}
            onClick={() => setMode((m) => (m === "message" ? null : "message"))}
          >
            {t("chatter.sendMessage")}
          </Button>
          <Button
            size="sm"
            variant={mode === "note" ? "primary" : "secondary"}
            aria-pressed={mode === "note"}
            onClick={() => setMode((m) => (m === "note" ? null : "note"))}
          >
            {t("chatter.logNote")}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => onAction(scheduleActivityAction(model, id))}>
            <CalendarClock aria-hidden />
            {t("chatter.activity")}
          </Button>
        </div>
      )}
      {mode && (
        <Composer
          key={mode}
          model={model}
          id={id}
          note={mode === "note"}
          onPosted={() => {
            setMode(null);
            void reload();
          }}
          onFullComposer={(text) => {
            onAction(fullComposerAction(model, id, mode === "note", text));
            setMode(null);
          }}
          onError={(e) => fail.current(e)}
        />
      )}
      {data?.activities.length ? (
        <section aria-label={t("chatter.planned")} className="grid gap-2">
          <h3 className="text-sm font-medium text-text-muted">{t("chatter.planned")}</h3>
          <ActivityList
            items={data.activities}
            onDone={(a, feedback) => void act(() => markActivityDone(io.rpc, a, feedback))}
            onEdit={(a) => onAction(editActivityAction(a))}
            onCancel={(a) => void act(() => cancelActivity(io.rpc, a))}
          />
        </section>
      ) : null}
      {unavailable ? (
        <p className="text-sm text-text-muted">{t("chatter.unavailable")}</p>
      ) : !data ? (
        <Skeleton className="h-16" />
      ) : !data.messages.length ? (
        <p className="text-sm text-text-muted">{t("chatter.empty")}</p>
      ) : (
        <ol className="grid gap-4">
          {data.messages.map((m) => (
            <Message
              key={m.id}
              m={m}
              canReact={data.canPost}
              onReact={(c, add) => act(() => react(io, m.id, c, add))}
              onStar={() => act(() => setStarred(io, m.id, !m.starred))}
              onEdit={(text) => act(() => editMessage(io, m.id, text))}
              onDelete={() => setRemoving(m)}
            />
          ))}
        </ol>
      )}
      {data && data.messages.length >= limit && (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
            {t("chatter.older")}
          </Button>
        </div>
      )}
      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(undefined)}>
        <DialogContent size="sm">
          <DialogTitle>{t("chatter.deleteTitle")}</DialogTitle>
          <DialogDescription>{t("chatter.deleteHelp")}</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(undefined)}>
              {t("cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const m = removing!;
                setRemoving(undefined);
                void act(() => deleteMessage(io, m.id));
              }}
            >
              {t("chatter.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Text of a message as it was typed (to edit it): line breaks back, tags out. */
function plainText(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n"), "text/html");
  return doc.body.textContent ?? "";
}

function Message({
  m,
  canReact,
  onReact,
  onStar,
  onEdit,
  onDelete,
}: {
  m: ChatterMessage;
  canReact: boolean;
  onReact(content: string, add: boolean): void;
  onStar(): void;
  onEdit(text: string): void;
  onDelete(): void;
}) {
  const t = useT();
  const fmt = useFormat();
  const [draft, setDraft] = useState<string | null>(null);
  const body = sanitizeHtml(m.body);
  const quiet = m.type !== "comment" && m.type !== "email";
  const author = m.author?.name ?? t("chatter.system");
  return (
    <li className="group/m relative flex gap-3">
      <Avatar src={m.author?.avatar} name={author} size="md" />
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium">{author}</span>
          <time dateTime={m.date.replace(" ", "T") + "Z"} className="text-xs text-text-muted">
            {fmt.datetime(m.date)}
          </time>
          {m.isNote && <span className="text-xs text-text-muted">· {t("chatter.note")}</span>}
          {m.starred && (
            <Star aria-label={t("chatter.starred")} className="size-3 fill-warning text-warning" />
          )}
          <span className="absolute -top-3 right-0 flex gap-0.5 rounded-md border border-border bg-surface opacity-0 shadow-sm transition-opacity focus-within:opacity-100 group-hover/m:opacity-100">
            {canReact && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-7" aria-label={t("chatter.react")}>
                    <SmilePlus aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="flex gap-1 p-1">
                  {REACTIONS.map((c) => (
                    <DropdownMenuItem
                      key={c}
                      className="text-lg"
                      onSelect={() => onReact(c, !m.reactions.some((r) => r.content === c && r.mine))}
                    >
                      {c}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={m.starred ? t("chatter.unstar") : t("chatter.star")}
              aria-pressed={m.starred}
              onClick={onStar}
            >
              <Star aria-hidden className={cn(m.starred && "fill-warning text-warning")} />
            </Button>
            {m.mine && m.type === "comment" && (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label={t("chatter.edit")}
                  onClick={() => setDraft(plainText(m.body))}
                >
                  <Pencil aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label={t("chatter.delete")}
                  onClick={onDelete}
                >
                  <Trash2 aria-hidden />
                </Button>
              </>
            )}
          </span>
        </div>
        {draft !== null ? (
          <div className="grid gap-2">
            <Textarea
              rows={3}
              autoFocus
              aria-label={t("chatter.edit")}
              value={draft}
              onChange={(e) => setDraft(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setDraft(null);
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  onEdit(draft);
                  setDraft(null);
                }
              }}
            />
            <div className="flex gap-1">
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onEdit(draft);
                  setDraft(null);
                }}
              >
                {t("save")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                {t("cancel")}
              </Button>
            </div>
          </div>
        ) : (
          body && (
            <div
              className={cn(
                "break-words text-sm",
                quiet && "text-text-muted",
                m.isNote && "rounded-md bg-surface-sunken px-2 py-1",
              )}
              dangerouslySetInnerHTML={{ __html: body }}
            />
          )
        )}
        {m.subtype && quiet && <p className="text-xs text-text-muted">{m.subtype}</p>}
        {m.reactions.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {m.reactions.map((r) => (
              <button
                key={r.content}
                type="button"
                disabled={!canReact}
                aria-pressed={r.mine}
                aria-label={t("chatter.reaction", { content: r.content, n: r.count })}
                className={cn(
                  "rounded-full border px-2 text-xs",
                  r.mine ? "border-primary bg-surface-sunken" : "border-border",
                )}
                onClick={() => onReact(r.content, !r.mine)}
              >
                {r.content} {r.count}
              </button>
            ))}
          </div>
        )}
      </div>
    </li>
  );
}
