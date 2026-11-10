'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { NavIcon } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import {
  PLATFORM_MENU_GROUPS,
  getPlatformMenuGroup,
  getPlatformMenuGroupByHref,
  platformNavPathIsActive,
  type PlatformMenuGroup,
  type PlatformNavItem,
} from '@/lib/platform-control-centre';

type NavSection = {
  id: string;
  title: string | null;
  groupIds: readonly string[];
};

/**
 * Logical IA for the Control Centre rail.
 * Every catalog group appears in exactly one section.
 */
const NAV_SECTIONS: readonly NavSection[] = [
  { id: 'command', title: null, groupIds: ['overview'] },
  {
    id: 'network',
    title: 'School network',
    groupIds: ['schools', 'analytics', 'reports'],
  },
  {
    id: 'access',
    title: 'Access & people',
    groupIds: ['users', 'grants', 'account'],
  },
  {
    id: 'security',
    title: 'Security & trust',
    groupIds: ['security-audit', 'privacy', 'data-lifecycle'],
  },
  {
    id: 'platform',
    title: 'Platform services',
    groupIds: ['services', 'configuration', 'operations', 'backup', 'billing', 'releases'],
  },
  {
    id: 'governance',
    title: 'Governance',
    groupIds: ['readiness', 'docs'],
  },
];

/** Nested route belongs under its parent group only (avoid duplicate Email under Configuration). */
function nestedItemsForGroup(group: PlatformMenuGroup): readonly PlatformNavItem[] {
  const items = group.navItems ?? [];
  if (group.id === 'configuration') {
    return items.filter((item) => item.href !== '/platform/email');
  }
  return items;
}

function sectionIdForGroup(groupId: string | undefined): string | null {
  if (!groupId) return null;
  const section = NAV_SECTIONS.find(
    (s) => s.title !== null && s.groupIds.includes(groupId),
  );
  return section?.id ?? null;
}

/**
 * Full Platform Owner Control Centre sidebar — all 18 menu groups in labelled sections.
 * Accordion: only one titled category open at a time.
 */
