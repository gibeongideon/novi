import { useLoadAction } from "@novi/engine";
import { useT } from "@novi/ui";
import { findPage } from "@novi/views";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { PageTitle } from "./PageTitle";
import { useActionRunner } from "./useActionRunner";

/**
 * A registered NOVI page (`/page/:name`, D-66): what Odoo has no view for. Its records open in
 * Odoo's own action, as a list with the page's filter as a removable facet, under the same menu.
 */
export function NoviPage() {
  const t = useT();
  const { name = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const loadAction = useLoadAction();
  const runner = useActionRunner(() => undefined);
  const page = findPage(name);
  if (!page) return <Navigate to="/" replace />;
  const menu = params.get("menu");
  const title = t(page.label);

  const openRecords = (action: string, domain: unknown[], label: string, filters: string[] = []) =>
    void runner.guard(async () => {
      const { id } = await loadAction(action);
      const q = { filters, groupBy: [], fields: [], custom: domain.length ? [{ domain, label }] : [] };
      const to = new URLSearchParams({ view: "list", q: JSON.stringify(q) });
      if (menu) to.set("menu", menu);
      navigate(`/action/${id}?${to}`);
    });

  return (
    <div className="grid gap-4 p-4 md:p-6">
      <PageTitle trail={[]} title={title} />
      <page.component openRecords={openRecords} onError={(e) => void runner.guard(() => Promise.reject(e))} />
      {runner.ui}
    </div>
  );
}
