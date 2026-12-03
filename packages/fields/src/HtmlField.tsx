/**
 * html (P2.13.9, first slice): formatted text shown through NOVI's sanitiser; edited in place
 * (the browser's own editing: typing, line breaks, Ctrl+B/I/U), saved as HTML when the user
 * leaves the field. A full editor toolbar comes when a screen needs one (YAGNI).
 */
import { cn } from "@novi/ui";
import { useEffect, useRef } from "react";

import type { FieldProps } from "./contract.js";
import { sanitizeHtml } from "./html.js";

const BODY =
  "max-w-none text-sm [&_a]:text-primary [&_a]:underline [&_li]:ms-5 [&_ol]:list-decimal [&_p]:my-1 [&_ul]:list-disc";

export function HtmlField({
  name,
  value,
  mode,
  readonly,
  invalid,
  onChange,
  label,
  placeholder,
}: FieldProps<string | false>) {
  const editing = mode === "edit" && !readonly;
  const html = value ? sanitizeHtml(value) : "";
  const ref = useRef<HTMLDivElement>(null);
  // keep the editor's content in step with the record, without resetting it while typing
  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current && ref.current.innerHTML !== html)
      ref.current.innerHTML = html;
  }, [html]);
  if (!editing) return html ? <div className={BODY} dangerouslySetInnerHTML={{ __html: html }} /> : null;
  return (
    <div
      ref={ref}
      id={name}
      role="textbox"
      aria-multiline
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      aria-placeholder={placeholder}
      contentEditable
      suppressContentEditableWarning
      className={cn(
        BODY,
        "min-h-24 rounded-md border border-border bg-surface px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary",
        invalid && "border-danger",
      )}
      onBlur={(e) => {
        const next = sanitizeHtml(e.currentTarget.innerHTML);
        const empty = !e.currentTarget.textContent?.trim() && !/<img/i.test(next);
        if ((empty ? "" : next) !== html) onChange(empty ? false : next);
      }}
    />
  );
}
