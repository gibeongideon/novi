/**
 * The one contract every field widget implements (COMPONENT-ARCHITECTURE §2, L3).
 * Views never special-case a widget: they build FieldProps (via the engine's useField) and render
 * whatever the registry resolves. Meaning comes from Odoo metadata, never from the widget.
 * Layout (labels, density, columns) belongs to the L2 patterns around the widget, not to the widget.
 */
import type { FieldMeta, OdooContext } from "@novi/odoo-meta";
import type { ComponentType } from "react";

export type FieldMode = "read" | "edit";

/** Odoo's decoration names that colour a value. */
export type Decoration = "danger" | "warning" | "success" | "info" | "primary" | "muted";

export interface FieldProps<V = unknown> {
  /** Technical field name (`partner_id`). */
  name: string;
  value: V;
  /** fields_get / get_views metadata: type, string, relation, selection, digits, currency_field… */
  meta: FieldMeta;
  /** Parsed arch `options="{…}"`. */
  options: Readonly<Record<string, unknown>>;
  mode: FieldMode;
  /** Already evaluated from arch modifiers + meta by odoo-expr; widgets never re-derive it. */
  readonly: boolean;
  required: boolean;
  /** Validation message from Odoo (or the required check on save). */
  invalid?: string;
  /** Record values + user context, for domains/defaults of relational widgets. */
  context: Readonly<OdooContext>;
  /**
   * The record's values as read (relational ones with their names), for widgets that show one
   * field against another (a description that only repeats the product is hidden).
   */
  values?: Readonly<Record<string, unknown>>;
  /** The record holding the value (images and avatars are served by Odoo per record). */
  owner?: { model: string; id?: number };
  /** Dense places (kanban cards): the widget's shortest form, e.g. a person's picture without the name. */
  compact?: boolean;
  /** Accessible name when the field has no visible label next to it (a title, a field in text). */
  label?: string;
  /** Sets several fields of the same record at once (one onchange): a date range's end, … */
  onChangeValues?(values: Record<string, unknown>): void;
  /** Binary fields: the file's name (the arch's `filename` field), if any. */
  fileName?: string;
  /** Binary fields: a new file (base64) or none, with its name, set together. */
  onChangeFile?(content: string | false, name: string | false): void;
  /**
   * The arch's `decoration-*` that holds for this record (first of danger, warning, success,
   * info, primary, muted): widgets that colour their value (badges) use it.
   */
  decoration?: Decoration;
  /** Arch `placeholder`. */
  placeholder?: string;
  /** Relational widgets: the field's own `context` attribute, evaluated; sent when creating. */
  fieldContext?: Readonly<OdooContext>;
  /** Relational widgets: the evaluated domain to search in (arch `domain` or the field's own). */
  domain?: readonly unknown[];
  /**
   * Runs a method of the record (Odoo's widgets call some, e.g. the payment widget's
   * `js_assign_outstanding_line`), as a button would: the form then follows the action Odoo
   * returns and reloads. Only on a saved record in a form.
   */
  onCall?(method: string, kwargs?: Record<string, unknown>): void;
  /** The engine turns this into dirty state + onchange. */
  onChange(value: V): void;
  /** The user typed something the widget can't turn into a value (refuses saving until corrected). */
  onInvalid?(message: string): void;
}

// The registry stores widgets for many value types side by side, so it erases V.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- heterogeneous widget map; each widget keeps its own V
export type FieldComponent = ComponentType<FieldProps<any>>;

export interface FieldDefinition {
  component: FieldComponent;
  /** Odoo field types this widget can render. */
  types: readonly string[];
  /** Arch `widget="…"` name; omit for a type's default widget. */
  widget?: string;
  /** Its list column has no title, as in Odoo (an icon-only status). */
  noLabel?: boolean;
}
