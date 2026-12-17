/** @novi/views: view renderers (P2) and the L5 override registry. */
export { ActivityView, type ActivityViewProps } from "./ActivityView.js";
export { CalendarView, type CalendarViewProps } from "./CalendarView.js";
export { ExportDialog, type ExportDialogProps } from "./ExportDialog.js";
export { FormView, type FormViewProps, showsAttachmentPreview } from "./FormView.js";
export { GraphView, type GraphViewProps } from "./GraphView.js";
export { HierarchyView, type HierarchyViewProps } from "./HierarchyView.js";
export { ImportDialog, type ImportDialogProps } from "./ImportDialog.js";
export { KanbanView, type KanbanViewProps } from "./KanbanView.js";
export { ListView, type ListViewProps } from "./ListView.js";
export * from "./overrides.js";
export { PivotView, type PivotViewProps } from "./PivotView.js";
export { SearchBar, type SearchBarProps } from "./SearchBar.js";
export { SearchPanel, type SearchPanelProps } from "./SearchPanel.js";

/**
 * Odoo widgets the views render themselves (not field widgets): status bar and smart-button
 * stats in forms, drag handle in lists, ribbon. For the coverage scanner (P2.13.13).
 */
export const VIEW_WIDGETS = ["statusbar", "statinfo", "handle", "web_ribbon"] as const;
