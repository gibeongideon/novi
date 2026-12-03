/**
 * Pick existing records to link (P2.13.8: a many2many's "Add a line", as Odoo's select dialog):
 * search the related model (`web_name_search`, the field's domain, minus what is linked),
 * tick some, add them.
 */
import { useNameSearch } from "@novi/engine";
import { Button, Dialog, DialogContent, DialogFooter, DialogTitle, Input, useT } from "@novi/ui";
import { useState } from "react";

type Row = { id: number; display_name: string };

export function PickRecords({
  model,
  title,
  exclude,
  domain,
  onPick,
  onClose,
}: {
  model: string;
  title: string;
  exclude: number[];
  domain: unknown[];
  onPick(rows: Row[]): void;
  onClose(): void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<Map<number, Row>>(new Map());
  const found = useNameSearch(
    model,
    text,
    [...domain, ...(exclude.length ? [["id", "not in", exclude]] : [])],
    true,
    40,
  );
  const toggle = (r: Row) => {
    const next = new Map(chosen);
    if (next.has(r.id)) next.delete(r.id);
    else next.set(r.id, r);
    setChosen(next);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogTitle>{t("addTo", { name: title })}</DialogTitle>
        <Input
          autoFocus
          aria-label={t("search")}
          placeholder={t("searchPlaceholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <ul className="grid max-h-80 gap-0.5 overflow-y-auto">
          {(found.data ?? []).map((r) => (
            <li key={r.id}>
              <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-surface-sunken">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={chosen.has(r.id)}
                  onChange={() => toggle(r)}
                />
                {r.display_name}
              </label>
            </li>
          ))}
          {found.data && !found.data.length ? (
            <li className="px-2 py-1 text-sm text-text-muted">{t("noMatches")}</li>
          ) : null}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button variant="primary" disabled={!chosen.size} onClick={() => onPick([...chosen.values()])}>
            {t("addCount", { n: chosen.size })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
