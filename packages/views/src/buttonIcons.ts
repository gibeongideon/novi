/**
 * NOVI's own icon for an icon-only button of Odoo's views (D-23: Odoo names the meaning, NOVI
 * draws it). Odoo 20 names Material Symbols ("area_chart", "history"); older arches name Font
 * Awesome ("fa-history"). A name not listed here keeps the button's text, so nothing goes blank.
 */
import {
  ArrowRight,
  BarChart3,
  BellOff,
  Calendar,
  Check,
  Clock,
  CreditCard,
  History,
  Info,
  List,
  type LucideIcon,
  Mail,
  Menu,
  Pencil,
  Phone,
  RefreshCw,
  Save,
  Star,
  Trash2,
  TriangleAlert,
  Truck,
  Undo2,
  X,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  east: ArrowRight,
  "arrow-right": ArrowRight,
  menu: Menu,
  bars: Menu,
  edit: Pencil,
  edit_square: Pencil,
  pencil: Pencil,
  refresh: RefreshCw,
  cached: RefreshCw,
  check: Check,
  calendar_today: Calendar,
  calendar: Calendar,
  mail: Mail,
  envelope: Mail,
  close: X,
  times: X,
  schedule: Clock,
  "clock-o": Clock,
  warning: TriangleAlert,
  "exclamation-triangle": TriangleAlert,
  phone: Phone,
  star: Star,
  delete: Trash2,
  trash: Trash2,
  area_chart: BarChart3,
  "area-chart": BarChart3,
  view_list: List,
  format_list_bulleted: List,
  list: List,
  payments: CreditCard,
  credit_card: CreditCard,
  undo: Undo2,
  history: History,
  info: Info,
  "info-circle": Info,
  save: Save,
  "floppy-o": Save,
  local_shipping: Truck,
  truck: Truck,
  notifications_off: BellOff,
  "bell-slash": BellOff,
};

/** The icon for an Odoo icon name ("history", "fa-history"), if NOVI has one. */
export function buttonIcon(name: string | undefined): LucideIcon | undefined {
  return name ? ICONS[name.replace(/^fa-/, "")] : undefined;
}

/** Odoo marks a warning variant of a button by its icon's colour class. */
export const isWarningIcon = (name: string | undefined, iconClass: string | undefined) =>
  !!iconClass?.includes("text-warning") || name === "warning" || name === "fa-warning";
