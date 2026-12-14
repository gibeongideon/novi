/**
 * Driving Odoo's own form views the way a NOVI screen does, for flow tests: load a view as the
 * screen loads it, find a visible button, run it through the ActionManager, open the wizard or
 * record it returns.
 */
import {
  type ActionDescriptor,
  ActionManager,
  baseEvalContext,
  OdooRecord,
  type RecordConfig,
  type Rpc,
} from "@novi/engine";
import type { JsonRpcTransport } from "@novi/odoo-client";
import { buildSpec, type ButtonNode, type FormSchema, type ModelsInfo, parseView } from "@novi/odoo-meta";
import { expect } from "vitest";

export async function viewFlow(t: JsonRpcTransport) {
  const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
  const info = await t.getSessionInfo();
  const userContext = info.user_context ?? {};
  const am = new ActionManager(t, () => ({ ...baseEvalContext(info), uid: info.uid ?? 0 }));

  /** A model's form view as a screen loads it, and a record config for it. */
  const form = async (
    model: string,
    viewId: number | false = false,
    context: Record<string, unknown> = {},
  ): Promise<RecordConfig> => {
    const views = await t.call<{ views: { form: { arch: string } }; models: ModelsInfo }>(
      model,
      "get_views",
      {
        kwargs: { views: [[viewId, "form"]], options: {}, context: { ...userContext, ...context } },
      },
    );
    const schema = parseView({ arch: views.views.form.arch, model, models: views.models }) as FormSchema;
    return {
      model,
      models: views.models,
      spec: buildSpec(schema),
      schema,
      context: { ...userContext, ...context },
      evalContext: { uid: info.uid ?? 0 },
    };
  };

  /** The visible button of a record's view, by method/action name or by its label. */
  const button = (record: OdooRecord, match: (b: ButtonNode) => boolean): ButtonNode => {
    const found: ButtonNode[] = [];
    const walk = (n: unknown): void => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      const node = n as Record<string, unknown>;
      if (node.type === "button" && match(node as unknown as ButtonNode))
        found.push(node as unknown as ButtonNode);
      for (const [k, v] of Object.entries(node)) if (k !== "fields" && k !== "views") walk(v);
    };
    walk((record.config.schema as FormSchema).children);
    const visible = found.find((b) => !record.isInvisible(b as never));
    if (!visible) throw new Error(`no visible button among ${found.map((b) => b.name).join(", ") || "none"}`);
    return visible;
  };

  /** Opens a wizard (or record) the way the screen would from a window action. */
  const open = async (d: ActionDescriptor) => {
    expect(d.kind).toBe("window");
    const a = (d as Extract<ActionDescriptor, { kind: "window" }>).action;
    const view = a.views.find(([, type]) => type === "form")?.[0] ?? false;
    const config = await form(a.model, view, a.context);
    return a.resId ? OdooRecord.load(rpc, config, a.resId) : OdooRecord.createWithDefaults(rpc, config);
  };

  return { rpc, am, userContext, form, button, open };
}
