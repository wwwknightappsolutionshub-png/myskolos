'use client';

import { FormEvent, useEffect, useId, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import {
  EMAIL_PATTERN,
  ISO_DATE_PATTERN,
  PHONE_PATTERN,
  SCHOOL_CODE_PATTERN,
  sanitizeCode,
  sanitizeEmail,
  sanitizePhone,
  sanitizeText,
} from '@/lib/form-sanitize';

type Profile = {
  displayName: string;
  legalName: string | null;
  schoolCode: string | null;
  phone: string | null;
  email: string | null;
  addressLine1: string | null;
  city: string | null;
  stateRegion: string | null;
  countryCode: string;
};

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

type Campus = {
  id: string;
  code: string;
  name: string;
  status: string;
  isDefault: boolean;
  city: string | null;
};

type WizardStepId = 'overview' | 'profile' | 'campuses' | 'year' | 'done';

const WIZARD_STEPS: Array<{ id: WizardStepId; label: string; hint: string }> = [
  { id: 'overview', label: 'Overview', hint: 'See what is done and what is left' },
  { id: 'profile', label: 'Profile', hint: 'School name and contact details' },
  { id: 'campuses', label: 'Campuses', hint: 'Locations this school operates from' },
  { id: 'year', label: 'Academic year', hint: 'Create the first year calendar' },
  { id: 'done', label: 'Finish', hint: 'Jump into day-to-day modules' },
];

const STEP_CHECKLIST_CODE: Partial<Record<WizardStepId, string>> = {
  profile: 'school_profile',
  campuses: 'campus',
  year: 'academic_year',
};

const URGENCY_RANK: Record<Urgency, number> = { green: 0, orange: 1, red: 2 };

function stepIndex(id: WizardStepId): number {
  return WIZARD_STEPS.findIndex((s) => s.id === id);
}

function parseStepParam(raw: string | null): WizardStepId | null {
  if (!raw) return null;
  const allowed = new Set(WIZARD_STEPS.map((s) => s.id));
  return allowed.has(raw as WizardStepId) ? (raw as WizardStepId) : null;
}

function checklistUrgency(item: ChecklistItem): Urgency {
  return item.status === 'complete' ? 'green' : item.urgency;
}

function worstOpenUrgency(items: ChecklistItem[]): Urgency | null {
  const open = items.filter((i) => i.status !== 'complete');
  if (open.length === 0) return null;
  return open.reduce<Urgency>((worst, item) => {
    return URGENCY_RANK[item.urgency] > URGENCY_RANK[worst] ? item.urgency : worst;
  }, 'green');
}

function StepUrgencyAlert({
  urgency,
  label,
}: {
  urgency: Urgency;
  label: string;
}) {
  return (
    <div className="ms-urgency-alert" data-urgency={urgency} role="status">
      <span className="ms-urgency-dot" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function SetupClient({
  canEdit,
  initialProfile,
  initialChecklist,
}: {
  canEdit: boolean;
  initialProfile: Profile | null;
  initialChecklist: ChecklistItem[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const formId = useId();
  const [step, setStep] = useState<WizardStepId>(
    () => parseStepParam(searchParams.get('step')) ?? 'overview',
  );

  useEffect(() => {
    const fromUrl = parseStepParam(searchParams.get('step'));
    if (fromUrl) setStep(fromUrl);
  }, [searchParams]);
  const [profile, setProfile] = useState<Profile>(
    initialProfile ?? {
      displayName: '',
      legalName: null,
      schoolCode: null,
      phone: null,
      email: null,
      addressLine1: null,
      city: null,
      stateRegion: null,
      countryCode: 'NG',
    },
  );
  const [checklist, setChecklist] = useState(initialChecklist);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [yearName, setYearName] = useState('2026/2027');
  const [startsOn, setStartsOn] = useState('2026-09-01');
  const [endsOn, setEndsOn] = useState('2027-07-31');
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [campusCode, setCampusCode] = useState('');
  const [campusName, setCampusName] = useState('');
  const [campusCity, setCampusCity] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const currentIndex = stepIndex(step);
  const progressPct = Math.round(((currentIndex + 1) / WIZARD_STEPS.length) * 100);

  const requiredLeft = useMemo(
    () => checklist.filter((c) => c.requiredForPilot && c.status !== 'complete').length,
    [checklist],
  );

  async function refreshSetup() {
    const res = await browserApi('/school/setup', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { profile: Profile | null; checklist: ChecklistItem[] };
    if (data.profile) setProfile(data.profile);
    setChecklist(data.checklist);
  }

  async function refreshCampuses() {
    const res = await browserApi('/school/campuses', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { campuses: Campus[] };
    setCampuses(data.campuses);
  }

  useEffect(() => {
    void refreshCampuses();
  }, []);

  function clearFlash() {
    setError(null);
    setMessage(null);
    setFieldErrors({});
  }

  function goTo(next: WizardStepId) {
    clearFlash();
    setStep(next);
  }

  function validateProfile(): { ok: true; payload: Record<string, unknown> } | { ok: false } {
    const errors: Record<string, string> = {};
    const displayName = sanitizeText(profile.displayName, 200);
    const schoolCode = sanitizeCode(profile.schoolCode ?? '', 32);
    const phone = sanitizePhone(profile.phone ?? '');
    const email = sanitizeEmail(profile.email ?? '');
    const city = sanitizeText(profile.city ?? '', 100);

    if (!displayName) errors.displayName = 'Enter the school’s public display name.';
    if (!schoolCode) {
      errors.schoolCode =
        'Enter a short school code (letters/numbers/hyphens), e.g. VSS.';
    } else if (!SCHOOL_CODE_PATTERN.test(schoolCode)) {
      errors.schoolCode = 'Use 1–32 characters: A–Z, 0–9, hyphens (e.g. VSS or VIC-01).';
    }
    if (phone && !PHONE_PATTERN.test(phone)) {
      errors.phone = 'Enter a valid phone number, e.g. +234 801 234 5678.';
    }
    if (email && !EMAIL_PATTERN.test(email)) {
      errors.email = 'Enter a valid email, e.g. office@victoryschools.ng.';
    }
    if (!phone && !email) {
      errors.phone = 'Add at least a phone or a contact email.';
      errors.email = 'Add at least a phone or a contact email.';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return { ok: false };

    return {
      ok: true,
      payload: {
        displayName,
        legalName: profile.legalName ? sanitizeText(profile.legalName, 200) : null,
        schoolCode,
        phone: phone || null,
        email: email || null,
        addressLine1: profile.addressLine1
          ? sanitizeText(profile.addressLine1, 200)
          : null,
        city: city || null,
        stateRegion: profile.stateRegion ? sanitizeText(profile.stateRegion, 100) : null,
        countryCode: sanitizeText(profile.countryCode || 'NG', 2).toUpperCase() || 'NG',
      },
    };
  }

  function validateCampus():
    | { ok: true; payload: { code: string; name: string; city: string | null } }
    | { ok: false } {
    const errors: Record<string, string> = {};
    const code = sanitizeCode(campusCode, 32);
    const name = sanitizeText(campusName, 120);
    const city = sanitizeText(campusCity, 100);
    if (!code) errors.campusCode = 'Enter a campus code, e.g. MAIN or NORTH.';
    if (!name) errors.campusName = 'Enter the campus name, e.g. Main campus.';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return { ok: false };
    return { ok: true, payload: { code, name, city: city || null } };
  }

  function validateYear():
    | { ok: true; payload: { name: string; startsOn: string; endsOn: string } }
    | { ok: false } {
    const errors: Record<string, string> = {};
    const name = sanitizeText(yearName, 100);
    if (!name) errors.yearName = 'Enter a year label, e.g. 2026/2027.';
    if (!ISO_DATE_PATTERN.test(startsOn)) {
      errors.startsOn = 'Pick a valid start date.';
    }
    if (!ISO_DATE_PATTERN.test(endsOn)) {
      errors.endsOn = 'Pick a valid end date.';
    }
    if (ISO_DATE_PATTERN.test(startsOn) && ISO_DATE_PATTERN.test(endsOn) && startsOn >= endsOn) {
      errors.endsOn = 'End date must be after the start date.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return { ok: false };
    return { ok: true, payload: { name, startsOn, endsOn } };
  }

  function goNext() {
    const next = WIZARD_STEPS[currentIndex + 1];
    if (next) goTo(next.id);
  }

  function goBack() {
    const prev = WIZARD_STEPS[currentIndex - 1];
    if (prev) goTo(prev.id);
  }

  async function onSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    clearFlash();
    const checked = validateProfile();
    if (!checked.ok) {
      setError('Fix the highlighted fields before saving.');
      return;
    }
    setBusy(true);
    try {
      const res = await browserApi('/school/profile', {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify(checked.payload),
      });
      if (!res.ok) {
        setError('Profile was not saved. Check the fields and your permissions.');
        return;
      }
      const data = (await res.json()) as { profile: Profile };
      setProfile(data.profile);
      setMessage('Profile saved.');
      await refreshSetup();
      router.refresh();
      goNext();
    } catch {
      setError('Profile was not saved. Network or server error.');
    } finally {
      setBusy(false);
    }
  }

  async function onAddYear(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    clearFlash();
    const checked = validateYear();
    if (!checked.ok) {
      setError('Fix the highlighted fields before creating the year.');
      return;
    }
    setBusy(true);
    try {
      const res = await browserApi('/school/academic-years', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify(checked.payload),
      });
      if (!res.ok) {
        setError('Academic year was not created.');
        return;
      }
      setMessage('Academic year created.');
      await refreshSetup();
      router.refresh();
      goNext();
    } catch {
      setError('Academic year was not created.');
    } finally {
      setBusy(false);
    }
  }

  async function onAddCampus(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    clearFlash();
    const checked = validateCampus();
    if (!checked.ok) {
      setError('Fix the highlighted fields before adding a campus.');
      return;
    }
    setBusy(true);
    try {
      const res = await browserApi('/school/campuses', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify(checked.payload),
      });
      if (!res.ok) {
        setError('Campus was not created. Check code uniqueness and permissions.');
        return;
      }
      setCampusCode('');
      setCampusName('');
      setCampusCity('');
      setMessage('Campus created.');
      await refreshCampuses();
      await refreshSetup();
      router.refresh();
    } catch {
      setError('Campus was not created.');
    } finally {
      setBusy(false);
    }
  }

  async function onSetDefaultCampus(campusId: string) {
    if (!canEdit) return;
    setBusy(true);
    clearFlash();
    try {
      const res = await browserApi(`/school/campuses/${campusId}/default`, {
        method: 'POST',
        csrf: true,
        body: '{}',
      });
      if (!res.ok) {
        setError('Could not set default campus.');
        return;
      }
      setMessage('Default campus updated.');
      await refreshCampuses();
      await refreshSetup();
      router.refresh();
    } catch {
      setError('Could not set default campus.');
    } finally {
      setBusy(false);
    }
  }

  async function onToggleCampusStatus(campusId: string, status: string) {
    if (!canEdit) return;
    setBusy(true);
    clearFlash();
    try {
      const next = status === 'active' ? 'inactive' : 'active';
      const res = await browserApi(`/school/campuses/${campusId}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) {
        setError('Campus status was not updated. Default campuses cannot be deactivated.');
        return;
      }
      setMessage(`Campus marked ${next}.`);
      await refreshCampuses();
      await refreshSetup();
      router.refresh();
    } catch {
      setError('Campus status was not updated.');
    } finally {
      setBusy(false);
    }
  }

  const activeMeta = WIZARD_STEPS[currentIndex];
  const stepChecklistCode = STEP_CHECKLIST_CODE[step];
  const stepChecklistItem = stepChecklistCode
    ? checklist.find((c) => c.code === stepChecklistCode)
    : undefined;
  const overviewWorst = worstOpenUrgency(
    checklist.filter((c) => c.requiredForPilot || c.status !== 'complete'),
  );
  const doneWorst = worstOpenUrgency(checklist);

  return (
    <div className="ms-wiz">
      <div className="ms-wiz-progress" aria-hidden="true">
        <div className="ms-wiz-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      <ol className="ms-wiz-steps" aria-label="Setup steps">
        {WIZARD_STEPS.map((s, i) => {
          const state =
            i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'upcoming';
          const code = STEP_CHECKLIST_CODE[s.id];
          const linked = code ? checklist.find((c) => c.code === code) : undefined;
          const stepUrgency =
            linked && linked.status !== 'complete' ? linked.urgency : undefined;
          return (
            <li key={s.id} data-state={state} data-urgency={stepUrgency}>
              <button
                type="button"
                className="ms-wiz-step-btn"
                aria-current={state === 'current' ? 'step' : undefined}
                onClick={() => goTo(s.id)}
              >
                <span className="ms-wiz-step-num" aria-hidden="true">
                  {i < currentIndex ? '✓' : i + 1}
                </span>
                <span className="ms-wiz-step-label">{s.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <header className="ms-wiz-head">
        <p className="ms-wiz-kicker">
          Step {currentIndex + 1} of {WIZARD_STEPS.length}
        </p>
        <h2>{activeMeta.label}</h2>
        <p>{activeMeta.hint}</p>
      </header>

      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}
      {!canEdit ? <Alert>Only school administrators can edit setup. You can still browse steps.</Alert> : null}

      <div className="ms-wiz-panel" role="region" aria-labelledby={`${formId}-step-title`}>
        <h3 id={`${formId}-step-title`} className="ms-sr-only">
          {activeMeta.label}
        </h3>

        {step === 'overview' ? (
          <div className="ms-wiz-body">
            <p className="ms-wiz-lead">
              Progress is derived from persisted school data (SETUP-01). Incomplete steps stay
              incomplete until the server confirms the underlying records.
            </p>
            {overviewWorst ? (
              <StepUrgencyAlert
                urgency={overviewWorst}
                label={
                  overviewWorst === 'red'
                    ? 'Some stages are overdue — finish required setup now.'
                    : overviewWorst === 'orange'
                      ? 'Some stages are due soon — finish them this week.'
                      : 'Setup is on track — complete remaining stages soon.'
                }
              />
            ) : (
              <StepUrgencyAlert
                urgency="green"
                label="All listed stages are complete — no action needed."
              />
            )}
            <p className="ms-wiz-stat">
              {requiredLeft === 0
                ? 'All pilot-required checklist items are complete.'
                : `${requiredLeft} pilot-required item${requiredLeft === 1 ? '' : 's'} still open.`}
            </p>
            <p className="ms-wiz-muted">
              Colour key: green = on track · orange = due soon · red = overdue.
            </p>
            <ul className="ms-wiz-checklist">
              {checklist.map((item) => (
                <li key={item.code} data-urgency={checklistUrgency(item)}>
                  <div className="ms-wiz-check-top">
                    <strong>{item.title}</strong>
                    <span className="ms-wiz-check-badge" data-urgency={checklistUrgency(item)}>
                      {item.status === 'complete' ? 'done' : item.urgency}
                    </span>
                  </div>
                  <span>
                    {item.detail}
                    {item.requiredForPilot ? ' · required for pilot' : ''}
                  </span>
                  {item.status !== 'complete' ? (
                    <span className="ms-urgency-line" data-urgency={item.urgency}>
                      {item.urgencyLabel}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {step === 'profile' ? (
          <form className="ms-wiz-body" onSubmit={onSaveProfile} noValidate>
            {stepChecklistItem &&
            stepChecklistItem.status !== 'complete' &&
            stepChecklistItem.urgencyLabel ? (
              <StepUrgencyAlert
                urgency={stepChecklistItem.urgency}
                label={stepChecklistItem.urgencyLabel}
              />
            ) : null}
            <TextField
              id={`${formId}-display`}
              label="Display name"
              required
              maxLength={200}
              placeholder="Victory Schools"
              hint="Public name shown on screens and documents (max 200 characters)."
              error={fieldErrors.displayName}
              value={profile.displayName}
              disabled={!canEdit || busy}
              onChange={(e) => setProfile({ ...profile, displayName: e.target.value })}
            />
            <TextField
              id={`${formId}-code`}
              label="School code"
              required
              maxLength={32}
              placeholder="VSS"
              autoCapitalize="characters"
              hint="Short internal ID for this school (receipts, exports, admin reference) — not the login web address. Letters, numbers, hyphens; e.g. VSS."
              error={fieldErrors.schoolCode}
              value={profile.schoolCode ?? ''}
              disabled={!canEdit || busy}
              onChange={(e) => setProfile({ ...profile, schoolCode: e.target.value || null })}
            />
            <TextField
              id={`${formId}-phone`}
              label="Phone"
              type="tel"
              maxLength={40}
              placeholder="+234 801 234 5678"
              hint="Main school contact number. Provide phone or email (or both)."
              error={fieldErrors.phone}
              value={profile.phone ?? ''}
              disabled={!canEdit || busy}
              onChange={(e) => setProfile({ ...profile, phone: e.target.value || null })}
            />
            <TextField
              id={`${formId}-email`}
              label="Contact email"
              type="email"
              maxLength={254}
              placeholder="office@victoryschools.ng"
              hint="School contact email for admin use (not used as a login ID by itself)."
              error={fieldErrors.email}
              value={profile.email ?? ''}
              disabled={!canEdit || busy}
              onChange={(e) => setProfile({ ...profile, email: e.target.value || null })}
            />
            <TextField
              id={`${formId}-city`}
              label="City"
              maxLength={100}
              placeholder="Lagos"
              hint="City or town for the school’s primary address (optional)."
              error={fieldErrors.city}
              value={profile.city ?? ''}
              disabled={!canEdit || busy}
              onChange={(e) => setProfile({ ...profile, city: e.target.value || null })}
            />
            {canEdit ? (
              <p className="ms-wiz-inline-hint">Saving advances to campuses when successful.</p>
            ) : null}
            {canEdit ? (
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save and continue'}
              </Button>
            ) : null}
          </form>
        ) : null}

        {step === 'campuses' ? (
          <div className="ms-wiz-body">
            {stepChecklistItem &&
            stepChecklistItem.status !== 'complete' &&
            stepChecklistItem.urgencyLabel ? (
              <StepUrgencyAlert
                urgency={stepChecklistItem.urgency}
                label={stepChecklistItem.urgencyLabel}
              />
            ) : null}
            <p className="ms-wiz-lead">
              Single-campus schools keep the default Main campus. Multi-campus schools add more
              locations here. Classes and arms attach to a campus.
            </p>
            {campuses.length === 0 ? (
              <p className="ms-wiz-muted">No campuses loaded yet.</p>
            ) : (
              <ul className="ms-wiz-campus-list">
                {campuses.map((c) => (
                  <li key={c.id}>
                    <div>
                      <strong>{c.name}</strong>
                      <span>
                        {c.code} · {c.status}
                        {c.isDefault ? ' · default' : ''}
                        {c.city ? ` · ${c.city}` : ''}
                      </span>
                    </div>
                    <div className="ms-wiz-campus-actions">
                      {canEdit && !c.isDefault ? (
                        <button
                          type="button"
                          className="ms-linkish"
                          disabled={busy}
                          onClick={() => void onSetDefaultCampus(c.id)}
                        >
                          Make default
                        </button>
                      ) : null}
                      {canEdit ? (
                        <button
                          type="button"
                          className="ms-linkish"
                          disabled={busy || c.isDefault}
                          onClick={() => void onToggleCampusStatus(c.id, c.status)}
                        >
                          {c.status === 'active' ? 'Deactivate' : 'Activate'}
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {canEdit ? (
              <form onSubmit={onAddCampus} className="ms-wiz-subform" noValidate>
                <h4>Add campus</h4>
                <TextField
                  id={`${formId}-campus-code`}
                  label="Campus code"
                  value={campusCode}
                  disabled={busy}
                  onChange={(e) => setCampusCode(e.target.value)}
                  required
                  maxLength={32}
                  placeholder="MAIN"
                  autoCapitalize="characters"
                  hint="Unique short code for this location (stored uppercase), e.g. MAIN or NORTH."
                  error={fieldErrors.campusCode}
                />
                <TextField
                  id={`${formId}-campus-name`}
                  label="Campus name"
                  value={campusName}
                  disabled={busy}
                  onChange={(e) => setCampusName(e.target.value)}
                  required
                  maxLength={120}
                  placeholder="Main campus"
                  hint="Human-readable campus name (max 120 characters)."
                  error={fieldErrors.campusName}
                />
                <TextField
                  id={`${formId}-campus-city`}
                  label="City"
                  value={campusCity}
                  disabled={busy}
                  onChange={(e) => setCampusCity(e.target.value)}
                  maxLength={100}
                  placeholder="Abuja"
                  hint="Optional city for this campus address."
                  error={fieldErrors.campusCity}
                />
                <Button type="submit" disabled={busy}>
                  Add campus
                </Button>
              </form>
            ) : null}
          </div>
        ) : null}

        {step === 'year' ? (
          canEdit ? (
            <form className="ms-wiz-body" onSubmit={onAddYear} noValidate>
              {stepChecklistItem &&
              stepChecklistItem.status !== 'complete' &&
              stepChecklistItem.urgencyLabel ? (
                <StepUrgencyAlert
                  urgency={stepChecklistItem.urgency}
                  label={stepChecklistItem.urgencyLabel}
                />
              ) : null}
              <p className="ms-wiz-lead">
                Create at least one academic year so terms, classes and attendance have a calendar to
                attach to.
              </p>
              <TextField
                id={`${formId}-year-name`}
                label="Name"
                value={yearName}
                disabled={busy}
                onChange={(e) => setYearName(e.target.value)}
                required
                maxLength={100}
                placeholder="2026/2027"
                hint="Label for the school year calendar (max 100 characters)."
                error={fieldErrors.yearName}
              />
              <TextField
                id={`${formId}-starts`}
                label="Starts on"
                type="date"
                value={startsOn}
                disabled={busy}
                onChange={(e) => setStartsOn(e.target.value)}
                required
                hint="First day of the academic year (YYYY-MM-DD)."
                error={fieldErrors.startsOn}
              />
              <TextField
                id={`${formId}-ends`}
                label="Ends on"
                type="date"
                value={endsOn}
                disabled={busy}
                onChange={(e) => setEndsOn(e.target.value)}
                required
                hint="Last day of the academic year — must be after the start date."
                error={fieldErrors.endsOn}
              />
              <Button type="submit" disabled={busy}>
                {busy ? 'Creating…' : 'Create and continue'}
              </Button>
            </form>
          ) : (
            <div className="ms-wiz-body">
              {stepChecklistItem &&
              stepChecklistItem.status !== 'complete' &&
              stepChecklistItem.urgencyLabel ? (
                <StepUrgencyAlert
                  urgency={stepChecklistItem.urgency}
                  label={stepChecklistItem.urgencyLabel}
                />
              ) : null}
              <Alert>Only school administrators can create an academic year.</Alert>
            </div>
          )
        ) : null}

        {step === 'done' ? (
          <div className="ms-wiz-body">
            {requiredLeft > 0 ? (
              <StepUrgencyAlert
                urgency={doneWorst ?? 'orange'}
                label={`Setup cannot be approved yet — ${requiredLeft} required stage${requiredLeft === 1 ? '' : 's'} still incomplete. Skipping steps is fine; finishing is not until profile, campuses and academic year are done.`}
              />
            ) : (
              <StepUrgencyAlert
                urgency="green"
                label="Required setup is complete. You can continue into day-to-day modules."
              />
            )}
            <p className="ms-wiz-lead">
              {requiredLeft > 0
                ? 'Completion is blocked until every pilot-required stage is saved on the server. Staff directory remains optional.'
                : 'Core setup is approved from live data. Checklist items still update when records change.'}
            </p>
            <ul className="ms-wiz-checklist ms-wiz-checklist--compact">
              {checklist.map((item) => (
                <li key={item.code} data-urgency={checklistUrgency(item)}>
                  <div className="ms-wiz-check-top">
                    <strong>{item.title}</strong>
                    <span className="ms-wiz-check-badge" data-urgency={checklistUrgency(item)}>
                      {item.status === 'complete' ? 'done' : item.urgency}
                    </span>
                  </div>
                  {item.status !== 'complete' ? (
                    <span className="ms-urgency-line" data-urgency={item.urgency}>
                      {item.urgencyLabel}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="ms-wiz-finish-links">
              {requiredLeft > 0 ? (
                <>
                  {checklist
                    .filter((c) => c.requiredForPilot && c.status !== 'complete')
                    .map((item) => {
                      const href =
                        item.code === 'school_profile'
                          ? '?step=profile'
                          : item.code === 'campus'
                            ? '?step=campuses'
                            : item.code === 'academic_year'
                              ? '?step=year'
                              : '?step=overview';
                      return (
                        <a
                          key={item.code}
                          className="ms-cc-page-btn ms-cc-page-btn--primary"
                          href={href}
                          onClick={(e) => {
                            e.preventDefault();
                            goTo(
                              item.code === 'school_profile'
                                ? 'profile'
                                : item.code === 'campus'
                                  ? 'campuses'
                                  : item.code === 'academic_year'
                                    ? 'year'
                                    : 'overview',
                            );
                          }}
                        >
                          Complete {item.title}
                        </a>
                      );
                    })}
                  <a className="ms-cc-page-btn" href="/app">
                    Home
                  </a>
                </>
              ) : (
                <>
                  <a className="ms-cc-page-btn ms-cc-page-btn--primary" href="/app/academics">
                    Academics
                  </a>
                  <a className="ms-cc-page-btn" href="/app/students">
                    Students
                  </a>
                  <a className="ms-cc-page-btn" href="/app">
                    Home
                  </a>
                </>
              )}
            </div>
          </div>
        ) : null}
      </div>

      <footer className="ms-wiz-footer">
        <button
          type="button"
          className="ms-cc-page-btn"
          disabled={currentIndex === 0 || busy}
          onClick={goBack}
        >
          Back
        </button>
        <div className="ms-wiz-footer-right">
          {step !== 'done' && step !== 'profile' && step !== 'year' ? (
            <Button type="button" disabled={busy} onClick={goNext}>
              Continue
            </Button>
          ) : null}
          {step === 'profile' && !canEdit ? (
            <Button type="button" disabled={busy} onClick={goNext}>
              Continue
            </Button>
          ) : null}
          {step === 'year' && !canEdit ? (
            <Button type="button" disabled={busy} onClick={goNext}>
              Continue
            </Button>
          ) : null}
          {step === 'year' && canEdit ? (
            <button type="button" className="ms-linkish" disabled={busy} onClick={goNext}>
              Skip for now
            </button>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
