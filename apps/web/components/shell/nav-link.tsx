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
      className={`relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm transition-colors lg:min-h-10 ${
        active
          ? "bg-surface-2 font-medium text-text"
          : "text-muted hover:bg-surface-2 hover:text-text"
      }`}
    >
      {active ? (
        <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-full bg-primary" />
      ) : null}
      <Icon name={icon} size={20} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge ? (
        <span className="rounded-md bg-info-bg px-1.5 text-xs font-medium text-info">{badge}</span>
      ) : null}
    </Link>
  );
}
