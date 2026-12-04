/**
 * P2.16.1 parity harness, live: 50 actions sampled from each user's own menus (admin and the
 * restricted user), opened in Odoo's own web client in headless Chromium (CAPTURE_USER=<user>
 * CAPTURE_SAMPLE=50 node scripts/capture-client-specs.mjs → .cache/parity-<user>.json), then
 * through NOVI's loaders as the same user. For every action whose first view NOVI renders (list,
 * kanban), NOVI must send the same request (domain, context, order, limit / grouping), show the
 * same records (Odoo's answer to the client's own request) and offer the same Action/Print menus.
 * Actions opening a view NOVI shows as Odoo's classic screen are counted, not compared.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  ActionManager,
  baseEvalContext,
  describeError,
  GroupedList,
  loadKanbanView,
  loadListView,
  RecordList,
  type Rpc,
} from "@novi/engine";
import type { JsonRpcTransport } from "@novi/odoo-client";
import { Domain, type PyValue } from "@novi/odoo-expr";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

interface Capture {
  step: string;
  model: string;
  method: string;
  args?: unknown[];
  kwargs: Record<string, unknown>;
  result?: { views: Record<string, { toolbar?: { action?: { id: number }[]; print?: { id: number }[] } }> };
}
const load = (user: string): Capture[] | null => {
  const f = fileURLToPath(new URL(`../../../.cache/parity-${user}.json`, import.meta.url));
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as Capture[]) : null;
};
/** Context keys the client adds that don't change what is read. */
const strip = (c: Record<string, unknown> = {}) =>
  Object.fromEntries(Object.entries(c).filter(([k]) => !["bin_size", "current_company_id"].includes(k)));
const sortIds = (x: { id: number }[] = []) => x.map((a) => a.id).sort((a, b) => a - b);
/**
 * Domains in one normal form: the JS client and Odoo's Python nest the same AND/OR conditions
 * differently ("&", A, "&", B, C vs "&", "&", A, B, C); same conditions, same structure = same
 * domain (the records are compared separately).
 */
const norm = (d: unknown) => JSON.stringify(Domain.from((d ?? []) as PyValue[]).toList());
/**
 * The client's context, minus keys only an Odoo view class adds (`js_class`, e.g. CRM's
 * `team_switcher_enabled`): NOVI renders those views generically; their extras are L5 work.
 */
/** Every condition NOVI sends is also in the client's domain (a view class may add more). */
const leaves = (d: unknown) =>
  new Set(((d ?? []) as unknown[]).filter((x) => Array.isArray(x)).map((x) => JSON.stringify(x)));
const within = (ours: unknown, client: unknown) => [...leaves(ours)].every((l) => leaves(client).has(l));

const sameContext = (ours: Record<string, unknown>, client: Record<string, unknown>, jsClass?: string) => {
  const a = strip(ours);
  const b = strip(client);
  if (!jsClass) return JSON.stringify(a) === JSON.stringify(b);
  return Object.entries(a).every(([k, v]) => JSON.stringify(b[k]) === JSON.stringify(v));
};

