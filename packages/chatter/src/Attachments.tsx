/**
 * A record's files (P3.6.2–3), as Odoo's chatter keeps them: listed, added (button or drop),
 * removed, downloaded, and previewed in NOVI when the browser can show them (images, PDFs, videos,
 * text) — the file Odoo serves, no viewer library. NOVI's own look (D-23).
 */
import {
  type Attachment,
  deleteAttachment,
  loadAttachments,
  type RecordAttachments,
  uploadAttachment,
  useFileTransport,
  useFormat,
} from "@novi/engine";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Skeleton,
  useT,
} from "@novi/ui";
import { Download, Eye, File, FileImage, FileText, Paperclip, Trash2 } from "lucide-react";
import { type DragEvent, useEffect, useRef, useState } from "react";

export interface AttachmentsProps {
  model: string;
  id: number;
  /** Show the main document itself (the form asks: Odoo's `o_attachment_preview`, P5.1.4). */
  showMain?: boolean;
  /** Bumped when the record reloads (a button ran): Odoo may have added a file (a receipt). */
  version?: number;
  onError(error: unknown): void;
}

const ICON = { image: FileImage, pdf: FileText, text: FileText, video: File } as const;

export function Attachments({ model, id, showMain, version, onError }: AttachmentsProps) {
  const t = useT();
  const fmt = useFormat();
  const io = useFileTransport();
  const [data, setData] = useState<RecordAttachments>();
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<Attachment>();
  const [removing, setRemoving] = useState<Attachment>();
  const input = useRef<HTMLInputElement>(null);

  // a list that can't load says so in the panel: the record around it stays usable
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    setUnavailable(false);
    loadAttachments(io, model, id).then(setData, () => setUnavailable(true));
  }, [io, model, id, version]);

  const add = async (list: FileList | null) => {
    // copied now: the input is cleared right after, which empties its live FileList
    const files = Array.from(list ?? []);
    if (!files.length || !data?.canEdit) return;
    setUploading((n) => n + files.length);
    for (const file of files) {
      try {
        const a = await uploadAttachment(io, model, id, file);
        setData((d) => d && { ...d, attachments: [a, ...d.attachments] });
      } catch (e) {
        onError(e);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  const remove = async (a: Attachment) => {
    setRemoving(undefined);
    try {
      await deleteAttachment(io, a.id);
      setData((d) => d && { ...d, attachments: d.attachments.filter((x) => x.id !== a.id) });
    } catch (e) {
      onError(e);
    }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void add(e.dataTransfer.files);
  };

  return (
    <section
      aria-label={t("attachments.title")}
      className={cn(
        "grid gap-2 rounded-lg border border-border bg-surface p-4",
        dragging && "border-primary bg-surface-sunken",
      )}
      onDragOver={(e) => {
        if (!data?.canEdit) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-semibold">
          {t("attachments.title")}
          {data?.attachments.length ? (
            <span className="ms-1 font-normal text-text-muted">({data.attachments.length})</span>
          ) : null}
        </h2>
        {data?.canEdit ? (
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={!!uploading}
              onClick={() => input.current?.click()}
            >
              <Paperclip aria-hidden />
              {t("attachments.add")}
            </Button>
            <input
              ref={input}
              type="file"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                void add(e.target.files);
                e.target.value = "";
              }}
            />
          </>
        ) : null}
      </div>
      {showMain && data ? <MainDocument data={data} /> : null}
      {unavailable ? (
        <p className="text-sm text-text-muted">{t("attachments.unavailable")}</p>
      ) : !data ? (
        <Skeleton className="h-10 w-full" />
      ) : (
        <ul className="grid gap-1">
          {uploading ? (
            <li role="status" className="text-sm text-text-muted">
              {t("attachments.uploading", { n: uploading })}
            </li>
          ) : null}
          {data.attachments.map((a) => {
            const Icon = a.preview ? ICON[a.preview] : File;
            return (
              <li
                key={a.id}
                className="group/a flex items-center gap-2 rounded-md px-1 py-1 hover:bg-surface-sunken"
              >
                <Icon aria-hidden className="size-4 shrink-0 text-text-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm" title={a.name}>
                    {a.name}
                  </span>
                  <span className="block text-xs text-text-muted">
                    {[
                      a.size ? `${Math.max(1, Math.round(a.size / 1024))} KB` : "",
                      a.created && fmt.datetime(a.created),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {a.preview ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={t("attachments.preview", { name: a.name })}
                    onClick={() => setPreview(a)}
                  >
                    <Eye aria-hidden />
                  </Button>
                ) : null}
                <Button variant="ghost" size="icon" className="size-7" asChild>
                  <a href={a.download} aria-label={t("attachments.download", { name: a.name })}>
                    <Download aria-hidden />
                  </a>
                </Button>
                {data.canEdit ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={t("attachments.remove", { name: a.name })}
                    onClick={() => setRemoving(a)}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                ) : null}
              </li>
            );
          })}
          {!data.attachments.length && !uploading ? (
            <li className="text-sm text-text-muted">
              {t(data.canEdit ? "attachments.emptyDrop" : "attachments.empty")}
            </li>
          ) : null}
        </ul>
      )}
      {preview ? <Preview attachment={preview} onClose={() => setPreview(undefined)} /> : null}
      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(undefined)}>
        <DialogContent size="sm">
          <DialogTitle>{t("attachments.removeTitle")}</DialogTitle>
          <DialogDescription>{removing?.name}</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(undefined)}>
              {t("cancel")}
            </Button>
            <Button variant="danger" onClick={() => removing && void remove(removing)}>
              {t("attachments.removeConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** A file shown as the browser shows it (P3.6.3): image, PDF, video or text, served by Odoo. */
function Preview({ attachment: a, onClose }: { attachment: Attachment; onClose(): void }) {
  const t = useT();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="xl" className="grid gap-3">
        <div className="flex items-center gap-3 pe-8">
          <DialogTitle className="min-w-0 flex-1 truncate">{a.name}</DialogTitle>
          <Button variant="secondary" size="sm" asChild>
            <a href={a.download}>
              <Download aria-hidden />
              {t("download")}
            </a>
          </Button>
        </div>
        <DialogDescription className="sr-only">
          {t("attachments.previewOf", { name: a.name })}
        </DialogDescription>
        {a.preview === "image" ? (
          <img src={a.url} alt={a.name} className="mx-auto max-h-[75vh] max-w-full object-contain" />
        ) : a.preview === "video" ? (
          <video src={a.url} controls className="max-h-[75vh] w-full" />
        ) : (
          <iframe
            title={a.name}
            src={a.url}
            className="h-[75vh] w-full rounded-md border border-border bg-surface"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The record's main document, shown in place: Odoo's main attachment, or (just uploaded, before
 * Odoo is asked again) the first PDF, else image, as Odoo chooses it.
 */
function MainDocument({ data }: { data: RecordAttachments }) {
  const shown =
    data.attachments.find((a) => a.id === data.main && (a.preview === "pdf" || a.preview === "image")) ??
    data.attachments.find((a) => a.preview === "pdf") ??
    data.attachments.find((a) => a.preview === "image");
  if (!shown) return null;
  return shown.preview === "image" ? (
    <img src={shown.url} alt={shown.name} className="max-h-[80vh] w-full rounded-md object-contain" />
  ) : (
    <iframe
      title={shown.name}
      src={shown.url}
      className="h-[80vh] w-full rounded-md border border-border bg-surface"
    />
  );
}
