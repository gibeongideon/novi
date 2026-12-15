/**
 * A record's discussion (P3.7.1), headless, read the way Odoo's chatter reads it: one `/mail/store`
 * request returns the thread (followers, rights) and its latest messages, with their authors.
 * Bodies are Odoo's HTML (field changes are already rendered into it in Odoo 20).
 */
import type { ActivityItem, ActivityState } from "./activity.js";
import type { ExportTransport } from "./export.js";
import type { Rpc } from "./model/observable.js";

export interface ChatterAuthor {
  id: number;
  name: string;
  avatar: string;
}

export interface ChatterMessage {
  id: number;
  /** HTML from Odoo. */
  body: string;
  /** "YYYY-MM-DD HH:MM:SS" (UTC). */
  date: string;
  /** comment | notification | tracking | email | … as Odoo names it. */
  type: string;
  /** The subtype's description, e.g. "Quotation confirmed". */
  subtype: string;
  author: ChatterAuthor | null;
  attachmentIds: number[];
  reactions: { content: string; count: number; mine: boolean }[];
  starred: boolean;
  /** An internal note (Odoo's `mail.mt_note`), not sent to followers. */
  isNote: boolean;
  /** Written by the current user: they may edit or delete it. */
  mine: boolean;
}

/** Who reads the thread: from the session (`partner_id`, `storeData.Store.mt_note`). */
export interface ChatterReader {
  partnerId?: number;
  noteSubtypeId?: number;
}

/** The reader as Odoo's session describes it. */
export function chatterReader(
  info: { partner_id?: number; storeData?: unknown } | null | undefined,
): ChatterReader {
  const store = (info?.storeData as { Store?: { mt_note?: number } } | undefined)?.Store;
  return { partnerId: info?.partner_id, noteSubtypeId: store?.mt_note };
}

export interface ChatterFollower {
  id: number;
  partnerId: number;
  name: string;
  email: string;
}

export interface ChatterThread {
  activities: ActivityItem[];
  messages: ChatterMessage[];
  followers: ChatterFollower[];
  followersCount: number;
  /** The current user's follower id, if they follow. */
  selfFollowerId: number | null;
  canPost: boolean;
}

type Markup = string | ["markup", string];
type RawMessage = {
  id: number;
  body: Markup;
  date: string;
  message_type: string;
  subtype_id: number | false;
  author_id: number | false;
  attachment_ids?: number[];
  reactions?: { content: string; count: number; partners?: number[] }[];
  is_bookmarked?: boolean;
  thread?: { id: number; model: string };
};
type Store = {
  "mail.thread"?: {
    id: number;
    model: string;
    followersCount?: number;
    selfFollower?: number | false;
    hasWriteAccess?: boolean;
    canPostOnReadonly?: boolean;
    activities?: number[];
  }[];
  "mail.activity"?: {
    id: number;
    summary?: string | false;
    note?: Markup | false;
    date_deadline?: string;
    state?: string;
    can_write?: boolean;
    user_id?: number | false;
    activity_type_id?: number | false;
  }[];
  "mail.activity.type"?: { id: number; name: string }[];
  "res.users"?: { id: number; partner_id?: number }[];
  "mail.message"?: RawMessage[];
  "mail.message.subtype"?: { id: number; description: string | false }[];
  "mail.followers"?: {
    id: number;
    partner_id: number;
    name?: string;
    display_name?: string;
    email?: string | false;
    thread?: { id: number; model: string };
  }[];
  "res.partner"?: { id: number; name: string; avatar_128_access_token?: string }[];
};

const html = (b: Markup) => (Array.isArray(b) ? b[1] : b);
/** A message deleted in Odoo keeps only its "edited" marker; Odoo's client hides it too. */
const isEmpty = (body: string, m: RawMessage) =>
  !(m.attachment_ids ?? []).length &&
  !body
    .replace(/<span class="o-mail-Message-edited"[^>]*><\/span>/g, "")
    .replace(/<[^>]+>/g, "")
    .trim() &&
  m.message_type === "comment";

/** Plain text as Odoo stores a message: escaped, line breaks kept. */
export function textToHtml(text: string): string {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return esc.split("\n").join("<br>");
}

