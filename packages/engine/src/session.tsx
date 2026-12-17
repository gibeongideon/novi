/**
 * Headless session + navigation hooks (COMPONENT-ARCHITECTURE §2: the only UI path to Odoo).
 * Same-domain mode (D-03): the browser talks to Odoo through the app's own origin, so the
 * session cookie is Odoo's own. Gateway mode later swaps the transport, not these hooks.
 */
import { SessionExpiredError, type SessionInfo } from "@novi/odoo-client";
import type { EvalContext } from "@novi/odoo-expr";
import {
  keepPreviousData,
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { ModelRights } from "./access.js";
import { ActionManager, loadRawAction, type StackEntry } from "./actions.js";
import {
  type ActivityGroup,
  activityGroupAction,
  type ActivityViewData,
  loadActivityView,
  loadMyActivities,
} from "./activity.js";
import { type AuthClient, directAuth, LoginError, type LoginResult } from "./auth.js";
import { type CalendarViewData, loadCalendarView } from "./calendar.js";
import { activeCompanyIds, allowedCompanies, readCidsCookie, writeCidsCookie } from "./companies.js";
import type { ExportTransport } from "./export.js";
import { createFormatter, type CurrencyInfo, type Formatter, type LangParameters } from "./format.js";
import { type FormTarget, loadFormView } from "./formView.js";
import { type GraphViewData, loadGraphView } from "./graph.js";
import { type HierarchyViewData, loadHierarchyView } from "./hierarchy.js";
import { type KanbanViewData, type ListViewData, loadKanbanView, loadListView } from "./listView.js";
import { buildMenuTree, type MenuTree, type RawMenu } from "./menus.js";
import { type ListConfig, RecordList } from "./model/lists.js";
import type { Observable, Rpc } from "./model/observable.js";
import { OdooRecord, type OnchangeWarning, type RecordConfig } from "./model/record.js";
import { loadPivotView, type PivotViewData } from "./pivot.js";
import { modelLabels, type RecordGroup, SEARCHABLE_MODELS, searchRecords } from "./recordSearch.js";
import { type FavoriteDraft, saveFavorite, type SearchState } from "./search.js";

/** What the hooks need from a transport (JsonRpcTransport satisfies it). */
export interface SessionTransport {
  authenticate(login: string, password: string, db?: string): Promise<SessionInfo>;
  getSessionInfo(opts?: { retry?: boolean }): Promise<SessionInfo>;
  destroy(): Promise<void>;
  loadMenus(lang?: string): Promise<Record<string, unknown>>;
  loadAction<T = Record<string, unknown>>(
    actionId: number | string,
    context?: Record<string, unknown>,
  ): Promise<T>;
  /** `/web/action/run` and `/web/dataset/call_button` (ActionManager); optional for test fakes. */
  runAction?<T = unknown>(actionId: number | string, context?: Record<string, unknown>): Promise<T>;
  callButton?<T = unknown>(
    model: string,
    method: string,
    ids: number[],
    context?: Record<string, unknown>,
  ): Promise<T>;
  setContext(patch: Record<string, unknown>): void;
  /** Any JSON-RPC route of PLAN §1 (`/mail/store` …); optional for test fakes. */
  route?<T = unknown>(path: string, params?: Record<string, unknown>): Promise<T>;
  /** A CSRF-protected form post (`/web/export/<format>` …); optional for test fakes. */
  postForm?(path: string, form: Record<string, string | Blob>): Promise<Response>;
  /** `/web/webclient/translations` (lang_parameters for formatting); optional for test fakes. */
  translations?<T = unknown>(lang?: string): Promise<T>;
  call<T = unknown>(
    model: string,
    method: string,
    call?: { ids?: number[]; kwargs?: Record<string, unknown> },
  ): Promise<T>;
}

interface EngineContextValue {
  transport: SessionTransport;
  db: string;
  /** How users sign in; defaults to straight-to-Odoo (no 2FA). Apps pass gatewayAuth(). */
  auth?: AuthClient;
}

const EngineContext = createContext<EngineContextValue | null>(null);

export function EngineProvider({
  transport,
  db,
  auth,
  children,
  queryClient,
}: EngineContextValue & { children: ReactNode; queryClient?: QueryClient }) {
  const [client] = useState(() => {
    if (queryClient) return queryClient;
    // An expired Odoo session anywhere sends the user back to the login screen (P1.12.5)
    const onError = (err: unknown) => {
      if (err instanceof SessionExpiredError) c.setQueryData(["session"], null);
    };
    const c = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: { queries: { staleTime: 60_000, retry: false } },
    });
    return c;
  });
  return (
    <EngineContext.Provider value={{ transport, db, auth: auth ?? directAuth(transport, db) }}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </EngineContext.Provider>
  );
}

