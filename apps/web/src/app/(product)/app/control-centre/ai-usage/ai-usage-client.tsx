'use client';

import { CtrlCard, CtrlPage } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

export function AiUsageClient({ data }: { data: ControlBundle }) {
  const pct = data.ai.monthlyTokenAllowance
    ? Math.round((data.ai.usedTokens / data.ai.monthlyTokenAllowance) * 100)
    : 0;
  return (
    <CtrlPage
      title="AI usage"
      detail="What the AI features have used this month, and how much of your monthly allowance is left."
    >
      {data.ai.enabled ? null : <p className="ms-ccpg-warn">AI is switched off for this school.</p>}
      <CtrlCard>
        <div className="ms-ccpg-row">
          <strong>This month</strong>
          <span>{pct}%</span>
        </div>
        <div className="ms-ccpg-meter">
          <i style={{ width: `${pct}%` }} />
        </div>
        <p className="ms-ccpg-muted">
          {data.ai.usedTokens.toLocaleString()} of {data.ai.monthlyTokenAllowance.toLocaleString()} tokens
          · {data.ai.generations} generations · ${data.ai.platformCostUsd.toFixed(2)} of platform cost
        </p>
        <p className="ms-ccpg-muted">This allowance is included — your school is not billed for it.</p>
      </CtrlCard>
      <h2 className="ms-ccpg-h2">What used it this month</h2>
      <p className="ms-ccpg-muted">Nothing generated yet this month.</p>
    </CtrlPage>
  );
}
