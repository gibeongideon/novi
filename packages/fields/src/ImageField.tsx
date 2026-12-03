/**
 * image / binary with `widget="image"` (P2.13.9): the picture Odoo serves for the record
 * (`/web/image`, cache-keyed by the file's checksum); in edit mode, choose another picture or
 * remove it. A new picture is shown from the upload until the record is saved.
 */
import { Button, useT } from "@novi/ui";
import { ImagePlus, X } from "lucide-react";
import { useRef } from "react";

import type { FieldProps } from "./contract.js";
import { binaryStamp, type BinaryValue, readAsBase64 } from "./files.js";

export function ImageField({
  name,
  value,
  owner,
  label,
  meta,
  options,
  mode,
  readonly,
  onChange,
}: FieldProps<BinaryValue>) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const editing = mode === "edit" && !readonly;
  const size = typeof options.preview_image === "string" ? options.preview_image : name;
  const src =
    typeof value === "string" && value
      ? `data:image/*;base64,${value}` // just uploaded, not saved yet
      : value && owner?.id
        ? `/web/image/${owner.model}/${owner.id}/${size}?unique=${encodeURIComponent(binaryStamp(value))}`
        : undefined;
  if (!editing)
    return src ? (
      <img
        src={src}
        alt={label ?? meta.string ?? ""}
        className="max-h-32 max-w-full rounded-md object-contain"
      />
    ) : null;
  return (
    <span className="inline-grid justify-items-start gap-2">
      {src ? (
        <img
          src={src}
          alt={label ?? meta.string ?? ""}
          className="max-h-32 max-w-full rounded-md object-contain"
        />
      ) : null}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={label ?? name}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) onChange(await readAsBase64(file));
          e.target.value = "";
        }}
      />
      <span className="flex gap-1">
        <Button variant="secondary" size="sm" onClick={() => input.current?.click()}>
          <ImagePlus aria-hidden />
          {t(src ? "replaceImage" : "uploadImage")}
        </Button>
        {src ? (
          <Button variant="ghost" size="icon" aria-label={t("removeImage")} onClick={() => onChange(false)}>
            <X aria-hidden />
          </Button>
        ) : null}
      </span>
    </span>
  );
}
