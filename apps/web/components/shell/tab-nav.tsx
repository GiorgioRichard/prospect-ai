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
      <ul className="flex min-w-max gap-6 border-b border-border">
        {tabs.map((tab) => {
          const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`-mb-px flex min-h-11 items-center gap-2 border-b-2 px-0.5 text-sm whitespace-nowrap transition-colors ${
                  active
                    ? "border-primary font-medium text-text"
                    : "border-transparent text-muted hover:border-border-strong hover:text-text"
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
