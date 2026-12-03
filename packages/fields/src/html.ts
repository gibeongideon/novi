/**
 * The HTML NOVI agrees to show from an `html` field: an allowlist of text-formatting tags and
 * attributes; everything else is dropped (scripts, styles, frames, forms, event handlers,
 * `javascript:` links). Odoo sanitises most html fields when saving, but not all of them, and
 * NOVI renders in its own page, so it never trusts what it is given.
 */
const TAGS = new Set([
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "div",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
]);
const ATTRS: Record<string, Set<string>> = {
  a: new Set(["href", "title"]),
  img: new Set(["src", "alt", "title", "width", "height"]),
  td: new Set(["colspan", "rowspan"]),
  th: new Set(["colspan", "rowspan"]),
};
/** Dropped with everything inside (their text is not content). */
const DROP = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "template",
  "noscript",
  "svg",
  "math",
  "head",
  "title",
]);

const safeUrl = (url: string, image: boolean) => {
  const u = url.trim();
  if (/^(https?:|mailto:|tel:|\/|#)/i.test(u)) return u;
  if (image && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(u)) return u;
  return undefined;
};

export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const clean = (node: Node, into: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) into.appendChild(doc.createTextNode(child.textContent ?? ""));
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();
      if (DROP.has(tag)) continue;
      if (!TAGS.has(tag)) {
        clean(el, into); // unknown wrapper: keep its content
        continue;
      }
      const out = doc.createElement(tag);
      for (const name of ATTRS[tag] ?? []) {
        const v = el.getAttribute(name);
        if (v === null) continue;
        if (name === "href" || name === "src") {
          const url = safeUrl(v, name === "src");
          if (url) out.setAttribute(name, url);
        } else out.setAttribute(name, v);
      }
      if (tag === "a") {
        out.setAttribute("target", "_blank");
        out.setAttribute("rel", "noopener noreferrer");
      }
      clean(el, out);
      into.appendChild(out);
    }
  };
  const body = doc.createElement("div");
  clean(doc.body, body);
  return body.innerHTML;
}
