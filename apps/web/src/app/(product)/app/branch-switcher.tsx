'use client';

import { SelectMenu } from '@myskolos/ui';
import { useEffect, useState } from 'react';
import { browserApi } from '@/lib/browser-api';

type Workspace = {
  schoolName: string;
  multiBranch: boolean;
  campuses: Array<{ id: string; name: string }>;
  workspaceCampusId: string | null;
  workspaceCampusName: string | null;
};

/**
 * Multi-branch campus switcher (same school tenant). Does not change host or tenant DB.
 */
export function BranchSwitcher({ schoolName }: { schoolName: string }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void browserApi('/school/workspace', { method: 'GET', csrf: false }).then(async (res) => {
      if (!res.ok) return;
      const body = (await res.json()) as { workspace?: Workspace };
      if (body.workspace) setWorkspace(body.workspace);
    });
  }, []);

  if (!workspace?.multiBranch) {
    return (
      <div className="ms-branch-switcher ms-branch-switcher--single">
        <span className="ms-branch-school">{schoolName}</span>
      </div>
    );
  }

  async function onChange(campusId: string) {
    setBusy(true);
    const res = await browserApi('/school/workspace/campus', {
      method: 'PATCH',
      csrf: true,
      body: JSON.stringify({ campusId: campusId || null }),
    });
    setBusy(false);
    if (!res.ok) return;
    const body = (await res.json()) as { workspace?: Workspace };
    if (body.workspace) setWorkspace(body.workspace);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('myskolos:campus-changed'));
  }

  return (
    <div className="ms-branch-switcher">
      <span className="ms-branch-school">{workspace.schoolName || schoolName}</span>
      <label className="ms-branch-select">
        <span className="ms-branch-select-label">Branch</span>
        <SelectMenu disabled={busy} value={workspace.workspaceCampusId ?? ''} onChange={(v) => void onChange(v)} aria-label="Campus branch" options={[{ value: "", label: "All branches" }, ...workspace.campuses.map((c) => ({ value: String(c.id), label: c.name }))]} />
      </label>
    </div>
  );
}