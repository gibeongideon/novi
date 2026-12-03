/**
 * What the user may do on a screen (P2.15): Odoo's access rights for the model (`has_access`,
 * as Odoo's client asks) combined with what the view allows (`create="0"`, `edit="0"`…). Only
 * a display decision: Odoo still enforces every call, so a wrong guess can never widen access.
 */
import type { ViewAccess } from "@novi/odoo-meta";

/** The model-level rights Odoo reports for the signed-in user. */
export interface ModelRights {
  create: boolean;
  write: boolean;
  unlink: boolean;
}

export interface Allowed {
  create: boolean;
  edit: boolean;
  delete: boolean;
  duplicate: boolean;
  archive: boolean;
}

/** Rights still loading count as allowed: Odoo refuses anyway, and buttons don't flicker away. */
export function allowed(rights: ModelRights | undefined, view: ViewAccess | undefined): Allowed {
  const r = rights ?? { create: true, write: true, unlink: true };
  const v = view ?? {};
  return {
    create: r.create && v.create !== false,
    edit: r.write && v.edit !== false,
    delete: r.unlink && v.delete !== false,
    duplicate: r.create && v.create !== false && v.duplicate !== false,
    archive: r.write && v.edit !== false,
  };
}
