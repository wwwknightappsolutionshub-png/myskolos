import type { ReactNode } from 'react';
import {
  DashAttention,
  DashDestinations,
  DashHero,
  DashShell,
  DashStats,
  DashWorkbench,
  type DashAction,
  type DashAttentionItem,
  type DashDestination,
  type DashStat,
} from './DashLayout';
import { fetchMeServer, schoolWorkspaceKicker } from '@/lib/server-api';

export async function SchoolModuleShell({
  kicker,
  title,
  purpose,
  actions,
  stats,
  attention,
  destinations,
  compact,
  pageClass,
  children,
}: {
  kicker?: string;
  title: string;
  purpose?: string;
  actions?: DashAction[];
  stats?: DashStat[];
  attention?: DashAttentionItem[];
  destinations?: DashDestination[];
  compact?: boolean;
  pageClass?: string;
  children?: ReactNode;
}) {
  const me = kicker ? null : await fetchMeServer();
  const resolvedKicker = kicker ?? schoolWorkspaceKicker(me?.schoolName);

  return (
    <DashShell compact={compact} pageClass={pageClass}>
      <DashHero kicker={resolvedKicker} title={title} purpose={purpose} actions={actions} />
      {stats ? <DashStats items={stats} label={`${title} snapshot`} /> : null}
      {attention ? (
        <DashAttention
          items={attention}
          emptyMessage="Nothing flagged in this snapshot."
        />
      ) : null}
      {children}
      {destinations ? <DashDestinations items={destinations} label="Related modules" /> : null}
    </DashShell>
  );
}

export { DashWorkbench };
