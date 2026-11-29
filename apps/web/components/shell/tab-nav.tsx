"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons/icon";

/** Abas de navegação (links). Rolam dentro do próprio contêiner no celular. */
export function TabNav({
  label,
  tabs,
}: {
  readonly label: string;
  readonly tabs: ReadonlyArray<{
    readonly href: string;
    readonly label: string;
    readonly icon: IconName;
  }>;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1 rounded-xl border border-border bg-surface-2 p-1">
        {tabs.map((tab) => {
          const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm whitespace-nowrap transition-colors sm:min-h-10 ${
                  active
                    ? "bg-surface font-medium text-text shadow-sm ring-1 ring-border"
                    : "text-muted hover:text-text"
                }`}
              >
                <Icon name={tab.icon} size={18} />
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
