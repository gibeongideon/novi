import {
  allowed,
  asContext,
  type CustomFilter,
  EMPTY_SEARCH,
  type OdooRecord,
  RecordList,
  searchQuery,
  type SearchState,
  useAccess,
  useAction,
  useActionManager,
  useActionView,
  useFavorites,
} from "@novi/engine";
import type { ButtonNode, ListSchema } from "@novi/odoo-meta";
import { Badge, Button, cn, Pager, Skeleton, toast, useT } from "@novi/ui";
import {
  ActivityView,
  CalendarView,
  ExportDialog,
  findClientAction,
  findHeaderSlot,
  findViewOverride,
  GraphView,
  HierarchyView,
  ImportDialog,
  KanbanView,
  ListView,
  PivotView,
  type RecordsOverrideProps,
  SearchBar,
  SearchPanel,
} from "@novi/views";
import {
  BarChart3,
  CalendarDays,
  Clock,
  ExternalLink,
  GanttChart,
  Grid3x3,
  LayoutGrid,
  List,
  type LucideIcon,
  Map as MapIcon,
  Network,
  Plus,
  Table2,
  Upload,
} from "lucide-react";

/**
 * View types NOVI renders itself (P2.9 list, P2.11 kanban, P3.2 pivot, P3.3 graph, P3.4 activity,
 * P6.5.1 hierarchy, P3.1 calendar); others stay in Odoo.
 */
const NATIVE_VIEWS = ["list", "kanban", "pivot", "graph", "activity", "hierarchy", "calendar"] as const;
type NativeView = (typeof NATIVE_VIEWS)[number];
const isNative = (type: string): type is NativeView => (NATIVE_VIEWS as readonly string[]).includes(type);
/** Every view an action can switch to; those NOVI doesn't render yet open as Odoo's own (P2.14). */
const VIEW_ICON: Record<string, LucideIcon> = {
  list: List,
  kanban: LayoutGrid,
  calendar: CalendarDays,
  pivot: Table2,
  graph: BarChart3,
  activity: Clock,
  map: MapIcon,
  gantt: GanttChart,
  hierarchy: Network,
  cohort: Grid3x3,
  grid: Grid3x3,
};

