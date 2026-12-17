/**
 * ViewSchema (P2.3.2): what an Odoo view *means*, as plain JSON, for NOVI's own renderers.
 * No Odoo CSS classes or DOM survive except a few semantic hints; layout is NOVI's (D-23).
 * Modifiers stay Python expressions for `@novi/odoo-expr`; constant ones are folded to booleans.
 * Field metadata is referenced by name from `fields` (one copy per view, P2.3.7).
 */
import type { FieldInfo } from "@novi/odoo-client";
import type { PyValue } from "@novi/odoo-expr";

/** `true`/`false`, or an expression evaluated per record (`"state != 'draft'"`). */
export type Modifier = boolean | string;

export interface Modifiers {
  invisible?: Modifier;
  readonly?: Modifier;
  required?: Modifier;
  /** List columns: hide the whole column (evaluated with the parent/context, not the row). */
  columnInvisible?: Modifier;
  /** Shown on small screens only, or large ones only (Odoo's responsive duplicates). */
  screen?: "small" | "large";
}

/** `decoration-danger="expr"` → `{ danger: "expr" }` (bf, it, danger, info, muted, primary, success, warning). */
export type Decorations = Record<string, string>;

export interface FieldNode extends Modifiers {
  type: "field";
  name: string;
  /** Label override from the arch (else the field's own `string`). */
  string?: string;
  widget?: string;
  /** Static widget options; `optionsExpr` when they read record values. */
  options?: Record<string, PyValue>;
  optionsExpr?: string;
  /** Python expressions evaluated per record. */
  context?: string;
  domain?: string;
  placeholder?: string;
  help?: string;
  nolabel?: boolean;
  colspan?: number;
  /** Changing this field asks Odoo for an onchange (`on_change="1"` from get_views). */
  onChange?: boolean;
  /** Relational access computed by get_views for the current user. */
  /** Relational widgets: may a record be created from it (`create="expr"`; default yes). */
  create?: string;
  canCreate?: boolean;
  canWrite?: boolean;
  forceSave?: boolean;
  decorations?: Decorations;
  /** List columns. */
  optional?: "show" | "hide";
  sum?: string;
  avg?: string;
  width?: string;
  /** Decimals the view asks for (`digits="[16, 2]"`), over the field's own. */
  digits?: [number, number];
  /** Statusbar: states shown even when not reached. */
  statusbarVisible?: string[];
  /** x2many: preferred sub-view and the inline sub-views from the arch. */
  mode?: string;
  views?: Partial<Record<"list" | "form" | "kanban", ViewSchema>>;
  /** Kanban cards: what the value is for, so NOVI's card can place it. */
  role?: CardRole;
  /** Binary fields: the field holding the file's name (`filename="…"`). */
  filename?: string;
}

export interface ButtonNode extends Modifiers {
  type: "button";
  name?: string;
  /** `object` (model method), `action` (action id/xmlid), or `special` (save/cancel in dialogs). */
  kind?: "object" | "action";
  special?: string;
  string?: string;
  icon?: string;
  /** The icon's colour class (`text-warning`): a warning variant of the button. */
  iconClass?: string;
  /** The arch gives an icon and no text (`string`): shown as the icon, `string` holds the title. */
  iconOnly?: boolean;
  help?: string;
  context?: string;
  confirm?: string;
  /** Emphasised by the arch (`btn-primary` / `oe_highlight`): NOVI's primary action. */
  primary?: boolean;
  hotkey?: string;
  /** A list header button shown without a selection too (`display="always"`). */
  always?: boolean;
  /** Smart buttons hold a stat field inside. */
  children?: FormNode[];
  /** Written as a link (`<a type="object">`, `class="btn-link"`), shown as one. */
  link?: boolean;
}

export interface GroupNode extends Modifiers {
  type: "group";
  name?: string;
  string?: string;
  col?: number;
  colspan?: number;
  children: FormNode[];
}

export interface PageNode extends Modifiers {
  type: "page";
  name?: string;
  string: string;
  children: FormNode[];
}

export interface NotebookNode extends Modifiers {
  type: "notebook";
  pages: PageNode[];
}

/** Containers whose meaning is their position: action bar, main card, dialog footer. */
export interface SectionNode extends Modifiers {
  type: "header" | "sheet" | "footer";
  children: FormNode[];
}

export interface LabelNode extends Modifiers {
  type: "label";
  for?: string;
  string?: string;
}

export interface SeparatorNode extends Modifiers {
  type: "separator";
  string?: string;
}

/** A named Odoo view widget (not a field), e.g. a ribbon or a document link. */
export interface WidgetNode extends Modifiers {
  type: "widget";
  name: string;
  attrs: Record<string, string>;
}

export interface ChatterNode extends Modifiers {
  type: "chatter";
}

/** Odoo's `<div class="o_attachment_preview"/>`: show the record's main attachment beside the form. */
export interface AttachmentPreviewNode extends Modifiers {
  type: "attachmentPreview";
}

