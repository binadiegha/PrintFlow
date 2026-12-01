import { useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "./fields";
import { IconMenu } from "./icons";

export const APP_VERSION = "v1.0";

export interface MenuItem {
  label: string;
  onClick: () => void;
  danger?: boolean;
}

export function Header({ title, actions, menu }: { title?: string; actions?: ReactNode; menu: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <header className="app-header">
      <div className="brand">
        <Logo />
        <span className="version">{APP_VERSION}</span>
      </div>
      {title && <div className="header-title">{title}</div>}
      <div className="header-actions">
        {actions}
        <div className="menu" ref={ref}>
          <button className="icon-btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <IconMenu />
          </button>
          {open && (
            <div className="menu-pop" role="menu">
              {menu.map((m) => (
                <button key={m.label} role="menuitem" className={m.danger ? "danger" : ""}
                  onClick={() => { setOpen(false); m.onClick(); }}>
                  {m.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
