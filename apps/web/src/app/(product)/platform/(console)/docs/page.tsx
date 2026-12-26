import { existsSync } from 'node:fs';
import { PlatformTableRegion } from '../platform-desk';
import { join } from 'node:path';
import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell, ToolCard, ToolGrid } from '../cc-components';

export const dynamic = 'force-dynamic';

type DocLink = { path: string; title: string; topic: string };

const DOC_LINKS: readonly DocLink[] = [
  { path: 'docs/00-project-charter.md', title: 'Project charter', topic: 'Scope' },
  { path: 'docs/01-architecture.md', title: 'Architecture', topic: 'Architecture' },
  { path: 'docs/04-tenant-isolation.md', title: 'Tenant isolation', topic: 'Security' },
  { path: 'docs/05-identity-and-access.md', title: 'Identity and access', topic: 'Security' },
  { path: 'docs/13-qa-and-release-gates.md', title: 'QA and release gates', topic: 'Release' },
  { path: 'docs/17-open-decisions.md', title: 'Open decisions', topic: 'Decisions' },
  { path: 'docs/33-deployability-phase-lock.md', title: 'Deployability phases 0�6', topic: 'Ops' },
  { path: 'docs/47-single-source-of-truth.md', title: 'Single source of truth', topic: 'Readiness' },
  { path: 'docs/03-functional-modules.md', title: 'Functional modules', topic: 'Modules' },
  { path: 'DEVELOPER.md', title: 'Developer / local acceptance', topic: 'Ops' },
];

function resolveRepoPath(rel: string): string {
  const candidates = [
    join(process.cwd(), rel),
    join(process.cwd(), '..', '..', rel),
    join(process.cwd(), '..', rel),
  ];
  return candidates.find((p) => existsSync(p)) ?? '';
}

export default function PlatformDocsPage() {
  const group = getPlatformMenuGroup('docs')!;
  const indexTool = group.tools.find((t) => t.id === 'canonical-index')!;
  const verified = DOC_LINKS.map((d) => ({
    ...d,
    present: Boolean(resolveRepoPath(d.path)) }));

  return (
    <PlatformModuleShell group={group}>
      <ToolCard tool={indexTool}>
        <p className="ms-cc-note">
          Paths are repository-relative. This console does not invent documents or embed duplicate
          status copies.
        </p>
        <PlatformTableRegion>
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Topic</th>
                <th scope="col">Document</th>
                <th scope="col">Path</th>
                <th scope="col">In repo</th>
              </tr>
            </thead>
            <tbody>
              {verified.map((d) => (
                <tr key={d.path}>
                  <td>{d.topic}</td>
                  <td>
                    <strong>{d.title}</strong>
                  </td>
                  <td>
                    <code>{d.path}</code>
                  </td>
                  <td>
                    <span
                      className={
                        d.present ? 'ms-sg-status ms-sg-status-ok' : 'ms-sg-status ms-sg-status-pending'
                      }
                    >
                      {d.present ? 'present' : 'missing'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </PlatformTableRegion>
      </ToolCard>
      <ToolGrid group={group} excludeIds={['canonical-index']} />
    </PlatformModuleShell>
  );
}
