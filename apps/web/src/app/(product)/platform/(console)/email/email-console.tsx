'use client';

import { useEffect, useState } from 'react';
import { PlatformEmailSettingsForm } from './email-settings-form';
import { EmailTemplatesPanel } from './email-templates-panel';
import { EmailOutboxPanel } from './email-outbox-panel';

type Tab = 'delivery' | 'templates' | 'outbox';

export function PlatformEmailConsole() {
  const [tab, setTab] = useState<Tab>('delivery');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('tab');
    if (requested === 'templates' || requested === 'outbox') setTab(requested);
  }, []);

  function select(next: Tab) {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === 'delivery') url.searchParams.delete('tab');
    else url.searchParams.set('tab', next);
    window.history.replaceState({}, '', url.toString());
  }

  return (
    <div className="ms-em-console">
      <div className="ms-em-tabs" role="tablist" aria-label="Email sections">
        <button
          type="button"
          role="tab"
          className="ms-em-tab"
          aria-selected={tab === 'delivery'}
          onClick={() => select('delivery')}
        >
          Delivery
        </button>
        <button
          type="button"
          role="tab"
          className="ms-em-tab"
          aria-selected={tab === 'templates'}
          onClick={() => select('templates')}
        >
          Templates
        </button>
        <button
          type="button"
          role="tab"
          className="ms-em-tab"
          aria-selected={tab === 'outbox'}
          onClick={() => select('outbox')}
        >
          Outbox
        </button>
      </div>
      {tab === 'delivery' ? (
        <PlatformEmailSettingsForm />
      ) : tab === 'templates' ? (
        <EmailTemplatesPanel />
      ) : (
        <EmailOutboxPanel />
      )}
    </div>
  );
}
