import { describe, expect, it } from "vitest";

import {
  buildSpec,
  type ButtonNode,
  type CalendarSchema,
  type FieldNode,
  type FormSchema,
  type GraphSchema,
  type HierarchySchema,
  type KanbanSchema,
  type ListSchema,
  type ModelsInfo,
  parseView,
  parseXml,
  type PivotSchema,
  type SearchSchema,
} from "../src/index.js";

const models: ModelsInfo = {
  "x.order": {
    fields: {
      name: { type: "char", string: "Reference" },
      state: { type: "selection", string: "Status" },
      partner_id: { type: "many2one", string: "Customer", relation: "x.partner" },
      line_ids: { type: "one2many", string: "Lines", relation: "x.line" },
      tag_ids: { type: "many2many", string: "Tags", relation: "x.tag" },
      amount: { type: "monetary", string: "Total" },
      date: { type: "date", string: "Date" },
      user_id: { type: "many2one", string: "Owner", relation: "res.users" },
      priority: { type: "selection", string: "Priority" },
    },
  },
  "x.line": {
    fields: { product: { type: "char", string: "Product" }, qty: { type: "float", string: "Qty" } },
  },
  "x.partner": { fields: { email: { type: "char", string: "Email" } } },
} as unknown as ModelsInfo;
const parse = (arch: string) => parseView({ arch, model: "x.order", models });

describe("xml reader", () => {
  it("reads elements, attributes, entities, text and comments", () => {
    const x = parseXml(
      `<?xml version="1.0"?><a b="1 &lt; 2" c='&quot;q&quot;'><!-- c --><i/>t &amp; u<![CDATA[<raw>]]></a>`,
    );
    expect(x).toEqual({
      tag: "a",
      attrs: { b: "1 < 2", c: '"q"' },
      children: [{ tag: "i", attrs: {}, children: [] }, "t & u", "<raw>"],
    });
    expect(() => parseXml("<a><b></a>")).toThrow(/unexpected <\/a>/);
  });
});

