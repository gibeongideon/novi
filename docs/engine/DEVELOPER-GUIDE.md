# NOVI engine — developer guide

For engineers adding a **field widget** or an **app override** (L5 screen) to NOVI. Read
[`docs/design/UI-RULES.md`](../design/UI-RULES.md) first (the pre-flight checklist applies to
everything below) and [`COMPONENT-ARCHITECTURE.md`](../design/COMPONENT-ARCHITECTURE.md) for the
layers.

---

## 1. How a screen is built (the path you plug into)

```
URL /action/12/42 ──▶ StackPage ──▶ ActionManager.resolve(12)          (engine/actions.ts)
                                  │
         list / kanban            ▼               form
   loadListView / loadKanbanView           loadFormView                 (engine/listView.ts, formView.ts)
   loadPivotView (engine/pivot.ts), loadGraphView (engine/graph.ts)
     get_views (+search, toolbar)            get_views (form, toolbar)
     SearchState → domain/group-by           OdooRecord.load / createWithDefaults
     RecordList | GroupedList                 (onchange, save, x2many commands)
                                  │
                                  ▼
   findViewOverride(model, view, action) ── L5 override registered? ──▶ your component
                                  │ no
                                  ▼
   ListView / KanbanView / PivotView / GraphView / FormView  (packages/views, L4: render the ViewSchema)
                                  │ every value
                                  ▼
   RecordField / ReadCell ──▶ fieldRegistry.resolve(type, widget) ──▶ widget (packages/fields, L3)
```

Everything Odoo decides (labels, options, modifiers, domains, defaults, totals, rights) comes from
Odoo's metadata and RPCs; NOVI never re-derives it. Only `packages/engine` talks to Odoo.

---

## 2. Writing a field widget (L3)

**Do you need one?** A widget Odoo names in an arch (`widget="…"`) that NOVI doesn't have already
renders through its field type's widget. Write one only when the behaviour must differ, and check
the coverage report (`pnpm scan` → `docs/coverage/novi_demo.md`) for how often it is used.

### The contract

Every widget is a React component taking `FieldProps` (`packages/fields/src/contract.ts`):

| Prop | What it is |
|---|---|
| `value`, `meta`, `options` | the value as the engine holds it, Odoo's field metadata, the arch `options` |
| `mode`, `readonly`, `required` | `read`/`edit`, and Odoo's modifiers already evaluated — never re-derive them |
| `invalid` | the message to show (missing required value, unreadable input) |
| `context` | the record's values for expressions (not an Odoo context) |
| `domain` | relational widgets: the field's domain, evaluated |
| `onChange(v)` | the new value; the engine marks the record dirty and runs Odoo's onchange |
| `onChangeValues(vals)` | set several fields of the record at once (one onchange): date ranges… |
| `onInvalid(msg)` | text you can't turn into a value; saving is refused until corrected |
| `owner` | `{model, id}` of the record, for `/web/image` and `/web/content` URLs |
| `label`, `compact` | accessible name when no label is beside you; dense places (cards) |

Values arrive as the engine reads them: many2one `{id, display_name}`, x2many as the records'
values (`[{id, display_name, color…}]`), binary as Odoo 20's `{size, checksum}` (a new upload as
base64), dates as Odoo's strings.

### Rules

- **Read mode first, then edit.** Fall back to `FallbackField` for read mode when you add nothing.
- **Format through `useFormat()`** (the user's language, timezone, currencies) — never
  `toFixed`/`toLocaleString`.
- **Commit text on blur / Enter**, reading the element's own value (`e.currentTarget.value`), so an
  onchange runs once per edit.
- **Data only through engine hooks** (`useNameSearch`, `useRelatedRecords`, `useNameCreate`…).
  Dialogs belong to the screen: ask for them through `RelationalContext` (open a record, create and
  edit), never import the shell.
- **Tokens only** (no colours or inline styles — ESLint enforces it). HTML from Odoo goes through
  `sanitizeHtml`.

### Register it

```ts
// packages/fields/src/index.ts
fieldRegistry.register({ widget: "priority", types: ["selection"], component: PriorityField });
// or the default widget of a type:
fieldRegistry.register({ types: ["date", "datetime"], component: DateField });
```

The widget now works in forms, form lines, editable lists, read-only lists and kanban cards, and
appears in the Storybook gallery (`Fields/Gallery`, generated from the registry — add a sample value
in `Gallery.stories.tsx` if your type has none). The coverage scanner counts it on its next run.

### Test it

Add a case to `packages/shell/test/widgets.test.tsx` (jsdom, stand-in engine): drive it like a user
and assert what reaches `onChange`. `packages/fields/test/gallery.test.tsx` already renders every
registered widget in both modes.

---

## 3. Writing an app override (L5)

**Do you need one?** Only for a workflow the arch can't express or UAT feedback the generic screen
can't meet — a reason and a named owner are required, and the registry refuses an override without
them. Replace the **smallest unit** that works: a field slot before a whole form.

### Register it

```ts
// packages/apps/sales/src/index.ts
import { registerOverride, type SlotOverrideProps, type RecordsOverrideProps } from "@novi/views";

registerOverride<SlotOverrideProps>({
  model: "sale.order", view: "form", slot: "order_line",
  component: QuoteLines,
  reason: "Line editor with product search and live margin (UAT 2027-01)", owner: "Jane D.",
});

registerOverride<RecordsOverrideProps>({
  model: "crm.lead", view: "kanban", action: "crm.crm_lead_action_pipeline",
  component: PipelineBoard,
  reason: "Pipeline with forecast lanes", owner: "Jane D.",
});
```

Matching is most specific first: the action by xml id, then by id, then the model.

| Kind | Props | Where it renders |
|---|---|---|
| whole list / kanban | `RecordsOverrideProps`: `data` (the loaded view: list model, schema, search state, toolbar), `onOpen`, `onButton` | instead of `ListView`/`KanbanView`; the page's title, search, menus stay |
| whole form | `FormOverrideProps`: `record` (live: modifiers, onchange, save), `readonly`, `onButton`, `onSave` | instead of `FormView`; the save bar, breadcrumbs, pager, leave guard stay |
| form slot | `SlotOverrideProps`: `record`, `node` (the arch field), `readonly` | in place of one field of the generic form |

Build overrides **from L2–L4 parts** (patterns, widgets, `RecordField`, even `ListView` with your
own data) and through engine hooks — never `fetch` or `odoo-client`.

---

## 4. Proving behaviour against Odoo

Odoo is the oracle, never a hand-written expectation:

| What | How |
|---|---|
| Expressions, domains | `.cache/expr-corpus.json` — every expression of the installed views evaluated by Odoo's Python |
| Views | `.cache/arch-corpus.json` — every view parses without losing a field |
| Requests, specs, records | Odoo's own web client in headless Chromium: `pnpm --filter @novi/contract-tests capture-specs` (11 screens), or `CAPTURE_USER=<user> CAPTURE_SAMPLE=50 node tools/contract-tests/scripts/capture-client-specs.mjs` (parity sample per user) |
| Live behaviour | `tools/contract-tests/test/*.contract.test.ts` against the dev Odoo — CRUD, onchange, buttons, search, access, parity |

Captures are Odoo-derived and stay in `.cache` (never committed). `pnpm verify` runs everything
and must pass before a commit.