for (const user of ["admin", "restricted"]) {
  const captures = load(user);
  describe.runIf(odooUp && captures)(`P2.16 parity on sampled actions (${user}), live`, () => {
    it("same requests, records and menus as Odoo's own client", { timeout: 600_000 }, async () => {
      const t: JsonRpcTransport = await session(user);
      const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
      const info = await t.getSessionInfo();
      const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
      const am = new ActionManager(t, () => base);
      const steps = [...new Set(captures!.map((c) => c.step))];
      const problems: string[] = [];
      let compared = 0;
      let classic = 0;
      const jsExtras: string[] = [];
      for (const step of steps) {
        const id = Number(step.split(":")[0]);
        const of = (m: string) => captures!.find((c) => c.step === step && c.method === m);
        const read = of("web_search_read") ?? of("web_read_group");
        const views = of("get_views");
        let failure: unknown;
        const d = await am.resolve(id).catch((e: unknown) => {
          failure = e;
          return null;
        });
        if (!read) {
          classic++; // a view NOVI shows as Odoo's own (calendar, pivot…), a client action, or an error
          continue;
        }
        if (!d || d.kind !== "window") {
          problems.push(`${step}: NOVI couldn't resolve the action (${describeError(failure).message})`);
          continue;
        }
        const first = d.action.views.find(([, type]) => type !== "search")?.[1];
        if (first !== "list" && first !== "kanban") {
          classic++;
          continue;
        }
        let loadError: unknown;
        const data = await (first === "kanban" ? loadKanbanView : loadListView)(rpc, d.action, base).catch(
          (e: unknown) => {
            loadError = e;
            return null;
          },
        );
        if (!data) {
          problems.push(`${step}: NOVI failed to load (${describeError(loadError).message})`);
          continue;
        }
        compared++;
        const list = data.list;
        const label = `${step} ${read.model} ${first}`;
        if (read.method === "web_search_read") {
          if (!(list instanceof RecordList)) {
            problems.push(
              `${label}: Odoo reads flat, NOVI grouped by ${(list as GroupedList).config.groupBy}`,
            );
            continue;
          }
          const cfg = list.config;
          const k = read.kwargs;
          if (norm(cfg.domain) !== norm(k.domain) && data.schema.jsClass && within(cfg.domain, k.domain)) {
            jsExtras.push(`${label} (${data.schema.jsClass} adds domain conditions)`);
            continue; // the view class filters more: records differ by design (L5)
          }
          if (norm(cfg.domain) !== norm(k.domain))
            problems.push(`${label}: domain ${JSON.stringify(cfg.domain)} ≠ ${JSON.stringify(k.domain)}`);
          if (!sameContext(cfg.context ?? {}, (k.context ?? {}) as never, data.schema.jsClass))
            problems.push(
              `${label}: context ${JSON.stringify(strip(cfg.context))} ≠ ${JSON.stringify(strip(k.context as never))}`,
            );
          if ((cfg.order ?? "") !== (k.order ?? ""))
            problems.push(`${label}: order "${cfg.order}" ≠ "${k.order}"`);
          if (cfg.limit !== k.limit) problems.push(`${label}: limit ${cfg.limit} ≠ ${k.limit}`);
          const odoo = await t.call<{ records: { id: number }[]; length: number }>(
            read.model,
            "web_search_read",
            {
              kwargs: { ...k, specification: {} },
            },
          );
          if (JSON.stringify(list.records.map((r) => r.id)) !== JSON.stringify(odoo.records.map((r) => r.id)))
            problems.push(`${label}: records differ (${list.records.length} vs ${odoo.records.length})`);
          if (list.length !== odoo.length) problems.push(`${label}: count ${list.length} ≠ ${odoo.length}`);
        } else {
          if (!(list instanceof GroupedList)) {
            problems.push(`${label}: Odoo groups by ${JSON.stringify(read.kwargs.groupby)}, NOVI reads flat`);
            continue;
          }
          const k = read.kwargs;
          if (
            norm(list.config.domain) !== norm(k.domain) &&
            data.schema.jsClass &&
            within(list.config.domain, k.domain)
          ) {
            jsExtras.push(`${label} (${data.schema.jsClass} adds domain conditions)`);
            continue;
          }
          if (norm(list.config.domain) !== norm(k.domain))
            problems.push(
              `${label}: domain ${JSON.stringify(list.config.domain)} ≠ ${JSON.stringify(k.domain)}`,
            );
          if (JSON.stringify(list.config.groupBy) !== JSON.stringify(k.groupby))
            problems.push(
              `${label}: groupby ${JSON.stringify(list.config.groupBy)} ≠ ${JSON.stringify(k.groupby)}`,
            );
          const odoo = await t.call<{ groups: { __count: number }[] }>(read.model, "web_read_group", {
            kwargs: { ...k, unfold_read_specification: {} },
          });
          if (
            JSON.stringify(list.groups.map((g) => g.count)) !==
            JSON.stringify(odoo.groups.map((g) => g.__count))
          )
            problems.push(`${label}: group counts differ`);
        }
        const toolbar = views?.result?.views[first]?.toolbar;
        if (toolbar) {
          if (JSON.stringify(sortIds(data.toolbar.action)) !== JSON.stringify(sortIds(toolbar.action)))
            problems.push(`${label}: Action menu differs`);
          if (JSON.stringify(sortIds(data.toolbar.print)) !== JSON.stringify(sortIds(toolbar.print)))
            problems.push(`${label}: Print menu differs`);
        }
      }
      console.log(
        `${user}: ${steps.length} actions — ${compared} compared, ${classic} classic/other, ${problems.length} problems`,
      );
      if (jsExtras.length) console.log(`known js_class extras (L5):\n  ${jsExtras.join("\n  ")}`);
      expect(problems).toEqual([]);
      expect(compared).toBeGreaterThan(user === "admin" ? 25 : 3);
    });
  });
}