describe("form", () => {
  const s = parse(`
    <form string="Order" create="0">
      <header><button name="confirm" type="object" string="Confirm" class="btn-primary" invisible="state != 'draft'"/>
        <field name="state" widget="statusbar" statusbar_visible="draft,sale"/></header>
      <sheet>
        <div class="oe_button_box" name="button_box"><button name="open" type="object" icon="fa-list"><field name="amount" widget="statinfo"/></button></div>
        <div class="oe_title"><h1><field name="name" placeholder="New"/></h1></div>
        <group col="2"><field name="partner_id" options="{'no_create': True}" on_change="1" can_create="True"/>
          <field name="date" readonly="1" required="state == 'sale'" options="{'currency_field': currency_id}"/></group>
        <notebook><field name="tag_ids" invisible="1"/>
          <page string="Lines" name="lines"><field name="line_ids"><list editable="bottom"><field name="product"/><field name="qty" sum="Total"/></list></field></page>
        </notebook>
      </sheet>
      <chatter/>
    </form>`) as FormSchema;

  it("reads sections, buttons, groups and modifiers", () => {
    expect(s.access).toEqual({ create: false });
    const [header, sheet, chatter] = s.children;
    expect(header).toMatchObject({
      type: "header",
      children: [
        { type: "button", name: "confirm", kind: "object", primary: true, invisible: "state != 'draft'" },
        { type: "field", name: "state", widget: "statusbar", statusbarVisible: ["draft", "sale"] },
      ],
    });
    expect(chatter).toEqual({ type: "chatter" });
    expect(sheet).toMatchObject({ type: "sheet" });
    const [box, title, group, notebook] = (sheet as { children: unknown[] }).children as Record<
      string,
      unknown
    >[];
    expect(box).toMatchObject({
      type: "markup",
      hint: "buttonBox",
      children: [
        {
          type: "button",
          icon: "fa-list",
          children: [{ type: "field", name: "amount", widget: "statinfo" }],
        },
      ],
    });
    expect(title).toMatchObject({
      type: "markup",
      hint: "title",
      children: [
        { type: "markup", tag: "h1", children: [{ type: "field", name: "name", placeholder: "New" }] },
      ],
    });
    expect(group).toEqual({
      type: "group",
      col: 2,
      children: [
        { type: "field", name: "partner_id", options: { no_create: true }, onChange: true, canCreate: true },
        {
          type: "field",
          name: "date",
          readonly: true,
          required: "state == 'sale'",
          optionsExpr: "{'currency_field': currency_id}",
        },
      ],
    });
    expect(notebook).toMatchObject({ type: "field", name: "tag_ids", invisible: true }); // helper field kept beside the notebook
  });

  it("reads Odoo's attachment preview slot with its condition (P5.1.4)", () => {
    const f = parse(
      `<form><sheet/><div class="o_attachment_preview" invisible="state != 'draft'"/><chatter/></form>`,
    ) as FormSchema;
    expect(f.children[1]).toEqual({ type: "attachmentPreview", invisible: "state != 'draft'" });
  });

  it("reads a link that runs a method as a button, as Odoo's form does (P6.2.2)", () => {
    const f = parse(
      `<form><a type="object" name="action_open_quants" invisible="not id"><field name="amount"/></a><a href="/x">X</a></form>`,
    ) as FormSchema;
    expect(f.children[0]).toMatchObject({
      type: "button",
      kind: "object",
      name: "action_open_quants",
      link: true,
      invisible: "not id",
      children: [{ type: "field", name: "amount" }],
    });
    expect(f.children[1]!.type).not.toBe("button");
  });

  it("takes a button's label from its content when it has no string (P6.5.3)", () => {
    const k = parse(
      `<kanban><templates><t t-name="card"><field name="name"/><button class="btn btn-primary" name="action_employee_from_department" type="object">
        <field name="total_employee"/> Employees
      </button><button name="x" type="object" icon="fa-user">Team</button></t></templates></kanban>`,
    ) as KanbanSchema;
    const [count, team] = k.card.main.filter((n): n is ButtonNode => n.type === "button");
    expect(count).toMatchObject({
      string: "Employees",
      primary: true,
      children: [{ type: "field", name: "total_employee" }],
    });
    expect(team).toMatchObject({ string: "Team", icon: "fa-user" });
    expect(team!.iconOnly).toBeUndefined();
  });

  it("marks a button with an icon and no text as icon-only, its title kept (P6.3.1)", () => {
    const l = parse(
      `<list><field name="name"/><button name="info" type="object" icon="info" icon_class="text-warning" title="Details"/><button name="go" type="object" icon="east" string="Go"/></list>`,
    ) as ListSchema;
    expect(l.columns[1]).toMatchObject({
      string: "Details",
      icon: "info",
      iconClass: "text-warning",
      iconOnly: true,
    });
    expect((l.columns[2] as ButtonNode).iconOnly).toBeUndefined();
    const links = parse(
      `<list><button name="h" type="action" string="History" class="btn-link"/></list>`,
    ) as ListSchema;
    expect(links.columns[0]).toMatchObject({ link: true });
    const spacer = parse(
      `<list><button name="undo" type="object" icon="undo" title="-" class="disabled opacity-0" invisible="manual"/></list>`,
    ) as ListSchema;
    expect(spacer.columns[0]).toMatchObject({ invisible: true });
  });

  it("shows one branch of a QWeb t-if / t-elif / t-else chain (P6.5.1)", () => {
    const k = parse(`<kanban><templates><t t-name="card"><aside>
        <t t-if="record.photo.raw_value"><field name="photo" widget="image"/></t>
        <t t-elif="record.avatar.raw_value"><field name="avatar" widget="image"/></t>
        <div t-else=""><field name="initials"/></div>
      </aside><field name="name"/></t></templates></kanban>`) as KanbanSchema;
    const [photo, avatar, initials] = k.card.aside as FieldNode[];
    expect(photo!.invisible).toBe("not (photo)");
    expect(avatar!.invisible).toBe("(photo) or not (avatar)");
    expect(initials!.invisible).toBe("(photo) or (avatar)");
  });

  it("reads a hierarchy view: parent, children, avatar, lines (P6.5.1)", () => {
    const h = parse(
      `<hierarchy child_field="child_ids" avatar_field="image_128" label="people" draggable="1"><field name="name"/><field name="job_title"/><templates><t t-name="hierarchy-box"><div/></t></templates></hierarchy>`,
    ) as HierarchySchema;
    expect(h).toMatchObject({
      viewType: "hierarchy",
      parentField: "parent_id",
      childField: "child_ids",
      avatarField: "image_128",
      lines: ["name", "job_title"],
      label: "people",
    });
  });

  it("reads a field's digits from the view (P5.5.2)", () => {
    const l = parse(
      `<list><field name="amount" digits="[1, 2]"/><field name="name" digits="oops"/></list>`,
    ) as ListSchema;
    expect((l.columns[0] as FieldNode).digits).toEqual([1, 2]);
    expect((l.columns[1] as FieldNode).digits).toBeUndefined();
  });

  it("parses x2many inline views against the related model", () => {
    const nb = (s.children[1] as { children: Record<string, unknown>[] }).children[4] as {
      pages: { children: { views: { list: ListSchema } }[] }[];
    };
    const lines = nb.pages[0]!.children[0]!.views.list;
    expect(lines.model).toBe("x.line");
    expect(lines.editable).toBe("bottom");
    expect(lines.columns).toEqual([
      { type: "field", name: "product" },
      { type: "field", name: "qty", sum: "Total" },
    ]);
    expect(Object.keys(lines.fields)).toEqual(["product", "qty"]);
  });
});

