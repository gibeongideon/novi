/**
 * Arch → ViewSchema (P2.3.3–P2.3.7). Scope comes from the harvested corpus (every primary form,
 * list, kanban and search view of the dev Odoo, `corpus/harvest.py`): the tags and attributes
 * that occur there, read for their meaning. Unknown markup is kept as generic `markup` (never an
 * error), so a new Odoo tag degrades gracefully instead of breaking a screen.
 */
import type { FieldInfo } from "@novi/odoo-client";
import { evaluate, ExprError, type PyValue, referencedNames } from "@novi/odoo-expr";

/** The names an arch expression reads; none when it doesn't parse. */
const safeNames = (expr: string): string[] => {
  try {
    return referencedNames(expr).names;
  } catch {
    return [];
  }
};

import type {
  ActivitySchema,
  ButtonNode,
  CalendarScale,
  CalendarSchema,
  CardRole,
  ColumnNode,
  Decorations,
  FieldNode,
  FormNode,
  FormSchema,
  GraphSchema,
  HierarchySchema,
  KanbanSchema,
  ListControl,
  ListSchema,
  MarkupHint,
  Modifier,
  Modifiers,
  PivotSchema,
  SearchFilter,
  SearchSchema,
  ViewAccess,
  ViewSchema,
  WidgetNode,
} from "./schema.js";
import { elements, parseXml, textOf, type XmlElement } from "./xml.js";

/** `get_views()` → `models`: field metadata per model (main model and related ones). */
export type ModelsInfo = Record<string, { fields: Record<string, FieldInfo> }>;

export interface ParseOptions {
  arch: string;
  model: string;
  models: ModelsInfo;
}

const TRUE = new Set(["1", "True", "true"]);
const FALSE = new Set(["0", "False", "false", ""]);

/** Constant modifiers become booleans; anything else stays an expression for odoo-expr. */
function modifier(v: string | undefined): Modifier | undefined {
  if (v === undefined) return undefined;
  const s = v.trim();
  return TRUE.has(s) ? true : FALSE.has(s) ? false : s;
}
const flag = (v: string | undefined): boolean | undefined =>
  v === undefined ? undefined : TRUE.has(v.trim()) ? true : FALSE.has(v.trim()) ? false : undefined;
/** `digits="[16, 2]"` → [16, 2]; anything else → undefined. */
const digitsOf = (v: string | undefined): [number, number] | undefined => {
  const m = v && /^\s*[[(]\s*(\d+)\s*,\s*(\d+)\s*[\])]\s*$/.exec(v);
  return m ? [Number(m[1]), Number(m[2])] : undefined;
};

const num = (v: string | undefined): number | undefined =>
  v === undefined || v === "" ? undefined : Number(v);
const classes = (el: XmlElement) => (el.attrs.class ?? "").split(/\s+/).filter(Boolean);

/** Drops undefined keys so schemas stay small and JSON-stable. */
function clean<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

function modifiers(a: Record<string, string>): Modifiers {
  const cls = (a.class ?? "").split(/\s+/);
  const showsAt = cls.some((k) => /^d-(sm|md|lg|xl)-(?!none)/.test(k));
  const hidesAt = cls.some((k) => /^d-(sm|md|lg|xl)-none$/.test(k));
  const never = cls.includes("d-none") && !showsAt; // Bootstrap's "always hidden"
  return clean({
    invisible: never && a.invisible === undefined ? true : modifier(a.invisible),
    readonly: modifier(a.readonly),
    required: modifier(a.required),
    columnInvisible: modifier(a.column_invisible),
    // Odoo's responsive duplicates (`d-md-none` / `d-none d-md-block`): which copy for which screen
    screen: cls.includes("d-none") && showsAt ? "large" : hidesAt ? "small" : undefined,
  } as Modifiers);
}

function decorations(a: Record<string, string>): Decorations | undefined {
  const out: Decorations = {};
  for (const [k, v] of Object.entries(a)) if (k.startsWith("decoration-")) out[k.slice(11)] = v;
  return Object.keys(out).length ? out : undefined;
}