/** Settings screens (`res.config.settings`): app → block → setting. */
export interface SettingsNode extends Modifiers {
  type: "app" | "block" | "setting";
  name?: string;
  string?: string;
  help?: string;
  children: FormNode[];
}

/**
 * Any other markup (div, span, h1, p, a, …), kept for its content and structure. `hint` names
 * the few Odoo layout conventions that carry meaning; NOVI renders them its own way.
 */
export interface MarkupNode extends Modifiers {
  type: "markup";
  tag: string;
  hint?: MarkupHint;
  href?: string;
  children: FormNode[];
}
export type MarkupHint = "buttonBox" | "title" | "avatar" | "alert" | "row" | "inline" | "muted" | "help";

export interface TextNode {
  type: "text";
  text: string;
}

export type FormNode =
  | FieldNode
  | ButtonNode
  | GroupNode
  | NotebookNode
  | PageNode
  | SectionNode
  | LabelNode
  | SeparatorNode
  | WidgetNode
  | ChatterNode
  | AttachmentPreviewNode
  | SettingsNode
  | MarkupNode
  | TextNode;

/** What a view root allows (`create="0"` etc.); absent = Odoo's default (allowed). */
export interface ViewAccess {
  create?: boolean;
  edit?: boolean;
  delete?: boolean;
  duplicate?: boolean;
  import?: boolean;
  export?: boolean;
}

interface ViewBase {
  model: string;
  /** Metadata of the fields this view uses, from get_views (P2.3.7). */
  fields: Record<string, FieldInfo>;
  string?: string;
  /** An Odoo JS view class NOVI doesn't run: the generic renderer, an override, or the iframe. */
  jsClass?: string;
  access: ViewAccess;
}

export interface FormSchema extends ViewBase {
  viewType: "form";
  children: FormNode[];
}

export interface ListSchema extends ViewBase {
  viewType: "list";
  editable?: "top" | "bottom";
  multiEdit?: boolean;
  defaultOrder?: string;
  defaultGroupBy?: string;
  limit?: number;
  expand?: boolean;
  openFormView?: boolean;
  decorations?: Decorations;
  columns: (FieldNode | ButtonNode | WidgetNode | ColumnNode)[];
  /** Buttons shown when records are selected. */
  headerButtons: ButtonNode[];
  /**
   * Per group-by field: fields/buttons shown on that group's row. They belong to the *grouped*
   * record (the many2one's model), e.g. `<groupby name="move_id">` → `account.move`.
   */
  groupRows: Record<string, { model: string; nodes: (FieldNode | ButtonNode)[] }>;
  /** Inline x2many lists: the "add a line" choices (`<control><create>`); absent = one plain "add". */
  controls?: ListControl[];
}

/** One "add" choice of an x2many list: its label and the context its new line starts with. */
export interface ListControl extends Modifiers {
  string: string;
  /** `{'default_display_type': 'line_section'}`: the new line's starting values. */
  context?: string;
}

/** Several fields shown together in one list column (`<column>`). */
export interface ColumnNode extends Modifiers {
  type: "column";
  string?: string;
  children: (FieldNode | ButtonNode | WidgetNode)[];
}

export type CardRole =
  | "title"
  | "subtitle"
  | "avatar"
  | "image"
  | "tags"
  | "priority"
  | "status"
  | "activity"
  | "favorite"
  | "color"
  | "amount"
  | "date"
  | "body";

export interface KanbanSchema extends ViewBase {
  viewType: "kanban";
  defaultGroupBy?: string;
  defaultOrder?: string;
  /** Field holding the card colour (`highlight_color`). */
  colorField?: string;
  quickCreate?: boolean;
  quickCreateView?: string;
  recordsDraggable?: boolean;
  groupCreate?: boolean;
  groupEdit?: boolean;
  groupDelete?: boolean;
  archivable?: boolean;
  progressbar?: { field: string; colors: Record<string, string>; sumField?: string };
  /** Fields the card needs loaded, declared outside the template. */
  extraFields: string[];
  /** The drag handle field (`widget="handle"`): the cards' default order, as Odoo's client. */
  handle?: string;
  /** Fields the card templates read without a `<field>` tag (`record.street.value` in `t-out`/`t-if`). */
  templateFields: string[];
  /** The card by section; field `role` says what each value is for. */
  card: Record<"main" | "aside" | "footer", (FieldNode | ButtonNode | WidgetNode)[]>;
  /** The card has an actions menu (`t-name="menu"`). */
  hasMenu: boolean;
}

export interface SearchFilter {
  name?: string;
  string: string;
  domain?: string;
  context?: string;
  /** Date filter on this field, with period options. */
  date?: string;
  defaultPeriod?: string;
  help?: string;
  invisible?: Modifier;
}
export interface SearchGroupBy {
  name?: string;
  string: string;
  /** `field` or `field:interval`. */
  fieldName: string;
  invisible?: Modifier;
}
export interface SearchField {
  name: string;
  string?: string;
  filterDomain?: string;
  operator?: string;
  context?: string;
  domain?: string;
  invisible?: Modifier;
}
export interface SearchPanelSection {
  name: string;
  string?: string;
  select: "one" | "multi";
  icon?: string;
  enableCounters?: boolean;
  expand?: boolean;
  hierarchize?: boolean;
  limit?: number;
  groupby?: string;
  domain?: string;
}
export interface SearchSchema extends ViewBase {
  viewType: "search";
  searchFields: SearchField[];
  /** OR within a group, AND across groups (Odoo's separator rule). */
  filterGroups: SearchFilter[][];
  groupBys: SearchGroupBy[];
  panel: SearchPanelSection[];
  /** The views the search panel shows on (`view_types`); Odoo's default: list and kanban. */
  panelViews?: string[];
}