describe("responsive copies (Bootstrap display classes)", () => {
  it("keeps which copy is for small or large screens, and drops the never-shown", () => {
    const s = parse(`<form><sheet>
      <div><field name="state" class="tax_mode_badge d-md-none"/></div>
      <div><field name="state" class="d-none d-md-block"/></div>
      <field name="name" class="d-none"/>
      <field name="date" class="d-none" invisible="not date"/>
    </sheet></form>`) as FormSchema;
    const sheet = s.children[0] as { children: { children?: { screen?: string }[]; invisible?: unknown }[] };
    expect(sheet.children[0]!.children![0]!.screen).toBe("small");
    expect(sheet.children[1]!.children![0]!.screen).toBe("large");
    expect(sheet.children[2]!.invisible).toBe(true);
    expect(sheet.children[3]!.invisible).toBe("not date"); // the arch's own rule wins
  });
});

describe("list", () => {
  it("reads columns, decorations, optional columns, header buttons and group rows", () => {
    const s =
      parse(`<list multi_edit="1" default_order="date desc" decoration-muted="state == 'cancel'" export_xlsx="0">
      <header><button name="mass" type="object" string="Mass"/><button name="all" type="object" display="always"/></header>
      <field name="name" decoration-bf="1"/><field name="date" optional="hide"/><field name="amount" sum="Total" column_invisible="context.get('hide')"/>
      <field name="note" optional="hidden"/>
      <column string="Who"><field name="partner_id"/><field name="user_id"/></column>
      <groupby name="partner_id"><field name="email"/><button name="edit" type="object" icon="fa-pencil"/></groupby>
    </list>`) as ListSchema;
    expect(s).toMatchObject({
      viewType: "list",
      multiEdit: true,
      defaultOrder: "date desc",
      decorations: { muted: "state == 'cancel'" },
      access: { export: false },
    });
    expect(
      s.columns.map((c) => (c.type === "column" ? `[${c.children.length}]` : (c as { name?: string }).name)),
    ).toEqual(["name", "date", "amount", "note", "[2]"]);
    expect(s.columns[1]).toMatchObject({ optional: "hide" });
    expect(s.columns[3]).toMatchObject({ optional: "hide" }); // Odoo 20 also writes "hidden"
    expect(s.columns[2]).toMatchObject({ sum: "Total", columnInvisible: "context.get('hide')" });
    expect(s.headerButtons).toMatchObject([{ name: "mass" }, { name: "all", always: true }]);
    expect(s.headerButtons[0]!.always).toBeUndefined();
    expect(s.groupRows.partner_id).toMatchObject({
      model: "x.partner",
      nodes: [{ name: "email" }, { name: "edit" }],
    });
  });
});

