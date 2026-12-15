/**
 * Generic activity view (L4, P3.4): the engine's ActivityMatrix (Odoo's `get_activity_data`) as a
 * table, records against activity types. A cell shows its most urgent state and date; choosing it
 * lists its activities to mark done (with what came of it), edit or cancel. Planning one opens
 * Odoo's own schedule wizard (a dialog, like any wizard). NOVI's own layout (D-23).
 */
import {
  type ActivityCell,
  type ActivityItem,
  type ActivityMatrix,
  type ActivityState,
  type RawAction,
  useFormat,
  useModel,
} from "@novi/engine";
import { ACTIVITY_TONE, ActivityList } from "@novi/fields";
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Pager,
  Skeleton,
  useLatest,
  useT,
} from "@novi/ui";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";

export interface ActivityViewProps {
  activity: ActivityMatrix;
  /** A record's name was chosen: open it. */
  onOpenRecord?(id: number): void;
  /** An Odoo form to open as a dialog (schedule wizard, activity form). */
  onAction(action: RawAction): void;
  /** Odoo refused (its error): the screen shows its error dialog. */
  onError?(error: unknown): void;
}

export function ActivityView({ activity, onOpenRecord, onAction, onError }: ActivityViewProps) {
  const t = useT();
  const fmt = useFormat();
  useModel(activity);
  const [open, setOpen] = useState<{ row: { id: number; name: string }; type: string; cell: ActivityCell }>();
  const run = (step: Promise<unknown>) => void step.catch((e: unknown) => onError?.(e));
  const state = (s: ActivityState) => t(`activity.${s}`);

  if (!activity.rows.length)
    return <p className="py-12 text-center text-text-muted">{t("activity.empty")}</p>;

  return (
    <div className="grid gap-3">
      <div className="flex justify-end">
        <Pager
          offset={activity.offset}
          limit={activity.limit}
          total={activity.length}
          onPrevious={() => run(activity.page(activity.offset - activity.limit))}
          onNext={() => run(activity.page(activity.offset + activity.limit))}
        />
      </div>
      <div
        className={cn("overflow-auto rounded-md border border-border", activity.loading && "opacity-60")}
        aria-busy={activity.loading}
      >
        <table className="w-full border-collapse text-sm">
          <thead className="bg-surface-sunken">
            <tr>
              <td className="border-b border-border" />
              {activity.types.map((type) => (
                <th
                  key={type.id}
                  scope="col"
                  className="border-b border-s border-border px-2 py-1.5 text-start font-medium"
                >
                  {type.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {activity.rows.map((row) => (
              <tr key={row.id} className="group/row hover:bg-surface-sunken">
                <th
                  scope="row"
                  className="max-w-72 border-b border-border px-2 py-1.5 text-start font-medium"
                >
                  <span className="flex items-center gap-1">
                    <button
                      type="button"
                      className="truncate rounded-sm text-start hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                      onClick={() => onOpenRecord?.(row.id)}
                    >
                      {row.name}
                    </button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="ms-auto size-7 shrink-0 opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100"
                      aria-label={t("activity.schedule", { name: row.name })}
                      onClick={() => onAction(activity.scheduleAction(row.id))}
                    >
                      <Plus aria-hidden />
                    </Button>
                  </span>
                </th>
                {activity.types.map((type) => {
                  const cell = activity.cell(row.id, type.id);
                  const count = cell?.ids.length ?? 0;
                  return (
                    <td key={type.id} className="border-b border-s border-border px-2 py-1">
                      {cell ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1.5 rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                          aria-label={t("activity.open", { type: type.name, name: row.name })}
                          onClick={() => setOpen({ row, type: type.name, cell })}
                        >
                          <Badge tone={ACTIVITY_TONE[cell.state]}>{state(cell.state)}</Badge>
                          <span className="tabular-nums text-text-muted">
                            {cell.date ? fmt.date(cell.date) : null}
                            {count > 1 ? ` · ${count}` : null}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="grid size-7 place-items-center rounded-sm text-text-muted opacity-0 hover:bg-surface hover:text-primary focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary group-hover/row:opacity-100"
                          aria-label={t("activity.scheduleType", { type: type.name, name: row.name })}
                          onClick={() => onAction(activity.scheduleAction(row.id, type.id))}
                        >
                          <Plus aria-hidden className="size-4" />
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open ? (
        <CellDialog
          activity={activity}
          title={`${open.type} · ${open.row.name}`}
          cell={open.cell}
          onClose={() => setOpen(undefined)}
          onEdit={(id) => {
            setOpen(undefined);
            onAction(activity.editAction(id));
          }}
          onError={onError}
        />
      ) : null}
    </div>
  );
}

/** A cell's activities: each marked done (with feedback), edited or cancelled. */
function CellDialog({
  activity,
  title,
  cell,
  onClose,
  onEdit,
  onError,
}: {
  activity: ActivityMatrix;
  title: string;
  cell: ActivityCell;
  onClose(): void;
  onEdit(id: number): void;
  onError?(error: unknown): void;
}) {
  const t = useT();
  const [items, setItems] = useState<ActivityItem[]>();

  const failed = useLatest(onError);
  useEffect(() => {
    let live = true;
    activity.activities(cell).then(
      (a) => live && setItems(a),
      (e: unknown) => failed.current?.(e),
    );
    return () => {
      live = false;
    };
  }, [activity, cell, failed]);

  const act = (step: () => Promise<unknown>) => void step().then(onClose, (e: unknown) => onError?.(e));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{t("activity.cell")}</DialogDescription>
        {!items ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <ActivityList
            items={items}
            onDone={(id, feedback) => act(() => activity.markDone(id, feedback))}
            onEdit={onEdit}
            onCancel={(id) => act(() => activity.cancel(id))}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
