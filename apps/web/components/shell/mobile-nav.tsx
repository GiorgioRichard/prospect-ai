"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { Icon } from "@/components/icons/icon";

/**
 * Menu em gaveta abaixo de lg: <dialog> modal nativo (foco preso, Esc fecha, fundo inerte).
 * Fecha ao escolher um link, ao tocar fora e ao mudar de rota.
 */
export function MobileNav({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    dialog.current?.close();
  }, [pathname]);

  const onClick = (event: MouseEvent<HTMLDialogElement>) => {
    const target = event.target as HTMLElement;
    if (target === dialog.current || target.closest("a")) dialog.current?.close();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        aria-haspopup="dialog"
        aria-controls="menu-principal"
        className="inline-flex size-11 items-center justify-center rounded-lg text-text hover:bg-surface-2"
      >
        <Icon name="menu" size={22} label="Abrir menu" />
      </button>
      <dialog
        id="menu-principal"
        ref={dialog}
        aria-label={title}
        onClick={onClick}
        className="m-0 h-dvh max-h-none w-[min(18rem,86vw)] max-w-none overflow-hidden border-r border-border bg-surface p-0 text-text shadow-[var(--shadow-raised)]"
      >
        <div className="relative flex h-full flex-col">
          <div className="absolute top-2 right-2 z-10">
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="inline-flex size-11 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text"
            >
              <Icon name="close" size={22} label="Fechar menu" />
            </button>
          </div>
          <div className="min-h-0 flex-1">{children}</div>
        </div>
      </dialog>
    </>
  );
}