describe("kanban", () => {
  it("reads the card by section and gives each value a role", () => {
    const s = parse(`<kanban default_group_by="state" highlight_color="priority" quick_create="false">
      <field name="user_id"/>
      <progressbar field="state" colors='{"draft": "info", "sale": "success"}' sum_field="amount"/>
      <templates>
        <t t-name="menu"><a type="open">Edit</a></t>
        <t t-name="card">
          <field name="name" class="fw-bold"/>
          <field name="partner_id"/>
          <field name="tag_ids" widget="many2many_tags"/>
          <footer><field name="priority" widget="priority"/><field name="date"/><field name="user_id" widget="many2one_avatar_user"/></footer>
        </t>
      </templates>
    </kanban>`) as KanbanSchema;
    expect(s).toMatchObject({
      defaultGroupBy: "state",
      colorField: "priority",
      hasMenu: true,
      extraFields: ["user_id"],
    });
    expect(s.progressbar).toEqual({
      field: "state",
      colors: { draft: "info", sale: "success" },
      sumField: "amount",
    });
    const roles = (list: { name?: string; role?: string }[]) => list.map((f) => `${f.name}:${f.role}`);
    expect(roles(s.card.main as never)).toEqual(["name:title", "partner_id:subtitle", "tag_ids:tags"]);
    expect(roles(s.card.footer as never)).toEqual(["priority:priority", "date:date", "user_id:avatar"]);
  });

  it("hides what a container hides: its `invisible`, or a QWeb t-if on record values", () => {
    const s = parse(`<kanban><templates><t t-name="card">
      <div invisible="not partner_id"><field name="partner_id" invisible="state == 'sale'"/></div>
      <t t-if="record.amount.raw_value"><field name="amount"/></t>
      <t t-if="widget.isMobile"><field name="date"/></t>
      <span t-att-title="record.priority.value"/>
      <t t-if="record.user_id.value"><span/></t>
    </t></templates></kanban>`) as KanbanSchema;
    const byName = Object.fromEntries((s.card.main as FieldNodeLike[]).map((f) => [f.name, f.invisible]));
    expect(byName.partner_id).toBe("(not partner_id) or (state == 'sale')");
    expect(byName.amount).toBe("not (amount)");
    expect(byName.date).toBeUndefined(); // JavaScript state NOVI can't know: shown
    // fields displayed by the templates are read; fields only tested by t-if aren't (Odoo's client)
    expect(s.templateFields).toEqual(["priority"]);
  });
});
type FieldNodeLike = { name: string; invisible?: unknown };

describe("pivot", () => {
  it("reads rows, columns (with date intervals) and measures; the count when none or asked", () => {
    const s = parse(`<pivot string="Sales" disable_linking="1">
      <field name="date" interval="month" type="row"/><field name="user_id" type="row"/>
      <field name="state" type="col"/><field name="amount" type="measure"/>
    </pivot>`) as PivotSchema;
    expect(s).toMatchObject({
      viewType: "pivot",
      rows: ["date:month", "user_id"],
      cols: ["state"],
      measures: ["amount"],
      disableLinking: true,
    });
    expect((parse(`<pivot><field name="state" type="row"/></pivot>`) as PivotSchema).measures).toEqual([
      "__count",
    ]);
    expect(
      (parse(`<pivot display_quantity="1"><field name="amount" type="measure"/></pivot>`) as PivotSchema)
        .measures,
    ).toEqual(["amount", "__count"]);
  });
});

describe("graph", () => {
  it("reads the chart type, group-bys (with intervals), measures and options, as Odoo's client", () => {
    const s =
      parse(`<graph string="Pipeline" type="line" stacked="0" cumulated="1" order="desc" disable_linking="1">
      <field name="stage_id"/><field name="date_deadline" interval="month"/>
      <field name="expected_revenue" type="measure"/><field name="prorated_revenue" type="measure"/>
      <field name="duration" widget="float_time" invisible="1"/>
      <field name="color" invisible="1"/><field name="id"/>
    </graph>`) as GraphSchema;
    expect(s).toMatchObject({
      viewType: "graph",
      string: "Pipeline",
      mode: "line",
      groupBy: ["stage_id", "date_deadline:month"],
      measure: "prorated_revenue",
      measures: ["expected_revenue", "prorated_revenue"],
      stacked: false,
      cumulated: true,
      order: "DESC",
      disableLinking: true,
      widgets: { duration: "float_time" },
    });
    expect(parse(`<graph type="radar"><field name="state"/></graph>`)).toMatchObject({
      mode: "bar",
      measure: "__count",
      stacked: true,
      cumulated: false,
    });
  });
});

describe("activity", () => {
  it("reads an activity view's title (its template is not drawn: rows are record names)", () => {
    expect(
      parse(
        `<activity string="Leads"><templates><div t-name="activity-box"><field name="name"/></div></templates></activity>`,
      ),
    ).toMatchObject({ viewType: "activity", string: "Leads" });
  });
});

