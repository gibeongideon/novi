import type { ToolbarItem } from "@novi/engine";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  useT,
} from "@novi/ui";
import { ChevronDown, Printer } from "lucide-react";
import { useState } from "react";

/**
 * The "Actions" and "Print" menus of selected records (list) or of one record (form): NOVI's
 * duplicate / archive / delete, then Odoo's own toolbar entries from `get_views`.
 */
export function ActionMenus({
  count,
  can,
  toolbar,
  onDuplicate,
  onArchive,
  onDelete,
  onToolbar,
  onExport,
}: {
  /** How many records the actions apply to (delete confirmation). */
  count: number;
  /** What the user may do here (Odoo's rights and the view, P2.15; archive also needs `active`). */
  can: { duplicate: boolean; delete: boolean; archive: boolean };
  toolbar: { action: ToolbarItem[]; print: ToolbarItem[] };
  onDuplicate(): void;
  onArchive(archived: boolean): void;
  onDelete(): void;
  onToolbar(item: ToolbarItem): void;
  /** Lists only: export the records (Odoo's export, P3.5). */
  onExport?(): void;
}) {
  const t = useT();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ours = !!onExport || can.duplicate || can.archive || can.delete;
  return (
    <>
      {ours || toolbar.action.length ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm">
              {t("actions")}
              <ChevronDown aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {onExport ? <DropdownMenuItem onSelect={onExport}>{t("export.menu")}</DropdownMenuItem> : null}
            {can.duplicate ? (
              <DropdownMenuItem onSelect={onDuplicate}>{t("duplicate")}</DropdownMenuItem>
            ) : null}
            {can.archive ? (
              <>
                <DropdownMenuItem onSelect={() => onArchive(true)}>{t("archive")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onArchive(false)}>{t("unarchive")}</DropdownMenuItem>
              </>
            ) : null}
            {can.delete ? (
              <DropdownMenuItem className="text-danger" onSelect={() => setConfirmDelete(true)}>
                {t("delete")}
              </DropdownMenuItem>
            ) : null}
            {ours && toolbar.action.length ? <DropdownMenuSeparator /> : null}
            {toolbar.action.map((item) => (
              <DropdownMenuItem key={item.id} onSelect={() => onToolbar(item)}>
                {item.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {toolbar.print.length ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm" aria-label={t("print")}>
              <Printer aria-hidden />
              <ChevronDown aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {toolbar.print.map((item) => (
              <DropdownMenuItem key={item.id} onSelect={() => onToolbar(item)}>
                {item.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent size="sm">
          <DialogTitle>{t("deleteConfirmTitle", { n: count })}</DialogTitle>
          <DialogDescription>{t("deleteConfirmBody")}</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              {t("cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmDelete(false);
                onDelete();
              }}
            >
              {t("delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
