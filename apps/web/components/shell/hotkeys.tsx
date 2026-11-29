"use client";

import { useEffect } from "react";
import { applyThemePreference } from "@/components/theme-toggle";

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/**
 * Atalhos globais: `d` alterna claro/escuro. Ignorado enquanto se digita num campo ou com
 * modificadores (não briga com atalhos do navegador nem do leitor de tela).
 */
export function Hotkeys() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      if (event.key === "d" || event.key === "D") {
        const dark = document.documentElement.dataset["theme"]
          ? document.documentElement.dataset["theme"] === "dark"
          : window.matchMedia("(prefers-color-scheme: dark)").matches;
        applyThemePreference(dark ? "light" : "dark");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
