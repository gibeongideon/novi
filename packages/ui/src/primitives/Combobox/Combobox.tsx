import { type ReactNode, useEffect, useId, useState } from "react";

import { cn } from "../../lib/cn";
import { useT } from "../../lib/i18n";
import { Input } from "../Input";

export interface ComboboxOption {
  id: number | string;
  label: string;
}

export interface ComboboxAction {
  key: string;
  label: ReactNode;
  run(text: string): void;
}

export interface ComboboxProps {
  /** The chosen option's label ("" when empty). */
  value: string;
  /** Options for the text typed so far (the caller searches). */
  options: readonly ComboboxOption[];
  loading?: boolean;
  /** The user typed: search again. */
  onSearch(text: string): void;
  /** An option was picked, or the text was cleared (`null`). */
  onSelect(option: ComboboxOption | null): void;
  /**
   * Commands after the matches ("Create "Acme"", "Create and edit…"), reached with the arrows
   * like the options; each gets the typed text.
   */
  actions?: readonly ComboboxAction[];
  invalid?: string;
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
  id?: string;
}

/**
 * A text input with a list of matches (WAI-ARIA combobox): arrows move, Enter picks, Escape
 * closes; leaving it puts the chosen label back, or clears the value when the text was emptied.
 */
export function Combobox({
  value,
  options,
  loading,
  onSearch,
  onSelect,
  actions = [],
  invalid,
  placeholder,
  disabled,
  id,
  ...aria
}: ComboboxProps) {
  const t = useT();
  const listId = useId();
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => setText(value), [value]);

  const count = options.length + actions.length;
  const choose = (i: number) => {
    if (i < options.length) pick(options[i]!);
    else if (actions[i - options.length]) {
      setOpen(false);
      setText(value); // the action's result (a new record) becomes the value; until then, the old one
      actions[i - options.length]!.run(text);
    }
  };
  const pick = (o: ComboboxOption | null) => {
    setOpen(false);
    setText(o?.label ?? "");
    onSelect(o);
  };

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && active < count ? `${listId}-${active}` : undefined}
        aria-label={aria["aria-label"]}
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        invalid={invalid}
        onFocus={() => {
          onSearch("");
          setActive(0);
          setOpen(true);
        }}
        onChange={(e) => {
          setText(e.target.value);
          onSearch(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((i) => Math.min(i + 1, count - 1));
          else if (e.key === "ArrowUp") setActive((i) => Math.max(i - 1, 0));
          else if (e.key === "Enter" && open && active < count) choose(active);
          else if (e.key === "Escape") {
            setOpen(false);
            setText(value);
          } else return;
          e.preventDefault();
        }}
        onBlur={() => {
          setOpen(false);
          if (!text.trim() && value) pick(null);
          else setText(value);
        }}
      />
      {open ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-72 w-full min-w-48 overflow-auto rounded-md border border-border bg-surface py-1 shadow-lg"
        >
          {options.map((o, i) => (
            <li
              key={o.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cn("cursor-pointer px-3 py-1.5 text-sm", i === active && "bg-surface-sunken")}
              // mousedown, not click: picking must happen before the input's blur
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              onMouseEnter={() => setActive(i)}
            >
              {o.label}
            </li>
          ))}
          {!options.length ? (
            <li className="px-3 py-1.5 text-sm text-text-muted">{loading ? t("loading") : t("noMatches")}</li>
          ) : null}
          {actions.map((a, j) => {
            const i = options.length + j;
            return (
              <li
                key={a.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={cn(
                  "cursor-pointer border-border px-3 py-1.5 text-sm text-primary",
                  j === 0 && "border-t",
                  i === active && "bg-surface-sunken",
                )}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(i);
                }}
                onMouseEnter={() => setActive(i)}
              >
                {a.label}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
