/**
 * A record's discussion (P3.7.1), headless, read the way Odoo's chatter reads it: one `/mail/store`
 * request returns the thread (followers, rights) and its latest messages, with their authors.
 * Bodies are Odoo's HTML (field changes are already rendered into it in Odoo 20).
 */
import type { ExportTransport } from "./export.js";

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
  reactions: { content: string; count: number }[];
  starred: boolean;
}

export interface ChatterFollower {
  id: number;
  partnerId: number;
  name: string;
  email: string;
}

export interface ChatterThread {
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
  reactions?: { content: string; count: number }[];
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
  }[];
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

export async function loadThread(
  t: Pick<ExportTransport, "route">,
  model: string,
  id: number,
  limit = 30,
): Promise<ChatterThread> {
  const s = await t.route<Store>("/mail/store", {
    fetch_params: [
      ["mail.thread", { thread_model: model, thread_id: id, request_list: ["followers"] }],
      ["/mail/thread/messages", { thread_model: model, thread_id: id, fetch_params: { limit } }],
    ],
  });
  const thread = s["mail.thread"]?.find((x) => x.id === id && x.model === model);
  const partners = new Map((s["res.partner"] ?? []).map((p) => [p.id, p]));
  const subtypes = new Map((s["mail.message.subtype"] ?? []).map((x) => [x.id, x.description || ""]));
  const here = (x?: { id: number; model: string }) => !x || (x.id === id && x.model === model);
  return {
    messages: (s["mail.message"] ?? [])
      .filter((m) => here(m.thread))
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
          reactions: m.reactions ?? [],
          starred: !!m.is_bookmarked,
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
    followersCount: thread?.followersCount ?? 0,
    selfFollowerId: thread?.selfFollower || null,
    canPost: !!(thread?.hasWriteAccess || thread?.canPostOnReadonly),
  };
}