export async function loadThread(
  t: Pick<ExportTransport, "route">,
  model: string,
  id: number,
  limit = 30,
  me: ChatterReader = {},
): Promise<ChatterThread> {
  const s = await t.route<Store>("/mail/store", {
    fetch_params: [
      ["mail.thread", { thread_model: model, thread_id: id, request_list: ["followers", "activities"] }],
      ["/mail/thread/messages", { thread_model: model, thread_id: id, fetch_params: { limit } }],
    ],
  });
  const thread = s["mail.thread"]?.find((x) => x.id === id && x.model === model);
  const partners = new Map((s["res.partner"] ?? []).map((p) => [p.id, p]));
  const subtypes = new Map((s["mail.message.subtype"] ?? []).map((x) => [x.id, x.description || ""]));
  const here = (x?: { id: number; model: string }) => !x || (x.id === id && x.model === model);
  return {
    messages: (s["mail.message"] ?? [])
      .filter((m) => here(m.thread) && !isEmpty(html(m.body), m))
      .sort((a, b) => b.id - a.id)
      .map((m) => {
        const p = m.author_id ? partners.get(m.author_id) : undefined;
        return {
          id: m.id,
          body: html(m.body),
          date: m.date,
          type: m.message_type,
          subtype: (m.subtype_id && subtypes.get(m.subtype_id)) || "",
          author: p
            ? {
                id: p.id,
                name: p.name,
                avatar: `/web/image/res.partner/${p.id}/avatar_128${p.avatar_128_access_token ? `?access_token=${p.avatar_128_access_token}` : ""}`,
              }
            : null,
          attachmentIds: m.attachment_ids ?? [],
          reactions: (m.reactions ?? []).map((r) => ({
            content: r.content,
            count: r.count,
            mine: !!me.partnerId && !!r.partners?.includes(me.partnerId),
          })),
          starred: !!m.is_bookmarked,
          isNote: !!me.noteSubtypeId && m.subtype_id === me.noteSubtypeId,
          mine: !!me.partnerId && m.author_id === me.partnerId,
        };
      }),
    followers: (s["mail.followers"] ?? [])
      .filter((f) => here(f.thread))
      .map((f) => ({
        id: f.id,
        partnerId: f.partner_id,
        name: f.name || f.display_name || "",
        email: f.email || "",
      })),
    // planned activities, soonest first (the record's own, as Odoo's chatter lists them)
    activities: (s["mail.activity"] ?? [])
      .filter((a) => thread?.activities?.includes(a.id))
      .sort((a, b) => String(a.date_deadline).localeCompare(String(b.date_deadline)))
      .map((a) => {
        const user = (s["res.users"] ?? []).find((u) => u.id === a.user_id);
        return {
          id: a.id,
          summary: String(a.summary || ""),
          note: a.note ? html(a.note) : "",
          deadline: String(a.date_deadline || ""),
          state: (a.state || "planned") as ActivityState,
          user: (user?.partner_id && partners.get(user.partner_id)?.name) || undefined,
          type: (s["mail.activity.type"] ?? []).find((x) => x.id === a.activity_type_id)?.name,
          canWrite: a.can_write !== false,
        };
      }),
    followersCount: thread?.followersCount ?? 0,
    selfFollowerId: thread?.selfFollower || null,
    canPost: !!(thread?.hasWriteAccess || thread?.canPostOnReadonly),
  };
}

/** Sends a message to the followers, or logs an internal note (P3.7.3). Returns the message id. */
export async function postMessage(
  t: Pick<ExportTransport, "route">,
  model: string,
  id: number,
  post: { text: string; note: boolean; partnerIds?: number[]; attachmentIds?: number[] },
): Promise<number> {
  const r = await t.route<{ message_id: number }>("/mail/message/post", {
    thread_model: model,
    thread_id: id,
    post_data: {
      body: textToHtml(post.text),
      message_type: "comment",
      subtype_xmlid: post.note ? "mail.mt_note" : "mail.mt_comment",
      partner_ids: post.partnerIds ?? [],
      attachment_ids: post.attachmentIds ?? [],
    },
  });
  return r.message_id;
}

/** Replaces the text of one's own message (P3.7.5). */
export async function editMessage(
  t: Pick<ExportTransport, "route">,
  messageId: number,
  text: string,
): Promise<void> {
  await t.route("/mail/message/update_content", {
    message_id: messageId,
    update_data: { body: textToHtml(text), attachment_ids: [], attachment_tokens: [] },
  });
}