describe("templates (P6.6.3)", () => {
  it("are label text for the widgets that name them, never content", () => {
    const f = parse(`<form><span>
        <field name="state" widget="boolean_radio" options="{'yes_label_element_id': 'y', 'no_label_element_id': 'n'}"/>
        <template id="y">Yes, carry it
          over.</template>
        <template id="n">No, lose it.</template>
      </span></form>`) as FormSchema;
    const span = f.children[0] as { children: unknown[] };
    expect(span.children).toHaveLength(1);
    expect((span.children[0] as FieldNode).options).toEqual({
      yes_label_element_id: "y",
      no_label_element_id: "n",
      yes_label: "Yes, carry it over.",
      no_label: "No, lose it.",
    });
  });
});

describe("calendar (P3.1)", () => {
  it("reads the dates, colour, scales, summary fields and filters, with Odoo's defaults", () => {
    const s = parse(`<calendar string="Time Off" js_class="time_off_calendar_dashboard" date_start="date"
        date_stop="date" color="user_id" mode="year" quick_create="0" form_view_id="12" hide_time="True"
        show_unusual_days="True" event_limit="5" scales="month,year,decade" create="0">
      <field name="name"/>
      <field name="partner_id" filters="1" invisible="1"/>
      <field name="state" invisible="not partner_id"/>
    </calendar>`) as CalendarSchema;
    expect(s).toMatchObject({
      viewType: "calendar",
      jsClass: "time_off_calendar_dashboard",
      dateStart: "date",
      dateStop: "date",
      color: "user_id",
      mode: "year",
      scales: ["month", "year"],
      formViewId: 12,
      hideTime: true,
      showUnusualDays: true,
      eventLimit: 5,
      filters: ["partner_id"],
      access: { create: false },
    });
    expect(s.popover.map((f) => [f.name, f.invisible])).toEqual([
      ["name", undefined],
      ["partner_id", true],
      ["state", "not partner_id"],
    ]);
    // a filter is named even when the summary hides it; the colour and dates are read
    const spec = buildSpec(s);
    expect(spec.partner_id).toEqual({ fields: { display_name: {} } });
    expect(spec.user_id).toEqual({ fields: {} });
    expect(Object.keys(spec)).toEqual(expect.arrayContaining(["date", "display_name", "state"]));

    expect(parse(`<calendar date_start="date"/>`)).toMatchObject({
      mode: "week",
      scales: ["day", "week", "month", "year"],
      popover: [],
      filters: [],
    });
  });
});

describe("search", () => {
  it("groups filters by separators, splits out group-bys, date filters and the search panel", () => {
    const s = parse(`<search>
      <field name="name" filter_domain="['|', ('name', 'ilike', self), ('partner_id', 'ilike', self)]"/>
      <filter name="draft" string="Draft" domain="[('state', '=', 'draft')]"/>
      <filter name="sale" string="Sales" domain="[('state', '=', 'sale')]"/>
      <separator/>
      <filter name="mine" string="Mine" domain="[('user_id', '=', uid)]"/>
      <filter name="date" string="Date" date="date" default_period="month"/>
      <group expand="0"><filter name="by_state" string="Status" context="{'group_by': 'state'}"/><filter name="by_month" string="Month" context="{'group_by': 'date:month'}"/></group>
      <searchpanel><field name="partner_id" select="multi" enable_counters="1"/></searchpanel>
    </search>`) as SearchSchema;
    expect(s.searchFields).toEqual([
      { name: "name", filterDomain: "['|', ('name', 'ilike', self), ('partner_id', 'ilike', self)]" },
    ]);
    expect(s.filterGroups.map((g) => g.map((f) => f.name))).toEqual([["draft", "sale"], ["mine"], ["date"]]);
    expect(s.filterGroups[2]![0]).toMatchObject({ date: "date", defaultPeriod: "month" });
    expect(s.groupBys).toEqual([
      { name: "by_state", string: "Status", fieldName: "state" },
      { name: "by_month", string: "Month", fieldName: "date:month" },
    ]);
    expect(s.panel).toEqual([{ name: "partner_id", select: "multi", enableCounters: true }]);
    expect(s.panelViews).toBeUndefined(); // Odoo's default: list and kanban
    const wide = parse(
      `<search><searchpanel view_types="kanban,list,graph"><field name="partner_id"/></searchpanel></search>`,
    ) as SearchSchema;
    expect(wide.panelViews).toEqual(["kanban", "list", "graph"]);
  });
});
