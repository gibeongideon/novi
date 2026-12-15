/**
 * A record's attachments (P3.6.2), headless, as Odoo's chatter reads and changes them: the list from
 * `/mail/store` (the thread's `attachments`), a file added with `/mail/attachment/upload`, one
 * removed with `/mail/attachment/delete` (kept on the messages it was posted with, as Odoo's own
 * attachment box does). Files are shown and downloaded from `/web/content` and `/web/image`.
 */
import type { ExportTransport } from "./export.js";

export interface Attachment {
  id: number;
  name: string;
  mimetype: string;
  size: number;
  /** "YYYY-MM-DD HH:MM:SS" (UTC). */
  created: string;
  /** Shown inline (opened in the browser). */
  url: string;
  download: string;
  /** What NOVI can preview itself (P3.6.3). */
  preview: "image" | "pdf" | "video" | "text" | null;
}

export interface RecordAttachments {
  attachments: Attachment[];
  /** Odoo's main attachment (the document a bill was made from: a PDF first, else an image). */
  main?: number;
  /** The user may add and remove files here (Odoo's `hasWriteAccess` / `canPostOnReadonly`). */
  canEdit: boolean;
}

type RawAttachment = {
  id: number;
  name: string;
  mimetype: string;
  file_size?: number;
  create_date?: string;
  type?: string;
  url?: string | false;
};

const previewOf = (mime: string): Attachment["preview"] =>
  mime.startsWith("image/")
    ? "image"
    : mime === "application/pdf"
      ? "pdf"
      : mime.startsWith("video/")
        ? "video"
        : mime.startsWith("text/")
          ? "text"
          : null;

function toAttachment(a: RawAttachment): Attachment {
  // a link attachment (type url) opens its address
  const link = a.type === "url" && a.url ? a.url : undefined;
  return {
    id: a.id,
    name: a.name,
    mimetype: a.mimetype || "application/octet-stream",
    size: a.file_size ?? 0,
    created: a.create_date ?? "",
    url: link ?? `/web/content/${a.id}`,
    download: link ?? `/web/content/${a.id}?download=true`,
    preview: link ? null : previewOf(a.mimetype || ""),
  };
}

export async function loadAttachments(
  t: Pick<ExportTransport, "route">,
  model: string,
  id: number,
): Promise<RecordAttachments> {
  const store = await t.route<{
    "mail.thread"?: {
      id: number;
      model: string;
      attachments?: number[];
      hasWriteAccess?: boolean;
      canPostOnReadonly?: boolean;
      message_main_attachment_id?: number | false;
    }[];
    "ir.attachment"?: RawAttachment[];
  }>("/mail/store", {
    fetch_params: [["mail.thread", { thread_model: model, thread_id: id, request_list: ["attachments"] }]],
  });
  const thread = store["mail.thread"]?.find((x) => x.id === id && x.model === model);
  const byId = new Map((store["ir.attachment"] ?? []).map((a) => [a.id, a]));
  return {
    attachments: (thread?.attachments ?? []).flatMap((aid) => {
      const a = byId.get(aid);
      return a ? [toAttachment(a)] : [];
    }),
    canEdit: !!(thread?.hasWriteAccess || thread?.canPostOnReadonly),
    main: thread?.message_main_attachment_id || undefined,
  };
}

/** Adds a file to the record; returns it as Odoo stored it. */
export async function uploadAttachment(
  t: Pick<ExportTransport, "postForm">,
  model: string,
  id: number,
  file: File,
): Promise<Attachment> {
  const res = await t.postForm("/mail/attachment/upload", {
    ufile: file,
    thread_id: String(id),
    thread_model: model,
  });
  const body = (await res.json()) as {
    data?: { store_data?: { "ir.attachment"?: RawAttachment[] }; attachment_id?: number };
    error?: string;
  };
  const added = body.data?.store_data?.["ir.attachment"]?.[0];
  if (!added) throw new Error(body.error || "The file could not be added");
  return toAttachment(added);
}

/** Removes a file from the record (it stays on a message it was posted with). */
export async function deleteAttachment(t: Pick<ExportTransport, "route">, id: number): Promise<void> {
  await t.route("/mail/attachment/delete", {
    access_token_by_attachment_id: { [id]: null },
    keep_on_messages: true,
  });
}
