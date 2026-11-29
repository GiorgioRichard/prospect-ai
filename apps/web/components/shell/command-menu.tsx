"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { searchLeadsForCommand, type LeadHit } from "@/app/w/[workspaceId]/command-actions";
import { Icon, type IconName } from "@/components/icons/icon";
import { applyThemePreference } from "@/components/theme-toggle";

export interface CommandItem {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly icon: IconName;
  readonly href?: string;
  readonly action?: "toggle-theme";
  readonly keywords?: string;
}

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/**
 * Paleta de comandos (Ctrl/⌘ K ou "/"): ir para qualquer tela, executar ações rápidas e achar
 * leads pelo nome. <dialog> modal nativo (foco preso, Esc fecha) com padrão combobox + listbox.
 */
export function CommandMenu({
  workspaceId,
  items,
}: {
  readonly workspaceId: string;
  readonly items: readonly CommandItem[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [leads, setLeads] = useState<LeadHit[]>([]);
  const [searching, startSearch] = useTransition();
  const [mac, setMac] = useState(false);

  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);

  const open = useCallback(() => {
    setQuery("");
    setLeads([]);
    setActive(0);
    dialog.current?.showModal();
    requestAnimationFrame(() => input.current?.focus());
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else open();
      } else if (event.key === "/" && !typing(event.target) && !dialog.current?.open) {
        event.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Busca de leads com pequeno atraso para não chamar a API a cada tecla.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setLeads([]);
      return;
    }
    const timer = window.setTimeout(() => {
      startSearch(async () => setLeads(await searchLeadsForCommand(workspaceId, q)));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, workspaceId]);

  const results = useMemo(() => {
    const q = normalize(query.trim());
    const matched = q
      ? items.filter((item) => normalize(`${item.label} ${item.keywords ?? ""} ${item.group}`).includes(q))
      : items;
    const leadItems: CommandItem[] = leads.map((lead) => ({
      id: `lead-${lead.id}`,
      label: lead.name,
      group: "Leads",
      icon: "leads",
      href: `/w/${workspaceId}/leads/${lead.id}`,
      keywords: lead.detail,
    }));
    const all = [...leadItems, ...matched];
    if (query.trim().length >= 2) {
      all.push({
        id: "all-leads",
        label: `Ver todos os leads com “${query.trim()}”`,
        group: "Leads",
        icon: "search",
        href: `/w/${workspaceId}/leads?q=${encodeURIComponent(query.trim())}`,
      });
    }
    return all;
  }, [items, leads, query, workspaceId]);

  useEffect(() => setActive(0), [query, leads]);

  const run = (item: CommandItem | undefined) => {
    if (!item) return;
    dialog.current?.close();
    if (item.action === "toggle-theme") {
      const dark = document.documentElement.dataset["theme"]
        ? document.documentElement.dataset["theme"] === "dark"
        : window.matchMedia("(prefers-color-scheme: dark)").matches;
      applyThemePreference(dark ? "light" : "dark");
    } else if (item.href) {
      router.push(item.href);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => Math.min(results.length - 1, i + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(results[active]);
    }
  };

  // Mantém a opção ativa visível dentro da lista (sem rolar a página atrás do diálogo).
  useEffect(() => {
    if (!dialog.current?.open) return;
    const option = document.getElementById(`${listId}-${active}`);
    const list = document.getElementById(listId);
    if (!option || !list) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop - 8;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight + 8;
  }, [active, listId]);

  const groups = [...new Set(results.map((r) => r.group))];
  const shortcut = mac ? "⌘K" : "Ctrl K";

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K /"
        className="group flex h-9 w-full max-w-md items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 text-sm text-muted transition-colors hover:border-border-strong hover:text-text"
      >
        <Icon name="search" size={16} />
        <span className="flex-1 truncate text-left">Buscar ou ir para…</span>
        <kbd className="hidden rounded-md border border-border bg-surface px-1.5 font-sans text-[0.7rem] font-medium sm:inline">
          {shortcut}
        </kbd>
      </button>

      <dialog
        ref={dialog}
        aria-label="Paleta de comandos"
        onClick={(e) => e.target === dialog.current && dialog.current?.close()}
        className="pop mx-auto mt-[12vh] w-[min(40rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-2xl border border-border bg-surface p-0 text-text shadow-[var(--shadow-raised)]"
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Icon name="search" size={18} className="text-muted" />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={results.length ? `${listId}-${active}` : undefined}
            aria-label="Buscar telas, ações ou leads"
            placeholder="Buscar telas, ações ou leads…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted focus-visible:outline-none"
          />
          {searching ? <span className="skeleton h-2 w-10" aria-hidden /> : null}
          <kbd className="rounded-md border border-border px-1.5 text-[0.7rem] text-muted">Esc</kbd>
        </div>
        <div id={listId} role="listbox" aria-label="Resultados" className="relative max-h-[min(24rem,60vh)] overflow-y-auto p-2">
          {results.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted">Nada encontrado para “{query}”.</p>
          ) : (
            groups.map((group) => (
              <div key={group} role="group" aria-label={group} className="mb-1">
                <p className="px-3 pt-2 pb-1 text-[0.7rem] font-medium tracking-[0.08em] text-muted uppercase">{group}</p>
                {results.map((item, i) =>
                  item.group !== group ? null : (
                    <div
                      key={item.id}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === active}
                      onMouseMove={() => setActive(i)}
                      onClick={() => run(item)}
                      className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm transition-colors ${
                        i === active ? "bg-primary-soft text-primary" : "text-text"
                      }`}
                    >
                      <Icon name={item.icon} size={18} className={i === active ? "" : "text-muted"} />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.group === "Leads" && item.keywords ? (
                        <span className="truncate text-xs text-muted">{item.keywords}</span>
                      ) : null}
                      {i === active ? <Icon name="arrowRight" size={14} /> : null}
                    </div>
                  ),
                )}
              </div>
            ))
          )}
        </div>
        <div className="flex items-center gap-4 border-t border-border px-4 py-2 text-xs text-muted">
          <span>
            <kbd className="font-sans">↑↓</kbd> navegar
          </span>
          <span>
            <kbd className="font-sans">Enter</kbd> abrir
          </span>
          <span className="ml-auto">
            <kbd className="font-sans">D</kbd> alterna o tema
          </span>
        </div>
      </dialog>
    </>
  );
}