/** One group-by of a pivot axis: a field, with a date interval (`date:month`) or not. */
export type PivotGroupBy = string;

/**
 * A pivot view (P3.2): the fields grouping its rows and columns (outermost first), the measures
 * it sums (`__count` = number of records), and whether its cells open the matching records.
 */
export interface PivotSchema extends ViewBase {
  viewType: "pivot";
  rows: PivotGroupBy[];
  cols: PivotGroupBy[];
  measures: string[];
  /** Cells don't open the matching records (`disable_linking`). */
  disableLinking?: boolean;
}

/**
 * A graph view (P3.3): its chart type, the fields grouping it (the first is the x-axis or the pie's
 * slices, the next split it into series), the measure drawn (`__count` = number of records) and
 * the measures the arch names, as Odoo's client reads the arch.
 */
export interface GraphSchema extends ViewBase {
  viewType: "graph";
  mode: "bar" | "line" | "pie";
  /** Group-bys in arch order (`date:month`); the engine keeps the groupable ones. */
  groupBy: PivotGroupBy[];
  /** The measure drawn: the arch's last `type="measure"` field, else the count. */
  measure: string;
  /** Every `type="measure"` field of the arch (offered first). */
  measures: string[];
  /** Bars of several series stacked (default true). */
  stacked: boolean;
  /** Lines drawn as running totals. */
  cumulated: boolean;
  /** Bars sorted by their total. */
  order?: "ASC" | "DESC";
  /** Bars and slices don't open the matching records (`disable_linking`). */
  disableLinking?: boolean;
  /** How a measure's figures are shown (`widget="float_time"`), by field. */
  widgets?: Record<string, string>;
}

/**
 * An activity view (P3.4): the model's records with at least one activity, against the activity
 * types. Odoo's `activity-box` template is not read: a row is its record's name (D-52).
 */
export interface ActivitySchema extends ViewBase {
  viewType: "activity";
}

/**
 * A hierarchy view (P6.5.1, an org chart): records as boxes, each above its children. Odoo's
 * `hierarchy-box` template is not read (D-94): a box shows the avatar, the first field (the
 * name) and the second (a job title), as NOVI draws them.
 */
export interface HierarchySchema extends ViewBase {
  viewType: "hierarchy";
  /** The field linking a record to its parent (`parent_field`, Odoo's default `parent_id`). */
  parentField: string;
  /** The field listing its children (`child_field`), when the view names one. */
  childField?: string;
  /** The image shown on each box (`avatar_field`). */
  avatarField?: string;
  /** The fields the view lists, in order (the box's lines). */
  lines: string[];
  /** What a box's children are called ("people"). */
  label?: string;
}

/** What a calendar shows at once (P3.1.1). */
export type CalendarScale = "day" | "week" | "month" | "year";

/**
 * A calendar view (P3.1, D-97): records placed on their dates. The arch's fields are the record's
 * summary (Odoo's popover), each with its own modifiers; those with `filters="1"` are the side
 * filters (their values among the shown records). Odoo's JS classes (`js_class`) are not run.
 */
export interface CalendarSchema extends ViewBase {
  viewType: "calendar";
  /** The field the record starts on (`date_start`), a date or a datetime. */
  dateStart: string;
  /** Where it ends (`date_stop`); without one, it lasts its start. */
  dateStop?: string;
  /** A boolean field: the record takes whole days (`all_day`). */
  allDay?: string;
  /** The field the records are coloured by (`color`): a colour index, or a related record. */
  color?: string;
  /** The scale it opens in (`mode`, Odoo's default `week`). */
  mode: CalendarScale;
  /** The scales the user may switch to (`scales`, all four by default). */
  scales: CalendarScale[];
  /** The form a new or opened record uses in the dialog (`form_view_id`). */
  formViewId?: number;
  /** Records a day shows before "+N more" (`event_limit`). */
  eventLimit?: number;
  /** Times are not shown on the records (`hide_time`). */
  hideTime?: boolean;
  /** Days off are marked (`show_unusual_days`, the model's `get_unusual_days`). */
  showUnusualDays?: boolean;
  /** The record's summary: the arch's fields, in order. */
  popover: FieldNode[];
  /** The fields the side panel filters by (`filters="1"`), in order. */
  filters: string[];
}

export type ViewSchema =
  | FormSchema
  | ListSchema
  | KanbanSchema
  | SearchSchema
  | PivotSchema
  | GraphSchema
  | ActivitySchema
  | HierarchySchema
  | CalendarSchema;