function useEngine(): EngineContextValue {
  const ctx = useContext(EngineContext);
  if (!ctx) throw new Error("Engine hooks must be used inside <EngineProvider>");
  return ctx;
}

export type SessionStatus = "loading" | "anonymous" | "authenticated";

export function useSession() {
  const { transport, auth } = useEngine();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["session"],
    queryFn: async (): Promise<SessionInfo | null> => {
      try {
        const info = await transport.getSessionInfo({ retry: false });
        return info.uid ? info : null;
      } catch (err) {
        if (err instanceof SessionExpiredError) return null;
        throw err;
      }
    },
  });

  /** After a successful sign-in the browser holds Odoo's session cookie: load it. */
  const signedIn = async () => {
    const info = await transport.getSessionInfo({ retry: false });
    // drop the previous user's cached data, keep (and update) the session entry screens observe
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "session" });
    qc.setQueryData(["session"], info);
  };

  const login = useMutation({
    mutationFn: async ({ login, password }: { login: string; password: string }): Promise<LoginResult> => {
      const res = await auth!.login(login, password);
      if (res.status === "ok") await signedIn();
      return res;
    },
  });
  const verifyCode = useMutation({
    mutationFn: async ({
      challenge,
      code,
      remember,
    }: {
      challenge: string;
      code: string;
      remember: boolean;
    }) => {
      await auth!.verifyCode(challenge, code, remember);
      await signedIn();
    },
  });
  const logout = useMutation({
    mutationFn: () => transport.destroy(),
    onSettled: () => {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "session" });
      qc.setQueryData(["session"], null);
    },
  });

  const status: SessionStatus = query.isPending ? "loading" : query.data ? "authenticated" : "anonymous";
  const failure = (err: unknown) =>
    err instanceof LoginError
      ? { reason: err.reason, message: err.message }
      : err
        ? { reason: "other" as const, message: String((err as Error).message ?? err) }
        : null;
  return {
    status,
    info: query.data ?? null,
    login: login.mutateAsync,
    verifyCode: verifyCode.mutateAsync,
    pending: login.isPending || verifyCode.isPending,
    loginError: failure(login.error ?? verifyCode.error),
    resetLogin: () => {
      login.reset();
      verifyCode.reset();
    },
    logout: logout.mutate,
    /** Password reset by email, when the sign-in path supports it (gateway). */
    passwordReset: auth?.reset,
  };
}

/** SSO buttons for the sign-in and reset pages (empty without the gateway or providers). */
export function useSsoProviders(token?: string | null) {
  const { auth } = useEngine();
  return useQuery({
    queryKey: ["sso-providers", token ?? ""],
    queryFn: () => auth?.providers?.(token ?? undefined) ?? Promise.resolve([]),
    staleTime: 5 * 60_000,
  });
}

/** Menu tree of the logged-in user (cached per user + language). */
export function useMenus() {
  const { transport } = useEngine();
  const { info } = useSession();
  const lang = info?.user_context?.lang as string | undefined;
  return useQuery({
    queryKey: ["menus", info?.uid, lang],
    enabled: !!info?.uid,
    queryFn: async (): Promise<MenuTree> =>
      buildMenuTree((await transport.loadMenus(lang)) as unknown as Record<string, RawMenu>),
    staleTime: Infinity,
  });
}

export interface ActionInfo {
  id: number;
  name: string;
  type: string;
  res_model?: string | false;
  tag?: string | false;
  path?: string | false;
  views?: [number | false, string][];
  [k: string]: unknown;
}

/** An Odoo action (ir.actions.*) by id. */
export function useAction(actionId: number | string | undefined) {
  const { transport } = useEngine();
  return useQuery({
    queryKey: ["action", actionId],
    enabled: actionId !== undefined,
    queryFn: () => loadRawAction<ActionInfo>(transport, actionId!),
    staleTime: Infinity,
  });
}

/** Loads an action on demand (by id or xml id), e.g. to open a page's records in Odoo's action. */
export function useLoadAction() {
  const { transport } = useEngine();
  return useCallback((ref: number | string) => loadRawAction<ActionInfo>(transport, ref), [transport]);
}

