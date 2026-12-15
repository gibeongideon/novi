/**
 * A list of activities (P3.4, P4.7): each with its type or summary, state, deadline, owner and
 * note, to mark done (with what came of it), edit or cancel. Shared by the activity view's cell
 * and the chatter's planned activities. The host does the work (Odoo calls, Odoo's form).
 */
import type { ActivityItem, ActivityState } from "@novi/engine";
import { useFormat } from "@novi/engine";
import type { FieldMeta } from "@novi/odoo-meta";
import { Badge, Button, Textarea, useT } from "@novi/ui";
import { Check, Pencil, X } from "lucide-react";
import { useState } from "react";

import { fieldRegistry } from "./registry.js";

/** State → badge tone; the label goes with it: colour never alone (UI-RULES §4). */
export const ACTIVITY_TONE: Record<ActivityState, "danger" | "warning" | "success" | "neutral"> = {
  overdue: "danger",
  today: "warning",
  planned: "success",
  done: "neutral",
};

const NOTE_META = { type: "html", string: "" } as FieldMeta;

export interface ActivityListProps {
  items: ActivityItem[];
  onDone(id: number, feedback: string): void;
  onEdit(id: number): void;
  onCancel(id: number): void;
}

export function ActivityList({ items, onDone, onEdit, onCancel }: ActivityListProps) {
  const t = useT();
  const fmt = useFormat();
  const [finishing, setFinishing] = useState<number>();
  const [feedback, setFeedback] = useState("");
  const Note = fieldRegistry.resolve("html").component;
  return (
    <ul className="grid gap-3">
      {items.map((a) => (
        <li key={a.id} className="grid gap-2 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{a.summary || a.type}</span>
            <Badge tone={ACTIVITY_TONE[a.state]}>{t(`activity.${a.state}`)}</Badge>
            <span className="text-sm text-text-muted">
              {[a.deadline && fmt.date(a.deadline), a.user].filter(Boolean).join(" · ")}
            </span>
          </div>
          {a.note ? (
            <div className="text-sm">
              <Note
                name="note"
                value={a.note}
                meta={NOTE_META}
                options={{}}
                mode="read"
                readonly
                required={false}
                context={{} as never}
                onChange={() => undefined}
              />
            </div>
          ) : null}
          {finishing === a.id ? (
            <div className="grid gap-2">
              <Textarea
                autoFocus
                aria-label={t("activity.feedback")}
                placeholder={t("activity.feedback")}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
              />
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    setFinishing(undefined);
                    onDone(a.id, feedback);
                  }}
                >
                  <Check aria-hidden />
                  {t("activity.done")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setFinishing(undefined)}>
                  {t("cancel")}
                </Button>
              </div>
            </div>
          ) : a.state !== "done" ? (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setFeedback("");
                  setFinishing(a.id);
                }}
              >
                <Check aria-hidden />
                {t("activity.markDone")}
              </Button>
              {a.canWrite ? (
                <>
                  <Button size="sm" variant="ghost" onClick={() => onEdit(a.id)}>
                    <Pencil aria-hidden />
                    {t("activity.edit")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => onCancel(a.id)}>
                    <X aria-hidden />
                    {t("activity.cancel")}
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
