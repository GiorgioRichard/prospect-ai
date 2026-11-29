"use client";

import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Icon } from "@/components/icons/icon";
import { SIDEBAR_COOKIE } from "@/lib/sidebar";

/**
 * Recolhe a barra lateral para uma trilha de ícones (desktop). O estado vai para o cookie
 * `pa-sidebar`, lido no servidor no próximo carregamento (sem salto visual).
 */
export function SidebarToggle({ initialCollapsed }: { readonly initialCollapsed: boolean }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    const shell = document.getElementById("app-shell");
    if (shell) shell.dataset["sidebar"] = next ? "collapsed" : "expanded";
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "expanded"}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={collapsed}
      aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
      title={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
      className="hidden size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-text lg:inline-flex"
    >
      <Icon name="sidebar" size={18} className={`transition-transform duration-300 ${collapsed ? "rotate-180" : ""}`} />
    </button>
  );
}

/** Reaplica a animação de entrada a cada navegação (o conteúdo muda; a moldura fica). */
export function PageTransition({ children }: { readonly children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div key={pathname} className="reveal">
      {children}
    </div>
  );
}
