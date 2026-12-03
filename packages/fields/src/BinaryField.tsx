/**
 * binary (P2.13.9): the stored file as a download (Odoo's `/web/content`), with its name and
 * size; in edit mode, upload a file or remove it. A new file travels as base64 and is saved
 * with the record, with its name in the arch's `filename` field.
 */
import { Button, useT } from "@novi/ui";
import { Download, Upload, X } from "lucide-react";
import { useRef } from "react";

import type { FieldProps } from "./contract.js";
import { type BinaryValue, readAsBase64 } from "./files.js";

export function BinaryField(props: FieldProps<BinaryValue>) {
  const { name, value, mode, readonly, owner, fileName, onChange, onChangeFile, label } = props;
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const editing = mode === "edit" && !readonly;
  const stored = value && typeof value === "object" && owner?.id;
  const pending = typeof value === "string" && value.length > 0;
  const set = (content: string | false, file: string | false) =>
    onChangeFile ? onChangeFile(content, file) : onChange(content);
  const size = stored && value.size ? ` (${Math.max(1, Math.round(value.size / 1024))} KB)` : "";
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {stored ? (
        <a
          className="inline-flex items-center gap-1 text-primary hover:underline"
          href={`/web/content/${owner.model}/${owner.id}/${name}?download=true`}
          onClick={(e) => e.stopPropagation()}
        >
          <Download aria-hidden className="size-4" />
          {fileName || t("download")}
          {size}
        </a>
      ) : pending ? (
        <span className="text-text-muted">{fileName || t("fileReady")}</span>
      ) : null}
      {editing ? (
        <>
          <input
            ref={input}
            type="file"
            className="hidden"
            aria-label={label ?? name}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) set(await readAsBase64(file), file.name);
              e.target.value = "";
            }}
          />
          <Button variant="secondary" size="sm" onClick={() => input.current?.click()}>
            <Upload aria-hidden />
            {t(stored || pending ? "replaceFile" : "uploadFile")}
          </Button>
          {stored || pending ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("removeFile")}
              onClick={() => set(false, false)}
            >
              <X aria-hidden />
            </Button>
          ) : null}
        </>
      ) : null}
    </span>
  );
}
