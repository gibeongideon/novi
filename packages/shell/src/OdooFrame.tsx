import { Button, useT } from "@novi/ui";
import { ExternalLink } from "lucide-react";

/**
 * Odoo's own screen inside NOVI (P2.14): for what NOVI doesn't render yet (client actions such as
 * Discuss or spreadsheet dashboards, views such as calendar or pivot). Same origin, so the frame
 * shares the user's Odoo session in both hosting modes (the gateway proxies Odoo, D-40), and it
 * is always labelled as the classic screen with a way out to a full tab.
 */
export function OdooFrame({ src, title }: { src: string; title: string }) {
  const t = useT();
  return (
    <div className="grid h-full grid-rows-[auto_1fr] gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-text-muted">{t("classicScreen")}</p>
        <Button asChild variant="secondary" size="sm" className="ms-auto">
          <a href={src} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden />
            {t("openInNewTab")}
          </a>
        </Button>
      </div>
      <iframe
        title={title}
        src={src}
        className="h-full min-h-[70vh] w-full rounded-lg border border-border bg-surface"
      />
    </div>
  );
}
