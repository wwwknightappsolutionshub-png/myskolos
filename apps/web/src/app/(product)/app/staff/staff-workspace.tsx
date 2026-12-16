'use client';

import { useState } from 'react';
import { StaffClient } from './staff-client';
import { StaffCataloguesPanel } from './staff-catalogues-panel';
import type { ComponentProps } from 'react';

type StaffClientProps = ComponentProps<typeof StaffClient>;

type Tab = 'directory' | 'catalogues';

export function StaffWorkspace(props: StaffClientProps) {
  const [tab, setTab] = useState<Tab>('directory');

  return (
    <div className="ms-staff-workspace">
      <div className="ms-staff-tabs" role="tablist" aria-label="Staff sections">
        <button
          type="button"
          role="tab"
          id="staff-tab-directory"
          className="ms-staff-tab"
          aria-selected={tab === 'directory'}
          aria-controls="staff-panel-directory"
          onClick={() => setTab('directory')}
        >
          Directory
        </button>
        <button
          type="button"
          role="tab"
          id="staff-tab-catalogues"
          className="ms-staff-tab"
          aria-selected={tab === 'catalogues'}
          aria-controls="staff-panel-catalogues"
          onClick={() => setTab('catalogues')}
        >
          Departments &amp; groups
        </button>
      </div>

      <div
        role="tabpanel"
        id="staff-panel-directory"
        aria-labelledby="staff-tab-directory"
        hidden={tab !== 'directory'}
        className="ms-staff-tabpanel"
      >
        {tab === 'directory' ? <StaffClient {...props} /> : null}
      </div>

      <div
        role="tabpanel"
        id="staff-panel-catalogues"
        aria-labelledby="staff-tab-catalogues"
        hidden={tab !== 'catalogues'}
        className="ms-staff-tabpanel"
      >
        {tab === 'catalogues' ? <StaffCataloguesPanel /> : null}
      </div>
    </div>
  );
}