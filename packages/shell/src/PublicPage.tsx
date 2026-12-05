import { cn, useT } from "@novi/ui";
import type { ReactNode } from "react";

import { knownApps } from "./appIcons";

/**
 * Where the floating app tiles sit (around the card, never under it) and how each drifts: classes
 * spelled out so Tailwind keeps them (no inline styles).
 */
const SLOTS = [
  "left-[6%] top-[10%] [animation-delay:0s]",
  "left-[22%] top-[24%] [animation-delay:-3s] scale-75",
  "left-[10%] top-[46%] [animation-delay:-6s]",
  "left-[18%] top-[72%] [animation-delay:-1.5s] scale-90",
  "left-[5%] top-[86%] [animation-delay:-4.5s] scale-75",
  "left-[34%] top-[86%] [animation-delay:-7s] scale-75",
  "right-[8%] top-[8%] [animation-delay:-2s] scale-90",
  "right-[24%] top-[18%] [animation-delay:-5s] scale-75",
  "right-[10%] top-[40%] [animation-delay:-8s]",
  "right-[20%] top-[66%] [animation-delay:-2.5s] scale-75",
  "right-[6%] top-[82%] [animation-delay:-6.5s] scale-90",
  "right-[36%] top-[6%] [animation-delay:-4s] scale-75",
];

/** The apps inside, floating behind the card: decoration only (hidden from assistive tech). */
function FloatingApps() {
  const t = useT();
  const apps = knownApps();
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden overflow-hidden sm:block">
      {SLOTS.map((slot, i) => {
        const app = apps[i % apps.length]!;
        const Icon = app.icon;
        return (
          <span
            key={slot}
            className={cn("novi-float absolute grid justify-items-center gap-1.5 opacity-75", slot)}
          >
            <span
              data-tone={app.tone}
              className="novi-tile grid size-14 place-items-center rounded-2xl [&_svg]:size-7"
            >
              <Icon strokeWidth={1.75} />
            </span>
            {app.name ? <span className="text-xs font-medium text-text-muted">{t(app.name)}</span> : null}
          </span>
        );
      })}
    </div>
  );
}

/** Page frame for the screens shown without a session: sign-in, sign-up, password reset. */
export function PublicPage({ children }: { children: ReactNode }) {
  return (
    <main className="novi-backdrop-vivid relative isolate grid min-h-screen place-items-center overflow-hidden bg-bg p-4">
      <FloatingApps />
      <div className="relative grid w-full place-items-center">{children}</div>
    </main>
  );
}

/** The card those screens sit in (`md` for longer forms). */
export const publicCard = (size: "sm" | "md" = "sm") =>
  cn(
    "grid w-full gap-4 rounded-xl border border-border bg-surface p-6 shadow-md",
    size === "sm" ? "max-w-sm" : "max-w-md",
  );