/** `?q=` → the search state; anything unreadable means "the action's defaults". */
function parseSearch(raw: string | null): SearchState | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw) as SearchState;
    return Array.isArray(v.filters) && Array.isArray(v.groupBy) && Array.isArray(v.fields) ? v : undefined;
  } catch {
    return undefined;
  }
}
import { type ComponentType, useCallback, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { ActionMenus } from "./ActionMenus";
import { useButtonConfirm } from "./ButtonConfirm";
import { OdooFrame } from "./OdooFrame";
import { PageError } from "./PageError";
import { type Crumb, PageTitle } from "./PageTitle";
import { RelationalHost } from "./RelationalHost";
import { SaveSearchDialog } from "./SaveSearchDialog";
import { useActionRunner } from "./useActionRunner";

/** Odoo's help HTML as plain paragraphs (never injected as HTML). */
const helpText = (html: unknown) =>
  typeof html === "string"
    ? html
        .split(/<\/p>|<br\s*\/?>/i)
        .map((p) =>
          p
            .replace(/<[^>]+>/g, "")
            .replace(/&nbsp;/g, " ")
            .replace(/\s+/g, " ")
            .trim(),
        )
        .filter(Boolean)
    : [];

/**
 * An Odoo action. Window actions with a list view render through NOVI's engine (P2.9): pager,
 * sorting, selection with bulk actions (Odoo's toolbar included), groups, empty state. Client
 * actions show Odoo's own screen embedded until NOVI has its own (P2.8.5).
 */
export function ActionPage({ actionId, trail }: { actionId: number | string | undefined; trail: Crumb[] }) {
  const t = useT();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [params, setParams] = useSearchParams();
  const action = useAction(actionId);
  // the views NOVI shows natively, in the action's order; `?view=` keeps the user's choice
  const offered = (action.data?.views ?? [])
    .map(([, type]) => type)
    .filter((type) => type !== "form" && type !== "search" && !!VIEW_ICON[type]);
  const requested = params.get("view");
  // a pivot's or chart's drill-down opens a list even when the action names none (the model's default list)
  const drill =
    requested === "list" &&
    !offered.includes("list") &&
    (offered.includes("pivot") || offered.includes("graph"));
  const viewType = (requested && offered.includes(requested)) || drill ? requested! : (offered[0] ?? "list");
  const native = isNative(viewType);
  // the user's search lives in the URL (P2.12.7): shareable, survives reload and back
  const searchState = parseSearch(params.get("q"));
  const view = useActionView(
    action.data && native ? actionId : undefined,
    native ? viewType : "list",
    searchState,
  );
  const favorites = useFavorites();
  const rights = useAccess(action.data?.res_model || undefined);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const setSearch = (next: SearchState) =>
    setParams((p) => {
      p.set("q", JSON.stringify(next));
      return p;
    });
  const am = useActionManager();
  const data = view.data;
  const records = data && "list" in data ? data : undefined; // list or kanban
  const list = records?.list;
  const pivot = data && "pivot" in data ? data.pivot : undefined;
  const graph = data && "graph" in data ? data.graph : undefined;
  const activity = data && "activity" in data ? data.activity : undefined;
  const hierarchy = data && "hierarchy" in data ? data : undefined;
  const calendar = data && "calendar" in data ? data.calendar : undefined;
  const runner = useActionRunner(() =>
    (list ?? pivot ?? graph ?? activity ?? hierarchy?.hierarchy ?? calendar)?.load(),
  );
  /** A new record in the form dialog, with these defaults (a calendar's day). */
  const createInDialog = (context: Record<string, unknown>) =>
    data &&
    void runner.run({
      kind: "window",
      action: {
        ...data.action,
        views: [[calendar?.schema.formViewId ?? false, "form"]],
        resId: undefined,
        target: "new",
        context,
      },
    });
  const header = useButtonConfirm(
    (b) =>
      data &&
      list &&
      void runner.guard(() =>
        am.executeSelectionButton(data.action.model, list.selectedIds, b, data.action.context),
      ),
  );
  /** A pivot cell's or a chart point's records: the same search, narrowed by it (a removable facet). */
  const openRecords = (domain: CustomFilter["domain"], label: string) =>
    setParams((p) => {
      const state = data?.state ?? EMPTY_SEARCH;
      p.set("view", "list");
      p.set(
        "q",
        JSON.stringify({ ...state, groupBy: [], custom: [...(state.custom ?? []), { domain, label }] }),
      );
      return p;
    });

  const { guard } = runner;
  const onViewError = useCallback((e: unknown) => void guard(() => Promise.reject(e)), [guard]);

  if (action.isPending) {
    return (
      <div className="grid gap-3 p-6">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-4 w-96" />
      </div>
    );
  }
  if (action.isError) return <PageError error={action.error} />;
  if (!action.data) {
    return (
      <p role="alert" className="p-6 text-danger">
        {t("noAction")}
      </p>
    );
  }
  const a = action.data;

  // screens Odoo implements in JavaScript (Discuss, dashboards…): Odoo's own screen, embedded and
  // labelled, until NOVI has its own (client action registry, P2.8.5; iframe host, P2.14)
  if (a.type === "ir.actions.client") {
    const native = findClientAction(a.tag);
    if (native) {
      const Screen = native.component;
      return (
        <div className="grid gap-4 p-6">
          <PageTitle trail={trail} title={a.name} />
          <Screen
            action={a}
            context={asContext(a.context)}
            onAction={(raw) => void runner.guard(() => am.resolve(raw as Parameters<typeof am.resolve>[0]))}
            onError={(e) => void runner.guard(() => Promise.reject(e))}
          />
        </div>
      );
    }
    return (
      <div className="grid h-full grid-rows-[auto_1fr] gap-2 p-4">
        <PageTitle trail={trail} title={a.name} />
        <OdooFrame src={`/odoo/action-${a.id}`} title={a.name} />
      </div>
    );
  }

  const openInOdoo = (
    <Button asChild variant="secondary" size="sm">
      <a href={`/odoo/action-${a.id}`} target="_blank" rel="noreferrer">
        <ExternalLink aria-hidden />
        {t("openInOdoo")}
      </a>
    </Button>
  );
  const selected = list?.selectedIds ?? [];
  const can = allowed(rights, data?.schema.access);
  const viewOverride =
    data && list
      ? (findViewOverride(data.action.model, data.schema.viewType, data.action) as
          { component: ComponentType<RecordsOverrideProps> } | undefined)
      : undefined;
  const hasActive = !!data && "active" in data.schema.fields;
  // a strip an app registered above this screen's view (reason + owner in the registry)
  const headerSlot = data ? findHeaderSlot(data.action.model, data.schema.viewType, data.action) : undefined;
  const bulkContext = { activeModel: data?.action.model, activeIds: selected };
  // the list's header buttons run on the selected records (Odoo shows them once some are)
  const headerButtons =
    data && list && data.schema.viewType === "list"
      ? data.schema.headerButtons.filter((b) => b.always || selected.length)
      : [];

  return (
    <RelationalHost>
      <div className="grid gap-4 p-6">
        <div className="flex flex-wrap items-center gap-2">
          <PageTitle trail={trail} title={a.name} />
          {calendar && can.create ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => createInDialog(calendar.createContext(new Date()))}
            >
              <Plus aria-hidden />
              {t("newRecord")}
            </Button>
          ) : null}
          {data && list && can.create && !selected.length ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                // an editable list adds the row in place (top or bottom, as the view says); else the form
                const editable = data.schema.viewType === "list" ? data.schema.editable : undefined;
                if (editable && list instanceof RecordList)
                  void runner.guard(async () => void (await list.addNew(editable)));
                else navigate(`${pathname}/new${search}`);
              }}
            >
              <Plus aria-hidden />
              {t("newRecord")}
            </Button>
          ) : null}
          {headerButtons.map((b, i) => (
            <Button
              key={`${b.name}-${i}`}
              variant={b.primary ? "primary" : "secondary"}
              size="sm"
              title={b.help}
              onClick={() => header.press(b)}
            >
              {b.string ?? b.name}
            </Button>
          ))}
          {selected.length && list ? (
            <>
              <Badge tone="info">{t("selectedCount", { n: selected.length })}</Badge>
              <ActionMenus
                count={selected.length}
                can={{ duplicate: can.duplicate, delete: can.delete, archive: can.archive && hasActive }}
                toolbar={data!.toolbar}
                onDuplicate={() => void runner.guard(async () => void (await list.duplicateSelected()))}
                onArchive={(archived) =>
                  void runner.guard(async () =>
                    am.resolve((await list.setArchivedSelected(archived)) as never),
                  )
                }
                onDelete={() => void runner.guard(async () => void (await list.deleteSelected()))}
                onToolbar={(item) => void runner.guard(() => am.resolve(item.id, bulkContext))}
                onExport={viewType === "list" ? () => setExporting(true) : undefined}
              />
            </>
          ) : list instanceof RecordList && viewType === "list" ? (
            <Pager
              offset={list.offset}
              limit={list.limit}
              total={list.length}
              estimate={list.lengthIsEstimate}
              onPrevious={() => void runner.guard(async () => void (await list.previousPage()))}
              onNext={() => void runner.guard(async () => void (await list.nextPage()))}
            />
          ) : null}
          <span className="ms-auto flex items-center gap-2">
            {offered.length > 1 ? (
              <span role="group" aria-label={t("views")} className="flex rounded-md border border-border">
                {offered.map((type) => {
                  const Icon = VIEW_ICON[type]!;
                  return (
                    <Button
                      key={type}
                      variant={type === viewType ? "secondary" : "ghost"}
                      size="icon"
                      aria-label={
                        isNative(type)
                          ? t(`view.${type}` as never)
                          : t("classicView", { name: t(`view.${type}` as never) })
                      }
                      title={
                        isNative(type) ? undefined : t("classicView", { name: t(`view.${type}` as never) })
                      }
                      aria-pressed={type === viewType}
                      onClick={() =>
                        setParams((p) => {
                          p.set("view", type);
                          return p;
                        })
                      }
                    >
                      <Icon aria-hidden />
                    </Button>
                  );
                })}
              </span>
            ) : null}
            {data && can.create && (viewType === "list" || viewType === "kanban") ? (
              <Button variant="secondary" size="sm" onClick={() => setImporting(true)}>
                <Upload aria-hidden />
                {t("import.button")}
              </Button>
            ) : null}
            {native ? openInOdoo : null}
          </span>
        </div>
        {!native ? (
          // a view NOVI doesn't render yet: Odoo's own, in the frame (P2.14)
          <OdooFrame
            src={`/odoo/action-${a.id}?view_type=${viewType}`}
            title={`${a.name} · ${t(`view.${viewType}` as never)}`}
          />
        ) : (
          <>
            {data?.search ? (
              <SearchBar
                search={data.search}
                state={data.state}
                onChange={setSearch}
                fields={
                  (pivot ?? graph)?.config.fields ?? list?.config.models[data.action.model]?.fields ?? {}
                }
                favorites={data.favorites}
                onSaveFavorite={() => setSaving(true)}
                onDeleteFavorite={(id) =>
                  void runner.guard(async () => {
                    await favorites.remove(id);
                    if (data.state.favorite === id) setSearch({ ...data.state, favorite: undefined });
                    else await view.refetch();
                  })
                }
              />
            ) : null}
            {saving && data ? (
              <SaveSearchDialog
                onClose={() => setSaving(false)}
                onSave={(draft) =>
                  void runner.guard(async () => {
                    const q = searchQuery(data.search, data.state, data.evalContext, data.favorites);
                    const id = await favorites.save({
                      ...draft,
                      model: data.action.model,
                      actionId: data.action.id,
                      domain: q.domain,
                      groupBy: q.groupBy,
                    });
                    setSaving(false);
                    setSearch({ ...EMPTY_SEARCH, favorite: id }); // Odoo applies the new favourite alone
                  })
                }
              />
            ) : null}

            {data && headerSlot ? (
              <headerSlot.component
                action={data.action}
                version={view.dataUpdatedAt + (calendar?.loadedAt ?? 0)}
                selected={selected}
                onAction={(raw) =>
                  void runner.guard(() => am.resolve(raw as Parameters<typeof am.resolve>[0]))
                }
                onError={(e) => void runner.guard(() => Promise.reject(e))}
              />
            ) : null}
            <div className={cn("grid gap-4", data?.panel && "md:grid-cols-[14rem_minmax(0,1fr)]")}>
              {data?.panel ? (
                <aside className="min-w-0 md:sticky md:top-4 md:max-h-[85vh] md:self-start md:overflow-y-auto md:overflow-x-hidden">
                  <SearchPanel
                    sections={data.panel.sections}
                    state={data.state.panel ?? {}}
                    onChange={(panel) => setSearch({ ...data.state, panel })}
                  />
                </aside>
              ) : null}
              <div className="min-w-0">
                {view.isPending ? (
                  <div className="grid gap-2">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <Skeleton key={i} className="h-9 w-full" />
                    ))}
                  </div>
                ) : view.isError ? (
                  <PageError error={view.error} className="grid gap-1" />
                ) : pivot ? (
                  <PivotView
                    pivot={pivot}
                    title={data && "schema" in data ? data.schema.string : undefined}
                    search={data?.search}
                    onOpen={openRecords}
                    onError={(e) => void runner.guard(() => Promise.reject(e))}
                  />
                ) : calendar ? (
                  <CalendarView
                    calendar={calendar}
                    canCreate={can.create}
                    canEdit={can.edit}
                    canDelete={can.delete}
                    onCreate={createInDialog}
                    onOpenRecord={(id) => navigate(`${pathname}/${id}${search}`)}
                    onError={onViewError}
                  />
                ) : hierarchy ? (
                  <HierarchyView
                    hierarchy={hierarchy.hierarchy}
                    schema={hierarchy.schema}
                    onOpenRecord={(id) => navigate(`${pathname}/${id}${search}`)}
                    onError={(e) => void runner.guard(() => Promise.reject(e))}
                  />
                ) : activity ? (
                  <ActivityView
                    activity={activity}
                    onOpenRecord={(id) => navigate(`${pathname}/${id}${search}`)}
                    onAction={(raw) => void runner.guard(() => am.resolve(raw))}
                    onError={(e) => void runner.guard(() => Promise.reject(e))}
                  />
                ) : graph && data && "schema" in data && data.schema.viewType === "graph" ? (
                  <GraphView
                    graph={graph}
                    title={data.schema.string}
                    widgets={data.schema.widgets}
                    disableLinking={data.schema.disableLinking}
                    onOpen={openRecords}
                    onError={(e) => void runner.guard(() => Promise.reject(e))}
                  />
                ) : records && list && viewOverride ? (
                  // an L5 screen registered for this action or model (reason + owner in the registry)
                  <viewOverride.component
                    data={records}
                    onOpen={(rec: OdooRecord) => navigate(`${pathname}/${rec.id}${search}`)}
                    onButton={(rec: OdooRecord, button: ButtonNode) =>
                      void runner.guard(() => am.executeButton(rec, button))
                    }
                    onAction={(raw: Record<string, unknown>) =>
                      void runner.guard(() => am.resolve(raw as Parameters<typeof am.resolve>[0]))
                    }
                  />
                ) : data && list ? (
                  list instanceof RecordList && list.records.length === 0 ? (
                    <div className="grid justify-items-center gap-2 py-12 text-center text-text-muted">
                      {(helpText(a.help).length ? helpText(a.help) : [t("noRecords")]).map((p, i) => (
                        <p
                          key={i}
                          className={i === 0 ? "text-base font-medium text-text" : "max-w-md text-sm"}
                        >
                          {p}
                        </p>
                      ))}
                    </div>
                  ) : data.schema.viewType === "kanban" ? (
                    <KanbanView
                      canCreate={can.create}
                      canEdit={can.edit}
                      schema={data.schema}
                      list={list}
                      evalContext={data.evalContext}
                      onOpen={(rec) => navigate(`${pathname}/${rec.id}${search}`)}
                      onButton={(rec, button) => void runner.guard(() => am.executeButton(rec, button))}
                      onError={(e) => void runner.guard(() => Promise.reject(e))}
                    />
                  ) : (
                    <ListView
                      canEdit={can.edit}
                      schema={data.schema as ListSchema}
                      list={list}
                      evalContext={data.evalContext}
                      storageKey={`${data.action.model}.${data.action.id ?? ""}`}
                      onOpen={(rec) =>
                        navigate(`${pathname}/${rec.id}${search}`, {
                          state: { ids: list instanceof RecordList ? list.records.map((r) => r.id) : [] },
                        })
                      }
                      onButton={(rec, button) => void runner.guard(() => am.executeButton(rec, button))}
                      onError={(e) => void runner.guard(() => Promise.reject(e))}
                    />
                  )
                ) : (
                  <p className="text-text-muted">{t("nativeViewSoon")}</p>
                )}
              </div>
            </div>
          </>
        )}
        {exporting && data && list ? (
          <ExportDialog
            target={{
              model: data.action.model,
              ids: selected,
              domain: data.action.domain,
              context: data.action.context,
              groupBy: list instanceof RecordList ? [] : list.config.groupBy,
            }}
            list={{
              schema: data.schema as ListSchema,
              evalContext: data.evalContext,
              storageKey: `${data.action.model}.${data.action.id ?? ""}`,
            }}
            onClose={() => setExporting(false)}
            onError={(e) => void runner.guard(() => Promise.reject(e))}
          />
        ) : null}
        {importing && data ? (
          <ImportDialog
            model={data.action.model}
            context={data.action.context}
            onClose={() => setImporting(false)}
            onDone={(ids) => {
              setImporting(false);
              toast.success(t("import.done", { n: ids.length }));
              void runner.guard(async () => void (await view.refetch()));
            }}
            onError={(e) => void runner.guard(() => Promise.reject(e))}
          />
        ) : null}
        {header.ui}
        {runner.ui}
      </div>
    </RelationalHost>
  );
}
