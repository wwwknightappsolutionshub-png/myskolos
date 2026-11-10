'use client';

import { CtrlCard, CtrlPage, CtrlToggle } from './ctrl-kit';
import type { ControlBundle } from './control-data';

export function DeferredAiClient({
  title,
  detail,
  data,
}: {
  title: string;
  detail: string;
  data: ControlBundle;
}) {
  return (
    <CtrlPage title={title} detail={detail}>
      <CtrlCard>
        <div className="ms-ccpg-row">
          <div>
            <strong>AI for this school</strong>
            <p className="ms-ccpg-muted">
              {data.ai.enabled
                ? 'The platform has marked AI as allowed on this plan, but this feature is still not generating text. No weekly notes or mark drafts are sent from here.'
                : 'AI is switched off. This control stays off so the school cannot switch on a generator that is not approved.'}
            </p>
          </div>
          <CtrlToggle on={false} disabled onChange={() => undefined} label={`${title} (unavailable)`} />
        </div>
      </CtrlCard>
    </CtrlPage>
  );
}
