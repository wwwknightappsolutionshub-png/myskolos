import { Suspense } from 'react';
import { PlatformMessagingClient } from './messaging-client';
import { ChannelProvisionPanel } from './channel-provision';

export const dynamic = 'force-dynamic';

/**
 * Platform messaging desk — operator↔school-admin chat + in-app broadcasts.
 * Wave 7: lab SMS outbox + generic adapters. Live vendor still OD-09 OPEN.
 */
export default function PlatformMessagingPage() {
  const loadedAt = new Date().toISOString();

  return (
    <div className="ms-ov ms-cc-page ms-mx-page">
      <header className="ms-cc-page-head">
        <div className="ms-cc-page-head-copy">
          <p className="ms-cc-kicker">School network</p>
          <h1 className="ms-display">Messaging</h1>
          <p>
            School-admin conversations, in-app notices, and SMS/WhatsApp provision (lab outbox,
            custom HTTP, or the existing Twilio adapter). Secrets stay as encrypted secret refs.
            Lab outbox is not proof a phone received a message.
          </p>
          <p className="ms-cc-freshness">
            Snapshot <time dateTime={loadedAt}>{loadedAt}</time> · Local Target A · In-app channel
          </p>
        </div>
        <div className="ms-cc-page-actions">
          <a className="ms-cc-page-btn" href="/platform/schools">
            Schools
          </a>
          <a className="ms-cc-page-btn ms-cc-page-btn--primary" href="/platform/email">
            Email delivery
          </a>
        </div>
      </header>

      <ChannelProvisionPanel />
      <Suspense fallback={<p className="ms-ov-quiet">Loading messaging desk…</p>}>
        <PlatformMessagingClient />
      </Suspense>
    </div>
  );
}