/** Deletes one's own message the way Odoo's client does: its content is emptied. */
export async function deleteMessage(t: Pick<ExportTransport, "route">, messageId: number): Promise<void> {
  await t.route("/mail/message/update_content", {
    message_id: messageId,
    update_data: { body: "", subject: "", attachment_ids: [], attachment_tokens: [], partner_ids: [] },
  });
}

export async function react(
  t: Pick<ExportTransport, "route">,
  messageId: number,
  content: string,
  add: boolean,
): Promise<void> {
  await t.route("/mail/message/reaction", { message_id: messageId, content, action: add ? "add" : "remove" });
}

/** Stars (Odoo 20: bookmarks) a message for the current user, or removes the star. */
export async function setStarred(
  t: Pick<ExportTransport, "route">,
  messageId: number,
  on: boolean,
): Promise<void> {
  await t.route("/mail/store", {
    fetch_params: [[on ? "add_bookmark" : "remove_bookmark", { message_id: messageId }]],
  });
}

export interface MentionCandidate {
  id: number;
  name: string;
  email: string;
}

/** People to @mention, as Odoo's composer suggests them. */
export async function mentionSuggestions(rpc: Rpc, search: string, limit = 8): Promise<MentionCandidate[]> {
  const s = await rpc<{
    "res.partner"?: { id: number; name: string; email?: string | false; active?: boolean }[];
  }>("res.partner", "get_mention_suggestions", { kwargs: { search, limit } });
  return (s["res.partner"] ?? [])
    .filter((p) => p.active !== false && p.name)
    .slice(0, limit)
    .map((p) => ({ id: p.id, name: p.name, email: p.email || "" }));
}

/** Adds followers (P3.7.4), with Odoo's default subscription types. */
export async function follow(
  t: Pick<ExportTransport, "route">,
  model: string,
  id: number,
  partnerIds: number[],
): Promise<void> {
  await t.route("/mail/thread/subscribe", { res_model: model, res_id: id, partner_ids: partnerIds });
}

export async function unfollow(rpc: Rpc, model: string, id: number, partnerIds: number[]): Promise<void> {
  await rpc(model, "message_unsubscribe", { ids: [id], kwargs: { partner_ids: partnerIds } });
}

export interface Subscription {
  subtypes: { id: number; name: string; checked: boolean }[];
}

/** What a follower is notified of: the record's subtypes, those they follow ticked. */
export async function loadSubscription(rpc: Rpc, model: string, followerId: number): Promise<Subscription> {
  const [types, [follower]] = await Promise.all([
    rpc<{ id: number; name: string }[]>("mail.message.subtype", "search_read", {
      kwargs: {
        domain: [["hidden", "=", false], "|", ["res_model", "=", model], ["res_model", "=", false]],
        fields: ["name"],
        order: "sequence, id",
      },
    }),
    rpc<{ subtype_ids: number[] }[]>("mail.followers", "read", {
      ids: [followerId],
      kwargs: { fields: ["subtype_ids"] },
    }),
  ]);
  const on = new Set(follower?.subtype_ids ?? []);
  return { subtypes: types.map((x) => ({ ...x, checked: on.has(x.id) })) };
}

/** Sets what a follower is notified of (replaces their subscription types). */
export async function saveSubscription(
  rpc: Rpc,
  model: string,
  id: number,
  partnerId: number,
  subtypeIds: number[],
): Promise<void> {
  await rpc(model, "message_subscribe", {
    ids: [id],
    kwargs: { partner_ids: [partnerId], subtype_ids: subtypeIds },
  });
}

/** Odoo's full composer (templates, recipients, attachments) as a window action for the runner. */
export function fullComposerAction(model: string, id: number, note: boolean, text = "") {
  return {
    type: "ir.actions.act_window" as const,
    res_model: "mail.compose.message",
    views: [[false, "form"]] as [false, "form"][],
    target: "new" as const,
    context: {
      default_model: model,
      default_res_ids: [id],
      default_composition_mode: "comment",
      default_subtype_xmlid: note ? "mail.mt_note" : "mail.mt_comment",
      default_body: textToHtml(text),
      mail_post_autofollow: true,
    },
  };
}
