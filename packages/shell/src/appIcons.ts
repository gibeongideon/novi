/**
 * NOVI's own app identity (D-23): icon, tile colour, group and one-line description per app.
 * Single source, keyed by the Odoo module that owns the app's root menu (from its xmlid) so any
 * installed app resolves without per-tenant config. Unknown apps get a generic entry.
 * Texts are i18n keys (NOVI-owned strings); app *names* still come from Odoo.
 */
import type { MenuNode } from "@novi/engine";
import type { MessageKey } from "@novi/ui";
import {
  AppWindow,
  Blocks,
  Boxes,
  CalendarDays,
  Clock,
  Contact,
  Database,
  FileStack,
  FolderKanban,
  Handshake,
  Landmark,
  LayoutDashboard,
  ListTodo,
  type LucideIcon,
  MessagesSquare,
  Receipt,
  ScanBarcode,
  Settings,
  ShoppingBag,
  ShoppingCart,
  TreePalm,
  Users,
  Wallet,
} from "lucide-react";

export type AppGroup = "sell" | "finance" | "operations" | "people" | "workspace" | "admin" | "other";
export const GROUP_ORDER: AppGroup[] = [
  "sell",
  "finance",
  "operations",
  "people",
  "workspace",
  "admin",
  "other",
];

/** Tile colour = index into the token app palette (1–8). */
export type Tone = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface AppIdentity {
  icon: LucideIcon;
  tone: Tone;
  group: AppGroup;
  description?: MessageKey;
  /** NOVI's own short name, for screens without Odoo's menus (sign-in); Odoo's name wins elsewhere. */
  name?: MessageKey;
}

const BY_MODULE: Record<string, AppIdentity> = {
  crm: { icon: Handshake, tone: 3, group: "sell", description: "app.crm", name: "appName.crm" },
  sale: { icon: ShoppingBag, tone: 1, group: "sell", description: "app.sale", name: "appName.sale" },
  contacts: { icon: Contact, tone: 8, group: "sell", description: "app.contacts", name: "appName.contacts" },
  account: { icon: Receipt, tone: 6, group: "finance", description: "app.account", name: "appName.account" },
  account_accountant: { icon: Receipt, tone: 6, group: "finance", description: "app.account" },
  // with Odoo Accounting installed, the finance root menu belongs to the `accountant` module
  accountant: {
    icon: Landmark,
    tone: 6,
    group: "finance",
    description: "app.accountant",
    name: "appName.accountant",
  },
  purchase: {
    icon: ShoppingCart,
    tone: 4,
    group: "operations",
    description: "app.purchase",
    name: "appName.purchase",
  },
  stock: { icon: Boxes, tone: 7, group: "operations", description: "app.stock", name: "appName.stock" },
  stock_barcode: {
    icon: ScanBarcode,
    tone: 2,
    group: "operations",
    description: "app.stock_barcode",
    name: "appName.stock_barcode",
  },
  hr: { icon: Users, tone: 1, group: "people", description: "app.hr", name: "appName.hr" },
  hr_attendance: {
    icon: Clock,
    tone: 8,
    group: "people",
    description: "app.hr_attendance",
    name: "appName.hr_attendance",
  },
  hr_holidays: {
    icon: TreePalm,
    tone: 6,
    group: "people",
    description: "app.hr_holidays",
    name: "appName.hr_holidays",
  },
  hr_expense: {
    icon: Wallet,
    tone: 5,
    group: "people",
    description: "app.hr_expense",
    name: "appName.hr_expense",
  },
  project: {
    icon: FolderKanban,
    tone: 4,
    group: "operations",
    description: "app.project",
    name: "appName.project",
  },
  project_todo: {
    icon: ListTodo,
    tone: 6,
    group: "workspace",
    description: "app.project_todo",
    name: "appName.project_todo",
  },
  databases: {
    icon: Database,
    tone: 8,
    group: "admin",
    description: "app.databases",
    name: "appName.databases",
  },
  mail: { icon: MessagesSquare, tone: 7, group: "workspace", description: "app.mail", name: "appName.mail" },
  calendar: {
    icon: CalendarDays,
    tone: 3,
    group: "workspace",
    description: "app.calendar",
    name: "appName.calendar",
  },
  documents: {
    icon: FileStack,
    tone: 5,
    group: "workspace",
    description: "app.documents",
    name: "appName.documents",
  },
  spreadsheet_dashboard: {
    icon: LayoutDashboard,
    tone: 2,
    group: "workspace",
    description: "app.spreadsheet_dashboard",
    name: "appName.spreadsheet_dashboard",
  },
};

/** Every known app's identity, once per icon (the sign-in page's floating tiles). */
export const knownApps = (): AppIdentity[] =>
  Object.values(BY_MODULE).filter((a, i, all) => all.findIndex((b) => b.icon === a.icon) === i);

/** Root menus owned by `base` are told apart by their xmlid. */
const BY_XMLID: Record<string, AppIdentity> = {
  "base.menu_management": { icon: Blocks, tone: 2, group: "admin", description: "app.apps" },
  "base.menu_administration": { icon: Settings, tone: 7, group: "admin", description: "app.settings" },
};

export function appIdentity(app: MenuNode): AppIdentity {
  const module = app.xmlid.split(".")[0] ?? "";
  const known = BY_XMLID[app.xmlid] ?? BY_MODULE[module];
  if (known) return known;
  // unknown app: generic icon, stable colour from its xmlid
  let h = 0;
  for (const c of app.xmlid || app.name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { icon: AppWindow, tone: ((h % 8) + 1) as Tone, group: "other" };
}
