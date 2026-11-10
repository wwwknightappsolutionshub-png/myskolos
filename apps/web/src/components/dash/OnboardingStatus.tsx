import { dayGreeting } from '@/lib/greeting';

type Urgency = 'green' | 'orange' | 'red';

type ChecklistItem = {
  code: string;
  title: string;
  status: 'complete' | 'incomplete' | 'deferred';
  requiredForPilot: boolean;
  detail: string;
  urgency: Urgency;
  urgencyLabel: string;
  daysOpen: number;
};

const STAGE_HREF: Record<string, string> = {
  school_profile: '/app/setup?step=profile',
  campus: '/app/setup?step=campuses',
  academic_year: '/app/setup?step=year',
  staff_directory: '/app/staff',
};

const URGENCY_RANK: Record<Urgency, number> = { green: 0, orange: 1, red: 2 };

function worstUrgency(items: ChecklistItem[]): Urgency {
  return items.reduce<Urgency>((worst, item) => {
    return URGENCY_RANK[item.urgency] > URGENCY_RANK[worst] ? item.urgency : worst;
  }, 'green');
}

/**
 * School-owner / school_admin onboarding status after login.
 * Highlights stages that still need attention (SETUP-01 checklist) with
 * green / orange / red time-sensitive reminders.
 */
export function OnboardingStatus({
  checklist,
  displayName,
}: {
  checklist: ChecklistItem[];
  displayName?: string;
}) {
  const requiredOpen = checklist.filter(
    (c) => c.requiredForPilot && c.status !== 'complete',
  );
  const optionalOpen = checklist.filter(
    (c) => !c.requiredForPilot && c.status !== 'complete',
  );
  const completeCount = checklist.filter((c) => c.status === 'complete').length;
  const needsAttention = requiredOpen.length > 0;
  const panelUrgency = needsAttention ? worstUrgency(requiredOpen) : 'green';
  const greeting = dayGreeting(displayName);

  return (
    <section
      className={`ms-onboard ms-onboard--${panelUrgency}${needsAttention ? ' ms-onboard--attention' : ' ms-onboard--clear'}`}
      aria-labelledby="onboard-heading"
    >
      <header className="ms-onboard-head">
        <div>
          <p className="ms-onboard-kicker">Onboarding status</p>
          <h2 id="onboard-heading">
            {needsAttention
              ? `${greeting} — finish school setup`
              : greeting}
          </h2>
          <p>
            {needsAttention
              ? `${requiredOpen.length} pilot-required stage${requiredOpen.length === 1 ? '' : 's'} need attention before day-to-day work is ready.`
              : `Pilot-required setup is complete (${completeCount}/${checklist.length} stages done). Optional items can wait.`}
          </p>
        </div>
        <a
          className={
            needsAttention
              ? 'ms-cc-page-btn ms-cc-page-btn--primary'
              : 'ms-cc-page-btn'
          }
          href={needsAttention ? '/app/setup?step=overview' : '/app/setup'}
        >
          {needsAttention ? 'Continue setup' : 'Review setup'}
        </a>
      </header>

      <ol className="ms-onboard-stages" aria-label="Setup stages">
        {checklist.map((item, index) => {
          const href = STAGE_HREF[item.code] ?? '/app/setup';
          const open = item.status !== 'complete';
          return (
            <li
              key={item.code}
              data-urgency={item.urgency}
              data-open={open ? 'true' : 'false'}
            >
              <a href={href}>
                <span className="ms-onboard-stage-num" aria-hidden="true">
                  {item.status === 'complete' ? '✓' : index + 1}
                </span>
                <span className="ms-onboard-stage-copy">
                  <strong>
                    {item.title}
                    {item.requiredForPilot ? (
                      <span className="ms-onboard-req">Required</span>
                    ) : (
                      <span className="ms-onboard-opt">Optional</span>
                    )}
                  </strong>
                  <span>{item.detail}</span>
                  {open ? (
                    <span className="ms-urgency-line" data-urgency={item.urgency}>
                      {item.urgencyLabel}
                    </span>
                  ) : null}
                </span>
                <span className="ms-onboard-stage-badge" data-urgency={item.urgency}>
                  {item.status === 'complete' ? 'done' : item.urgency}
                </span>
              </a>
            </li>
          );
        })}
      </ol>

      {needsAttention ? (
        <p className="ms-onboard-foot" role="status">
          Colour key: green = on track, orange = due soon, red = overdue. Open a stage to continue
          the setup wizard.
          {optionalOpen.length > 0
            ? ` ${optionalOpen.length} optional stage${optionalOpen.length === 1 ? '' : 's'} can wait.`
            : ''}
        </p>
      ) : null}
    </section>
  );
}
