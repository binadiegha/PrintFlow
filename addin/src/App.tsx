import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { setDateStyle } from "./data/dates";
import { Logo } from "./components/fields";
import type { MenuItem } from "./components/Header";
import { CreateTemplate } from "./screens/CreateTemplate";
import { Editor } from "./screens/Editor";
import { HistoryScreen, HistoryTableScreen } from "./screens/History";
import { SettingsScreen } from "./screens/Settings";
import { TemplatesList } from "./screens/TemplatesList";
import { Toasts, toast } from "./components/Toast";
import { ConfirmHost } from "./components/Confirm";

export type Route =
  | { name: "splash" }
  | { name: "templates" }
  | { name: "create" }
  | { name: "editor"; id: string }
  | { name: "settings" }
  | { name: "history"; tableId?: string }
  | { name: "historyTable"; id?: string };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: "splash" });

  useEffect(() => {
    const started = Date.now();
    api.health()
      .then(() => api.getSettings().then((s) => setDateStyle(s.dateFormat)).catch(() => undefined))
      .catch((e: Error) => toast(e.message, "error"))
      .finally(() => {
        // Keep the splash visible briefly so it doesn't flash.
        setTimeout(() => setRoute({ name: "templates" }), Math.max(0, 900 - (Date.now() - started)));
      });
  }, []);

  const go = useCallback((r: Route) => setRoute(r), []);

  const menu: MenuItem[] = [
    { label: "Templates", onClick: () => go({ name: "templates" }) },
    { label: "New template", onClick: () => go({ name: "create" }) },
    { label: "History", onClick: () => go({ name: "history" }) },
    { label: "Open templates folder", onClick: () => api.openFolder().catch((e: Error) => toast(e.message, "error")) },
    { label: "Open printed labels folder", onClick: () => api.openPrintedFolder().catch((e: Error) => toast(e.message, "error")) },
    { label: "Settings", onClick: () => go({ name: "settings" }) },
  ];

  return (
    <>
      {route.name === "splash" && (
        <div className="splash">
          <Logo size="lg" />
          <p className="splash-tagline">Print product labels and create audit reports! All from inside Excel</p>
        </div>
      )}
      {route.name === "templates" && <TemplatesList go={go} menu={menu} />}
      {route.name === "create" && <CreateTemplate go={go} menu={menu} />}
      {route.name === "editor" && <Editor key={route.id} id={route.id} go={go} menu={menu} />}
      {route.name === "history" && <HistoryScreen key={route.tableId ?? ""} go={go} menu={menu} tableId={route.tableId} />}
      {route.name === "historyTable" && <HistoryTableScreen key={route.id ?? "new"} go={go} menu={menu} id={route.id} />}
      {route.name === "settings" && <SettingsScreen go={go} menu={menu} />}
      <Toasts />
      <ConfirmHost />
    </>
  );
}
