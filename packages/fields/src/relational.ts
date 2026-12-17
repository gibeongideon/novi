/**
 * What relational widgets ask the screen to do (P2.13.6): open a related record, or create one
 * with its full form. Dialogs belong to the screen (shell), so the screen provides these; a
 * widget without a provider simply doesn't offer them.
 */
import { createContext, useContext } from "react";

export interface RelatedRecord {
  id: number;
  display_name: string;
}

export interface RelationalActions {
  /** Shows the related record (its form, in a dialog titled `title`); settles once it closes. */
  open(model: string, id: number, title: string): Promise<RelatedRecord | undefined> | void;
  /** The related model's form for a new record; resolves with it once saved, undefined if dropped. */
  createAndEdit(
    model: string,
    context: Record<string, unknown>,
    title: string,
  ): Promise<RelatedRecord | undefined>;
  /** Opens an Odoo action (an xml id or id) with this context, as Odoo's `doAction` (stock figures). */
  runAction?(action: string | number, context: Record<string, unknown>): void;
}

export const RelationalContext = createContext<RelationalActions | undefined>(undefined);

export const useRelationalActions = () => useContext(RelationalContext);