/** Static options become an object; options that read record values stay an expression. */
function options(v: string | undefined): Pick<FieldNode, "options" | "optionsExpr"> {
  if (!v?.trim()) return {};
  try {
    const value = evaluate(v);
    return value && typeof value === "object" && !Array.isArray(value)
      ? { options: value as Record<string, PyValue> }
      : { optionsExpr: v };
  } catch (err) {
    if (err instanceof ExprError) return { optionsExpr: v }; // reads record values: per record
    throw err; // syntax errors are real defects: surface them
  }
}

function access(a: Record<string, string>): ViewAccess {
  return clean({
    create: flag(a.create),
    edit: flag(a.edit),
    delete: flag(a.delete),
    duplicate: flag(a.duplicate),
    import: flag(a.import),
    export: flag(a.export_xlsx),
  });
}

interface Ctx {
  model: string;
  models: ModelsInfo;
  /** The text of the arch's `<template id>` elements: labels widgets name by id (`boolean_radio`). */
  templates?: Record<string, string>;
}
const fieldsOf = (c: Ctx) => c.models[c.model]?.fields ?? {};

function fieldNode(el: XmlElement, c: Ctx): FieldNode {
  const a = el.attrs;
  const node: FieldNode = clean({
    type: "field",
    name: a.name ?? "",
    string: a.string,
    widget: a.widget,
    ...options(a.options),
    context: a.context,
    domain: a.domain,
    placeholder: a.placeholder,
    help: a.help,
    nolabel: flag(a.nolabel),
    colspan: num(a.colspan),
    onChange: flag(a.on_change),
    canCreate: flag(a.can_create),
    create: a.create,
    canWrite: flag(a.can_write),
    forceSave: flag(a.force_save),
    decorations: decorations(a),
    // Odoo shows an optional column by default only for "show" (Odoo 20 also writes "hidden")
    optional: a.optional ? (a.optional === "show" ? "show" : "hide") : undefined,
    sum: a.sum,
    avg: a.avg,
    digits: digitsOf(a.digits),
    width: a.width,
    statusbarVisible: a.statusbar_visible?.split(",").map((s) => s.trim()),
    mode: a.mode,
    filename: a.filename,
    ...modifiers(a),
  } as FieldNode);
  // options naming a template by id (`yes_label_element_id`) also get its text (`yes_label`)
  for (const [k, v] of Object.entries(node.options ?? {}))
    if (k.endsWith("_label_element_id") && typeof v === "string" && c.templates?.[v])
      node.options = { ...node.options, [k.slice(0, -"_element_id".length)]: c.templates[v] };
  // x2many inline sub-views are parsed against the related model
  const sub = elements(el).filter((x) => x.tag === "list" || x.tag === "form" || x.tag === "kanban");
  const relation = fieldsOf(c)[node.name]?.relation;
  if (sub.length && relation) {
    const subCtx = { model: relation, models: c.models, templates: c.templates };
    node.views = Object.fromEntries(sub.map((x) => [x.tag, parseRoot(x, subCtx)]));
  }
  return node;
}

