import type { Pool } from 'pg';
import { csvCell } from './csv-safe.js';
import {
  listPlatformSchoolsRegistry,
  type PlatformSchoolRegistryRow,
} from './platform-schools-registry.js';
import type { FleetUsageTotals } from './tenant-usage-rollups.js';

export type PlatformUsageReport = {
  generatedAt: string;
  fleet: FleetUsageTotals;
  schools: Array<{
    id: string;
    slug: string;
    displayName: string;
    lifecycleState: string;
    studentsCount: number;
    teachersCount: number;
    guardiansCount: number;
    staffCount: number;
    schoolAccountsActive: number;
    lastJobStatus: string;
    lastRefreshedAt: string | null;
  }>;
};

function mapSchoolRow(row: PlatformSchoolRegistryRow): PlatformUsageReport['schools'][number] {
  return {
    id: row.id,
    slug: row.slug,
    displayName: row.displayName,
    lifecycleState: row.lifecycleState,
    studentsCount: row.usage.studentsCount,
    teachersCount: row.usage.teachersCount,
    guardiansCount: row.usage.guardiansCount,
    staffCount: row.usage.staffCount,
    schoolAccountsActive: row.usage.schoolAccountsActive,
    lastJobStatus: row.usage.lastJobStatus,
    lastRefreshedAt: row.usage.lastRefreshedAt,
  };
}

/** ADR-017 B4: authorised usage aggregates for platform operators (no user rows). */
export async function getPlatformUsageReport(
  pool: Pool,
  opts: { q?: string; limit?: number } = {},
): Promise<PlatformUsageReport> {
  const { schools, fleet } = await listPlatformSchoolsRegistry(pool, opts);
  return {
    generatedAt: new Date().toISOString(),
    fleet,
    schools: schools.map(mapSchoolRow),
  };
}

export function renderPlatformUsageReportCsv(report: PlatformUsageReport): string {
  const header = [
    'slug',
    'display_name',
    'lifecycle',
    'school_accounts_active',
    'students',
    'teachers',
    'guardians',
    'staff',
    'rollup_status',
    'last_refreshed_at',
  ];
  const lines = [header.join(',')];
  for (const s of report.schools) {
    lines.push(
      [
        csvCell(s.slug),
        csvCell(s.displayName),
        csvCell(s.lifecycleState),
        csvCell(s.schoolAccountsActive),
        csvCell(s.studentsCount),
        csvCell(s.teachersCount),
        csvCell(s.guardiansCount),
        csvCell(s.staffCount),
        csvCell(s.lastJobStatus),
        csvCell(s.lastRefreshedAt),
      ].join(','),
    );
  }
  lines.push('');
  lines.push(`# generated_at,${csvCell(report.generatedAt)}`);
  lines.push(
    `# fleet_students,${report.fleet.studentsCount},fleet_accounts,${report.fleet.schoolAccountsActive}`,
  );
  return lines.join('\r\n');
}