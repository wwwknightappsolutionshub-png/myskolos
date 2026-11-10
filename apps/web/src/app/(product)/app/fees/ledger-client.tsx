'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashBoard } from '@/components/dash/DashLayout';
import { FinanceDashboard, type HubSnapshot } from './finance-dashboard';

type Tab =
  | 'hub'
  | 'invoices'
  | 'charges'
  | 'debtors'
  | 'catalog'
  | 'discounts'
  | 'expenses'
  | 'journals'
  | 'chart'
  | 'periods'
  | 'cashbook';

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}₦${Math.floor(abs / 100).toLocaleString()}.${String(abs % 100).padStart(2, '0')}`;
}

function nairaToKobo(raw: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(raw.trim())) return null;
  const [whole, frac = ''] = raw.trim().split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

type Hub = HubSnapshot;

const EMPTY_HUB: HubSnapshot = {
  termName: '',
  startsOn: null,
  endsOn: null,
  invoicedKobo: 0,
  collectedKobo: 0,
  outstandingKobo: 0,
  expensesKobo: 0,
  netPositionKobo: 0,
  collectionRatePercent: 0,
  debtorCount: 0,
  invoiceCount: 0,
  unpaidInvoiceCount: 0,
  billingWeek: 1,
  billingWeekCount: 16,
  weeks: [],
  byClass: [],
};

function SelectOne({
  label,
  value,
  onChange,
  options,
  id,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ id: string; label: string }>;
  id?: string;
}) {
  return (
    <label>
      {label}
      <select
        id={id}
        className="ms-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Select One</option>
        {options.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}

type PickedStudent = {
  id: string;
  givenName: string;
  familyName: string;
  admissionNumber?: string;
};

function pickedStudentLabel(s: PickedStudent): string {
  return `${s.familyName}, ${s.givenName}${s.admissionNumber ? ` (${s.admissionNumber})` : ''}`;
}

function DiscountStudentPicker({
  id,
  value,
  onChange,
  wide,
  classGroupId,
}: {
  id: string;
  value: PickedStudent | null;
  onChange: (student: PickedStudent | null) => void;
  wide?: boolean;
  classGroupId?: string;
}) {
  const [q, setQ] = useState(value ? pickedStudentLabel(value) : '');
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<PickedStudent[]>([]);
  const [roster, setRoster] = useState<PickedStudent[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    setQ(value ? pickedStudentLabel(value) : '');
  }, [value]);

  useEffect(() => {
    if (!classGroupId) {
      setRoster([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      setSearching(true);
      const res = await browserApi(
        `/students?status=active&classGroupId=${encodeURIComponent(classGroupId)}&limit=100&sort=name`,
        { method: 'GET', csrf: false },
      );
      if (cancelled) return;
      setSearching(false);
      if (!res.ok) {
        setRoster([]);
        return;
      }
      const data = (await res.json()) as { students?: PickedStudent[] };
      setRoster(data.students ?? []);
    })();
    return () => {
      cancelled = true;
    };
  }, [classGroupId]);

  const classFiltered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term || (value && term === pickedStudentLabel(value).toLowerCase())) return roster;
    return roster.filter((s) => {
      const hay = `${s.familyName} ${s.givenName} ${s.admissionNumber ?? ''}`.toLowerCase();
      return hay.includes(term);
    });
  }, [roster, q, value]);

  useEffect(() => {
    if (classGroupId) {
      setHits(classFiltered);
      return;
    }
    const term = q.trim();
    if (value && term === pickedStudentLabel(value)) {
      setHits([]);
      return;
    }
    if (term.length < 1) {
      setHits([]);
      return;
    }
    const handle = window.setTimeout(() => {
      void (async () => {
        setSearching(true);
        const res = await browserApi(
          `/students?q=${encodeURIComponent(term)}&status=active&limit=25&sort=name`,
          { method: 'GET', csrf: false },
        );
        if (!res.ok) {
          setSearching(false);
          setHits([]);
          return;
        }
        const data = (await res.json()) as { students?: PickedStudent[] };
        setHits(data.students ?? []);
        setSearching(false);
        setOpen(true);
      })();
    }, 250);
    return () => window.clearTimeout(handle);
  }, [q, value, classGroupId, classFiltered]);

  return (
    <div className={`ms-led-student-pick${wide ? ' ms-led-student-pick--wide' : ''}`}>
      <label htmlFor={id}>Student</label>
      <div className={wide ? 'ms-led-student-search' : undefined}>
        {wide ? (
          <svg className="ms-led-student-search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
            <path
              d="M16.2 16.2L21 21"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        ) : null}
        <input
          id={id}
          className="ms-input"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && hits.length > 0}
          aria-controls={`${id}-list`}
          placeholder="Name or admission number"
          autoComplete="off"
          value={q}
          onChange={(e) => {
            const next = e.target.value;
            setQ(next);
            setOpen(true);
            if (value) onChange(null);
          }}
          onFocus={() => {
            if (classGroupId || hits.length > 0) setOpen(true);
          }}
          onBlur={() => {
            window.setTimeout(() => setOpen(false), 150);
          }}
        />
      </div>
      {open && (classGroupId || (q.trim().length >= 1 && !(value && q.trim() === pickedStudentLabel(value)))) ? (
        <div id={`${id}-list`} className="ms-led-suggest" role="listbox">
          {searching && hits.length === 0 ? (
            <p className="ms-led-suggest-empty">Searching…</p>
          ) : hits.length === 0 ? (
            <p className="ms-led-suggest-empty">
              {classGroupId ? 'No students in this class' : 'No active student matches'}
            </p>
          ) : (
            hits.map((s) => (
              <button
                key={s.id}
                type="button"
                role="option"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(s);
                  setQ(pickedStudentLabel(s));
                  setHits([]);
                  setOpen(false);
                }}
              >
                {pickedStudentLabel(s)}
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

export function LedgerClient({
  years,
  terms,
  classes,
  gradeLevels,
  students: _roster,
  roles,
  accountId,
  initialTab,
}: {
  years: Array<{ id: string; name: string; isCurrent?: boolean }>;
  terms: Array<{ id: string; name: string; academicYearId: string; isCurrent?: boolean }>;
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  gradeLevels: Array<{ id: string; displayName: string }>;
  students: Array<{ id: string; givenName: string; familyName: string; admissionNumber?: string }>;
  roles: string[];
  accountId: string;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab ?? 'hub');
  const [yearId, setYearId] = useState('');
  const matchingTerms = useMemo(
    () => terms.filter((t) => t.academicYearId === yearId),
    [terms, yearId],
  );
  const matchingClasses = useMemo(
    () => classes.filter((c) => c.academicYearId === yearId),
    [classes, yearId],
  );
  const [termId, setTermId] = useState('');
  const [classId, setClassId] = useState('');
  useEffect(() => {
    if (!yearId) {
      setTermId('');
      setClassId('');
      return;
    }
    if (termId && !matchingTerms.some((t) => t.id === termId)) setTermId('');
    if (classId && !matchingClasses.some((c) => c.id === classId)) setClassId('');
  }, [yearId, matchingTerms, matchingClasses, termId, classId]);

  const [hub, setHub] = useState<Hub | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dueOn, setDueOn] = useState('');
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [invoiceQuery, setInvoiceQuery] = useState('');
  const [categories, setCategories] = useState<Array<{ id: string; name: string; itemCount: number }>>(
    [],
  );
  const [categoryId, setCategoryId] = useState('');
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [charges, setCharges] = useState<Array<Record<string, unknown>>>([]);
  const [debtors, setDebtors] = useState<Array<Record<string, unknown>>>([]);
  const [expenses, setExpenses] = useState<Array<Record<string, unknown>>>([]);
  const [expenseCats, setExpenseCats] = useState<Array<{ id: string; name: string }>>([]);
  const [discountStudent, setDiscountStudent] = useState<PickedStudent | null>(null);
  const [discountClassId, setDiscountClassId] = useState('');
  const studentId = discountStudent?.id ?? '';
  const [discountAssignOpen, setDiscountAssignOpen] = useState(false);
  const [expenseAddOpen, setExpenseAddOpen] = useState(false);
  const [paymentAddOpen, setPaymentAddOpen] = useState(false);
  useEffect(() => {
    if (discountClassId && !matchingClasses.some((c) => c.id === discountClassId)) {
      setDiscountClassId('');
      setDiscountStudent(null);
      setDiscountAssignOpen(false);
    }
  }, [matchingClasses, discountClassId]);
  const [rules, setRules] = useState<Array<Record<string, unknown>>>([]);
  const [journals, setJournals] = useState<Array<Record<string, unknown>>>([]);
  const [chartAccounts, setChartAccounts] = useState<
    Array<{
      id: string;
      code: string;
      name: string;
      type: string;
      parentId: string | null;
      active: boolean;
      system: boolean;
      depth: number;
      postedLineCount: number;
    }>
  >([]);
  const [chartCode, setChartCode] = useState('');
  const [chartName, setChartName] = useState('');
  const [chartType, setChartType] = useState('expense');
  const [chartParentId, setChartParentId] = useState('');
  const [periods, setPeriods] = useState<
    Array<{
      academicTermId: string;
      termName: string;
      yearName: string;
      startsOn: string;
      endsOn: string;
      status: string;
    }>
  >([]);
  const [trialRows, setTrialRows] = useState<
    Array<{ accountCode: string; accountName: string; debitKobo: number; creditKobo: number; netKobo: number }>
  >([]);
  const [trialTotals, setTrialTotals] = useState({ debitKobo: 0, creditKobo: 0 });
  const [reopenReason, setReopenReason] = useState('');
  const [cashbooks, setCashbooks] = useState<
    Array<{
      id: string;
      statementRef: string;
      statementClosingKobo: number;
      bookClosingKobo: number;
      differenceKobo: number;
      status: string;
    }>
  >([]);
  const [statementRef, setStatementRef] = useState('');
  const [statementKobo, setStatementKobo] = useState('0');
  const [reviewNote, setReviewNote] = useState('');
  const [preview, setPreview] = useState<{
    className: string;
    termName: string;
    dueOn: string;
    items: Array<{ name: string; amountKobo: number }>;
    grossKobo: number;
    wouldCreate: number;
    wouldSkip: number;
    pendingChargeCount: number;
    students: Array<{
      studentId: string;
      studentName: string;
      alreadyInvoiced: boolean;
      grossKobo: number;
      discountKobo: number;
      totalKobo: number;
      discountReason: string | null;
      pendingChargesKobo: number;
    }>;
  } | null>(null);

  async function loadHub() {
    if (!yearId || !termId) {
      setHub(null);
      return;
    }
    const qs = `academicYearId=${encodeURIComponent(yearId)}&academicTermId=${encodeURIComponent(termId)}`;
    let res = await browserApi(`/ledger/hub?${qs}`, { method: 'GET', csrf: false });
    if (!res.ok && (res.status === 404 || res.status === 405)) {
      res = await browserApi(`/fees/hub?${qs}`, { method: 'GET', csrf: false });
    }
    if (!res.ok) {
      let detail = 'Could not load finance dashboard';
      try {
        const data = (await res.json()) as { code?: string; message?: string };
        if (data.code && data.code !== 'Not Found') detail = data.message ?? data.code;
        else if (data.message && !data.message.startsWith('Cannot GET')) detail = data.message;
      } catch {
        /* keep default */
      }
      setError(detail);
      setHub(null);
      return;
    }
    const data = (await res.json()) as { hub: Hub };
    setError(null);
    setHub({
      ...EMPTY_HUB,
      ...data.hub,
    });
  }

  useEffect(() => {
    void loadHub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yearId, termId]);

  const tabs: Array<{ id: Tab; label: string; purpose: string }> = [
    {
      id: 'hub',
      label: 'Accounts Hub',
      purpose: 'Collections, catalog, extras, expenses and journals for the selected year and term.',
    },
    {
      id: 'invoices',
      label: 'Invoices',
      purpose: 'Frozen at issue. Open a row to record settlement, void, or view lines.',
    },
    {
      id: 'charges',
      label: 'Charges',
      purpose:
        "Amounts a student owes on top of the fee catalog, such as transport or an excursion. A charge waits until an invoice carries it: the student's term invoice when it is generated or, if that has already gone out, a supplementary invoice.",
    },
    {
      id: 'debtors',
      label: 'Defaulters',
      purpose: 'Staff-only risk bands. Families never see these labels.',
    },
    {
      id: 'catalog',
      label: 'Fee catalog',
      purpose: 'Reusable items billed on the term invoice. Leave scope blank for school-wide.',
    },
    {
      id: 'discounts',
      label: 'Discounts',
      purpose:
        'School admin assignment is approved and waits for accounts to apply. Accounts assignment waits for school admin to approve before it applies.',
    },
    {
      id: 'expenses',
      label: 'Expenses',
      purpose:
        'Outgoings wait for the counterpart to approve: school admin raises to accounts, accounts raises to school admin. Approved amounts enter net position.',
    },
    {
      id: 'journals',
      label: 'Journals',
      purpose: 'School-local memo journals in integer kobo. Not a bank, not IFRS, not Paystack.',
    },
    {
      id: 'chart',
      label: 'Chart of accounts',
      purpose:
        'School-local ledger codes journals post to. Not IFRS, not a bank, and not a statutory chart.',
    },
    {
      id: 'periods',
      label: 'Period close',
      purpose: 'Lock a term so new journals cannot post in that date range. Trial balance is school-local kobo, not IFRS.',
    },
    {
      id: 'cashbook',
      label: 'Cashbook',
      purpose: 'Match staff-recorded cash (code 1000) to a statement total. A different person reviews. Not a bank feed.',
    },
  ];
  const activeTab = tabs.find((t) => t.id === tab) ?? tabs[0]!;

  async function previewGenerate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi('/ledger/generate/preview', {
      method: 'POST',
      body: JSON.stringify({
        academicYearId: yearId,
        academicTermId: termId,
        classGroupId: classId,
        dueOn: dueOn || null,
      }),
    });
    const data = (await res.json()) as { code?: string; preview?: typeof preview };
    setBusy(false);
    if (!res.ok) {
      setError(data.code ?? 'Preview failed');
      return;
    }
    setPreview(data.preview ?? null);
  }

  async function generate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi('/ledger/generate', {
      method: 'POST',
      body: JSON.stringify({
        academicYearId: yearId,
        academicTermId: termId,
        classGroupId: classId,
        dueOn: dueOn || null,
      }),
    });
    const data = (await res.json()) as { code?: string; invoices?: unknown[]; outcomes?: unknown[] };
    setBusy(false);
    if (!res.ok) {
      setError(data.code ?? 'Generate failed');
      return;
    }
    setMessage(
      `Generated ${(data.invoices ?? []).length} invoice(s). Existing term invoices were skipped.`,
    );
    await loadHub();
    await loadInvoices();
    setPreview(null);
  }

  async function loadJournals() {
    const res = await browserApi('/ledger/journals', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { journals: Array<Record<string, unknown>> };
    setJournals(data.journals);
  }

  async function loadChart() {
    const res = await browserApi('/accounting/chart', { method: 'GET', csrf: false });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(data.message ?? data.code ?? 'Unable to load chart of accounts.');
      return;
    }
    const data = (await res.json()) as { accounts: typeof chartAccounts };
    setChartAccounts(data.accounts);
  }

  async function loadPeriods() {
    const res = await browserApi('/accounting/periods', { method: 'GET', csrf: false });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(data.message ?? data.code ?? 'Unable to load periods.');
      return;
    }
    const data = (await res.json()) as { periods: typeof periods };
    setPeriods(data.periods);
  }

  async function loadTrial() {
    if (!termId) {
      setTrialRows([]);
      return;
    }
    const res = await browserApi(
      `/accounting/trial-balance?academicTermId=${encodeURIComponent(termId)}`,
      { method: 'GET', csrf: false },
    );
    if (!res.ok) {
      setTrialRows([]);
      return;
    }
    const data = (await res.json()) as {
      trial: { rows: typeof trialRows; debitKobo: number; creditKobo: number };
    };
    setTrialRows(data.trial.rows);
    setTrialTotals({ debitKobo: data.trial.debitKobo, creditKobo: data.trial.creditKobo });
  }

  async function loadCashbook() {
    const qs = termId ? `?academicTermId=${encodeURIComponent(termId)}` : '';
    const res = await browserApi(`/accounting/cashbook${qs}`, { method: 'GET', csrf: false });
    if (!res.ok) {
      setCashbooks([]);
      return;
    }
    const data = (await res.json()) as { reconciliations: typeof cashbooks };
    setCashbooks(data.reconciliations);
  }

  async function createChartAccount(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi('/accounting/chart', {
      method: 'POST',
      csrf: true,
      body: JSON.stringify({
        code: chartCode,
        name: chartName,
        type: chartType,
        parentId: chartParentId || null,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Account was not created.');
      return;
    }
    setMessage('Account saved on this school chart.');
    setChartCode('');
    setChartName('');
    await loadChart();
  }

  async function toggleChartActive(id: string, active: boolean) {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(
      `/accounting/chart/${id}/${active ? 'activate' : 'deactivate'}`,
      { method: 'POST', csrf: true, body: '{}' },
    );
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Account status was not changed.');
      return;
    }
    setMessage(active ? 'Account is active again.' : 'Account deactivated. Posted journals are unchanged.');
    await loadChart();
  }

  async function loadInvoices() {
    if (!termId) {
      setInvoices([]);
      return;
    }
    const qs = new URLSearchParams();
    qs.set('academicTermId', termId);
    if (classId) qs.set('classGroupId', classId);
    const res = await browserApi(`/fees/invoices?${qs.toString()}`, { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { invoices: Array<Record<string, unknown>> };
    setInvoices(data.invoices);
  }

  async function loadCatalog() {
    const res = await browserApi('/ledger/categories', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { categories: Array<{ id: string; name: string; itemCount: number }> };
    setCategories(data.categories);
  }

  async function loadItems(id: string) {
    if (!id) return;
    const res = await browserApi(`/ledger/categories/${id}/items`, { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { items: Array<Record<string, unknown>> };
    setItems(data.items);
  }

  async function loadCharges() {
    if (!termId || !classId) return;
    const res = await browserApi(
      `/ledger/charges?academicTermId=${termId}&classGroupId=${classId}`,
      { method: 'GET', csrf: false },
    );
    if (!res.ok) return;
    const data = (await res.json()) as { charges: Array<Record<string, unknown>> };
    setCharges(data.charges);
  }

  async function loadDebtors() {
    if (!yearId || !termId) {
      setDebtors([]);
      return;
    }
    const res = await browserApi(
      `/ledger/debtors?academicYearId=${yearId}&academicTermId=${termId}`,
      { method: 'GET', csrf: false },
    );
    if (!res.ok) return;
    const data = (await res.json()) as { debtors: Array<Record<string, unknown>> };
    setDebtors(data.debtors);
  }

  async function loadExpenses() {
    const [c, e] = await Promise.all([
      browserApi('/ledger/expense-categories', { method: 'GET', csrf: false }),
      browserApi('/ledger/expenses', { method: 'GET', csrf: false }),
    ]);
    if (c.ok) {
      const data = (await c.json()) as { categories: Array<{ id: string; name: string }> };
      setExpenseCats(data.categories);
    }
    if (e.ok) {
      const data = (await e.json()) as { expenses: Array<Record<string, unknown>> };
      setExpenses(data.expenses);
    }
  }

  async function loadRules() {
    if (!studentId) {
      setRules([]);
      return;
    }
    const res = await browserApi(`/ledger/discount-rules?studentId=${studentId}`, {
      method: 'GET',
      csrf: false,
    });
    if (!res.ok) {
      setRules([]);
      return;
    }
    const data = (await res.json()) as { rules: Array<Record<string, unknown>> };
    setRules(data.rules);
  }

  useEffect(() => {
    if (tab === 'invoices') void loadInvoices();
    if (tab === 'catalog') void loadCatalog();
    if (tab === 'charges') void loadCharges();
    if (tab === 'debtors') void loadDebtors();
    if (tab === 'expenses') void loadExpenses();
    if (tab === 'discounts') void loadRules();
    if (tab === 'journals') void loadJournals();
    if (tab === 'chart') void loadChart();
    if (tab === 'periods') {
      void loadPeriods();
      void loadTrial();
    }
    if (tab === 'cashbook') void loadCashbook();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, yearId, termId, classId, studentId]);

  useEffect(() => {
    if (categoryId) void loadItems(categoryId);
  }, [categoryId]);

  async function remind() {
    setBusy(true);
    setError(null);
    const res = await browserApi('/ledger/reminders/batch', {
      method: 'POST',
      body: JSON.stringify({ academicYearId: yearId, academicTermId: termId }),
    });
    const data = (await res.json()) as { sent?: number; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.code ?? 'Reminders failed');
      return;
    }
    setMessage(`Sent ${data.sent ?? 0} in-app fee reminder(s).`);
  }

  const termFilters = (
    <div className={`ms-fin-filters${tab === 'discounts' ? ' ms-fin-filters--split' : ''}`}>
      <SelectOne
        label="Academic year"
        value={yearId}
        onChange={setYearId}
        options={years.map((y) => ({ id: y.id, label: y.name }))}
      />
      <SelectOne
        label="Term"
        value={termId}
        onChange={setTermId}
        options={matchingTerms.map((t) => ({ id: t.id, label: t.name }))}
      />
      {tab === 'invoices' || tab === 'charges' ? (
        <SelectOne
          id="ledger-filter-class"
          label="Class"
          value={classId}
          onChange={setClassId}
          options={matchingClasses.map((c) => ({ id: c.id, label: c.name }))}
        />
      ) : null}
      {tab === 'discounts' ? (
        <div className="ms-fin-filters-end">
          <SelectOne
            label="Class"
            value={discountClassId}
            onChange={(next) => {
              setDiscountClassId(next);
              setDiscountStudent(null);
              setDiscountAssignOpen(false);
            }}
            options={matchingClasses.map((c) => ({ id: c.id, label: c.name }))}
          />
          <div className="ms-fin-filters-student-row">
            <DiscountStudentPicker
              id="discount-student"
              value={discountStudent}
              classGroupId={discountClassId || undefined}
              onChange={(s) => {
                setDiscountStudent(s);
                if (!s) setDiscountAssignOpen(false);
              }}
            />
            <button
              type="button"
              className="ms-led-primary"
              disabled={!studentId}
              onClick={() => setDiscountAssignOpen(true)}
            >
              Assign discount
            </button>
          </div>
        </div>
      ) : null}
      {tab === 'expenses' ? (
        <div className="ms-fin-filters-end ms-led-noprint">
          <button
            type="button"
            className="ms-led-secondary"
            onClick={async () => {
              const res = await browserApi('/ledger/expenses.csv', { method: 'GET', csrf: false });
              if (!res.ok) {
                setError('Export failed');
                return;
              }
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `expenses-${new Date().toISOString().slice(0, 10)}.csv`;
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Export
          </button>
          <button type="button" className="ms-led-secondary" onClick={() => window.print()}>
            Print
          </button>
          <button type="button" className="ms-led-primary" onClick={() => setExpenseAddOpen(true)}>
            Add New
          </button>
        </div>
      ) : null}
    </div>
  );

  const tabBar = (
    <div className="ms-hub-tabs">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          className="ms-btn"
          onClick={() => setTab(t.id)}
          style={{
            background: tab === t.id ? 'var(--ms-navy)' : 'transparent',
            color: tab === t.id ? '#fff' : 'inherit',
          }}
        >
          {t.label}
        </button>
      ))}
      <button
        type="button"
        className="ms-led-primary ms-hub-tabs-add"
        onClick={() => setPaymentAddOpen(true)}
      >
        Add New
      </button>
    </div>
  );

  return (
    <div className="ms-mod" data-hydrated="true">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      {tabBar}
      {tab !== 'hub' ? (
        <header className="ms-hub-head">
          <h2 className="ms-fin-title">{activeTab.label}</h2>
          <p className="ms-hub-head-purpose">{activeTab.purpose}</p>
        </header>
      ) : null}
      {tab === 'hub' ? (
        <FinanceDashboard
          hub={hub ?? EMPTY_HUB}
          busy={busy}
          onRemind={() => void remind()}
          onOpenLedger={() => setTab('invoices')}
          filters={termFilters}
        />
      ) : (
        <div style={{ marginBottom: 16 }}>{termFilters}</div>
      )}

      {tab === 'invoices' ? (
        <InvoiceRegister
          invoices={invoices}
          invoiceQuery={invoiceQuery}
          onQuery={setInvoiceQuery}
          classes={matchingClasses}
          dueOn={dueOn}
          onDueOn={setDueOn}
          preview={preview}
          busy={busy}
          classId={classId}
          termId={termId}
          onPreview={(e) => void previewGenerate(e)}
          onGenerate={(e) => void generate(e)}
          onRefresh={() => void loadInvoices()}
        />
      ) : null}

      {tab === 'charges' ? (
        <ChargePanel
          yearId={yearId}
          termId={termId}
          classId={classId}
          charges={charges}
          onReload={() => void loadCharges()}
          setError={setError}
        />
      ) : null}

      {tab === 'debtors' ? (
        <DebtorPanel termId={termId} debtors={debtors} onReload={() => void loadDebtors()} setError={setError} />
      ) : null}

      {tab === 'catalog' ? (
        <CatalogPanel
          categories={categories}
          categoryId={categoryId}
          setCategoryId={setCategoryId}
          items={items}
          gradeLevels={gradeLevels}
          years={years}
          terms={terms}
          filterYearId={yearId}
          filterTermId={termId}
          onReload={async () => {
            await loadCatalog();
            if (categoryId) await loadItems(categoryId);
          }}
          setError={setError}
        />
      ) : null}

      {tab === 'discounts' ? (
        <DiscountPanel
          selectedStudent={discountStudent}
          studentId={studentId}
          categories={categories}
          years={years}
          terms={terms}
          rules={rules}
          assignOpen={discountAssignOpen}
          onAssignOpenChange={setDiscountAssignOpen}
          roles={roles}
          onReload={() => void loadRules()}
          loadCategories={() => void loadCatalog()}
          setError={setError}
        />
      ) : null}

      {tab === 'expenses' ? (
        <ExpensePanel
          categories={expenseCats}
          expenses={expenses}
          roles={roles}
          accountId={accountId}
          filterYearId={yearId}
          filterTermId={termId}
          addOpen={expenseAddOpen}
          onAddOpenChange={setExpenseAddOpen}
          onReload={() => void loadExpenses()}
          setError={setError}
        />
      ) : null}

      {paymentAddOpen ? (
        <div className="ms-led-modal-root" role="presentation">
          <button
            type="button"
            className="ms-led-modal-backdrop"
            aria-label="Close record payment"
            onClick={() => setPaymentAddOpen(false)}
          />
          <div
            className="ms-led-modal ms-led-modal--pay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pay-add-title"
          >
            <header className="ms-led-modal-head">
              <div>
                <h2 id="pay-add-title">Record payment</h2>
                <p className="ms-led-meta">Find the student, then record what they paid.</p>
              </div>
              <button type="button" className="ms-led-modal-close" onClick={() => setPaymentAddOpen(false)}>
                Close
              </button>
            </header>
            <div className="ms-led-modal-body">
              <RecordPaymentPage
                key="pay-add"
                termId={termId}
                onRecorded={() => {
                  void loadHub();
                  void loadInvoices();
                }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'chart' ? (
        <DashBoard
          title="Chart of accounts"
          subtitle="School-local codes for memo journals. Posted history keeps the code it used. Not IFRS."
        >
          {error ? <Alert tone="error">{error}</Alert> : null}
          {message ? <Alert tone="info">{message}</Alert> : null}
          <form className="ms-led-form" onSubmit={(e) => void createChartAccount(e)}>
            <h3 className="ms-led-h">Add account</h3>
            <label className="ms-label" htmlFor="chart-code">
              Code
              <input
                id="chart-code"
                className="ms-input"
                value={chartCode}
                maxLength={16}
                required
                disabled={busy}
                onChange={(e) => setChartCode(e.target.value)}
              />
            </label>
            <label className="ms-label" htmlFor="chart-name">
              Name
              <input
                id="chart-name"
                className="ms-input"
                value={chartName}
                maxLength={80}
                required
                disabled={busy}
                onChange={(e) => setChartName(e.target.value)}
              />
            </label>
            <label className="ms-label" htmlFor="chart-type">
              Type
              <select
                id="chart-type"
                className="ms-input"
                value={chartType}
                disabled={busy}
                onChange={(e) => {
                  setChartType(e.target.value);
                  setChartParentId('');
                }}
              >
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="income">Income</option>
                <option value="expense">Expense</option>
              </select>
            </label>
            <label className="ms-label" htmlFor="chart-parent">
              Parent (optional)
              <select
                id="chart-parent"
                className="ms-input"
                value={chartParentId}
                disabled={busy}
                onChange={(e) => setChartParentId(e.target.value)}
              >
                <option value="">None — top level</option>
                {chartAccounts
                  .filter((a) => a.type === chartType && a.active)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {`${'— '.repeat(a.depth)}${a.code} ${a.name}`}
                    </option>
                  ))}
              </select>
            </label>
            <button type="submit" className="ms-led-primary" disabled={busy}>
              Save account
            </button>
          </form>
          {chartAccounts.length === 0 ? (
            <p>No accounts on this school chart yet.</p>
          ) : (
            <div className="ms-plat-table-wrap">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Name</th>
                    <th scope="col">Type</th>
                    <th scope="col">Status</th>
                    <th scope="col">Posted lines</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {chartAccounts.map((a) => (
                    <tr key={a.id}>
                      <td>{`${'— '.repeat(a.depth)}${a.code}`}</td>
                      <td>
                        {a.name}
                        {a.system ? ' (seeded)' : ''}
                      </td>
                      <td>{a.type}</td>
                      <td>{a.active ? 'Active' : 'Inactive'}</td>
                      <td>{a.postedLineCount}</td>
                      <td>
                        <button
                          type="button"
                          className="ms-led-secondary"
                          disabled={busy}
                          onClick={() => void toggleChartActive(a.id, !a.active)}
                        >
                          {a.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DashBoard>
      ) : null}

      {tab === 'periods' ? (
        <DashBoard
          title="Period close"
          subtitle="Locking a term refuses new journals dated inside that term. Reopen is audited. Not IFRS."
        >
          {error ? <Alert tone="error">{error}</Alert> : null}
          {message ? <Alert tone="info">{message}</Alert> : null}
          {periods.length === 0 ? (
            <p>No academic terms yet. Create a year and term in Academics first.</p>
          ) : (
            <div className="ms-plat-table-wrap">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th scope="col">Term</th>
                    <th scope="col">Dates</th>
                    <th scope="col">Status</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {periods.map((p) => (
                    <tr key={p.academicTermId}>
                      <td>
                        {p.yearName} · {p.termName}
                      </td>
                      <td>
                        {p.startsOn} – {p.endsOn}
                      </td>
                      <td>{p.status}</td>
                      <td>
                        {p.status === 'open' ? (
                          <button
                            type="button"
                            className="ms-led-secondary"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              setError(null);
                              const res = await browserApi(`/accounting/periods/${p.academicTermId}/lock`, {
                                method: 'POST',
                                csrf: true,
                                body: JSON.stringify({}),
                              });
                              setBusy(false);
                              if (!res.ok) {
                                const data = (await res.json().catch(() => ({}))) as {
                                  message?: string;
                                  code?: string;
                                };
                                setError(data.message ?? data.code ?? 'Lock failed');
                                return;
                              }
                              setMessage('Period locked.');
                              void loadPeriods();
                            }}
                          >
                            Lock
                          </button>
                        ) : (
                          <form
                            className="ms-led-form"
                            onSubmit={async (e) => {
                              e.preventDefault();
                              setBusy(true);
                              setError(null);
                              const res = await browserApi(`/accounting/periods/${p.academicTermId}/reopen`, {
                                method: 'POST',
                                csrf: true,
                                body: JSON.stringify({ reason: reopenReason }),
                              });
                              setBusy(false);
                              if (!res.ok) {
                                const data = (await res.json().catch(() => ({}))) as {
                                  message?: string;
                                  code?: string;
                                };
                                setError(data.message ?? data.code ?? 'Reopen failed');
                                return;
                              }
                              setMessage('Period reopened.');
                              setReopenReason('');
                              void loadPeriods();
                            }}
                          >
                            <label className="ms-label" htmlFor={`reopen-${p.academicTermId}`}>
                              Reason
                              <input
                                id={`reopen-${p.academicTermId}`}
                                className="ms-input"
                                value={reopenReason}
                                minLength={8}
                                required
                                disabled={busy}
                                onChange={(ev) => setReopenReason(ev.target.value)}
                              />
                            </label>
                            <button type="submit" className="ms-led-secondary" disabled={busy}>
                              Reopen
                            </button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h3 className="ms-led-h">Trial balance for selected term</h3>
          {!termId ? (
            <p>Select a term above the tabs to load the trial balance.</p>
          ) : trialRows.length === 0 ? (
            <p>No journal lines in this term yet.</p>
          ) : (
            <div className="ms-plat-table-wrap">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Name</th>
                    <th scope="col">Debit</th>
                    <th scope="col">Credit</th>
                    <th scope="col">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {trialRows.map((r) => (
                    <tr key={r.accountCode}>
                      <td>{r.accountCode}</td>
                      <td>{r.accountName}</td>
                      <td>{nairaLabel(r.debitKobo)}</td>
                      <td>{nairaLabel(r.creditKobo)}</td>
                      <td>{nairaLabel(r.netKobo)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={2}>Total</td>
                    <td>{nairaLabel(trialTotals.debitKobo)}</td>
                    <td>{nairaLabel(trialTotals.creditKobo)}</td>
                    <td>{nairaLabel(trialTotals.debitKobo - trialTotals.creditKobo)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </DashBoard>
      ) : null}

      {tab === 'cashbook' ? (
        <DashBoard
          title="Cashbook review"
          subtitle="Compares statement kobo to posted cash (1000). A different staff member must review. Not a bank connection."
        >
          {error ? <Alert tone="error">{error}</Alert> : null}
          {message ? <Alert tone="info">{message}</Alert> : null}
          <form
            className="ms-led-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!termId) {
                setError('Select a term first.');
                return;
              }
              setBusy(true);
              setError(null);
              const res = await browserApi('/accounting/cashbook', {
                method: 'POST',
                csrf: true,
                body: JSON.stringify({
                  academicTermId: termId,
                  statementRef,
                  statementClosingKobo: Number(statementKobo),
                }),
              });
              setBusy(false);
              if (!res.ok) {
                const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
                setError(data.message ?? data.code ?? 'Could not save cashbook');
                return;
              }
              setStatementRef('');
              setMessage('Cashbook draft saved.');
              void loadCashbook();
            }}
          >
            <label className="ms-label" htmlFor="cb-ref">
              Statement reference
              <input
                id="cb-ref"
                className="ms-input"
                value={statementRef}
                required
                minLength={3}
                disabled={busy || !termId}
                onChange={(e) => setStatementRef(e.target.value)}
              />
            </label>
            <label className="ms-label" htmlFor="cb-kobo">
              Statement closing (kobo)
              <input
                id="cb-kobo"
                className="ms-input"
                type="number"
                min={0}
                value={statementKobo}
                required
                disabled={busy || !termId}
                onChange={(e) => setStatementKobo(e.target.value)}
              />
            </label>
            <button type="submit" className="ms-led-secondary" disabled={busy || !termId}>
              Save draft
            </button>
          </form>
          {cashbooks.length === 0 ? (
            <p>No cashbook rows for this term.</p>
          ) : (
            <div className="ms-plat-table-wrap">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th scope="col">Ref</th>
                    <th scope="col">Statement</th>
                    <th scope="col">Book</th>
                    <th scope="col">Difference</th>
                    <th scope="col">Status</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {cashbooks.map((row) => (
                    <tr key={row.id}>
                      <td>{row.statementRef}</td>
                      <td>{nairaLabel(row.statementClosingKobo)}</td>
                      <td>{nairaLabel(row.bookClosingKobo)}</td>
                      <td>{nairaLabel(row.differenceKobo)}</td>
                      <td>{row.status}</td>
                      <td>
                        {row.status === 'draft' ? (
                          <button
                            type="button"
                            className="ms-led-secondary"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              const res = await browserApi(`/accounting/cashbook/${row.id}/submit`, {
                                method: 'POST',
                                csrf: true,
                                body: JSON.stringify({}),
                              });
                              setBusy(false);
                              if (!res.ok) {
                                const data = (await res.json().catch(() => ({}))) as {
                                  message?: string;
                                  code?: string;
                                };
                                setError(data.message ?? data.code ?? 'Submit failed');
                                return;
                              }
                              void loadCashbook();
                            }}
                          >
                            Submit
                          </button>
                        ) : null}
                        {row.status === 'submitted' ? (
                          <form
                            className="ms-led-form"
                            onSubmit={async (e) => {
                              e.preventDefault();
                              setBusy(true);
                              const res = await browserApi(`/accounting/cashbook/${row.id}/review`, {
                                method: 'POST',
                                csrf: true,
                                body: JSON.stringify({
                                  decision: 'reviewed',
                                  reviewNote,
                                }),
                              });
                              setBusy(false);
                              if (!res.ok) {
                                const data = (await res.json().catch(() => ({}))) as {
                                  message?: string;
                                  code?: string;
                                };
                                setError(data.message ?? data.code ?? 'Review failed');
                                return;
                              }
                              setReviewNote('');
                              void loadCashbook();
                            }}
                          >
                            <label className="ms-label" htmlFor={`rev-${row.id}`}>
                              Review note
                              <input
                                id={`rev-${row.id}`}
                                className="ms-input"
                                value={reviewNote}
                                minLength={3}
                                required
                                disabled={busy}
                                onChange={(ev) => setReviewNote(ev.target.value)}
                              />
                            </label>
                            <button type="submit" className="ms-led-secondary" disabled={busy}>
                              Review
                            </button>
                          </form>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DashBoard>
      ) : null}

      {tab === 'journals' ? (
        <DashBoard
          title="General ledger"
          subtitle="School-local memo journals in integer kobo. Not a bank, not IFRS, not Paystack."
        >
          {!yearId || !termId ? (
            <div className="ms-led-empty">
              <p>Select year and term</p>
              <span>The journal register appears after Academic year and Term are chosen.</span>
            </div>
          ) : journals.length === 0 ? (
            <p>No journals yet. They post when invoices, payments, expenses or payroll transfer.</p>
          ) : (
            <div className="ms-plat-table-wrap">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th scope="col">Number</th>
                    <th scope="col">Date</th>
                    <th scope="col">Source</th>
                    <th scope="col">Narration</th>
                    <th scope="col">Debit</th>
                  </tr>
                </thead>
                <tbody>
                  {journals.map((j) => (
                    <tr key={String(j.id)}>
                      <td>{String(j.journalNumber)}</td>
                      <td>{String(j.occurredOn)}</td>
                      <td>{String(j.sourceType)}</td>
                      <td>{String(j.narration)}</td>
                      <td>{nairaLabel(Number(j.debitKobo))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DashBoard>
      ) : null}
    </div>
  );
}

type InvoicePreview = {
  className: string;
  termName: string;
  dueOn: string;
  items: Array<{ name: string; amountKobo: number }>;
  grossKobo: number;
  wouldCreate: number;
  wouldSkip: number;
  pendingChargeCount: number;
  students: Array<{
    studentId: string;
    studentName: string;
    alreadyInvoiced: boolean;
    grossKobo: number;
    discountKobo: number;
    totalKobo: number;
    discountReason: string | null;
    pendingChargesKobo: number;
  }>;
};

function invoicePill(inv: Record<string, unknown>): { label: string; className: string } {
  if (String(inv.status) === 'voided') return { label: 'Voided', className: 'ms-inv-pill ms-inv-pill-void' };
  const settlement = String(inv.settlement ?? '');
  if (settlement === 'paid') return { label: 'Settled', className: 'ms-inv-pill ms-inv-pill-settled' };
  if (settlement === 'partial') return { label: 'Partial', className: 'ms-inv-pill ms-inv-pill-partial' };
  return { label: 'Open', className: 'ms-inv-pill ms-inv-pill-open' };
}

function InvoiceRegister({
  invoices,
  invoiceQuery,
  onQuery,
  classes,
  dueOn,
  onDueOn,
  preview,
  busy,
  classId,
  termId,
  onPreview,
  onGenerate,
  onRefresh,
}: {
  invoices: Array<Record<string, unknown>>;
  invoiceQuery: string;
  onQuery: (value: string) => void;
  classes: Array<{ id: string; name: string }>;
  dueOn: string;
  onDueOn: (value: string) => void;
  preview: InvoicePreview | null;
  busy: boolean;
  classId: string;
  termId: string;
  onPreview: (e: FormEvent) => void;
  onGenerate: (e: FormEvent) => void;
  onRefresh: () => void;
}) {
  const q = invoiceQuery.trim().toLowerCase();
  const rows = invoices.filter((inv) => {
    if (!q) return true;
    const hay = `${String(inv.invoiceNumber)} ${String(inv.familyName)} ${String(inv.givenName)} ${String(inv.admissionNumber ?? '')}`.toLowerCase();
    return hay.includes(q);
  });
  const billed = invoices.reduce((sum, inv) => sum + Number(inv.totalKobo ?? 0), 0);
  const outstanding = invoices.reduce((sum, inv) => sum + Number(inv.outstandingKobo ?? 0), 0);
  const openCount = invoices.filter(
    (inv) => String(inv.status) !== 'voided' && Number(inv.outstandingKobo ?? 0) > 0,
  ).length;
  const classNameOf = (id: unknown) => classes.find((c) => c.id === String(id))?.name ?? '—';
  const canIssue = Boolean(termId && classId);

  return (
    <div className="ms-led ms-inv">
      <div className="ms-inv-kpis" aria-label="Invoice register summary">
        <article>
          <p>Issued</p>
          <strong>{invoices.length}</strong>
          <span>{openCount} still open</span>
        </article>
        <article>
          <p>Billed</p>
          <strong>{nairaLabel(billed)}</strong>
          <span>Issued invoice totals</span>
        </article>
        <article>
          <p>Outstanding</p>
          <strong>{nairaLabel(outstanding)}</strong>
          <span>Unallocated on this register</span>
        </article>
      </div>

      <div className="ms-led-split">
        <section className="ms-led-board" aria-labelledby="inv-register-heading">
          <div className="ms-led-board-head">
            <div>
              <h2 id="inv-register-heading">Invoice register</h2>
              <p className="ms-led-meta">
                Frozen at issue. Open a row to record settlement, void, or view lines.
              </p>
            </div>
            <div className="ms-inv-board-tools">
              <input
                className="ms-input ms-led-input"
                type="search"
                placeholder="Search number or student"
                value={invoiceQuery}
                onChange={(e) => onQuery(e.target.value)}
                aria-label="Search invoices"
              />
              <button type="button" className="ms-led-secondary" onClick={onRefresh} disabled={busy}>
                Refresh
              </button>
            </div>
          </div>
          {rows.length === 0 ? (
            <div className="ms-led-empty">
              <p>{invoices.length === 0 ? 'No invoices on this register' : 'No matching invoices'}</p>
              <span>
                {invoices.length === 0
                  ? 'Select year and term, then issue from the catalog for a class.'
                  : 'Clear the search to see the full register.'}
              </span>
            </div>
          ) : (
            <div className="ms-led-table-wrap">
              <table className="ms-led-table">
                <thead>
                  <tr>
                    <th scope="col">Invoice</th>
                    <th scope="col">Student</th>
                    <th scope="col">Class</th>
                    <th scope="col">Due</th>
                    <th scope="col">Billed</th>
                    <th scope="col">Outstanding</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((inv) => {
                    const pill = invoicePill(inv);
                    return (
                      <tr key={String(inv.id)}>
                        <td>
                          <Link className="ms-led-title-link" href={`/app/fees/invoices/${String(inv.id)}`}>
                            {String(inv.invoiceNumber)}
                          </Link>
                        </td>
                        <td>
                          <div className="ms-led-strong">
                            {String(inv.familyName)}, {String(inv.givenName)}
                          </div>
                          {inv.admissionNumber ? (
                            <div className="ms-led-meta">{String(inv.admissionNumber)}</div>
                          ) : null}
                        </td>
                        <td>{classNameOf(inv.classGroupId)}</td>
                        <td className="ms-led-num">{String(inv.dueOn ?? '—')}</td>
                        <td className="ms-inv-amt">{nairaLabel(Number(inv.totalKobo))}</td>
                        <td className="ms-inv-amt">{nairaLabel(Number(inv.outstandingKobo ?? 0))}</td>
                        <td>
                          <span className={pill.className}>{pill.label}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="ms-led-dock" aria-labelledby="inv-issue-heading">
          <div className="ms-led-dock-head">
            <div>
              <h2 id="inv-issue-heading">Issue from catalog</h2>
              <p className="ms-led-meta">Preview freeze amounts before generate. Existing term invoices are skipped.</p>
            </div>
          </div>
          <form className="ms-led-dock-form" onSubmit={onPreview}>
            <TextField
              id="ledger-due-on"
              label="Due date (optional)"
              type="date"
              value={dueOn}
              onChange={(e) => onDueOn(e.target.value)}
            />
            <button type="submit" className="ms-led-primary" disabled={busy || !canIssue}>
              Preview invoices
            </button>
            {!canIssue ? (
              <p className="ms-led-footnote">Select a class in the filters to preview a catalog freeze.</p>
            ) : null}
          </form>
          {preview ? (
            <div className="ms-inv-preview">
              <p className="ms-led-policy">
                {preview.className} · {preview.termName} · due {preview.dueOn} · catalog gross{' '}
                {nairaLabel(preview.grossKobo)}
              </p>
              <dl className="ms-inv-preview-stats">
                <div>
                  <dt>Would create</dt>
                  <dd>{preview.wouldCreate}</dd>
                </div>
                <div>
                  <dt>Already billed</dt>
                  <dd>{preview.wouldSkip}</dd>
                </div>
                <div>
                  <dt>Pending extras</dt>
                  <dd>{preview.pendingChargeCount}</dd>
                </div>
              </dl>
              <ul className="ms-inv-preview-items">
                {preview.items.map((item) => (
                  <li key={item.name}>
                    <span>{item.name}</span>
                    <span className="ms-inv-amt">{nairaLabel(item.amountKobo)}</span>
                  </li>
                ))}
              </ul>
              <div className="ms-led-table-wrap">
                <table className="ms-led-table">
                  <thead>
                    <tr>
                      <th scope="col">Student</th>
                      <th scope="col">Total</th>
                      <th scope="col">Discount</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.students.map((s) => (
                      <tr key={s.studentId}>
                        <td>{s.studentName}</td>
                        <td className="ms-inv-amt">{nairaLabel(s.totalKobo)}</td>
                        <td>
                          {s.discountKobo > 0
                            ? `${nairaLabel(s.discountKobo)}${s.discountReason ? ` · ${s.discountReason}` : ''}`
                            : '—'}
                        </td>
                        <td>
                          {s.alreadyInvoiced
                            ? 'Already issued'
                            : s.pendingChargesKobo > 0
                              ? `New + extra ${nairaLabel(s.pendingChargesKobo)}`
                              : 'New'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <form onSubmit={onGenerate}>
                <button
                  type="submit"
                  className="ms-led-primary"
                  disabled={busy || preview.wouldCreate === 0}
                >
                  Confirm generate
                </button>
              </form>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function riskPill(band: string): { label: string; className: string } {
  if (band === 'low') return { label: 'Low', className: 'ms-inv-pill ms-inv-pill-settled' };
  if (band === 'medium') return { label: 'Medium', className: 'ms-inv-pill ms-inv-pill-partial' };
  if (band === 'high') return { label: 'High', className: 'ms-inv-pill ms-inv-pill-open' };
  if (band === 'critical') return { label: 'Critical', className: 'ms-inv-pill ms-inv-pill-open' };
  return { label: 'Too new to say', className: 'ms-inv-pill ms-inv-pill-void' };
}

function DebtorPanel({
  termId,
  debtors,
  onReload,
  setError,
}: {
  termId: string;
  debtors: Array<Record<string, unknown>>;
  onReload: () => void;
  setError: (s: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const outstanding = debtors.reduce((sum, d) => sum + Number(d.outstandingKobo ?? 0), 0);
  const elevated = debtors.filter((d) => {
    const band = String(d.riskBand);
    return band === 'high' || band === 'critical';
  }).length;

  return (
    <div className="ms-led ms-inv ms-inv-schedule">
      <div className="ms-inv-kpis" aria-label="Debtor summary">
        <article>
          <p>Listed</p>
          <strong>{debtors.length}</strong>
          <span>Students with outstanding invoices</span>
        </article>
        <article>
          <p>Outstanding</p>
          <strong>{nairaLabel(outstanding)}</strong>
          <span>Unallocated on this term</span>
        </article>
        <article>
          <p>High / critical</p>
          <strong>{elevated}</strong>
          <span>Staff-only bands</span>
        </article>
      </div>
      <section className="ms-led-board" aria-labelledby="debtor-heading">
        <div className="ms-led-board-head">
          <div>
            <h2 id="debtor-heading">Defaulter register</h2>
            <p className="ms-led-meta">Staff-only risk bands. Families never see these labels.</p>
          </div>
          <div className="ms-inv-board-tools">
            <button
              type="button"
              className="ms-led-secondary"
              disabled={busy || !termId}
              onClick={() => {
                void (async () => {
                  setBusy(true);
                  const res = await browserApi('/ledger/debtor-risk/rebuild', {
                    method: 'POST',
                    body: JSON.stringify({ academicTermId: termId }),
                  });
                  setBusy(false);
                  if (!res.ok) {
                    setError('Risk snapshots were not rebuilt');
                    return;
                  }
                  setError(null);
                  onReload();
                })();
              }}
            >
              {busy ? 'Rebuilding…' : 'Rebuild risk snapshots'}
            </button>
          </div>
        </div>
        {debtors.length === 0 ? (
          <div className="ms-led-empty">
            <p>No outstanding invoices for this term</p>
            <span>Students appear here when an issued invoice still has an unallocated balance.</span>
          </div>
        ) : (
          <div className="ms-led-table-wrap">
            <table className="ms-led-table">
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Class</th>
                  <th scope="col">Outstanding</th>
                  <th scope="col">Staff risk</th>
                </tr>
              </thead>
              <tbody>
                {debtors.map((d) => {
                  const pill = riskPill(String(d.riskBand));
                  return (
                    <tr key={String(d.studentId)}>
                      <td>
                        <div className="ms-led-strong">{String(d.studentName)}</div>
                        {d.admissionNumber ? (
                          <div className="ms-led-meta">{String(d.admissionNumber)}</div>
                        ) : null}
                      </td>
                      <td>{String(d.className ?? '—')}</td>
                      <td className="ms-inv-amt">{nairaLabel(Number(d.outstandingKobo))}</td>
                      <td>
                        <span className={pill.className}>{pill.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function chargePill(status: string): { label: string; className: string } {
  if (status === 'invoiced') return { label: 'Invoiced', className: 'ms-inv-pill ms-inv-pill-settled' };
  if (status === 'cancelled') return { label: 'Cancelled', className: 'ms-inv-pill ms-inv-pill-void' };
  return { label: 'Pending', className: 'ms-inv-pill ms-inv-pill-open' };
}

function ChargePanel({
  yearId,
  termId,
  classId,
  charges,
  onReload,
  setError,
}: {
  yearId: string;
  termId: string;
  classId: string;
  charges: Array<Record<string, unknown>>;
  onReload: () => void;
  setError: (s: string | null) => void;
}) {
  const [studentId, setStudentId] = useState('');
  const [name, setName] = useState('');
  const [naira, setNaira] = useState('');
  const [busy, setBusy] = useState(false);
  const [classStudents, setClassStudents] = useState<
    Array<{ id: string; givenName: string; familyName: string }>
  >([]);

  useEffect(() => {
    setStudentId('');
    if (!classId) {
      setClassStudents([]);
      return;
    }
    void (async () => {
      const res = await browserApi(
        `/students?classGroupId=${encodeURIComponent(classId)}&status=active&limit=100`,
        { method: 'GET', csrf: false },
      );
      if (!res.ok) {
        setClassStudents([]);
        return;
      }
      const data = (await res.json()) as {
        students?: Array<{ id: string; givenName: string; familyName: string }>;
      };
      setClassStudents(data.students ?? []);
    })();
  }, [classId]);

  const pendingCount = charges.filter((c) => String(c.status) === 'pending').length;
  const pendingKobo = charges
    .filter((c) => String(c.status) === 'pending')
    .reduce((sum, c) => sum + Number(c.amountKobo ?? 0), 0);

  return (
    <div className="ms-led ms-inv">
      <div className="ms-inv-kpis" aria-label="Charge summary">
        <article>
          <p>Listed</p>
          <strong>{charges.length}</strong>
          <span>{classId ? 'This class and term' : 'Select a class'}</span>
        </article>
        <article>
          <p>Pending</p>
          <strong>{pendingCount}</strong>
          <span>Waiting for an invoice</span>
        </article>
        <article>
          <p>Pending value</p>
          <strong>{nairaLabel(pendingKobo)}</strong>
          <span>Not yet billed</span>
        </article>
      </div>
      <div className="ms-led-split">
        <section className="ms-led-board" aria-labelledby="charges-heading">
          <div className="ms-led-board-head">
            <div>
              <h2 id="charges-heading">Charges</h2>
              <p className="ms-led-meta">Extras only. Catalog lines stay on the fee catalog tab.</p>
            </div>
          </div>
          {!classId ? (
            <div className="ms-led-empty">
              <p>Select a class</p>
              <span>Year and term are in the filters. Choose a class to list extras for that roster.</span>
            </div>
          ) : charges.length === 0 ? (
            <div className="ms-led-empty">
              <p>No extra charges</p>
              <span>Add a named amount for an enrolled student in the panel.</span>
            </div>
          ) : (
            <div className="ms-led-table-wrap">
              <table className="ms-led-table">
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Charge</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Status</th>
                    <th scope="col">Invoice</th>
                    <th scope="col"> </th>
                  </tr>
                </thead>
                <tbody>
                  {charges.map((c) => {
                    const status = String(c.status);
                    const pill = chargePill(status);
                    const invoiceId = c.invoiceId ? String(c.invoiceId) : '';
                    return (
                      <tr key={String(c.id)}>
                        <td>
                          <div className="ms-led-strong">{String(c.studentName)}</div>
                          {c.admissionNumber ? (
                            <div className="ms-led-meta">{String(c.admissionNumber)}</div>
                          ) : null}
                        </td>
                        <td>{String(c.name)}</td>
                        <td className="ms-inv-amt">{nairaLabel(Number(c.amountKobo))}</td>
                        <td>
                          <span className={pill.className}>{pill.label}</span>
                        </td>
                        <td>
                          {invoiceId ? (
                            <Link className="ms-led-title-link" href={`/app/fees/invoices/${invoiceId}`}>
                              {String(c.invoiceNumber ?? 'Invoice')}
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          {status === 'pending' ? (
                            <button
                              type="button"
                              className="ms-led-secondary"
                              disabled={busy}
                              onClick={() => {
                                void (async () => {
                                  setBusy(true);
                                  const res = await browserApi(`/ledger/charges/${String(c.id)}/cancel`, {
                                    method: 'POST',
                                    body: JSON.stringify({}),
                                  });
                                  setBusy(false);
                                  if (!res.ok) {
                                    setError('Charge was not cancelled');
                                    return;
                                  }
                                  setError(null);
                                  onReload();
                                })();
                              }}
                            >
                              Cancel
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <aside className="ms-led-dock" aria-labelledby="charge-add-heading">
          <div className="ms-led-dock-head">
            <div>
              <h2 id="charge-add-heading">Add extra</h2>
              <p className="ms-led-meta">Enrolled students in the selected class only.</p>
            </div>
          </div>
          <form
            className="ms-led-dock-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!classId) {
                setError('Select a class');
                return;
              }
              const amountKobo = nairaToKobo(naira);
              if (!studentId) {
                setError('Select a student');
                return;
              }
              if (!name.trim()) {
                setError('Charge name is required');
                return;
              }
              if (amountKobo == null) {
                setError('Amount must be NGN with at most two decimals');
                return;
              }
              setBusy(true);
              const res = await browserApi('/ledger/charges', {
                method: 'POST',
                body: JSON.stringify({
                  studentId,
                  academicYearId: yearId,
                  academicTermId: termId,
                  classGroupId: classId,
                  name: name.trim(),
                  amountKobo,
                }),
              });
              setBusy(false);
              if (!res.ok) {
                setError('Charge was not saved');
                return;
              }
              setError(null);
              setName('');
              setNaira('');
              onReload();
            }}
          >
            <SelectOne
              label="Student"
              value={studentId}
              onChange={setStudentId}
              options={classStudents.map((s) => ({
                id: s.id,
                label: `${s.familyName}, ${s.givenName}`,
              }))}
            />
            <TextField
              id="charge-name"
              label="Charge name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Transport"
            />
            <TextField
              id="charge-naira"
              label="Amount (naira)"
              value={naira}
              onChange={(e) => setNaira(e.target.value)}
            />
            <button className="ms-led-primary" type="submit" disabled={busy || !classId}>
              {busy ? 'Saving…' : 'Add charge'}
            </button>
            {!classId ? (
              <p className="ms-led-footnote">Select a class in the filters before adding an extra.</p>
            ) : null}
          </form>
        </aside>
      </div>
    </div>
  );
}

function CatalogPanel({
  categories,
  categoryId,
  setCategoryId,
  items,
  gradeLevels,
  years,
  terms,
  filterYearId,
  filterTermId,
  onReload,
  setError,
}: {
  categories: Array<{ id: string; name: string; itemCount: number }>;
  categoryId: string;
  setCategoryId: (id: string) => void;
  items: Array<Record<string, unknown>>;
  gradeLevels: Array<{ id: string; displayName: string }>;
  years: Array<{ id: string; name: string }>;
  terms: Array<{ id: string; name: string; academicYearId: string }>;
  filterYearId: string;
  filterTermId: string;
  onReload: () => Promise<void>;
  setError: (s: string | null) => void;
}) {
  const [catName, setCatName] = useState('');
  const [itemName, setItemName] = useState('');
  const [naira, setNaira] = useState('');
  const [levelId, setLevelId] = useState('');
  const [yearId, setYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [busy, setBusy] = useState<'category' | 'item' | null>(null);
  const filtersReady = Boolean(filterYearId && filterTermId);
  const selected = categories.find((c) => c.id === categoryId) ?? null;
  const matchingTerms = terms.filter((t) => !yearId || t.academicYearId === yearId);
  const itemTotal = items.reduce((sum, i) => sum + Number(i.amountKobo ?? 0), 0);

  return (
    <div className="ms-led ms-inv">
      <div className="ms-inv-kpis" aria-label="Catalog summary">
        <article>
          <p>Categories</p>
          <strong>{categories.length}</strong>
          <span>Groups for reusable items</span>
        </article>
        <article>
          <p>Items</p>
          <strong>{selected ? items.length : '—'}</strong>
          <span>{selected ? selected.name : 'Select a category'}</span>
        </article>
        <article>
          <p>Selected total</p>
          <strong>{selected ? nairaLabel(itemTotal) : '—'}</strong>
          <span>Sum of lines in this category</span>
        </article>
      </div>
      <div className="ms-led-split">
        <section className="ms-led-board" aria-labelledby="catalog-heading">
          <div className="ms-led-board-head">
            <div>
              <h2 id="catalog-heading">Catalog register</h2>
              <p className="ms-led-meta">Select a category, then its priced items. Leave scope blank for school-wide.</p>
            </div>
          </div>
          {!filtersReady ? (
            <div className="ms-led-empty">
              <p>Select year and term</p>
              <span>The catalog register appears after Academic year and Term are chosen.</span>
            </div>
          ) : categories.length === 0 ? (
            <div className="ms-led-empty">
              <p>No categories yet</p>
              <span>Create a category in the panel, then add catalog lines.</span>
            </div>
          ) : (
            <>
              <p className="ms-led-footnote">Categories</p>
              <div className="ms-led-table-wrap">
                <table className="ms-led-table">
                  <thead>
                    <tr>
                      <th scope="col">Category</th>
                      <th scope="col">Items</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((c) => (
                      <tr
                        key={c.id}
                        className={c.id === categoryId ? 'is-selected' : undefined}
                      >
                        <td>
                          <button
                            type="button"
                            className="ms-led-title-link"
                            onClick={() => setCategoryId(c.id)}
                          >
                            {c.name}
                          </button>
                        </td>
                        <td className="ms-led-num">{c.itemCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {selected ? (
                items.length === 0 ? (
                  <div className="ms-led-empty">
                    <p>No items in {selected.name}</p>
                    <span>Add a line in the panel. Scope can stay blank.</span>
                  </div>
                ) : (
                  <>
                    <p className="ms-led-footnote">Items in {selected.name}</p>
                    <div className="ms-led-table-wrap">
                      <table className="ms-led-table">
                        <thead>
                          <tr>
                            <th scope="col">Item</th>
                            <th scope="col">Amount</th>
                            <th scope="col">Level</th>
                            <th scope="col">Year</th>
                            <th scope="col">Term</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((i) => (
                            <tr key={String(i.id)}>
                              <td className="ms-led-strong">{String(i.name)}</td>
                              <td className="ms-inv-amt">{nairaLabel(Number(i.amountKobo))}</td>
                              <td>{String(i.levelName ?? '—')}</td>
                              <td>{String(i.yearName ?? '—')}</td>
                              <td>{String(i.termName ?? '—')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )
              ) : (
                <div className="ms-led-empty">
                  <p>Select a category</p>
                  <span>Items for that category appear here.</span>
                </div>
              )}
            </>
          )}
        </section>
        <aside className="ms-led-dock" aria-labelledby="catalog-dock-heading">
          <div className="ms-led-dock-head">
            <div>
              <h2 id="catalog-dock-heading">Add to catalog</h2>
              <p className="ms-led-meta">Create a category, then add priced items to the selected one.</p>
            </div>
          </div>
          <form
            className="ms-led-dock-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!catName.trim()) {
                setError('Category name is required');
                return;
              }
              setBusy('category');
              const res = await browserApi('/ledger/categories', {
                method: 'POST',
                body: JSON.stringify({ name: catName.trim() }),
              });
              const data = (await res.json().catch(() => null)) as { category?: { id: string } } | null;
              setBusy(null);
              if (!res.ok) {
                setError('Category not created');
                return;
              }
              setError(null);
              setCatName('');
              if (data?.category?.id) setCategoryId(data.category.id);
              await onReload();
            }}
          >
            <TextField
              id="catalog-category-name"
              label="New category"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
            />
            <button type="submit" className="ms-led-primary" disabled={busy !== null}>
              {busy === 'category' ? 'Saving…' : 'Save category'}
            </button>
          </form>
          {categoryId ? (
            <form
              className="ms-led-dock-form ms-inv-preview"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!itemName.trim()) {
                  setError('Item name is required');
                  return;
                }
                const amountKobo = nairaToKobo(naira);
                if (amountKobo == null) {
                  setError('Invalid amount');
                  return;
                }
                setBusy('item');
                const res = await browserApi('/ledger/catalog-items', {
                  method: 'POST',
                  body: JSON.stringify({
                    categoryId,
                    name: itemName.trim(),
                    amountKobo,
                    gradeLevelId: levelId || null,
                    academicYearId: yearId || null,
                    academicTermId: termId || null,
                  }),
                });
                setBusy(null);
                if (!res.ok) {
                  setError('Item not created');
                  return;
                }
                setError(null);
                setItemName('');
                setNaira('');
                await onReload();
              }}
            >
              <p className="ms-led-footnote">New item in {selected?.name ?? 'selected category'}</p>
              <TextField
                id="catalog-item-name"
                label="Item name"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
              />
              <TextField
                id="catalog-item-naira"
                label="Amount (naira)"
                value={naira}
                onChange={(e) => setNaira(e.target.value)}
              />
              <SelectOne
                label="Class level"
                value={levelId}
                onChange={setLevelId}
                options={gradeLevels.map((g) => ({ id: g.id, label: g.displayName }))}
              />
              <SelectOne
                label="Academic year"
                value={yearId}
                onChange={(id) => {
                  setYearId(id);
                  setTermId('');
                }}
                options={years.map((y) => ({ id: y.id, label: y.name }))}
              />
              <SelectOne
                label="Term"
                value={termId}
                onChange={setTermId}
                options={matchingTerms.map((t) => ({ id: t.id, label: t.name }))}
              />
              <button type="submit" className="ms-led-primary" disabled={busy !== null}>
                {busy === 'item' ? 'Saving…' : 'Add item'}
              </button>
            </form>
          ) : (
            <p className="ms-led-footnote">Select a category to add items.</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function discountPill(status: string, active: boolean): { label: string; className: string } {
  if (status === 'pending_approval') {
    return { label: 'Pending admin approval', className: 'ms-inv-pill ms-inv-pill-open' };
  }
  if (status === 'pending_apply') {
    return { label: 'Pending accounts apply', className: 'ms-inv-pill ms-inv-pill-open' };
  }
  if (status === 'approved' && active) return { label: 'Active', className: 'ms-inv-pill ms-inv-pill-settled' };
  return { label: 'Inactive', className: 'ms-inv-pill ms-inv-pill-void' };
}

function discountTypeLabel(kind: string): string {
  if (kind === 'percent') return 'Percentage';
  if (kind === 'fixed') return 'Fixed amount';
  if (kind === 'waiver') return 'Full waiver';
  return kind;
}

function discountValueLabel(kind: string, basisValue: number): string {
  if (kind === 'waiver') return 'Full waiver';
  if (kind === 'percent') return `${basisValue}%`;
  return nairaLabel(basisValue);
}

function discountScopeLabel(rule: Record<string, unknown>): string {
  if (String(rule.targetKind) === 'item') {
    return `Item: ${String(rule.itemName ?? '—')}`;
  }
  return `Category: ${String(rule.categoryName ?? '—')}`;
}

function DiscountPanel({
  selectedStudent,
  studentId,
  categories,
  years,
  terms,
  rules,
  assignOpen,
  onAssignOpenChange,
  roles,
  onReload,
  loadCategories,
  setError,
}: {
  selectedStudent: PickedStudent | null;
  studentId: string;
  categories: Array<{ id: string; name: string }>;
  years: Array<{ id: string; name: string }>;
  terms: Array<{ id: string; name: string; academicYearId: string }>;
  rules: Array<Record<string, unknown>>;
  assignOpen: boolean;
  onAssignOpenChange: (open: boolean) => void;
  roles: string[];
  onReload: () => void;
  loadCategories: () => void;
  setError: (s: string | null) => void;
}) {
  const isAdmin = roles.includes('school_admin');
  const isFinance = roles.includes('accounts') || roles.includes('bursar');
  const [kind, setKind] = useState<'percent' | 'fixed' | 'waiver'>('waiver');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [targetKind, setTargetKind] = useState<'item' | 'category'>('item');
  const [categoryId, setCategoryId] = useState('');
  const [itemId, setItemId] = useState('');
  const [durationKind, setDurationKind] = useState<'term' | 'session' | 'lifetime'>('lifetime');
  const [durationYearId, setDurationYearId] = useState('');
  const [durationTermId, setDurationTermId] = useState('');
  const [catalogItems, setCatalogItems] = useState<Array<{ id: string; name: string; categoryName: string }>>(
    [],
  );
  const [busy, setBusy] = useState<'submit' | string | null>(null);
  const selected = selectedStudent;
  const pendingCount = rules.filter((r) => {
    const status = String(r.status);
    return status === 'pending_approval' || status === 'pending_apply';
  }).length;
  const activeCount = rules.filter((r) => String(r.status) === 'approved' && Boolean(r.active)).length;
  const matchingDurationTerms = terms.filter((t) => !durationYearId || t.academicYearId === durationYearId);

  useEffect(() => {
    loadCategories();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!assignOpen) return;
    resetAssignForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignOpen]);

  useEffect(() => {
    if (!assignOpen) return;
    void (async () => {
      const lists = await Promise.all(
        categories.map(async (c) => {
          const res = await browserApi(`/ledger/categories/${c.id}/items`, {
            method: 'GET',
            csrf: false,
          });
          if (!res.ok) return [];
          const data = (await res.json()) as { items?: Array<{ id: string; name: string }> };
          return (data.items ?? []).map((i) => ({ id: i.id, name: i.name, categoryName: c.name }));
        }),
      );
      setCatalogItems(lists.flat());
    })();
  }, [assignOpen, categories]);

  function resetAssignForm() {
    setKind('waiver');
    setValue('');
    setReason('');
    setTargetKind('item');
    setCategoryId('');
    setItemId('');
    setDurationKind('lifetime');
    setDurationYearId('');
    setDurationTermId('');
  }

  return (
    <div className="ms-led ms-inv">
      <div className="ms-inv-kpis" aria-label="Discount summary">
        <article>
          <p>Rules</p>
          <strong>{selected ? rules.length : '—'}</strong>
          <span>{selected ? 'For this student' : 'Select a student'}</span>
        </article>
        <article>
          <p>Pending approval</p>
          <strong>{selected ? pendingCount : '—'}</strong>
          <span>Needs a second finance user</span>
        </article>
        <article>
          <p>Active</p>
          <strong>{selected ? activeCount : '—'}</strong>
          <span>Frozen on generate when in date</span>
        </article>
      </div>
      <section className="ms-led-board" aria-labelledby="discount-heading">
        <div className="ms-led-board-head">
          <div>
            <h2 id="discount-heading">Discount register</h2>
            <p className="ms-led-meta">
              {selected
                ? `${selected.familyName}, ${selected.givenName}${
                    selected.admissionNumber ? ` (${selected.admissionNumber})` : ''
                  }`
                : 'Choose a student to list rules.'}
            </p>
          </div>
        </div>
        {!selected ? (
          <div className="ms-led-empty">
            <p>Select a student</p>
            <span>Rules are per student. Assign discount opens after you choose one.</span>
          </div>
        ) : rules.length === 0 ? (
          <div className="ms-led-empty">
            <p>No discount rules</p>
            <span>Assign a rule. Generate will not freeze it until another finance user approves.</span>
          </div>
        ) : (
          <div className="ms-led-table-wrap">
            <table className="ms-led-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Type</th>
                  <th scope="col">Value</th>
                  <th scope="col">Scope</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Status</th>
                  <th scope="col"> </th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => {
                  const status = String(r.status ?? 'approved');
                  const active = Boolean(r.active);
                  const pill = discountPill(status, active);
                  return (
                    <tr key={String(r.id)}>
                      <td className="ms-led-strong">{String(r.reason)}</td>
                      <td>{discountTypeLabel(String(r.kind))}</td>
                      <td className="ms-inv-amt">
                        {discountValueLabel(String(r.kind), Number(r.basisValue))}
                      </td>
                      <td>{discountScopeLabel(r)}</td>
                      <td>{String(r.durationLabel ?? `${String(r.startsOn)} – ${String(r.endsOn)}`)}</td>
                      <td>
                        <span className={pill.className}>{pill.label}</span>
                      </td>
                      <td>
                        {status === 'pending_approval' && isAdmin ? (
                          <button
                            type="button"
                            className="ms-led-secondary"
                            disabled={busy !== null}
                            onClick={async () => {
                              setBusy(String(r.id));
                              const res = await browserApi(
                                `/ledger/discount-rules/${String(r.id)}/approve`,
                                { method: 'POST' },
                              );
                              setBusy(null);
                              if (!res.ok) {
                                const data = (await res.json()) as { code?: string; message?: string };
                                setError(
                                  data.message ?? data.code ?? 'School admin must approve this discount',
                                );
                                return;
                              }
                              setError(null);
                              onReload();
                            }}
                          >
                            {busy === String(r.id) ? 'Approving…' : 'Approve'}
                          </button>
                        ) : status === 'pending_apply' && isFinance ? (
                          <button
                            type="button"
                            className="ms-led-secondary"
                            disabled={busy !== null}
                            onClick={async () => {
                              setBusy(`apply-${String(r.id)}`);
                              const res = await browserApi(
                                `/ledger/discount-rules/${String(r.id)}/apply`,
                                { method: 'POST' },
                              );
                              setBusy(null);
                              if (!res.ok) {
                                const data = (await res.json()) as { code?: string; message?: string };
                                setError(
                                  data.message ?? data.code ?? 'Accounts must apply this discount',
                                );
                                return;
                              }
                              setError(null);
                              onReload();
                            }}
                          >
                            {busy === `apply-${String(r.id)}` ? 'Applying…' : 'Apply'}
                          </button>
                        ) : status === 'approved' && active ? (
                          <button
                            type="button"
                            className="ms-led-danger"
                            disabled={busy !== null}
                            onClick={async () => {
                              setBusy(`off-${String(r.id)}`);
                              const res = await browserApi(
                                `/ledger/discount-rules/${String(r.id)}/deactivate`,
                                { method: 'POST' },
                              );
                              setBusy(null);
                              if (!res.ok) {
                                setError('Rule was not deactivated');
                                return;
                              }
                              setError(null);
                              onReload();
                            }}
                          >
                            {busy === `off-${String(r.id)}` ? 'Deactivating…' : 'Deactivate'}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {assignOpen && selected ? (
        <div className="ms-led-modal-root" role="presentation">
          <button
            type="button"
            className="ms-led-modal-backdrop"
            aria-label="Close assign discount"
            onClick={() => onAssignOpenChange(false)}
          />
          <div
            className="ms-led-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="discount-assign-title"
          >
            <header className="ms-led-modal-head">
              <h2 id="discount-assign-title">
                Assign discount — {selected.givenName} {selected.familyName}
              </h2>
              <button type="button" className="ms-led-modal-close" onClick={() => onAssignOpenChange(false)}>
                Close
              </button>
            </header>
            <form
              className="ms-led-modal-body"
              onSubmit={async (e) => {
                e.preventDefault();
                if (reason.trim().length < 3) {
                  setError('Label / description is required');
                  return;
                }
                if (targetKind === 'item' && !itemId) {
                  setError('Select a fee item');
                  return;
                }
                if (targetKind === 'category' && !categoryId) {
                  setError('Select a fee category');
                  return;
                }
                if (durationKind === 'term' && (!durationYearId || !durationTermId)) {
                  setError('Select academic year and term');
                  return;
                }
                if (durationKind === 'session' && !durationYearId) {
                  setError('Select academic year');
                  return;
                }
                let basisValue: number | undefined;
                if (kind === 'percent') {
                  basisValue = Number(value);
                  if (!Number.isInteger(basisValue) || basisValue < 1 || basisValue > 100) {
                    setError('Percent must be a whole number 1–100');
                    return;
                  }
                } else if (kind === 'fixed') {
                  basisValue = nairaToKobo(value) ?? Number.NaN;
                  if (!Number.isInteger(basisValue) || basisValue < 1) {
                    setError('Invalid amount');
                    return;
                  }
                }
                setBusy('submit');
                const payload: Record<string, unknown> = {
                  studentId,
                  targetKind,
                  kind,
                  durationKind,
                  reason: reason.trim(),
                };
                if (targetKind === 'category') payload.feeCategoryId = categoryId;
                if (targetKind === 'item') payload.feeCatalogItemId = itemId;
                if (kind !== 'waiver') payload.basisValue = basisValue;
                if (durationKind === 'term' || durationKind === 'session') {
                  payload.academicYearId = durationYearId;
                }
                if (durationKind === 'term') payload.academicTermId = durationTermId;
                const res = await browserApi('/ledger/discount-rules', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                setBusy(null);
                if (!res.ok) {
                  const data = (await res.json().catch(() => null)) as {
                    message?: string;
                    code?: string;
                  } | null;
                  setError(data?.message ?? data?.code ?? 'Rule not saved');
                  return;
                }
                setError(null);
                onAssignOpenChange(false);
                onReload();
              }}
            >
              <TextField
                id="discount-reason"
                label="Label / description"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                hint="e.g. Staff child reduction, Scholarship"
              />
              <fieldset className="ms-led-choice">
                <legend>Discount type</legend>
                <label>
                  <input
                    type="radio"
                    name="discount-kind"
                    checked={kind === 'percent'}
                    onChange={() => setKind('percent')}
                  />
                  Percentage
                </label>
                <label>
                  <input
                    type="radio"
                    name="discount-kind"
                    checked={kind === 'fixed'}
                    onChange={() => setKind('fixed')}
                  />
                  Fixed amount
                </label>
                <label>
                  <input
                    type="radio"
                    name="discount-kind"
                    checked={kind === 'waiver'}
                    onChange={() => setKind('waiver')}
                  />
                  Full waiver
                </label>
              </fieldset>
              {kind === 'percent' ? (
                <TextField
                  id="discount-value"
                  label="Discount (%)"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
              ) : null}
              {kind === 'fixed' ? (
                <TextField
                  id="discount-amount"
                  label="Amount (naira)"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
              ) : null}
              <fieldset className="ms-led-choice">
                <legend>Applies to</legend>
                <label>
                  <input
                    type="radio"
                    name="discount-target"
                    checked={targetKind === 'item'}
                    onChange={() => setTargetKind('item')}
                  />
                  Specific fee item
                </label>
                <label>
                  <input
                    type="radio"
                    name="discount-target"
                    checked={targetKind === 'category'}
                    onChange={() => setTargetKind('category')}
                  />
                  Entire fee category
                </label>
              </fieldset>
              {targetKind === 'item' ? (
                <SelectOne
                  label="Fee item"
                  value={itemId}
                  onChange={setItemId}
                  options={catalogItems.map((i) => ({
                    id: i.id,
                    label: `${i.name} (${i.categoryName})`,
                  }))}
                />
              ) : (
                <SelectOne
                  label="Fee category"
                  value={categoryId}
                  onChange={setCategoryId}
                  options={categories.map((c) => ({ id: c.id, label: c.name }))}
                />
              )}
              <fieldset className="ms-led-choice">
                <legend>Duration</legend>
                <label>
                  <input
                    type="radio"
                    name="discount-duration"
                    checked={durationKind === 'term'}
                    onChange={() => {
                      setDurationKind('term');
                      setDurationTermId('');
                    }}
                  />
                  Single term
                </label>
                <label>
                  <input
                    type="radio"
                    name="discount-duration"
                    checked={durationKind === 'session'}
                    onChange={() => {
                      setDurationKind('session');
                      setDurationTermId('');
                    }}
                  />
                  Full session
                </label>
                <label>
                  <input
                    type="radio"
                    name="discount-duration"
                    checked={durationKind === 'lifetime'}
                    onChange={() => {
                      setDurationKind('lifetime');
                      setDurationYearId('');
                      setDurationTermId('');
                    }}
                  />
                  Lifetime
                </label>
              </fieldset>
              {durationKind === 'session' || durationKind === 'term' ? (
                <SelectOne
                  label="Academic year"
                  value={durationYearId}
                  onChange={(id) => {
                    setDurationYearId(id);
                    setDurationTermId('');
                  }}
                  options={years.map((y) => ({ id: y.id, label: y.name }))}
                />
              ) : null}
              {durationKind === 'term' ? (
                <SelectOne
                  label="Term"
                  value={durationTermId}
                  onChange={setDurationTermId}
                  options={matchingDurationTerms.map((t) => ({ id: t.id, label: t.name }))}
                />
              ) : null}
              <div className="ms-led-modal-actions">
                <button type="button" className="ms-led-secondary" onClick={() => onAssignOpenChange(false)}>
                  Cancel
                </button>
                <button type="submit" className="ms-led-primary" disabled={busy !== null}>
                  {busy === 'submit'
                    ? 'Submitting…'
                    : isAdmin
                      ? 'Assign for accounts to apply'
                      : 'Submit for admin approval'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function expensePill(status: string): { label: string; className: string } {
  if (status === 'pending_approval') return { label: 'Pending approval', className: 'ms-inv-pill ms-inv-pill-open' };
  if (status === 'approved') return { label: 'Approved', className: 'ms-inv-pill ms-inv-pill-settled' };
  return { label: status.replaceAll('_', ' '), className: 'ms-inv-pill' };
}

function ExpensePanel({
  categories,
  expenses,
  roles,
  accountId,
  filterYearId,
  filterTermId,
  addOpen,
  onAddOpenChange,
  onReload,
  setError,
}: {
  categories: Array<{ id: string; name: string }>;
  expenses: Array<Record<string, unknown>>;
  roles: string[];
  accountId: string;
  filterYearId: string;
  filterTermId: string;
  addOpen: boolean;
  onAddOpenChange: (open: boolean) => void;
  onReload: () => void;
  setError: (s: string | null) => void;
}) {
  const isAdmin = roles.includes('school_admin');
  const isFinance = roles.includes('accounts') || roles.includes('bursar');
  const [catName, setCatName] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [naira, setNaira] = useState('');
  const [incurredOn, setIncurredOn] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState<'cat' | 'save' | string | null>(null);
  const filtersReady = Boolean(filterYearId && filterTermId);
  const approved = expenses.filter((x) => String(x.status ?? 'approved') === 'approved');
  const pending = expenses.filter((x) => String(x.status) === 'pending_approval');
  const total = approved.reduce((sum, x) => sum + Number(x.amountKobo ?? 0), 0);

  useEffect(() => {
    if (!addOpen) return;
    setCatName('');
    setAddingCategory(false);
    setCategoryId('');
    setNaira('');
    setIncurredOn('');
    setDescription('');
  }, [addOpen]);

  return (
    <div className="ms-led ms-inv">
      <div className="ms-inv-kpis" aria-label="Expense summary">
        <article>
          <p>Entries</p>
          <strong>{expenses.length}</strong>
          <span>Raised in this school</span>
        </article>
        <article>
          <p>Approved total</p>
          <strong>{nairaLabel(total)}</strong>
          <span>Used in net position</span>
        </article>
        <article>
          <p>Pending approval</p>
          <strong>{pending.length}</strong>
          <span>Waiting for the counterpart</span>
        </article>
      </div>
      <section className="ms-led-board" aria-labelledby="expense-heading">
        <div className="ms-led-board-head">
          <div>
            <h2 id="expense-heading">Expense register</h2>
            <p className="ms-led-meta">Approved outgoings enter net position. Pending rows do not.</p>
          </div>
        </div>
        {!filtersReady ? (
          <div className="ms-led-empty">
            <p>Select year and term</p>
            <span>The expense register appears after Academic year and Term are chosen.</span>
          </div>
        ) : expenses.length === 0 ? (
          <div className="ms-led-empty">
            <p>No expenses recorded</p>
            <span>Use Add New. The counterpart must approve before net position changes.</span>
          </div>
        ) : (
          <div className="ms-led-table-wrap">
            <table className="ms-led-table">
              <thead>
                <tr>
                  <th scope="col">Number</th>
                  <th scope="col">Category</th>
                  <th scope="col">Date</th>
                  <th scope="col">Description</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col"> </th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((x) => {
                  const status = String(x.status ?? 'approved');
                  const awaiting = String(x.awaitingRole ?? '');
                  const canApprove =
                    status === 'pending_approval' &&
                    String(x.submittedBy ?? '') !== accountId &&
                    ((awaiting === 'school_admin' && isAdmin) || (awaiting === 'finance' && isFinance));
                  const pill = expensePill(status);
                  return (
                    <tr key={String(x.id)}>
                      <td className="ms-led-strong">{String(x.expenseNumber)}</td>
                      <td>{String(x.categoryName)}</td>
                      <td className="ms-led-num">{String(x.incurredOn)}</td>
                      <td>{String(x.description || '—')}</td>
                      <td className="ms-inv-amt">{nairaLabel(Number(x.amountKobo))}</td>
                      <td>
                        <span className={pill.className}>{pill.label}</span>
                      </td>
                      <td>
                        {canApprove ? (
                          <button
                            type="button"
                            className="ms-led-secondary"
                            disabled={busy !== null}
                            onClick={async () => {
                              setBusy(String(x.id));
                              const res = await browserApi(`/ledger/expenses/${String(x.id)}/approve`, {
                                method: 'POST',
                              });
                              setBusy(null);
                              if (!res.ok) {
                                const data = (await res.json()) as { message?: string; code?: string };
                                setError(data.message ?? data.code ?? 'Expense was not approved');
                                return;
                              }
                              setError(null);
                              onReload();
                            }}
                          >
                            {busy === String(x.id) ? 'Approving…' : 'Approve'}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {addOpen ? (
        <div className="ms-led-modal-root" role="presentation">
          <button
            type="button"
            className="ms-led-modal-backdrop"
            aria-label="Close add expense"
            onClick={() => onAddOpenChange(false)}
          />
          <div className="ms-led-modal" role="dialog" aria-modal="true" aria-labelledby="expense-add-title">
            <header className="ms-led-modal-head">
              <h2 id="expense-add-title">Add expense</h2>
              <button type="button" className="ms-led-modal-close" onClick={() => onAddOpenChange(false)}>
                Close
              </button>
            </header>
            <div className="ms-led-modal-body">
              <form
                className="ms-led-dock-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const amountKobo = nairaToKobo(naira);
                  if (amountKobo == null || !categoryId || !incurredOn) {
                    setError('Category, amount, and date are required');
                    return;
                  }
                  setBusy('save');
                  const res = await browserApi('/ledger/expenses', {
                    method: 'POST',
                    body: JSON.stringify({
                      categoryId,
                      amountKobo,
                      incurredOn,
                      description: description.trim() || null,
                    }),
                  });
                  setBusy(null);
                  if (!res.ok) {
                    const data = (await res.json().catch(() => null)) as { message?: string } | null;
                    setError(data?.message ?? 'Expense not recorded');
                    return;
                  }
                  setError(null);
                  onAddOpenChange(false);
                  onReload();
                }}
              >
                <label>
                  Category
                  <select
                    className="ms-input"
                    value={addingCategory ? '__new__' : categoryId}
                    onChange={(e) => {
                      const next = e.target.value;
                      if (next === '__new__') {
                        setAddingCategory(true);
                        setCategoryId('');
                        return;
                      }
                      setAddingCategory(false);
                      setCatName('');
                      setCategoryId(next);
                    }}
                  >
                    <option value="">Select One</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    <option value="__new__">Add new category</option>
                  </select>
                </label>
                {addingCategory ? (
                  <div className="ms-led-cat-new">
                    <TextField
                      id="expense-category-name"
                      label="New category name"
                      value={catName}
                      onChange={(e) => setCatName(e.target.value)}
                    />
                    <button
                      type="button"
                      className="ms-led-secondary"
                      disabled={busy !== null}
                      onClick={async () => {
                        if (!catName.trim()) {
                          setError('Category name is required');
                          return;
                        }
                        setBusy('cat');
                        const res = await browserApi('/ledger/expense-categories', {
                          method: 'POST',
                          body: JSON.stringify({ name: catName.trim() }),
                        });
                        const data = (await res.json().catch(() => null)) as {
                          category?: { id: string };
                        } | null;
                        setBusy(null);
                        if (!res.ok) {
                          setError('Category not created');
                          return;
                        }
                        setError(null);
                        setCatName('');
                        setAddingCategory(false);
                        if (data?.category?.id) setCategoryId(data.category.id);
                        onReload();
                      }}
                    >
                      {busy === 'cat' ? 'Saving…' : 'Save category'}
                    </button>
                  </div>
                ) : null}
                <TextField
                  id="expense-naira"
                  label="Amount (naira)"
                  value={naira}
                  onChange={(e) => setNaira(e.target.value)}
                />
                <TextField
                  id="expense-incurred-on"
                  label="Date incurred"
                  type="date"
                  value={incurredOn}
                  onChange={(e) => setIncurredOn(e.target.value)}
                />
                <TextField
                  id="expense-description"
                  label="Description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <div className="ms-led-modal-actions">
                  <button type="button" className="ms-led-secondary" onClick={() => onAddOpenChange(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="ms-led-primary" disabled={busy !== null}>
                    {busy === 'save' ? 'Submitting…' : 'Submit for approval'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

type OutstandingInvoice = {
  id: string;
  invoiceNumber: string;
  studentId: string;
  givenName: string;
  familyName: string;
  outstandingKobo: number;
  status: string;
};

function RecordPaymentPage({
  termId,
  onRecorded,
}: {
  termId: string;
  onRecorded: () => void;
}) {
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [invoices, setInvoices] = useState<OutstandingInvoice[] | null>(null);
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('');
  const [paidOn, setPaidOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = useMemo(
    () => invoices?.find((i) => i.id === invoiceId) ?? null,
    [invoices, invoiceId],
  );

  useEffect(() => {
    setInvoiceId('');
    setAmount('');
    setMethod('');
    setInvoices(null);
    if (!student) return;
    void (async () => {
      const params = new URLSearchParams({ studentId: student.id });
      if (termId) params.set('academicTermId', termId);
      const res = await browserApi(`/fees/invoices?${params.toString()}`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        setError('Could not load invoices');
        setInvoices([]);
        return;
      }
      const data = (await res.json()) as { invoices: OutstandingInvoice[] };
      const open = (data.invoices ?? []).filter(
        (i) => i.status === 'issued' && Number(i.outstandingKobo) > 0,
      );
      setError(null);
      setInvoices(open);
    })();
  }, [student, termId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!student || !selected || !method) {
      setError('Select a student, an outstanding invoice, and a payment method');
      return;
    }
    const kobo = nairaToKobo(amount);
    if (kobo == null || kobo <= 0) {
      setError('Enter a positive NGN amount');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await browserApi('/payments', {
      method: 'POST',
      body: JSON.stringify({
        studentId: student.id,
        amountKobo: kobo,
        method,
        paidOn,
        idempotencyKey: `hub-${selected.id}-${Date.now()}`,
        allocations: [{ invoiceId: selected.id, amountKobo: kobo }],
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { message?: string } | null;
      setError(data?.message ?? 'Payment was not recorded');
      return;
    }
    setError(null);
    onRecorded();
    setInvoiceId('');
    setAmount('');
    setMethod('');
    const params = new URLSearchParams({ studentId: student.id });
    if (termId) params.set('academicTermId', termId);
    const refresh = await browserApi(`/fees/invoices?${params.toString()}`, {
      method: 'GET',
      csrf: false,
    });
    if (refresh.ok) {
      const data = (await refresh.json()) as { invoices: OutstandingInvoice[] };
      setInvoices(
        (data.invoices ?? []).filter((i) => i.status === 'issued' && Number(i.outstandingKobo) > 0),
      );
    }
  }

  return (
    <div className="ms-led ms-inv">
      <section className="ms-fin-pay-find" aria-label="Find student">
        <DiscountStudentPicker id="pay-student" value={student} onChange={setStudent} wide />
      </section>
      {student && invoices ? (
        <form className="ms-fin-pay" onSubmit={(e) => void submit(e)}>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <p className="ms-fin-caption">Staff-recorded cash, transfer, POS, or other. Not card collection.</p>
          <label>
            Outstanding invoice
            <select
              className="ms-input"
              value={invoiceId}
              onChange={(e) => {
                setInvoiceId(e.target.value);
                const next = invoices.find((i) => i.id === e.target.value);
                if (next) setAmount((next.outstandingKobo / 100).toFixed(2));
              }}
            >
              <option value="">Select One</option>
              {invoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoiceNumber} · {nairaLabel(inv.outstandingKobo)} due
                </option>
              ))}
            </select>
          </label>
          {invoices.length === 0 ? (
            <p>No outstanding invoices for this student in the selected term.</p>
          ) : null}
          <TextField
            id="hub-pay-amount"
            label="Amount (NGN)"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <label>
            Method
            <select className="ms-input" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">Select One</option>
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="pos">POS</option>
              <option value="other">Other</option>
            </select>
          </label>
          <TextField
            id="hub-pay-on"
            label="Paid on"
            type="date"
            value={paidOn}
            onChange={(e) => setPaidOn(e.target.value)}
          />
          <button type="submit" className="ms-led-primary" disabled={busy || !selected}>
            {busy ? 'Recording…' : 'Post staff-recorded payment'}
          </button>
        </form>
      ) : error && student ? (
        <Alert tone="error">{error}</Alert>
      ) : null}
    </div>
  );
}