/** The user's companies and the active ones (P1.12.2). Applies them to every Odoo call. */
export function useCompanies() {
  const { transport } = useEngine();
  const { info } = useSession();
  const qc = useQueryClient();
  const [active, setActiveState] = useState<number[]>(() => activeCompanyIds(info, readCidsCookie()));

  // recompute when the session changes (login as another user)
  useEffect(() => setActiveState(activeCompanyIds(info, readCidsCookie())), [info]);
  useEffect(() => {
    if (active.length) transport.setContext({ allowed_company_ids: active });
  }, [active, transport]);

  const setActive = useCallback(
    (ids: number[]) => {
      if (!ids.length) return;
      writeCidsCookie(ids);
      transport.setContext({ allowed_company_ids: ids });
      setActiveState(ids);
      // everything except the session depends on the company context
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "session" });
    },
    [qc, transport],
  );

  return { companies: allowedCompanies(info), active, setActive };
}

/** Records matching `query` across the searchable models (P1.13.2). Debounce the query in the UI. */
export function useRecordSearch(query: string) {
  const { transport } = useEngine();
  const { info } = useSession();
  const labels = useQuery({
    queryKey: ["model-labels", info?.uid, info?.user_context?.lang],
    enabled: !!info?.uid,
    queryFn: () => modelLabels(transport, SEARCHABLE_MODELS),
    staleTime: Infinity,
  });
  const q = query.trim();
  return useQuery({
    queryKey: ["record-search", q],
    enabled: q.length >= 2 && !!labels.data,
    queryFn: (): Promise<RecordGroup[]> => searchRecords(transport, q, labels.data!),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
}

/** Display name of one record (record page title until the form view lands in P2). */
export function useRecordName(model: string | undefined, id: number | undefined) {
  const { transport } = useEngine();
  return useQuery(recordNameQuery(transport, model, id));
}

function recordNameQuery(transport: SessionTransport, model: string | undefined, id: number | undefined) {
  return {
    queryKey: ["record-name", model, id],
    enabled: !!model && !!id,
    queryFn: async () => {
      const [rec] = await transport.call<{ display_name: string }[]>(model!, "web_read", {
        ids: [id!],
        kwargs: { specification: { display_name: {} } },
      });
      return rec?.display_name ?? null;
    },
  };
}

/**
 * The names of an action stack's entries (P2.10.12 breadcrumbs): each action's name and, for a
 * record entry, the record's name; `undefined` while loading or for a new record.
 */
export function useStackLabels(entries: readonly StackEntry[]): { action?: string; record?: string }[] {
  const { transport } = useEngine();
  const actions = useQueries({
    queries: entries.map((e) => ({
      queryKey: ["action", e.action],
      queryFn: () => loadRawAction<ActionInfo>(transport, e.action),
      staleTime: Infinity,
    })),
  });
  const names = useQueries({
    queries: entries.map((e, i) => {
      const model = actions[i]?.data?.res_model || undefined;
      return recordNameQuery(transport, model, typeof e.resId === "number" ? e.resId : undefined);
    }),
  });
  return entries.map((_, i) => ({
    action: actions[i]?.data?.name,
    record: names[i]?.data ?? undefined,
  }));
}

/** An action resolved for showing (the window action's views, context, domain), cached per id. */
export function useWindowAction(actionId: number | string | undefined) {
  const am = useActionManager();
  const { transport } = useEngine();
  const session = useQuery({
    queryKey: ["session"],
    queryFn: () => transport.getSessionInfo(),
    staleTime: Infinity,
  });
  return useQuery({
    queryKey: ["window-action", actionId],
    enabled: actionId !== undefined && !!session.data,
    queryFn: async () => {
      const d = await am.resolve(actionId!);
      return d.kind === "window" ? d.action : null;
    },
    staleTime: Infinity,
  });
}

/** Odoo's own defaults, used until the user's language settings have loaded. */
const DEFAULT_LANG: LangParameters = {
  code: "en_US",
  direction: "ltr",
  date_format: "%m/%d/%Y",
  time_format: "%H:%M:%S",
  decimal_point: ".",
  thousands_sep: ",",
  grouping: "[3,0]",
};

/**
 * The formatter for the signed-in user (P2.13.15): their language's separators and date format,
 * their timezone and the companies' currencies, all from Odoo. Every widget formats through it.
 */
export function useFormat(): Formatter {
  const { transport } = useEngine();
  const session = useQuery({
    queryKey: ["session"],
    queryFn: () => transport.getSessionInfo(),
    staleTime: Infinity,
  });
  const info = session.data;
  const lang = (info?.user_context?.lang as string | undefined) ?? "en_US";
  const translations = useQuery({
    queryKey: ["lang-parameters", lang],
    enabled: !!info && !!transport.translations,
    queryFn: () => transport.translations!<{ lang_parameters?: LangParameters }>(lang),
    staleTime: Infinity,
  });
  const params = translations.data?.lang_parameters;
  const tz = info?.user_context?.tz as string | undefined;
  const currencies = (info?.currencies ?? {}) as Record<string, CurrencyInfo>;
  return useMemo(
    () => createFormatter({ lang: params ?? DEFAULT_LANG, currencies, tz }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- currencies is stable per session
    [params, tz, info],
  );
}

/**
 * The engine's ActionManager for this session (P2.8): actions resolved with the user's context,
 * companies and uid.
 */
/**
 * The "My activities" menu (P3.4.3): Odoo's counts by model, and a group's screen, resolved as Odoo's
 * menu opens it (late and today's activities; a group with only future ones opens those).
 */
export function useMyActivities() {
  const { transport } = useEngine();
  const am = useActionManager();
  const query = useQuery({
    queryKey: ["my-activities"],
    enabled: !!transport.route,
    queryFn: () => loadMyActivities((path, params) => transport.route!(path, params)),
    staleTime: 60_000,
  });
  const open = useCallback(
    async (group: ActivityGroup) => {
      const filter = group.overdue || group.today ? "all" : "upcoming_all";
      const { action, context } = await activityGroupAction(group, filter, (x) =>
        loadRawAction(transport, x),
      );
      return am.resolve(action, { context });
    },
    [am, transport],
  );
  return { ...query, open };
}

/** What Odoo's bus client needs (P3.8): the session's `bus_info`, read fresh, and the polling route. */
export function useBusTransport() {
  const { transport } = useEngine();
  return useMemo(
    () => ({
      busInfo: async () =>
        ((await transport.getSessionInfo({ retry: false })).bus_info ?? {}) as {
          worker_version?: string;
          last_id?: number;
        },
      peek: <T,>(params: Record<string, unknown>) => {
        if (!transport.route) throw new Error("This connection has no bus");
        return transport.route<T>("/websocket/peek_notifications", params);
      },
    }),
    [transport],
  );
}

/** Odoo's file routes and calls, for the export and import dialogs (P3.5). */
export function useFileTransport(): ExportTransport & { rpc: Rpc } {
  const { transport } = useEngine();
  return useMemo(
    () => ({
      rpc: ((model, method, call) => transport.call(model, method, call)) as Rpc,
      route: <T,>(path: string, params?: Record<string, unknown>) => {
        if (!transport.route) throw new Error("This connection can't export");
        return transport.route<T>(path, params);
      },
      postForm: (path: string, form: Record<string, string | Blob>) => {
        if (!transport.postForm) throw new Error("This connection can't export");
        return transport.postForm(path, form);
      },
    }),
    [transport],
  );
}

export function useActionManager(): ActionManager {
  const { transport } = useEngine();
  const session = useQuery({
    queryKey: ["session"],
    queryFn: () => transport.getSessionInfo(),
    staleTime: Infinity,
  });
  const info = session.data ?? null;
  return useMemo(
    () =>
      new ActionManager(
        {
          loadAction: (id, ctx) => transport.loadAction(id, ctx),
          runAction: (id, ctx) =>
            transport.runAction
              ? transport.runAction(id, ctx)
              : Promise.reject(new Error("runAction unavailable")),
          callButton: (model, method, ids, ctx) =>
            transport.callButton
              ? transport.callButton(model, method, ids, ctx)
              : Promise.reject(new Error("callButton unavailable")),
        },
        () => baseEvalContext(info),
      ),
    [transport, info],
  );
}

/** The views of an action NOVI renders itself, and how each is loaded. */
const VIEW_LOADERS = {
  list: loadListView,
  kanban: loadKanbanView,
  pivot: loadPivotView,
  graph: loadGraphView,
  activity: loadActivityView,
  hierarchy: loadHierarchyView,
  calendar: loadCalendarView,
} as const;
export type ActionViewType = keyof typeof VIEW_LOADERS;
export type ActionViewData =
  | ListViewData
  | KanbanViewData
  | PivotViewData
  | GraphViewData
  | ActivityViewData
  | HierarchyViewData
  | CalendarViewData;

/**
 * An action's list (P2.9), kanban (P2.11), pivot (P3.2) or graph (P3.3): resolved through the ActionManager,
 * loaded like Odoo's client loads it (view + search views, toolbar, search defaults, order,
 * paging, kanban columns, pivot and chart groups). `null` when the action has no such view.
 */
export function useActionView(
  actionId: number | string | undefined,
  viewType: ActionViewType = "list",
  /** The user's search (P2.12), from the URL; the action's defaults when absent. */
  search?: SearchState,
) {
  const { transport } = useEngine();
  const am = useActionManager();
  const session = useQuery({
    queryKey: ["session"],
    queryFn: () => transport.getSessionInfo(),
    staleTime: Infinity,
  });
  const query = useQuery({
    queryKey: ["list-view", actionId, viewType, JSON.stringify(search ?? null)],
    enabled: actionId !== undefined && !!session.data,
    queryFn: async (): Promise<ActionViewData | null> => {
      const d = await am.resolve(actionId!);
      if (d.kind !== "window") return null;
      const rpc: Rpc = (model, method, call) => transport.call(model, method, call);
      const base = baseEvalContext(session.data ?? null);
      return VIEW_LOADERS[viewType](rpc, d.action, base, search);
    },
    staleTime: 0,
    gcTime: 0, // the list is a live model: never served stale
    placeholderData: keepPreviousData, // a new search keeps the screen while it loads
  });
  const data = query.data;
  useModel(
    data
      ? "pivot" in data
        ? data.pivot
        : "graph" in data
          ? data.graph
          : "activity" in data
            ? data.activity
            : "hierarchy" in data
              ? data.hierarchy
              : "calendar" in data
                ? data.calendar
                : data.list
      : undefined,
  );
  return query;
}

/** The current company's currency: what amounts converted across currencies are shown in. */
export function useCompanyCurrency(): number | undefined {
  const { info } = useSession();
  const current = activeCompanyIds(info, readCidsCookie())[0];
  return allowedCompanies(info).find((c) => c.id === current)?.currency_id;
}

/**
 * A record's form (P2.10): its view and the live record (saved or new). Onchange warnings go to
 * `onWarning`. The record is never served from cache: every visit reads it again.
 */
export function useFormView(target: FormTarget | undefined, onWarning?: (w: OnchangeWarning) => void) {
  const { transport } = useEngine();
  const session = useQuery({
    queryKey: ["session"],
    queryFn: () => transport.getSessionInfo(),
    staleTime: Infinity,
  });
  const warn = useRef(onWarning);
  warn.current = onWarning;
  const query = useQuery({
    queryKey: ["form-view", JSON.stringify(target ?? null)],
    enabled: !!target && !!session.data,
    queryFn: () => {
      const rpc: Rpc = (model, method, call) => transport.call(model, method, call);
      return loadFormView(rpc, target!, baseEvalContext(session.data ?? null), (w) => warn.current?.(w));
    },
    staleTime: 0,
    gcTime: 0,
  });
  useModel(query.data?.record);
  return query;
}

/** Records a many2one can point to (`web_name_search`, as Odoo's autocomplete), for the typed text. */
export function useNameSearch(
  model: string | undefined,
  text: string,
  domain: unknown[],
  enabled: boolean,
  limit = 8,
) {
  const { transport } = useEngine();
  return useQuery({
    queryKey: ["name-search", model, text, JSON.stringify(domain), limit],
    enabled: enabled && !!model,
    queryFn: () =>
      transport.call<{ id: number; display_name: string }[]>(model!, "web_name_search", {
        kwargs: { name: text, domain, specification: { display_name: {} }, limit },
      }),
    staleTime: 30_000,
  });
}

/** Odoo's quick create of a related record from its name (`name_create`), as the many2one autocomplete. */
export function useNameCreate() {
  const { transport } = useEngine();
  return useCallback(
    async (model: string, name: string, context: Record<string, unknown> = {}) => {
      const [id, display_name] = await transport.call<[number, string]>(model, "name_create", {
        kwargs: { name, context },
      });
      return { id, display_name };
    },
    [transport],
  );
}

/**
 * The steps of a many2one status bar (`stage_id`): the comodel's records in the field's domain,
 * in the comodel's order, as Odoo's statusbar widget reads them.
 */
export function useRelatedRecords(model: string | undefined, domain: unknown[], enabled = true) {
  const { transport } = useEngine();
  return useQuery({
    queryKey: ["related-records", model, JSON.stringify(domain)],
    enabled: enabled && !!model,
    queryFn: async () =>
      (
        await transport.call<{ records: { id: number; display_name: string }[] }>(model!, "web_search_read", {
          kwargs: { domain, specification: { display_name: {} }, limit: 40 },
        })
      ).records,
    staleTime: 60_000,
  });
}

/**
 * The user's rights on a model (P2.15): one `has_access` call per operation, as Odoo's client
 * asks, cached for the session. Undefined while loading; a failing probe counts as allowed
 * (Odoo enforces every call regardless).
 */
export function useAccess(model: string | undefined): ModelRights | undefined {
  const { transport } = useEngine();
  const query = useQuery({
    queryKey: ["access", model],
    enabled: !!model,
    staleTime: Infinity,
    queryFn: async (): Promise<ModelRights> => {
      const probe = (operation: string) =>
        transport.call<boolean>(model!, "has_access", { ids: [], kwargs: { operation } }).then(
          (ok) => ok !== false,
          () => true,
        );
      const [create, write, unlink] = await Promise.all(["create", "write", "unlink"].map(probe));
      return { create: create!, write: write!, unlink: unlink! };
    },
  });
  return query.data;
}

/** Saved searches (P2.12.5): save the current search, or delete one (Odoo's `ir.filters`). */
export function useFavorites() {
  const { transport } = useEngine();
  const session = useQuery({
    queryKey: ["session"],
    queryFn: () => transport.getSessionInfo(),
    staleTime: Infinity,
  });
  return useMemo(
    () => ({
      save: (draft: Omit<FavoriteDraft, "uid">) =>
        saveFavorite((m, method, a) => transport.call(m, method, a), {
          ...draft,
          uid: session.data?.uid ?? 0,
        }),
      remove: (id: number) => transport.call("ir.filters", "unlink", { ids: [id], kwargs: {} }),
    }),
    [transport, session.data],
  );
}

const noSubscribe = () => () => undefined;

/** Re-renders when an engine model changes (P2.5.5): records, x2many lines, lists. */
export function useModel<T extends Observable>(model: T | undefined): T | undefined {
  useSyncExternalStore(model?.subscribe ?? noSubscribe, () => model?.version ?? 0);
  return model;
}

/** The engine's RPC for the headless models (the session transport, with its context). */
function useRpc(): Rpc {
  const { transport } = useEngine();
  return useCallback<Rpc>((model, method, call) => transport.call(model, method, call), [transport]) as Rpc;
}

/**
 * One record, loaded with the view's specification and kept live (edits re-render). `save`
 * also refreshes cached lists, so a list shows the saved values when the user goes back.
 */
export function useRecord(config: RecordConfig | undefined, id: number | undefined) {
  const rpc = useRpc();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["record", config?.model, id, JSON.stringify(config?.spec ?? {})],
    enabled: !!config && id !== undefined,
    queryFn: () => OdooRecord.load(rpc, config!, id!),
    staleTime: 0,
    gcTime: 0, // a record being edited is never served stale from cache
  });
  const record = useModel(query.data);
  const save = useCallback(async () => {
    const ok = (await record?.save()) ?? false;
    if (ok) await client.invalidateQueries({ queryKey: ["list-view"] });
    return ok;
  }, [record, client]);
  return { record, save, isPending: query.isPending && !!config, error: query.error };
}

/** One page of records, live (paging, sorting and selection re-render). */
export function useRecordList(config: ListConfig | undefined) {
  const rpc = useRpc();
  const key = JSON.stringify(config ?? null);
  // a new list only when what it shows changes; paging/sorting happen inside it
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => (config ? new RecordList(rpc, config) : undefined), [key, rpc]);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    list?.load().catch(setError);
  }, [list]);
  return { list: useModel(list), error };
}

/**
 * The names Odoo's client offers to action domains/contexts and arch expressions besides the
 * record: uid, the user context, the active companies (`allowed_company_ids`,
 * `current_company_id`). One source for every evaluation the engine does.
 */
export function baseEvalContext(info: SessionInfo | null): EvalContext {
  const companies = activeCompanyIds(info, readCidsCookie());
  const userContext = { ...(info?.user_context ?? {}), allowed_company_ids: companies } as unknown as Record<
    string,
    never
  >;
  return {
    uid: info?.uid ?? 0,
    context: userContext,
    allowed_company_ids: companies,
    current_company_id: companies[0] ?? false,
  };
}

/**
 * Asks before the browser tab is closed or reloaded while there are unsaved changes (P2.7.3).
 * Leaving to another screen inside NOVI is guarded by the form view's save/discard bar (P2.10.6).
 */
export function useLeaveGuard(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // the browser shows its own "leave site?" prompt
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}
