/**
 * Writing in a record's discussion (P3.7.3): a message to the followers or an internal note,
 * @mentions from Odoo's suggestions, files added to the record and sent with it, and Odoo's full
 * composer (templates, recipients) for anything more. Ctrl+Enter sends.
 */
import {
  type Attachment,
  deleteAttachment,
  type MentionCandidate,
  mentionSuggestions,
  postMessage,
  uploadAttachment,
  useFileTransport,
} from "@novi/engine";
import { Button, Textarea, useT } from "@novi/ui";
import { Maximize2, Paperclip, X } from "lucide-react";
import { type KeyboardEvent, useRef, useState } from "react";

export interface ComposerProps {
  model: string;
  id: number;
  note: boolean;
  onPosted(): void;
  onFullComposer(text: string): void;
  onError(error: unknown): void;
}

const MENTION = /(^|\s)@([^\s@]*)$/;

export function Composer({ model, id, note, onPosted, onFullComposer, onError }: ComposerProps) {
  const t = useT();
  const io = useFileTransport();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(0);
  const [mentions, setMentions] = useState<MentionCandidate[]>([]);
  const [suggest, setSuggest] = useState<MentionCandidate[]>([]);
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const asked = useRef(0);

  const change = (value: string, caret: number) => {
    setText(value);
    const m = MENTION.exec(value.slice(0, caret));
    if (!m) return setSuggest([]);
    const n = ++asked.current;
    mentionSuggestions(io.rpc, m[2]!, 6).then(
      (r) => n === asked.current && setSuggest(r),
      () => setSuggest([]),
    );
  };
  const pick = (p: MentionCandidate) => {
    const el = box.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(MENTION, (_, s: string) => `${s}@${p.name} `);
    setText(before + text.slice(caret));
    setMentions((m) => (m.some((x) => x.id === p.id) ? m : [...m, p]));
    setSuggest([]);
    el?.focus();
  };

  const attach = async (list: FileList | null) => {
    const chosen = Array.from(list ?? []);
    setUploading((n) => n + chosen.length);
    for (const f of chosen) {
      try {
        const a = await uploadAttachment(io, model, id, f);
        setFiles((x) => [...x, a]);
      } catch (e) {
        onError(e);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  const unattach = (a: Attachment) => {
    setFiles((x) => x.filter((f) => f.id !== a.id));
    deleteAttachment(io, a.id).catch(onError);
  };

  const send = async () => {
    if ((!text.trim() && !files.length) || sending || uploading) return;
    setSending(true);
    try {
      await postMessage(io, model, id, {
        text,
        note,
        partnerIds: mentions.filter((p) => text.includes(`@${p.name}`)).map((p) => p.id),
        attachmentIds: files.map((f) => f.id),
      });
      setText("");
      setFiles([]);
      setMentions([]);
      onPosted();
    } catch (e) {
      onError(e);
    } finally {
      setSending(false);
    }
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void send();
    } else if (e.key === "Escape") setSuggest([]);
  };

  const label = note ? t("chatter.notePlaceholder") : t("chatter.messagePlaceholder");
  return (
    <div className="grid gap-2">
      <Textarea
        ref={box}
        rows={3}
        autoFocus
        value={text}
        aria-label={label}
        placeholder={label}
        onChange={(e) => change(e.currentTarget.value, e.currentTarget.selectionStart)}
        onKeyDown={key}
      />
      {suggest.length > 0 && (
        <ul
          role="listbox"
          aria-label={t("chatter.mention")}
          className="grid rounded-md border border-border bg-surface p-1"
        >
          {suggest.map((p) => (
            <li key={p.id} role="option" aria-selected={false}>
              <button
                type="button"
                className="flex w-full items-baseline gap-2 rounded px-2 py-1 text-left text-sm hover:bg-surface-sunken"
                onClick={() => pick(p)}
              >
                {p.name}
                {p.email && <span className="truncate text-xs text-text-muted">{p.email}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {(files.length > 0 || uploading > 0) && (
        <ul className="flex flex-wrap gap-1 text-xs">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-1 rounded bg-surface-sunken px-2 py-1">
              {f.name}
              <button
                type="button"
                aria-label={t("attachments.remove", { name: f.name })}
                onClick={() => unattach(f)}
              >
                <X aria-hidden className="size-3" />
              </button>
            </li>
          ))}
          {uploading > 0 && (
            <li className="px-2 py-1 text-text-muted">{t("attachments.uploading", { n: uploading })}</li>
          )}
        </ul>
      )}
      <div className="flex items-center gap-1">
        <Button variant="primary" size="sm" loading={sending} onClick={() => void send()}>
          {note ? t("chatter.log") : t("chatter.send")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t("chatter.attach")}
          onClick={() => input.current?.click()}
        >
          <Paperclip aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t("chatter.fullComposer")}
          onClick={() => {
            onFullComposer(text);
            setText("");
          }}
        >
          <Maximize2 aria-hidden />
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            void attach(e.currentTarget.files);
            e.currentTarget.value = "";
          }}
        />
      </div>
    </div>
  );
}
