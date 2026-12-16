/**
 * A hierarchy view (P6.5.1, an org chart): one row of boxes per level, the top first; a box
 * unfolds into its children as the row below it, one unfolded box per level, as Odoo's client
 * shows them. A box is NOVI's own (D-23, D-94): the avatar, the view's first line (the name)
 * and second line (a job title), and how many children it has. Clicking the box opens the
 * record; its count unfolds or folds it.
 */
import type { HierarchyNode, HierarchyTree } from "@novi/engine";
import { useModel } from "@novi/engine";
import type { HierarchySchema } from "@novi/odoo-meta";
import { Avatar, cn, Skeleton, useT } from "@novi/ui";
import { ChevronDown, ChevronUp } from "lucide-react";

export interface HierarchyViewProps {
  hierarchy: HierarchyTree;
  schema: HierarchySchema;
  onOpenRecord(id: number): void;
  onError(e: unknown): void;
}

/** A line's text: a name, a related record's name, or nothing. */
const text = (v: unknown): string =>
  v && typeof v === "object" && "display_name" in v
    ? String((v as { display_name: unknown }).display_name ?? "")
    : typeof v === "string" || typeof v === "number"
      ? String(v)
      : "";

export function HierarchyView({ hierarchy, schema, onOpenRecord, onError }: HierarchyViewProps) {
  const t = useT();
  useModel(hierarchy);
  const [title, subtitle] = schema.lines;
  if (hierarchy.loading && !hierarchy.levels.length) return <Skeleton className="h-64" />;

  const box = (node: HierarchyNode, level: number) => {
    const open = hierarchy.unfolded(level) === node.id;
    const name = text(node.values[title ?? "display_name"]) || text(node.values.display_name);
    return (
      <li
        key={node.id}
        className={cn(
          "grid w-56 gap-2 rounded-md border bg-surface p-3 text-center",
          open ? "border-primary" : "border-border",
        )}
      >
        <button
          type="button"
          className="grid justify-items-center gap-1 rounded hover:text-primary"
          onClick={() => onOpenRecord(node.id)}
        >
          {schema.avatarField ? (
            <Avatar
              size="lg"
              name={name}
              src={`/web/image/${schema.model}/${node.id}/${schema.avatarField}`}
            />
          ) : null}
          <span className="font-semibold">{name}</span>
          {subtitle ? <span className="text-sm text-text-muted">{text(node.values[subtitle])}</span> : null}
        </button>
        {node.children > 0 ? (
          <button
            type="button"
            aria-expanded={open}
            className="inline-flex items-center justify-center gap-1 rounded px-2 py-1 text-sm text-text-muted hover:bg-surface-sunken"
            onClick={() => (open ? hierarchy.fold(level) : hierarchy.unfold(level, node.id).catch(onError))}
          >
            {t("hierarchy.children", { n: node.children, label: schema.label ?? t("hierarchy.below") })}
            {open ? (
              <ChevronUp className="size-4" aria-hidden />
            ) : (
              <ChevronDown className="size-4" aria-hidden />
            )}
          </button>
        ) : null}
      </li>
    );
  };

  return (
    <div className="grid gap-6 overflow-auto" aria-busy={hierarchy.loading}>
      {hierarchy.levels.map((level, i) => (
        <ul
          key={`${i}-${level.parentId ?? "top"}`}
          aria-label={
            level.parentId
              ? t("hierarchy.under", {
                  name: text(
                    hierarchy.levels[i - 1]?.nodes.find((n) => n.id === level.parentId)?.values[
                      title ?? "display_name"
                    ],
                  ),
                })
              : t("hierarchy.top")
          }
          className={cn("flex flex-wrap justify-center gap-3", i > 0 && "border-t border-border pt-6")}
        >
          {level.nodes.length ? (
            level.nodes.map((n) => box(n, i))
          ) : (
            <li className="text-text-muted">{t("hierarchy.empty")}</li>
          )}
        </ul>
      ))}
    </div>
  );
}
