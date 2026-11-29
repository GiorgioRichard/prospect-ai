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
      className={`group flex min-h-11 items-center gap-3 rounded-lg px-2.5 text-sm transition-colors lg:min-h-9 ${
        active
          ? "bg-primary-soft font-medium text-primary"
          : "text-muted hover:bg-surface-2 hover:text-text"
      }`}
    >
      <Icon
        name={icon}
        size={18}
        className={active ? "" : "text-muted transition-colors group-hover:text-text"}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge ? (
        <span className="rounded-md bg-surface-2 px-1.5 text-xs font-medium text-text tabular-nums">
          {badge}
        </span>
      ) : null}
    </Link>
  );
}
