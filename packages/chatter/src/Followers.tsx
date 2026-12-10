/**
 * A record's followers (P3.7.4): follow or stop following it yourself, add people, remove them,
 * and choose what a follower is notified of (Odoo's subscription types).
 */
import {
  type ChatterFollower,
  type ChatterThread,
  follow,
  loadSubscription,
  type MentionCandidate,
  mentionSuggestions,
  saveSubscription,
  type Subscription,
  unfollow,
  useFileTransport,
} from "@novi/engine";
import {
  Button,
  Combobox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  useT,
} from "@novi/ui";
import { Bell, Settings2, UserMinus, UserPlus, Users } from "lucide-react";
import { useState } from "react";

export interface FollowersProps {
  model: string;
  id: number;
  thread: ChatterThread;
  /** The current user's partner. */
  partnerId?: number;
  onChanged(): void;
  onError(error: unknown): void;
}

export function Followers({ model, id, thread, partnerId, onChanged, onError }: FollowersProps) {
  const t = useT();
  const io = useFileTransport();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ follower: ChatterFollower; sub: Subscription }>();
  const following = thread.selfFollowerId != null;

  const run = (step: () => Promise<unknown>) => step().then(onChanged, onError);
  const toggleSelf = () =>
    partnerId &&
    run(() => (following ? unfollow(io.rpc, model, id, [partnerId]) : follow(io, model, id, [partnerId])));
  const edit = (f: ChatterFollower) =>
    loadSubscription(io.rpc, model, f.id).then((sub) => setEditing({ follower: f, sub }), onError);

  return (
    <div className="flex items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" aria-label={t("chatter.followers", { n: thread.followersCount })}>
            <Users aria-hidden />
            {thread.followersCount}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-80 w-64 overflow-auto">
          {thread.followers.map((f) => (
            <div key={f.id} className="flex items-center gap-1 px-2 py-1 text-sm">
              <span className="min-w-0 flex-1 truncate" title={f.email}>
                {f.name}
              </span>
              {thread.canPost && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={t("chatter.editSubscription", { name: f.name })}
                    onClick={() => void edit(f)}
                  >
                    <Settings2 aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={t("chatter.removeFollower", { name: f.name })}
                    onClick={() => void run(() => unfollow(io.rpc, model, id, [f.partnerId]))}
                  >
                    <UserMinus aria-hidden />
                  </Button>
                </>
              )}
            </div>
          ))}
          {thread.canPost && (
            <>
              {thread.followers.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem onSelect={() => setAdding(true)}>
                <UserPlus aria-hidden />
                {t("chatter.addFollower")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {partnerId && (
        <Button variant={following ? "ghost" : "secondary"} size="sm" onClick={() => void toggleSelf()}>
          <Bell aria-hidden />
          {following ? t("chatter.unfollow") : t("chatter.follow")}
        </Button>
      )}

      <AddFollower
        open={adding}
        onClose={() => setAdding(false)}
        onPick={(p) => {
          setAdding(false);
          void run(() => follow(io, model, id, [p.id]));
        }}
      />
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(undefined)}>
        <DialogContent size="sm">
          <DialogTitle>{t("chatter.subscriptionTitle", { name: editing?.follower.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("chatter.subscriptionHelp")}</DialogDescription>
          <fieldset className="grid gap-2">
            {editing?.sub.subtypes.map((s) => (
              <label key={s.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={s.checked}
                  onChange={(e) => {
                    const checked = e.currentTarget.checked;
                    setEditing(
                      (x) =>
                        x && {
                          ...x,
                          sub: {
                            subtypes: x.sub.subtypes.map((y) => (y.id === s.id ? { ...y, checked } : y)),
                          },
                        },
                    );
                  }}
                />
                {s.name}
              </label>
            ))}
          </fieldset>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(undefined)}>
              {t("cancel")}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const e = editing!;
                setEditing(undefined);
                const ids = e.sub.subtypes.filter((s) => s.checked).map((s) => s.id);
                void run(() =>
                  ids.length
                    ? saveSubscription(io.rpc, model, id, e.follower.partnerId, ids)
                    : unfollow(io.rpc, model, id, [e.follower.partnerId]),
                );
              }}
            >
              {t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AddFollower({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose(): void;
  onPick(p: MentionCandidate): void;
}) {
  const t = useT();
  const io = useFileTransport();
  const [options, setOptions] = useState<MentionCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const search = (text: string) => {
    setLoading(true);
    mentionSuggestions(io.rpc, text, 8)
      .then(setOptions, () => setOptions([]))
      .finally(() => setLoading(false));
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogTitle>{t("chatter.addFollower")}</DialogTitle>
        <DialogDescription>{t("chatter.addFollowerHelp")}</DialogDescription>
        <Combobox
          value=""
          aria-label={t("chatter.addFollower")}
          options={options.map((p) => ({ id: p.id, label: p.name }))}
          loading={loading}
          onSearch={search}
          onSelect={(o) => {
            const p = o && options.find((x) => x.id === o.id);
            if (p) onPick(p);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