/** The text an element holds itself (not its children's), spaces collapsed. */
function directText(el: XmlElement): string {
  return el.children
    .filter((n): n is string => typeof n === "string")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function buttonNode(el: XmlElement, c: Ctx): ButtonNode {
  const a = el.attrs;
  const cls = classes(el);
  const children = parseForm(elements(el), c);
  // a label written as the button's content (`<field name="total_employee"/> Employees`)
  const text = directText(el) || undefined;
  return clean({
    type: "button",
    name: a.name,
    kind: a.type === "object" || a.type === "action" ? a.type : undefined,
    special: a.special,
    string: a.string ?? a.title ?? text,
    icon: a.icon,
    iconClass: a.icon_class,
    // no text of its own: Odoo shows the icon, the title as its tooltip
    iconOnly: (!a.string && !text && !!a.icon) || undefined,
    help: a.help,
    context: a.context,
    confirm: a.confirm,
    primary: cls.includes("btn-primary") || cls.includes("oe_highlight") || undefined,
    hotkey: a["data-hotkey"],
    always: a.display === "always" || undefined,
    link: cls.includes("btn-link") || undefined,
    children: children.length ? children : undefined,
    ...modifiers(a),
    // a spacer Odoo hides by its class (keeps a column's width), never a button to press
    ...(cls.includes("opacity-0") || cls.includes("d-none") ? { invisible: true } : {}),
  } as ButtonNode);
}

function widgetNode(el: XmlElement): WidgetNode {
  const { name = "", invisible, readonly, required, column_invisible, ...attrs } = el.attrs;
  return clean({
    type: "widget",
    name,
    attrs,
    ...modifiers({ invisible, readonly, required, column_invisible } as Record<string, string>),
  } as WidgetNode);
}

const HINTS: [string, MarkupHint][] = [
  ["oe_button_box", "buttonBox"],
  ["oe_title", "title"],
  ["oe_avatar", "avatar"],
  ["alert", "alert"],
  ["o_row", "row"],
  ["oe_inline", "inline"],
  ["text-muted", "muted"],
  ["o_form_label", "help"],
];

function parseForm(nodes: XmlElement["children"], c: Ctx): FormNode[] {
  const out: FormNode[] = [];
  for (const n of nodes) {
    if (typeof n === "string") {
      out.push({ type: "text", text: n.replace(/\s+/g, " ").trim() });
      continue;
    }
    const a = n.attrs;
    const kids = () => parseForm(n.children, c);
    switch (n.tag) {
      case "field":
        out.push(fieldNode(n, c));
        break;
      case "button":
        out.push(buttonNode(n, c));
        break;

      case "group":
        out.push(
          clean({
            type: "group",
            name: a.name,
            string: a.string,
            col: num(a.col),
            colspan: num(a.colspan),
            children: kids(),
            ...modifiers(a),
          } as FormNode),
        );
        break;
      case "notebook":
        // non-page children (helper fields) are kept next to the notebook
        out.push(
          ...parseForm(
            n.children.filter((p) => typeof p !== "string" && p.tag !== "page"),
            c,
          ),
        );
        out.push(
          clean({
            type: "notebook",
            pages: elements(n)
              .filter((p) => p.tag === "page")
              .map((p) =>
                clean({
                  type: "page",
                  name: p.attrs.name,
                  string: p.attrs.string ?? "",
                  children: parseForm(p.children, c),
                  ...modifiers(p.attrs),
                } as const),
              ),
            ...modifiers(a),
          } as FormNode),
        );
        break;
      case "header":
      case "sheet":
      case "footer":
        out.push(clean({ type: n.tag, children: kids(), ...modifiers(a) } as FormNode));
        break;
      case "label":
        out.push(
          clean({
            type: "label",
            for: a.for,
            string: a.string ?? (textOf(n) || undefined),
            ...modifiers(a),
          } as FormNode),
        );
        break;
      case "separator":
        out.push(clean({ type: "separator", string: a.string, ...modifiers(a) } as FormNode));
        break;
      case "widget":
        out.push(widgetNode(n));
        break;
      case "chatter":
        out.push(clean({ type: "chatter", ...modifiers(a) } as FormNode));
        break;
      case "app":
      case "block":
      case "setting":
        out.push(
          clean({
            type: n.tag,
            name: a.name ?? a.id,
            string: a.string ?? a.title ?? a["data-string"],
            help: a.help,
            children: kids(),
            ...modifiers(a),
          } as FormNode),
        );
        break;
      case "template": // label text for widgets (Ctx.templates), not content
        break;
      case "t": // QWeb grouping inside forms: transparent
        out.push(...kids());
        break;
      default: {
        // a link that runs a method or an action is a button to Odoo's form too (On Hand)
        if (n.tag === "a" && (a.type === "object" || a.type === "action")) {
          out.push({ ...buttonNode(n, c), link: true });
          break;
        }
        const cls = classes(n);
        if (cls.includes("o_attachment_preview")) {
          out.push(clean({ type: "attachmentPreview", ...modifiers(a) } as FormNode));
          break;
        }
        // Bootstrap rows lay their children side by side too (a `d-flex` that isn't a column)
        const bsRow =
          cls.includes("row") || (cls.some((k) => /^d-(\w+-)?flex$/.test(k)) && !cls.includes("flex-column"));
        const hint =
          n.attrs.role === "alert"
            ? "alert"
            : (HINTS.find(([k]) => cls.includes(k))?.[1] ?? (bsRow ? "row" : undefined));
        out.push(
          clean({
            type: "markup",
            tag: n.tag,
            hint,
            href: a.href,
            children: kids(),
            ...modifiers(a),
          } as FormNode),
        );
      }
    }
  }
  return out;
}

function base(root: XmlElement, c: Ctx) {
  return clean({
    model: c.model,
    fields: fieldsOf(c),
    string: root.attrs.string,
    jsClass: root.attrs.js_class,
    access: access(root.attrs),
  });
}

function parseList(root: XmlElement, c: Ctx): ListSchema {
  const a = root.attrs;
  const columns: ListSchema["columns"] = [];
  const headerButtons: ButtonNode[] = [];
  const controls: ListControl[] = [];
  const groupRows: ListSchema["groupRows"] = {};
  for (const el of elements(root)) {
    if (el.tag === "field") columns.push(fieldNode(el, c));
    else if (el.tag === "button") columns.push(buttonNode(el, c));
    else if (el.tag === "widget") columns.push(widgetNode(el));
    else if (el.tag === "header")
      headerButtons.push(
        ...elements(el)
          .filter((b) => b.tag === "button")
          .map((b) => buttonNode(b, c)),
      );
    else if (el.tag === "column")
      columns.push(
        clean({
          type: "column",
          string: el.attrs.string,
          children: elements(el).flatMap((x): (FieldNode | ButtonNode | WidgetNode)[] =>
            x.tag === "field"
              ? [fieldNode(x, c)]
              : x.tag === "button"
                ? [buttonNode(x, c)]
                : x.tag === "widget"
                  ? [widgetNode(x)]
                  : [],
          ),
          ...modifiers(el.attrs),
        } as ColumnNode),
      );
    else if (el.tag === "groupby" && el.attrs.name) {
      const model = fieldsOf(c)[el.attrs.name]?.relation ?? c.model;
      const g = { model, models: c.models };
      groupRows[el.attrs.name] = {
        model,
        nodes: elements(el).flatMap((x): (FieldNode | ButtonNode)[] =>
          x.tag === "field" ? [fieldNode(x, g)] : x.tag === "button" ? [buttonNode(x, g)] : [],
        ),
      };
    }
    // <control>/<create>: an x2many's "add a line" choices (Add a section, Add a note…), each
    // a label and a context (`default_display_type`…). Its <button>s open model-specific
    // screens (the sales catalog): not generic, left out.
    else if (el.tag === "control")
      for (const x of elements(el))
        if (x.tag === "create")
          controls.push(
            clean({
              string: x.attrs.string ?? "",
              context: x.attrs.context,
              ...modifiers(x.attrs),
            }) as ListControl,
          );
  }
  return clean({
    viewType: "list",
    ...base(root, c),
    editable: a.editable === "top" || a.editable === "bottom" ? a.editable : undefined,
    multiEdit: flag(a.multi_edit),
    defaultOrder: a.default_order,
    defaultGroupBy: a.default_group_by,
    limit: num(a.limit),
    expand: flag(a.expand),
    openFormView: flag(a.open_form_view),
    decorations: decorations(a),
    columns,
    headerButtons,
    groupRows,
    controls: controls.length ? controls : undefined,
  } as ListSchema);
}

const ROLE_BY_WIDGET: Record<string, CardRole> = {
  many2many_tags: "tags",
  many2many_avatar_user: "avatar",
  many2many_avatar_employee: "avatar",
  many2one_avatar: "avatar",
  many2one_avatar_user: "avatar",
  many2one_avatar_employee: "avatar",
  image: "image",
  attachment_image: "image",
  background_image: "image",
  priority: "priority",
  kanban_activity: "activity",
  kanban_color_picker: "color",
  boolean_favorite: "favorite",
  monetary: "amount",
  badge: "status",
  label_selection: "status",
  state_selection: "status",
  date: "date",
  remaining_days: "date",
  relative_date: "date",
};
const EMPHASIS = /^(fw-bold|fw-bolder|fs-\d|h[1-5]|o_kanban_record_title|o_text_overflow)$/;

/** "a" or "b", as one modifier (either hides). */
function anyOf(a: Modifier | undefined, b: Modifier | undefined): Modifier | undefined {
  if (a === undefined || a === false) return b;
  if (b === undefined || b === false) return a;
  if (a === true || b === true) return true;
  return `(${a}) or (${b})`;
}

/**
 * A QWeb condition on record values (`record.amount.raw_value`, `record.partner_id.value and …`)
 * as the Python expression it amounts to; undefined when it reads anything else (widget state,
 * JS helpers), which NOVI can't know: then the content shows.
 */
function qwebCondition(tIf: string | undefined): string | undefined {
  if (!tIf) return undefined;
  const fields = new Set<string>();
  const expr = tIf.replace(/\brecord\.(\w+)(?:\.(?:raw_value|value))?\b/g, (_, f: string) => {
    fields.add(f);
    return f;
  });
  if (/[!&|]{1,2}|===?/.test(expr)) return undefined; // JavaScript, not Python
  try {
    // every name must be one of the record's values (not `widget.isMobile`, `luxon`, …)
    if (!referencedNames(expr).names.every((n) => fields.has(n))) return undefined;
    return expr;
  } catch {
    return undefined;
  }
}

/**
 * What hides each element of a QWeb `t-if` / `t-elif` / `t-else` chain: a branch shows when its
 * own condition holds and no earlier one did. Unknown when any condition reads something other
 * than record values (then the branch shows, as before).
 */
function qwebChain() {
  let chain: (string | undefined)[] | undefined;
  return (attrs: Record<string, string>): string | undefined => {
    const or = (cs: (string | undefined)[]) => cs.map((c) => `(${c})`).join(" or ");
    if (attrs["t-if"] !== undefined) {
      const c = qwebCondition(attrs["t-if"]);
      chain = [c];
      return c === undefined ? undefined : `not (${c})`;
    }
    if (attrs["t-elif"] !== undefined && chain) {
      const c = qwebCondition(attrs["t-elif"]);
      const known = c !== undefined && !chain.includes(undefined);
      const hidden = known ? `${or(chain)} or not (${c})` : undefined;
      chain = [...chain, c];
      return hidden;
    }
    if (attrs["t-else"] !== undefined && chain) {
      const hidden = chain.includes(undefined) ? undefined : or(chain);
      chain = undefined;
      return hidden;
    }
    chain = undefined;
    return undefined;
  };
}

function parseKanban(root: XmlElement, c: Ctx): KanbanSchema {
  const a = root.attrs;
  const fields = fieldsOf(c);
  const extraFields: string[] = [];
  let progressbar: KanbanSchema["progressbar"];
  let cardEl: XmlElement | undefined;
  let hasMenu = false;
  const others: XmlElement[] = []; // the menu and other templates: what they read is loaded too
  let handle: string | undefined;
  for (const el of elements(root)) {
    if (el.tag === "field" && el.attrs.name) {
      extraFields.push(el.attrs.name);
      if (el.attrs.widget === "handle") handle = el.attrs.name; // cards are ordered by it
    } else if (el.tag === "progressbar" && el.attrs.field) {
      let colors: Record<string, string> = {};
      try {
        colors = JSON.parse(el.attrs.colors ?? "{}") as Record<string, string>;
      } catch {
        colors = (evaluate(el.attrs.colors ?? "{}") ?? {}) as Record<string, string>;
      }
      progressbar = clean({ field: el.attrs.field, colors, sumField: el.attrs.sum_field });
    } else if (el.tag === "card") cardEl = el;
    // templates, inside <templates> or (Odoo 18+) directly in <kanban>
    else
      for (const t of el.tag === "templates" ? elements(el) : el.tag === "t" ? [el] : []) {
        if (t.attrs["t-name"] === "card") cardEl = t;
        if (t.attrs["t-name"] === "menu") hasMenu = true;
        if (t.attrs["t-name"] && t.attrs["t-name"] !== "card") others.push(t);
      }
  }

  const card: KanbanSchema["card"] = { main: [], aside: [], footer: [] };
  const emphasised = new Set<FieldNode>();
  // a container's `invisible` (or a QWeb `t-if` on a record value) hides what it holds
  const walk = (el: XmlElement, section: keyof typeof card, emphasis: boolean, outer?: Modifier) => {
    const branch = qwebChain();
    for (const x of elements(el)) {
      const q = branch(x.attrs);
      const hidden = q === undefined ? outer : anyOf(outer, q);
      const sec = x.tag === "footer" || x.tag === "aside" ? x.tag : section;
      const emph =
        emphasis ||
        ["strong", "b", "h1", "h2", "h3", "h4", "h5"].includes(x.tag) ||
        classes(x).some((k) => EMPHASIS.test(k));
      const add = <N extends { invisible?: Modifier }>(n: N): N => {
        if (hidden) n.invisible = anyOf(hidden, n.invisible);
        return n;
      };
      if (x.tag === "field") {
        const f = add(fieldNode(x, c));
        if (emph) emphasised.add(f);
        card[sec].push(f);
      } else if (x.tag === "button") card[sec].push(add(buttonNode(x, c)));
      else if (x.tag === "widget") card[sec].push(add(widgetNode(x)));
      else {
        const own = modifier(x.attrs.invisible);
        walk(x, sec, emph, own === undefined ? hidden : anyOf(hidden, own));
      }
    }
  };
  if (cardEl) walk(cardEl, "main", false);

  // fields read by the templates' QWeb expressions (`record.<field>.value`), not by <field> tags;
  // a field only tested in `t-if` isn't read (checked against Odoo's own client: CRM pipeline)
  const refs = new Set<string>();
  const scan = (el: XmlElement) => {
    for (const [k, v] of Object.entries(el.attrs))
      if (k.startsWith("t-") && k !== "t-if" && k !== "t-elif")
        for (const m of v.matchAll(/\brecord\.([A-Za-z_]\w*)/g)) refs.add(m[1]!);
    elements(el).forEach(scan);
  };
  for (const el of elements(root))
    if (el.tag === "templates" || el.tag === "card" || (el.tag === "t" && el.attrs["t-name"])) scan(el);
  // the other templates (menu…): their <field>s and the fields their conditions read, as Odoo's
  // client loads them (checked against its capture: account.return audit kanban)
  const visitOther = (el: XmlElement) => {
    if (el.tag === "field" && el.attrs.name) refs.add(el.attrs.name);
    for (const k of ["invisible", "readonly", "required"]) {
      const expr = el.attrs[k];
      if (expr) for (const n of safeNames(expr)) refs.add(n);
    }
    elements(el).forEach(visitOther);
  };
  others.forEach(visitOther);
  const templateFields = [...refs].filter((f) => fieldsOf(c)[f] && !extraFields.includes(f));

  // roles: by widget, then by type; one title (first emphasised value, else name/display_name)
  const all = [...card.main, ...card.aside, ...card.footer].filter((n): n is FieldNode => n.type === "field");
  for (const f of all) {
    const type = fields[f.name]?.type;
    f.role =
      (f.widget && ROLE_BY_WIDGET[f.widget]) ||
      (type === "many2many"
        ? "tags"
        : type === "date" || type === "datetime"
          ? "date"
          : type === "monetary"
            ? "amount"
            : undefined);
  }
  const textual = (f: FieldNode) =>
    !f.role && ["char", "many2one", "text", "selection"].includes(fields[f.name]?.type ?? "");
  const title =
    card.main.find((n): n is FieldNode => n.type === "field" && emphasised.has(n) && textual(n)) ??
    all.find((f) => !f.role && (f.name === "display_name" || f.name === "name"));
  if (title) title.role = "title";
  const subtitle = card.main.find((n): n is FieldNode => n.type === "field" && textual(n));
  if (subtitle) subtitle.role = "subtitle";
  for (const f of all) f.role ??= "body";

  return clean({
    viewType: "kanban",
    ...base(root, c),
    defaultGroupBy: a.default_group_by,
    defaultOrder: a.default_order,
    colorField: a.highlight_color,
    quickCreate: flag(a.quick_create),
    quickCreateView: a.quick_create_view,
    recordsDraggable: flag(a.records_draggable),
    groupCreate: flag(a.group_create),
    groupEdit: flag(a.group_edit),
    groupDelete: flag(a.group_delete),
    archivable: flag(a.archivable),
    progressbar,
    extraFields,
    templateFields,
    handle,
    card,
    hasMenu,
  } as KanbanSchema);
}

/** `group_by` of a search filter's context (`{'group_by': 'stage_id'}`), if any. */
function groupByOf(context: string | undefined): string | undefined {
  if (!context?.includes("group_by")) return undefined;
  try {
    const v = evaluate(context, { context: {}, uid: 0 }) as Record<string, PyValue>;
    const g = v?.group_by;
    return typeof g === "string" ? g : Array.isArray(g) && typeof g[0] === "string" ? g[0] : undefined;
  } catch {
    return /['"]group_by['"]\s*:\s*\[?\s*['"]([^'"]+)['"]/.exec(context)?.[1];
  }
}

function parseSearch(root: XmlElement, c: Ctx): SearchSchema {
  const schema: SearchSchema = {
    viewType: "search",
    ...base(root, c),
    searchFields: [],
    filterGroups: [],
    groupBys: [],
    panel: [],
  };
  let group: SearchFilter[] = [];
  const close = () => {
    if (group.length) schema.filterGroups.push(group);
    group = [];
  };
  const walk = (el: XmlElement) => {
    for (const x of elements(el)) {
      const a = x.attrs;
      if (x.tag === "filter") {
        const gb = groupByOf(a.context);
        if (gb) {
          schema.groupBys.push(
            clean({ name: a.name, string: a.string ?? gb, fieldName: gb, invisible: modifier(a.invisible) }),
          );
          continue;
        }
        const f = clean({
          name: a.name,
          string: a.string ?? a.name ?? "",
          domain: a.domain,
          context: a.context,
          date: a.date,
          defaultPeriod: a.default_period,
          help: a.help,
          invisible: modifier(a.invisible),
        });
        if (f.date) {
          close();
          schema.filterGroups.push([f]); // date filters stand alone
        } else group.push(f);
      } else if (x.tag === "separator") close();
      else if (x.tag === "field") {
        close();
        schema.searchFields.push(
          clean({
            name: a.name ?? "",
            string: a.string,
            filterDomain: a.filter_domain,
            operator: a.operator,
            context: a.context,
            domain: a.domain,
            invisible: modifier(a.invisible),
          }),
        );
      } else if (x.tag === "group") {
        close();
        walk(x);
        close();
      } else if (x.tag === "searchpanel") {
        if (x.attrs.view_types) schema.panelViews = x.attrs.view_types.split(",").map((v) => v.trim());
        for (const s of elements(x).filter((f) => f.tag === "field" && f.attrs.name)) {
          const p = s.attrs;
          schema.panel.push(
            clean({
              name: p.name!,
              string: p.string,
              select: p.select === "multi" ? "multi" : "one",
              icon: p.icon,
              enableCounters: flag(p.enable_counters),
              expand: flag(p.expand),
              hierarchize: flag(p.hierarchize),
              limit: num(p.limit),
              groupby: p.groupby,
              domain: p.domain,
            } as const),
          );
        }
      }
    }
  };
  walk(root);
  close();
  return schema;
}

/**
 * `<pivot>`: `<field type="row|col|measure" [interval="month"]>`; measures default to the record
 * count, which `display_quantity` adds to the others (as Odoo's client reads the arch).
 */
function parsePivot(root: XmlElement, c: Ctx): PivotSchema {
  const rows: string[] = [];
  const cols: string[] = [];
  const measures: string[] = [];
  for (const el of elements(root)) {
    if (el.tag !== "field" || !el.attrs.name || el.attrs.invisible === "1" || el.attrs.invisible === "True")
      continue;
    const name = el.attrs.interval ? `${el.attrs.name}:${el.attrs.interval}` : el.attrs.name;
    if (el.attrs.type === "row") rows.push(name);
    else if (el.attrs.type === "col") cols.push(name);
    else if (el.attrs.type === "measure") measures.push(el.attrs.name);
  }
  if (!measures.length || flag(root.attrs.display_quantity)) measures.push("__count");
  return clean({
    viewType: "pivot",
    ...base(root, c),
    rows,
    cols,
    measures,
    disableLinking: flag(root.attrs.disable_linking),
  } as PivotSchema);
}

/** `<graph type="bar|line|pie" stacked cumulated order>` with group-by and `type="measure"` fields. */
function parseGraph(root: XmlElement, c: Ctx): GraphSchema {
  const groupBy: string[] = [];
  const measures: string[] = [];
  const widgets: Record<string, string> = {};
  for (const el of elements(root)) {
    const name = el.attrs.name;
    if (el.tag !== "field" || !name || name === "id") continue;
    if (el.attrs.widget) widgets[name] = el.attrs.widget;
    if (flag(el.attrs.invisible)) continue;
    if (el.attrs.type === "measure") measures.push(name);
    else groupBy.push(el.attrs.interval ? `${name}:${el.attrs.interval}` : name);
  }
  const type = root.attrs.type;
  const order = root.attrs.order?.toUpperCase();
  return clean({
    viewType: "graph",
    ...base(root, c),
    mode: type === "line" || type === "pie" ? type : "bar",
    groupBy,
    measure: measures.at(-1) ?? "__count",
    measures,
    stacked: flag(root.attrs.stacked) ?? true,
    cumulated: flag(root.attrs.cumulated) ?? false,
    order: order === "ASC" || order === "DESC" ? order : undefined,
    disableLinking: flag(root.attrs.disable_linking),
    widgets: Object.keys(widgets).length ? widgets : undefined,
  } as GraphSchema);
}

const SCALES: readonly CalendarScale[] = ["day", "week", "month", "year"];
const isScale = (v: string | undefined): v is CalendarScale => SCALES.includes(v as CalendarScale);

function parseCalendar(root: XmlElement, c: Ctx): CalendarSchema {
  const a = root.attrs;
  const popover = elements(root)
    .filter((el) => el.tag === "field" && el.attrs.name)
    .map((el) => fieldNode(el, c));
  const scales = (a.scales ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(isScale);
  return clean({
    viewType: "calendar",
    ...base(root, c),
    dateStart: a.date_start ?? "",
    dateStop: a.date_stop,
    allDay: a.all_day,
    color: a.color,
    mode: isScale(a.mode) ? a.mode : "week",
    scales: scales.length ? scales : [...SCALES],
    formViewId: num(a.form_view_id),
    eventLimit: num(a.event_limit),
    hideTime: flag(a.hide_time),
    showUnusualDays: flag(a.show_unusual_days),
    popover,
    filters: elements(root)
      .filter((el) => el.tag === "field" && el.attrs.name && flag(el.attrs.filters))
      .map((el) => el.attrs.name!),
  }) as CalendarSchema;
}

function parseRoot(root: XmlElement, c: Ctx): ViewSchema {
  switch (root.tag) {
    case "form":
      return { viewType: "form", ...base(root, c), children: parseForm(root.children, c) } as FormSchema;
    case "list":
    case "tree":
      return parseList(root, c);
    case "kanban":
      return parseKanban(root, c);
    case "search":
      return parseSearch(root, c);
    case "pivot":
      return parsePivot(root, c);
    case "graph":
      return parseGraph(root, c);
    case "activity":
      return { viewType: "activity", ...base(root, c) } as ActivitySchema;
    case "hierarchy":
      return clean({
        viewType: "hierarchy",
        ...base(root, c),
        parentField: root.attrs.parent_field ?? "parent_id",
        childField: root.attrs.child_field,
        avatarField: root.attrs.avatar_field,
        lines: elements(root)
          .filter((el) => el.tag === "field" && el.attrs.name)
          .map((el) => el.attrs.name!),
        label: root.attrs.label,
      }) as HierarchySchema;
    case "calendar":
      return parseCalendar(root, c);
    default:
      throw new Error(`Unsupported view type <${root.tag}> (iframe fallback)`);
  }
}

/** Parses one view as returned by `get_views` into NOVI's ViewSchema. */
export function parseView({ arch, model, models }: ParseOptions): ViewSchema {
  const root = parseXml(arch);
  const templates: Record<string, string> = {};
  const collect = (el: XmlElement): void => {
    if (el.tag === "template" && el.attrs.id) templates[el.attrs.id] = textOf(el).replace(/\s+/g, " ").trim();
    else elements(el).forEach(collect);
  };
  collect(root);
  return parseRoot(root, { model, models, templates });
}
