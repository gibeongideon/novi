/**
 * Every field widget NOVI renders (P2.13 "Done when": stories for every widget), generated from
 * the registry itself so a new widget appears here without a hand-written story: each in read
 * and edit mode, with a sample value of its type. A stand-in engine answers searches.
 */
import { EngineProvider, type SessionTransport } from "@novi/engine";
import type { FieldMeta } from "@novi/odoo-meta";
import { I18nProvider } from "@novi/ui";
import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";

import { fieldRegistry } from "./index.js";

const transport = {
  getSessionInfo: async () => ({
    uid: 2,
    user_context: { lang: "en_US" },
    currencies: { 1: { symbol: "$", position: "before", digits: [69, 2] } },
  }),
  call: async (_m: string, method: string) =>
    method === "web_search_read"
      ? {
          records: [
            { id: 1, display_name: "Email" },
            { id: 2, display_name: "Phone" },
          ],
          length: 2,
        }
      : method === "web_name_search"
        ? [
            { id: 1, display_name: "Acme Corporation" },
            { id: 2, display_name: "Azure Interior" },
          ]
        : [],
  loadAction: async () => ({}),
} as unknown as SessionTransport;

const selection: [string, string][] = [
  ["0", "Normal"],
  ["1", "Good"],
  ["2", "Very good"],
];
/** A sample value and metadata per field type. */
const SAMPLE: Record<
  string,
  { value: unknown; meta?: Partial<FieldMeta>; options?: Record<string, unknown> }
> = {
  char: { value: "Sample text" },
  text: { value: "Two lines\nof text" },
  html: { value: "<p><b>Bold</b> and <i>italic</i> text</p>" },
  integer: { value: 42 },
  float: { value: 3.5 },
  monetary: { value: 1250.5 },
  boolean: { value: true },
  selection: { value: "1", meta: { selection } },
  date: { value: "2026-12-03", options: { end_date_field: "date_end" } },
  datetime: { value: "2026-12-03 08:30:00" },
  many2one: { value: { id: 1, display_name: "Acme Corporation" }, meta: { relation: "res.partner" } },
  many2many: {
    value: [
      { id: 1, display_name: "VIP", color: 3 },
      { id: 2, display_name: "Wholesale", color: 6 },
    ],
    meta: { relation: "res.partner.category" },
    options: { color_field: "color" },
  },
  one2many: { value: [{ id: 1, display_name: "Line" }], meta: { relation: "x.line" } },
  binary: { value: { size: 20480, checksum: "c1" } },
  image: { value: false },
  reference: {
    value: { id: { id: 1, model: "res.partner" }, display_name: "Acme Corporation" },
    meta: { selection: [["res.partner", "Contact"]] },
  },
  json: {
    value: {
      currency_id: 1,
      has_tax_groups: true,
      same_tax_base: true,
      total_amount_currency: 2001,
      subtotals: [
        {
          name: "Untaxed Amount",
          base_amount_currency: 1740,
          tax_groups: [{ id: 1, group_name: "Tax 15%", tax_amount_currency: 261 }],
        },
      ],
    },
  },
};

function Cell({ type, widget, mode }: { type: string; widget?: string; mode: "read" | "edit" }) {
  const sample = SAMPLE[type] ?? { value: false };
  const [value, setValue] = useState<unknown>(sample.value);
  const W = fieldRegistry.resolve(type, widget).component;
  return (
    <W
      name={`${type}-${widget ?? "default"}-${mode}`}
      value={value}
      meta={{ type, string: widget ?? type, ...sample.meta } as FieldMeta}
      options={{ ...sample.options, ...(widget === "progressbar" ? { max_value: 100 } : {}) }}
      mode={mode}
      readonly={false}
      required={false}
      context={{ date_end: "2026-12-31", currency_id: 1 }}
      owner={{ model: "res.partner", id: 1 }}
      label={widget ?? type}
      onChange={setValue}
    />
  );
}

function Gallery() {
  const { widgets, fieldTypes } = fieldRegistry.manifest();
  const rows: { type: string; widget?: string }[] = [
    ...fieldTypes.map((type) => ({ type })),
    ...widgets.flatMap((widget) => {
      const type = Object.keys(SAMPLE).find((t) => fieldRegistry.resolve(t, widget).source === "widget");
      return type ? [{ type, widget }] : [];
    }),
  ];
  return (
    <EngineProvider transport={transport} db="storybook">
      <I18nProvider>
        <table className="w-full text-sm">
          <thead className="text-left text-text-muted">
            <tr>
              <th className="p-2">Widget</th>
              <th className="p-2">Read</th>
              <th className="p-2">Edit</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.type}-${r.widget ?? ""}`} className="border-t border-border align-top">
                <td className="p-2 font-mono text-xs">{r.widget ? `${r.widget} (${r.type})` : r.type}</td>
                <td className="p-2">
                  <Cell {...r} mode="read" />
                </td>
                <td className="p-2">
                  <Cell {...r} mode="edit" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </I18nProvider>
    </EngineProvider>
  );
}

const meta: Meta<typeof Gallery> = { title: "Fields/Gallery", component: Gallery };
export default meta;
export const AllWidgets: StoryObj<typeof Gallery> = {};
