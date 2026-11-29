"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons/icon";

/** Item do menu lateral; `aria-current="page"` no item ativo. */
export function NavLink({
  href,
  icon,
  label,
  exact = false,
  badge,
}: {
  readonly href: string;
  readonly icon: IconName;
  readonly label: string;
  readonly exact?: boolean;
  readonly badge?: number;
}) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      data-tip={label}
      className={`group relative flex min-h-11 items-center gap-3 rounded-lg px-2.5 text-sm transition-colors lg:min-h-9 lg:group-data-[sidebar=collapsed]/shell:justify-center ${
        active
          ? "bg-primary-soft font-medium text-primary"
          : "text-muted hover:bg-surface-2 hover:text-text"
      }`}
    >
      <Icon
        name={icon}
        size={18}
        className={active ? "" : "text-muted transition-[color,transform] group-hover:scale-110 group-hover:text-text"}
      />
      {active ? (
        <span
          aria-hidden
          className="absolute top-1/2 -left-3 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary lg:group-data-[sidebar=collapsed]/shell:-left-2.5"
        />
      ) : null}
      <span className="min-w-0 flex-1 truncate lg:group-data-[sidebar=collapsed]/shell:sr-only">{label}</span>
      {badge ? (
        <span className="rounded-md bg-surface-2 px-1.5 text-xs font-medium text-text tabular-nums lg:group-data-[sidebar=collapsed]/shell:hidden">
          {badge}
        </span>
      ) : null}
    </Link>
  );
}