export function PlatformNav() {
  const pathname = usePathname() ?? '';
  const activeGroup = useMemo(() => getPlatformMenuGroupByHref(pathname), [pathname]);
  const routeSectionId = useMemo(
    () => sectionIdForGroup(activeGroup?.id),
    [activeGroup?.id],
  );

  const [openSectionId, setOpenSectionId] = useState<string | null>(
    () => routeSectionId,
  );
  const [messagingUnread, setMessagingUnread] = useState(0);

  const loadMessagingUnread = useCallback(async () => {
    try {
      const res = await browserApi('/platform/messaging/summary', {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) return;
      const data = (await res.json()) as { unread?: number };
      setMessagingUnread(Number(data.unread ?? 0));
    } catch {
      /* keep last known count */
    }
  }, []);

  useEffect(() => {
    if (routeSectionId) setOpenSectionId(routeSectionId);
  }, [routeSectionId]);

  useEffect(() => {
    void loadMessagingUnread();
    const timer = window.setInterval(() => void loadMessagingUnread(), 25_000);
    return () => window.clearInterval(timer);
  }, [loadMessagingUnread, pathname]);

  const byId = useMemo(() => {
    const map = new Map<string, PlatformMenuGroup>();
    for (const g of PLATFORM_MENU_GROUPS) map.set(g.id, g);
    return map;
  }, []);

  const badgeForHref = useCallback(
    (href: string) => (href === '/platform/messaging' ? messagingUnread : 0),
    [messagingUnread],
  );

  return (
    <div className="ms-plat-nav-groups">
      {NAV_SECTIONS.map((section) => {
        const groups = section.groupIds
          .map((id) => byId.get(id) ?? getPlatformMenuGroup(id))
          .filter((g): g is PlatformMenuGroup => Boolean(g));
        if (!groups.length) return null;

        const panelId = `plat-nav-section-${section.id}`;
        const labelId = `plat-nav-section-label-${section.id}`;

        if (!section.title) {
          return (
            <div key={section.id} className="ms-plat-nav-section" data-open="true">
              <nav className="ms-plat-nav-section-panel" aria-label="Command">
                {groups.map((group) => (
                  <NavGroupLinks
                    key={group.id}
                    group={group}
                    pathname={pathname}
                    badgeForHref={badgeForHref}
                  />
                ))}
              </nav>
            </div>
          );
        }

        const open = openSectionId === section.id;

        return (
          <div
            key={section.id}
            className="ms-plat-nav-section"
            data-open={open ? 'true' : 'false'}
          >
            <button
              type="button"
              className="ms-plat-nav-group-toggle"
              aria-expanded={open}
              aria-controls={panelId}
              id={labelId}
              onClick={() =>
                setOpenSectionId((prev) => (prev === section.id ? null : section.id))
              }
            >
              <span className="ms-plat-nav-group-label-text">{section.title}</span>
              <span className="ms-plat-nav-chevron" aria-hidden="true">
                {open ? '▾' : '▸'}
              </span>
            </button>
            {open ? (
              <nav
                id={panelId}
                className="ms-plat-nav-section-panel"
                aria-labelledby={labelId}
              >
                {groups.map((group) => (
                  <NavGroupLinks
                    key={group.id}
                    group={group}
                    pathname={pathname}
                    badgeForHref={badgeForHref}
                  />
                ))}
              </nav>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function NavGroupLinks({
  group,
  pathname,
  badgeForHref,
}: {
  group: PlatformMenuGroup;
  pathname: string;
  badgeForHref: (href: string) => number;
}) {
  const nested = nestedItemsForGroup(group);
  const primaryCurrent =
    platformNavPathIsActive(pathname, group.href, group.match) &&
    !nested.some((item) =>
      platformNavPathIsActive(pathname, item.href, item.match ?? 'prefix'),
    );
  const nestedMessagingUnread = nested.reduce(
    (sum, item) => sum + badgeForHref(item.href),
    0,
  );

  return (
    <div className="ms-plat-nav-item-block">
      <a
        href={group.href}
        className="ms-plat-nav-primary"
        aria-current={primaryCurrent ? 'page' : undefined}
        aria-label={
          nestedMessagingUnread > 0
            ? `${group.label}, ${nestedMessagingUnread} unread messages`
            : group.label
        }
        title={group.label}
      >
        <NavIcon name={group.icon} />
        <span className="ms-nav-label">{group.navLabel}</span>
        {nestedMessagingUnread > 0 ? (
          <span className="ms-plat-nav-badge" aria-hidden="true">
            {nestedMessagingUnread > 99 ? '99+' : nestedMessagingUnread}
          </span>
        ) : null}
      </a>
      {nested.length > 0 ? (
        <ul className="ms-plat-nav-children" aria-label={`${group.navLabel} subpages`}>
          {nested.map((item) => {
            const current = platformNavPathIsActive(
              pathname,
              item.href,
              item.match ?? 'prefix',
            );
            const badge = badgeForHref(item.href);
            const label =
              badge > 0
                ? `${item.label}, ${badge > 99 ? '99+' : badge} new`
                : item.label;
            return (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="ms-plat-nav-nested"
                  aria-current={current ? 'page' : undefined}
                  aria-label={label}
                  title={label}
                >
                  {item.icon ? (
                    <NavIcon name={item.icon} />
                  ) : (
                    <span className="ms-plat-nav-nested-mark" aria-hidden="true" />
                  )}
                  <span className="ms-nav-label">{item.label}</span>
                  {badge > 0 ? (
                    <span className="ms-plat-nav-badge" aria-hidden="true">
                      {badge > 99 ? '99+' : badge}
                    </span>
                  ) : null}
                </a>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
