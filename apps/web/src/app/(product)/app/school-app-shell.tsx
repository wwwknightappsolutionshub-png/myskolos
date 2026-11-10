'use client';

import { useMemo, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { AppShell, type NavItem } from '@myskolos/ui';

function normalizePath(raw: string): string {
  const path = (raw.split('?')[0] || '/').trim() || '/';
  if (path.length > 1 && path.endsWith('/')) return path.slice(0, -1);
  return path;
}

/** Pick the best matching nav href for the current path (longest prefix; `/app` exact only). */
export function activeNavHref(pathname: string, hrefs: string[]): string | null {
  const path = normalizePath(pathname);
  let best: string | null = null;
  for (const href of hrefs) {
    if (!href || href === '#') continue;
    const target = normalizePath(href);
    const exact = path === target;
    const nested = target !== '/app' && path.startsWith(`${target}/`);
    if (!exact && !nested) continue;
    if (!best || target.length > best.length) best = target;
  }
  return best;
}

function withCurrent(nav: NavItem[], pathname: string): NavItem[] {
  const hrefs = nav
    .filter((item) => item.kind !== 'section' && item.href)
    .map((item) => item.href!) ;
  const active = activeNavHref(pathname, hrefs);
  return nav.map((item) => {
    if (item.kind === 'section' || !item.href) return item;
    const current = item.href === active;
    if (item.current === current) return item;
    return { ...item, current };
  });
}

export function SchoolAppShell({
  brand = 'MySkolOS',
  nav,
  children,
  autoHide = true,
}: {
  brand?: string;
  nav: NavItem[];
  children: ReactNode;
  autoHide?: boolean;
}) {
  const pathname = usePathname() || '/app';
  const marked = useMemo(() => withCurrent(nav, pathname), [nav, pathname]);
  return (
    <AppShell brand={brand} nav={marked} autoHide={autoHide}>
      {children}
    </AppShell>
  );
}
