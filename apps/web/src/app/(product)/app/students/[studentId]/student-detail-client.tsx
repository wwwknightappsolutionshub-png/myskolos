'use client';

import { FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, NavIcon, TextField, type NavIconName } from '@myskolos/ui';
import { browserApi, browserCsrfToken } from '@/lib/browser-api';

export type FeePaymentRiskValue = 'too_new' | 'low' | 'medium' | 'high' | 'critical';

export type StudentDetailStudent = {
  id: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  dateOfBirth: string;
  status: string;
  sourceApplicationId: string | null;
  gender: string | null;
  contactEmail: string | null;
  addressLine: string | null;
  nationality: string | null;
  religion: string | null;
  notes: string | null;
  stateOfOrigin: string | null;
  transportThisTerm: string | null;
  libraryBooksOut: string | null;
  hostelThisTerm: string | null;
  feePaymentRisk: FeePaymentRiskValue | null;
  customFields: Record<string, string>;
  photoDocumentId: string | null;
  withdrawalOn: string | null;
  withdrawalReason: string | null;
  graduatedOn: string | null;
  graduationNotes: string | null;
  classGroupId: string | null;
  className: string | null;
  enrolledOn: string | null;
};

type AssignedTeacher = {
  staffProfileId: string;
  displayName: string;
  accountId?: string | null;
};

type Enrolment = {
  id: string;
  status: string;
  startedOn: string;
  endedOn?: string | null;
  classGroupId: string;
  className?: string;
  gradeName?: string | null;
  yearName?: string | null;
  academicYearId?: string;
  isCurrent?: boolean;
  assignedTeacher?: AssignedTeacher | null;
};

type GuardianLink = {
  id: string;
  relationship: string;
  guardian: {
    id?: string;
    givenName: string;
    familyName: string;
    email: string | null;
    phone: string | null;
  };
};

type PromoteOption = {
  id: string;
  name: string;
  gradeName: string;
  stepAbove: 1 | 2;
  formTeacher: { staffProfileId: string; displayName: string; accountId?: string } | null;
};

type PromoteTeacher = { staffProfileId: string; displayName: string; accountId?: string };

type LifeGoal = {
  id: string;
  title: string;
  detail: string | null;
  targetOn: string | null;
  status: string;
};

type PreviousTeacher = {
  id: string;
  staffDisplayName: string;
  className: string;
  academicYearName: string | null;
  startedOn: string | null;
  endedOn: string;
  reason: string;
};

type FeeAccountStatus = 'fully_paid' | 'owing' | 'promised' | 'voided';

type FeeAccountRow = {
  invoiceId: string;
  invoiceNumber: string;
  dueOn: string;
  nextDueOn: string | null;
  currency: string;
  totalKobo: number;
  outstandingKobo: number;
  settlement: string;
  accountStatus: FeeAccountStatus;
  accountStatusLabel: string;
  usesSchoolTransport: boolean;
  promisedPayOn: string | null;
  promisedNote: string | null;
  termName: string | null;
  yearName: string | null;
  description: string;
};

type FeeAccountsBundle = {
  rows: FeeAccountRow[];
  summary: {
    owingCount: number;
    paidCount: number;
    promisedCount: number;
    outstandingKobo: number;
    nextDueOn: string | null;
  };
  canEdit: boolean;
};

type FeePaymentRiskBundle = {
  stored: FeePaymentRiskValue | null;
  suggested: { value: FeePaymentRiskValue; label: string; detail: string };
  effective: FeePaymentRiskValue;
  label: string;
  detail: string;
};

export type StudentDetailBundle = {
  student: StudentDetailStudent;
  enrolments: Enrolment[];
  guardians: GuardianLink[];
  promote: {
    currentClass: {
      id: string;
      name: string;
      gradeName: string;
      yearName: string;
    } | null;
    options: PromoteOption[];
    teachers: PromoteTeacher[];
  };
  classTransfer?: {
    currentClass: { id: string; name: string; yearName: string } | null;
    options: Array<{ id: string; name: string; gradeName: string }>;
  };
  lifeGoals: LifeGoal[];
  previousTeachers: PreviousTeacher[];
  health: {
    records: Array<{ id: string; recordOn: string; summary: string; teacherNote: string | null }>;
    vaccinations: Array<{ id: string; vaccineName: string; givenOn: string }>;
    sickbayVisits: Array<{
      id: string;
      visitedOn: string;
      reason: string;
      outcome: string | null;
    }>;
  };
  behaviour: {
    records: Array<{
      id: string;
      kind: string;
      body: string;
      happenedOn: string;
      categoryId?: string | null;
      categoryName?: string | null;
      points?: number | null;
    }>;
    pointsEnabled?: boolean;
    categories?: Array<{ id: string; kind: 'commendation' | 'concern'; name: string; points: number }>;
    discipline: Array<{
      id: string;
      actionType: string;
      reasonStaffOnly: string;
      status: string;
      startsOn: string | null;
      endsOn: string | null;
    }>;
  };
  feeAccounts?: FeeAccountsBundle | null;
  feePaymentRisk?: FeePaymentRiskBundle;
  currentFormTeacher?: AssignedTeacher | null;
  capabilities: {
    canLifecycle: boolean;
    canGraduate: boolean;
    canEditProfile: boolean;
    canWriteCare: boolean;
    canViewLifeGoals?: boolean;
    canWriteLifeGoals?: boolean;
    canViewFees?: boolean;
    canEditFees?: boolean;
  };
};

type TabId =
  | 'bio'
  | 'guardian'
  | 'enrollment'
  | 'behavior'
  | 'health'
  | 'life'
  | 'teachers'
  | 'fees';

const TABS: Array<{ id: TabId; label: string; icon: NavIconName }> = [
  { id: 'bio', label: 'Student Bio', icon: 'students' },
  { id: 'guardian', label: 'Guardian Bio', icon: 'account' },
  { id: 'enrollment', label: 'Enrollment', icon: 'academics' },
  { id: 'behavior', label: 'Behavior', icon: 'shield' },
  { id: 'health', label: 'Health', icon: 'health' },
  { id: 'life', label: 'Life Goals', icon: 'portal' },
  { id: 'teachers', label: 'Previous Teachers', icon: 'staff' },
  { id: 'fees', label: 'Fees & Accounts', icon: 'fees' },
];

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function initials(given: string, family: string): string {
  const a = given.trim().charAt(0);
  const b = family.trim().charAt(0);
  return `${a}${b}`.toUpperCase() || '?';
}

function displayName(s: StudentDetailStudent): string {
  const preferred = s.preferredName?.trim();
  if (preferred) return `${preferred} ${s.familyName}`.trim();
  return `${s.givenName} ${s.familyName}`.trim();
}

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}NGN ${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

function feeStatusClass(status: FeeAccountStatus): string {
  if (status === 'fully_paid') return 'ms-sdp-status-paid';
  if (status === 'promised') return 'ms-sdp-status-promised';
  if (status === 'voided') return 'ms-sdp-status-voided';
  return 'ms-sdp-status-owing';
}

function riskBadgeClass(value: FeePaymentRiskValue): string {
  if (value === 'critical' || value === 'high') return 'ms-sdp-risk-high';
  if (value === 'medium') return 'ms-sdp-risk-medium';
  if (value === 'low') return 'ms-sdp-risk-low';
  return 'ms-sdp-risk-new';
}

async function readApiMessage(res: Response): Promise<string | null> {
  try {
    const data = (await res.json()) as {
      message?: string | { message?: string; code?: string };
      code?: string;
    };
    if (typeof data.message === 'string' && data.message.trim()) return data.message;
    if (data.message && typeof data.message === 'object') {
      if (typeof data.message.message === 'string' && data.message.message.trim()) {
        return data.message.message;
      }
      if (typeof data.message.code === 'string') return data.message.code;
    }
    if (typeof data.code === 'string') return data.code;
  } catch {
    /* ignore */
  }
  return null;
}

type ModalKind = 'withdraw' | 'graduate' | 'promote' | 'transferClass' | 'transferOut' | null;

function normalizeBundle(raw: StudentDetailBundle): StudentDetailBundle {
  const student: StudentDetailStudent = {
    ...raw.student,
    nationality: raw.student.nationality ?? null,
    religion: raw.student.religion ?? null,
    notes: raw.student.notes ?? null,
    stateOfOrigin: raw.student.stateOfOrigin ?? null,
    transportThisTerm: raw.student.transportThisTerm ?? null,
    libraryBooksOut: raw.student.libraryBooksOut ?? null,
    hostelThisTerm: raw.student.hostelThisTerm ?? null,
    feePaymentRisk: raw.student.feePaymentRisk ?? null,
  };
  const suggested = raw.feePaymentRisk?.suggested ?? {
    value: 'too_new' as FeePaymentRiskValue,
    label: 'Too new to say',
    detail: 'Fewer than two terms of fees so far',
  };
  const feePaymentRisk: FeePaymentRiskBundle = {
    stored: raw.feePaymentRisk?.stored ?? student.feePaymentRisk,
    suggested,
    effective: raw.feePaymentRisk?.effective ?? student.feePaymentRisk ?? suggested.value,
    label: raw.feePaymentRisk?.label ?? suggested.label,
    detail: raw.feePaymentRisk?.detail ?? suggested.detail,
  };
  return {
    ...raw,
    student,
    feeAccounts: raw.feeAccounts ?? null,
    feePaymentRisk,
    currentFormTeacher: raw.currentFormTeacher ?? null,
    capabilities: {
      canLifecycle: raw.capabilities?.canLifecycle ?? false,
      canGraduate: raw.capabilities?.canGraduate ?? false,
      canEditProfile: raw.capabilities?.canEditProfile ?? false,
      canWriteCare: raw.capabilities?.canWriteCare ?? false,
      canViewLifeGoals: raw.capabilities?.canViewLifeGoals ?? false,
      canWriteLifeGoals: raw.capabilities?.canWriteLifeGoals ?? false,
      canViewFees: raw.capabilities?.canViewFees ?? false,
      canEditFees: raw.capabilities?.canEditFees ?? false,
    },
  };
}

export function StudentDetailClient({
  bundle: rawBundle,
  roles,
}: {
  bundle: StudentDetailBundle;
  roles: string[];
}) {
  const bundle = useMemo(() => normalizeBundle(rawBundle), [rawBundle]);
  const router = useRouter();
  const uid = useId();
  const photoInputRef = useRef<HTMLInputElement>(null);
  const student = bundle.student;
  const caps = bundle.capabilities;
  const isActive = student.status === 'active';
  const name = displayName(student);

  const visibleTabs = useMemo(
    () =>
      TABS.filter((t) => {
        if (t.id === 'life') return caps.canViewLifeGoals;
        if (t.id === 'fees') return caps.canViewFees;
        return true;
      }),
    [caps.canViewLifeGoals, caps.canViewFees],
  );

  const [tab, setTab] = useState<TabId>('bio');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoBroken, setPhotoBroken] = useState(false);

  const [modal, setModal] = useState<ModalKind>(null);
  const [modalMsg, setModalMsg] = useState<string | null>(null);
  const [modalErr, setModalErr] = useState<string | null>(null);

  const [withdrawalOn, setWithdrawalOn] = useState(todayIso());
  const [withdrawalReason, setWithdrawalReason] = useState('');
  const [graduatedOn, setGraduatedOn] = useState(todayIso());
  const [gradMore, setGradMore] = useState('');
  const [promotedOn, setPromotedOn] = useState(todayIso());
  const [newClassId, setNewClassId] = useState('');
  const [newTeacherId, setNewTeacherId] = useState('');
  const [transferOn, setTransferOn] = useState(todayIso());
  const [transferClassId, setTransferClassId] = useState('');
  const [transferDestination, setTransferDestination] = useState('');
  const [transferReason, setTransferReason] = useState('');

  const [givenName, setGivenName] = useState(student.givenName);
  const [familyName, setFamilyName] = useState(student.familyName);
  const [preferredName, setPreferredName] = useState(student.preferredName ?? '');
  const [dateOfBirth, setDateOfBirth] = useState(student.dateOfBirth);
  const [gender, setGender] = useState(student.gender ?? '');
  const [contactEmail, setContactEmail] = useState(student.contactEmail ?? '');
  const [addressLine, setAddressLine] = useState(student.addressLine ?? '');
  const [nationality, setNationality] = useState(student.nationality ?? '');
  const [religion, setReligion] = useState(student.religion ?? '');
  const [notes, setNotes] = useState(student.notes ?? '');
  const [stateOfOrigin, setStateOfOrigin] = useState(student.stateOfOrigin ?? '');
  const [libraryBooksOut, setLibraryBooksOut] = useState(student.libraryBooksOut ?? '');
  const [hostelThisTerm, setHostelThisTerm] = useState(student.hostelThisTerm ?? '');

  const [gGiven, setGGiven] = useState('');
  const [gFamily, setGFamily] = useState('');
  const [gEmail, setGEmail] = useState('');
  const [gPhone, setGPhone] = useState('');
  const [gRel, setGRel] = useState('guardian');

  const [behKind, setBehKind] = useState<'commendation' | 'concern'>('commendation');
  const [behCategoryId, setBehCategoryId] = useState('');
  const [behBody, setBehBody] = useState('');
  const [behOn, setBehOn] = useState(todayIso());
  const [discType, setDiscType] = useState<'warning' | 'detention' | 'suspension' | 'exclusion'>(
    'warning',
  );
  const [discReason, setDiscReason] = useState('');
  const [discStart, setDiscStart] = useState('');
  const [discEnd, setDiscEnd] = useState('');

  const [vacName, setVacName] = useState('');
  const [vacOn, setVacOn] = useState(todayIso());
  const [healthOn, setHealthOn] = useState(todayIso());
  const [healthSummary, setHealthSummary] = useState('');
  const [healthNote, setHealthNote] = useState('');
  const [sickOn, setSickOn] = useState(todayIso());
  const [sickReason, setSickReason] = useState('');
  const [sickOutcome, setSickOutcome] = useState('');

  const [goalTitle, setGoalTitle] = useState('');
  const [goalDetail, setGoalDetail] = useState('');
  const [goalTarget, setGoalTarget] = useState('');

  const [promiseInvoiceId, setPromiseInvoiceId] = useState<string | null>(null);
  const [promisePayOn, setPromisePayOn] = useState('');
  const [promiseNote, setPromiseNote] = useState('');

  const customEntries = useMemo(
    () => Object.entries(student.customFields ?? {}).filter(([, v]) => String(v).trim().length > 0),
    [student.customFields],
  );

  const isStaff = useMemo(
    () =>
      roles.some((r) =>
        ['school_admin', 'teacher', 'bursar', 'accounts', 'platform_admin'].includes(r),
      ),
    [roles],
  );

  const canEditFees = caps.canEditFees && (bundle.feeAccounts?.canEdit ?? true);

  useEffect(() => {
    setGivenName(student.givenName);
    setFamilyName(student.familyName);
    setPreferredName(student.preferredName ?? '');
    setDateOfBirth(student.dateOfBirth);
    setGender(student.gender ?? '');
    setContactEmail(student.contactEmail ?? '');
    setAddressLine(student.addressLine ?? '');
    setNationality(student.nationality ?? '');
    setReligion(student.religion ?? '');
    setNotes(student.notes ?? '');
    setStateOfOrigin(student.stateOfOrigin ?? '');
    setLibraryBooksOut(student.libraryBooksOut ?? '');
    setHostelThisTerm(student.hostelThisTerm ?? '');
    setPhotoPreviewUrl(null);
    setPhotoBroken(false);
  }, [student]);

  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === tab)) {
      setTab('bio');
    }
  }, [visibleTabs, tab]);

  function openModal(kind: ModalKind) {
    setModalMsg(null);
    setModalErr(null);
    setWithdrawalOn(todayIso());
    setWithdrawalReason('');
    setGraduatedOn(todayIso());
    setGradMore('');
    setPromotedOn(todayIso());
    const first = bundle.promote.options[0];
    setNewClassId(first?.id ?? '');
    setNewTeacherId(first?.formTeacher?.staffProfileId ?? '');
    setModal(kind);
  }

  function closeModal() {
    if (busy) return;
    setModal(null);
    setModalMsg(null);
    setModalErr(null);
  }

  function onNewClassChange(classId: string) {
    setNewClassId(classId);
    const opt = bundle.promote.options.find((o) => o.id === classId);
    if (opt?.formTeacher?.staffProfileId) {
      setNewTeacherId(opt.formTeacher.staffProfileId);
    }
  }

  function resetBioForm() {
    setGivenName(student.givenName);
    setFamilyName(student.familyName);
    setPreferredName(student.preferredName ?? '');
    setDateOfBirth(student.dateOfBirth);
    setGender(student.gender ?? '');
    setContactEmail(student.contactEmail ?? '');
    setAddressLine(student.addressLine ?? '');
    setNationality(student.nationality ?? '');
    setReligion(student.religion ?? '');
    setNotes(student.notes ?? '');
    setStateOfOrigin(student.stateOfOrigin ?? '');
    setLibraryBooksOut(student.libraryBooksOut ?? '');
    setHostelThisTerm(student.hostelThisTerm ?? '');
    setPhotoPreviewUrl(null);
    setEditing(false);
  }

  function resetLifeGoalForm() {
    setGoalTitle('');
    setGoalDetail('');
    setGoalTarget('');
  }

  async function uploadPhoto(file: File): Promise<{ id: string | null; error: string | null }> {
    const body = new FormData();
    body.append('file', file);
    body.append('title', `Student photo ${student.id.slice(0, 8)}`);
    body.append('category', 'student');
    body.append('ownerType', 'student');
    body.append('ownerId', student.id);
    let token: string;
    try {
      token = await browserCsrfToken();
    } catch {
      return { id: null, error: 'Could not start a secure upload session. Refresh and try again.' };
    }
    const res = await fetch('/api/v1/documents', {
      method: 'POST',
      body,
      credentials: 'include',
      headers: { 'x-csrf-token': token },
    });
    if (!res.ok) {
      const msg = await readApiMessage(res);
      return { id: null, error: msg ?? `Photo upload failed (${res.status}).` };
    }
    const data = (await res.json()) as { document?: { id?: string } };
    const id = data.document?.id ?? null;
    return { id, error: id ? null : 'Upload succeeded but no document id was returned.' };
  }

  async function onPhotoSelected(file: File | null) {
    if (!file || !caps.canEditProfile || !editing) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file for the student photo (JPEG or PNG).');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const objectUrl = URL.createObjectURL(file);
      setPhotoPreviewUrl(objectUrl);
      const uploaded = await uploadPhoto(file);
      if (!uploaded.id) {
        setError(uploaded.error ?? 'Photo upload did not complete.');
        setPhotoPreviewUrl(null);
        return;
      }
      const res = await browserApi(`/students/${student.id}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ photoDocumentId: uploaded.id }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Photo uploaded but could not be linked to the student.');
        return;
      }
      setPhotoBroken(false);
      setMessage('Photo saved');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (!caps.canEditProfile) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/students/${student.id}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({
          givenName,
          familyName,
          preferredName: preferredName.trim() || null,
          dateOfBirth,
          gender: gender || null,
          contactEmail: contactEmail.trim() || null,
          addressLine: addressLine.trim() || null,
          nationality: nationality.trim() || null,
          religion: religion.trim() || null,
          notes: notes.trim() || null,
          stateOfOrigin: stateOfOrigin.trim() || null,
          libraryBooksOut: libraryBooksOut.trim() || null,
          hostelThisTerm: hostelThisTerm.trim() || null,
        }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      setMessage('Successfully saved');
      setEditing(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function submitWithdraw(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setModalErr(null);
    setModalMsg(null);
    try {
      const res = await browserApi(`/students/${student.id}/withdraw`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ withdrawalOn, reason: withdrawalReason }),
      });
      if (!res.ok) {
        setModalErr((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      const msg = (await readApiMessage(res)) ?? 'Successfully saved';
      setModalMsg(msg);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function submitGraduate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setModalErr(null);
    setModalMsg(null);
    try {
      const res = await browserApi(`/students/${student.id}/graduate`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          graduatedOn,
          moreDetails: gradMore.trim() || null,
        }),
      });
      if (!res.ok) {
        setModalErr((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      const msg = (await readApiMessage(res)) ?? 'Successfully saved';
      setModalMsg(msg);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function submitTransferClass(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setModalErr(null);
    setModalMsg(null);
    try {
      const res = await browserApi(`/students/${student.id}/transfer-class`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          transferredOn: transferOn,
          newClassGroupId: transferClassId,
        }),
      });
      if (!res.ok) {
        setModalErr((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      const msg = (await readApiMessage(res)) ?? 'Successfully saved';
      setModalMsg(msg);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function submitTransferOut(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setModalErr(null);
    setModalMsg(null);
    try {
      const res = await browserApi(`/students/${student.id}/transfer-out`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          transferredOn: transferOn,
          destination: transferDestination,
          reason: transferReason,
        }),
      });
      if (!res.ok) {
        setModalErr((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      const msg = (await readApiMessage(res)) ?? 'Successfully saved';
      setModalMsg(msg);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function submitPromote(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setModalErr(null);
    setModalMsg(null);
    try {
      const res = await browserApi(`/students/${student.id}/promote`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          promotedOn,
          newClassGroupId: newClassId,
          newClassTeacherStaffId: newTeacherId || null,
        }),
      });
      if (!res.ok) {
        setModalErr((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      const msg = (await readApiMessage(res)) ?? 'Successfully saved';
      setModalMsg(msg);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function addGuardian(e: FormEvent) {
    e.preventDefault();
    if (!caps.canEditProfile) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/students/${student.id}/guardians`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          givenName: gGiven,
          familyName: gFamily,
          relationship: gRel,
          email: gEmail.trim() || null,
          phone: gPhone.trim() || null,
        }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      setGGiven('');
      setGFamily('');
      setGEmail('');
      setGPhone('');
      setMessage('Successfully saved');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function addBehaviour(e: FormEvent) {
    e.preventDefault();
    if (!caps.canWriteCare) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/students/${student.id}/behaviour-records`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          kind: behKind,
          body: behBody,
          happenedOn: behOn,
          categoryId: behCategoryId || null,
        }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      setBehBody('');
      setMessage('Successfully saved');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function addDiscipline(e: FormEvent) {
    e.preventDefault();
    if (!caps.canWriteCare) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/students/${student.id}/discipline-actions`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          actionType: discType,
          reasonStaffOnly: discReason,
          startsOn: discStart.trim() || null,
          endsOn: discEnd.trim() || null,
        }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      setDiscReason('');
      setDiscStart('');
      setDiscEnd('');
      setMessage('Successfully saved');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function addHealthRecord(e: FormEvent) {
    e.preventDefault();
    if (!caps.canWriteCare) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/students/${student.id}/health-records`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          recordOn: healthOn,
          summary: healthSummary,
          teacherNote: healthNote.trim() || null,
        }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      setHealthSummary('');
      setHealthNote('');
      setMessage('Successfully saved');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function addVaccination(e: FormEvent) {
    e.preventDefault();
    if (!caps.canWriteCare) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/students/${student.id}/vaccinations`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ vaccineName: vacName, givenOn: vacOn }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      setVacName('');
      setMessage('Successfully saved');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function addSickbay(e: FormEvent) {
    e.preventDefault();
    if (!caps.canWriteCare) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/students/${student.id}/sickbay-visits`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          visitedOn: sickOn,
          reason: sickReason,
          outcome: sickOutcome.trim() || null,
        }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      setSickReason('');
      setSickOutcome('');
      setMessage('Successfully saved');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function addLifeGoal(e: FormEvent) {
    e.preventDefault();
    if (!caps.canWriteLifeGoals) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/students/${student.id}/life-goals`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          title: goalTitle,
          detail: goalDetail.trim() || null,
          targetOn: goalTarget.trim() || null,
        }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      resetLifeGoalForm();
      setMessage('Successfully saved');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  function startPromiseEdit(row: FeeAccountRow) {
    setPromiseInvoiceId(row.invoiceId);
    setPromisePayOn(row.promisedPayOn ?? '');
    setPromiseNote(row.promisedNote ?? '');
  }

  function cancelPromiseEdit() {
    setPromiseInvoiceId(null);
    setPromisePayOn('');
    setPromiseNote('');
  }

  async function savePromise(e: FormEvent) {
    e.preventDefault();
    if (!canEditFees || !promiseInvoiceId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/fees/invoices/${promiseInvoiceId}/promise`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          promisedPayOn: promisePayOn.trim() || null,
          promisedNote: promiseNote.trim() || null,
        }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      setMessage('Payment promise saved');
      cancelPromiseEdit();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function clearPromise(invoiceId: string) {
    if (!canEditFees) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/fees/invoices/${invoiceId}/promise`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ promisedPayOn: null, promisedNote: null }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      setMessage('Payment promise cleared');
      if (promiseInvoiceId === invoiceId) cancelPromiseEdit();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function setTransportOptIn(invoiceId: string, usesSchoolTransport: boolean) {
    if (!canEditFees) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/fees/invoices/${invoiceId}/transport`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ usesSchoolTransport }),
      });
      if (!res.ok) {
        setError((await readApiMessage(res)) ?? 'Failed Saving');
        return;
      }
      setMessage(
        usesSchoolTransport
          ? 'School bus marked for this term'
          : 'School bus cleared for this term',
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const showLifecycle = caps.canLifecycle && isActive;
  const showGraduate = caps.canGraduate && isActive;
  const photoSrc =
    photoPreviewUrl ??
    (!photoBroken && student.photoDocumentId
      ? `/api/v1/documents/${student.photoDocumentId}/download`
      : null);
  const risk = bundle.feePaymentRisk!;

  return (
    <div className="ms-sdp" data-hydrated="true">
      <a className="ms-sdp-back" href="/app/students">
        ← Students
      </a>

      <header className="ms-sdp-header">
        <div className="ms-sdp-identity">
          <div className="ms-sdp-avatar" aria-hidden="true">
            {photoSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={photoSrc}
                alt=""
                className="ms-sdp-avatar-img"
                onError={() => setPhotoBroken(true)}
              />
            ) : (
              initials(student.givenName, student.familyName)
            )}
          </div>
          <div className="ms-sdp-identity-text">
            <p className="ms-sdp-name">{name}</p>
            <p className="ms-sdp-meta">
              <span className="ms-sdp-admission">{student.admissionNumber}</span>
              <span className={`ms-stu-pill ms-stu-pill-${student.status}`}>{student.status}</span>
              {student.className ? (
                <span className="ms-sdp-class">{student.className}</span>
              ) : null}
            </p>
          </div>
        </div>
        <div className="ms-sdp-actions">
          {caps.canEditProfile ? (
            <button
              type="button"
              className="ms-sdp-btn"
              onClick={() => {
                setTab('bio');
                setEditing(true);
              }}
            >
              <NavIcon name="settings" />
              Edit
            </button>
          ) : null}
          {caps.canLifecycle ? (
            <button
              type="button"
              className="ms-sdp-btn ms-sdp-btn-warn"
              disabled={!showLifecycle || busy}
              hidden={!isActive}
              onClick={() => openModal('withdraw')}
            >
              <NavIcon name="lifecycle" />
              Withdraw
            </button>
          ) : null}
          {caps.canLifecycle ? (
            <button
              type="button"
              className="ms-sdp-btn ms-sdp-btn-primary"
              disabled={!showLifecycle || busy}
              hidden={!isActive}
              onClick={() => openModal('promote')}
            >
              <NavIcon name="academics" />
              Promote
            </button>
          ) : null}
          {caps.canLifecycle ? (
            <button
              type="button"
              className="ms-sdp-btn"
              disabled={!showLifecycle || busy}
              hidden={!isActive}
              onClick={() => openModal('transferClass')}
            >
              <NavIcon name="academics" />
              Class transfer
            </button>
          ) : null}
          {caps.canLifecycle ? (
            <button
              type="button"
              className="ms-sdp-btn ms-sdp-btn-warn"
              disabled={!showLifecycle || busy}
              hidden={!isActive}
              onClick={() => openModal('transferOut')}
            >
              <NavIcon name="lifecycle" />
              Transfer out
            </button>
          ) : null}
          {caps.canGraduate ? (
            <button
              type="button"
              className="ms-sdp-btn ms-sdp-btn-accent"
              disabled={!showGraduate || busy}
              hidden={!isActive}
              onClick={() => openModal('graduate')}
            >
              <NavIcon name="assessments" />
              Graduate
            </button>
          ) : null}
        </div>
      </header>

      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <div className="ms-sdp-tabs" role="tablist" aria-label="Student profile sections">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className={`ms-sdp-tab${tab === t.id ? ' ms-sdp-tab-on' : ''}`}
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            <NavIcon name={t.icon} />
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'bio' ? (
        <section className="ms-sdp-panel" aria-labelledby={`${uid}-bio`}>
          <h2 id={`${uid}-bio`} className="ms-sdp-panel-title">
            Student Bio
          </h2>
          <div className="ms-sdp-bio-layout">
            <div
              className={`ms-sdp-photo${editing && caps.canEditProfile ? ' ms-sdp-photo-editable' : ''}`}
              role={editing && caps.canEditProfile ? 'button' : undefined}
              tabIndex={editing && caps.canEditProfile ? 0 : undefined}
              aria-label={
                editing && caps.canEditProfile ? 'Upload student photo' : undefined
              }
              onClick={() => {
                if (editing && caps.canEditProfile && !busy) photoInputRef.current?.click();
              }}
              onKeyDown={(e) => {
                if (!editing || !caps.canEditProfile || busy) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  photoInputRef.current?.click();
                }
              }}
            >
              {photoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photoSrc}
                  alt=""
                  className="ms-sdp-photo-img"
                  onError={() => setPhotoBroken(true)}
                />
              ) : (
                <span className="ms-sdp-photo-initials">
                  {initials(student.givenName, student.familyName)}
                </span>
              )}
              <span className="ms-sdp-photo-mark">
                {editing && caps.canEditProfile
                  ? photoSrc
                    ? 'Change photo'
                    : 'Add photo'
                  : photoSrc
                    ? 'Photo on file'
                    : 'No photo'}
              </span>
              {editing && caps.canEditProfile ? (
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  className="ms-sdp-photo-input"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    void onPhotoSelected(file);
                  }}
                />
              ) : null}
            </div>
            {editing && caps.canEditProfile ? (
              <form className="ms-sdp-form" onSubmit={saveProfile}>
                <div className="ms-sdp-form-grid">
                  <TextField
                    id={`${uid}-gn`}
                    label="Given name"
                    value={givenName}
                    onChange={(e) => setGivenName(e.target.value)}
                    required
                    disabled={busy}
                  />
                  <TextField
                    id={`${uid}-fn`}
                    label="Family name"
                    value={familyName}
                    onChange={(e) => setFamilyName(e.target.value)}
                    required
                    disabled={busy}
                  />
                  <TextField
                    id={`${uid}-pn`}
                    label="Preferred name"
                    value={preferredName}
                    onChange={(e) => setPreferredName(e.target.value)}
                    disabled={busy}
                  />
                  <TextField
                    id={`${uid}-dob`}
                    label="Date of birth"
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    required
                    disabled={busy}
                  />
                  <label className="ms-label" htmlFor={`${uid}-gender`}>
                    Gender
                    <select
                      id={`${uid}-gender`}
                      className="ms-input"
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      disabled={busy}
                    >
                      <option value="">—</option>
                      <option value="female">female</option>
                      <option value="male">male</option>
                      <option value="other">other</option>
                      <option value="unspecified">unspecified</option>
                    </select>
                  </label>
                  <TextField
                    id={`${uid}-em`}
                    label="Contact email"
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    disabled={busy}
                  />
                  <TextField
                    id={`${uid}-nat`}
                    label="Nationality"
                    value={nationality}
                    onChange={(e) => setNationality(e.target.value)}
                    disabled={busy}
                  />
                  <TextField
                    id={`${uid}-rel`}
                    label="Religion"
                    value={religion}
                    onChange={(e) => setReligion(e.target.value)}
                    disabled={busy}
                  />
                  <TextField
                    id={`${uid}-soo`}
                    label="State of origin"
                    value={stateOfOrigin}
                    onChange={(e) => setStateOfOrigin(e.target.value)}
                    disabled={busy}
                  />
                  <TextField
                    id={`${uid}-lib`}
                    label="Library books out"
                    value={libraryBooksOut}
                    onChange={(e) => setLibraryBooksOut(e.target.value)}
                    disabled={busy}
                  />
                  <TextField
                    id={`${uid}-host`}
                    label="Hostel this term"
                    value={hostelThisTerm}
                    onChange={(e) => setHostelThisTerm(e.target.value)}
                    disabled={busy}
                  />
                  <div className="ms-sdp-bursary-readonly">
                    <span className="ms-label">Transport this term</span>
                    <p className="ms-sdp-bursary-value">
                      {student.transportThisTerm ?? '—'}
                      <span className="ms-sdp-fees-sub">From bursary / fee accounts</span>
                    </p>
                  </div>
                  <div className="ms-sdp-bursary-readonly">
                    <span className="ms-label">Fee payment risk</span>
                    <p className="ms-sdp-bursary-value">
                      <span className={`ms-sdp-risk-badge ${riskBadgeClass(risk.effective)}`}>
                        {risk.label}
                      </span>
                      <span className="ms-sdp-fees-sub">Updated from fee payment status</span>
                    </p>
                  </div>
                </div>
                <TextField
                  id={`${uid}-addr`}
                  label="Address"
                  value={addressLine}
                  onChange={(e) => setAddressLine(e.target.value)}
                  disabled={busy}
                />
                <label className="ms-label" htmlFor={`${uid}-notes`}>
                  Notes
                </label>
                <textarea
                  id={`${uid}-notes`}
                  className="ms-input ms-sdp-textarea"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={busy}
                  rows={3}
                />
                <div className="ms-sdp-form-actions">
                  <Button type="submit" disabled={busy}>
                    Save profile
                  </Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={resetBioForm}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <dl className="ms-sdp-dl">
                <div>
                  <dt>Given name</dt>
                  <dd>{student.givenName}</dd>
                </div>
                <div>
                  <dt>Family name</dt>
                  <dd>{student.familyName}</dd>
                </div>
                <div>
                  <dt>Preferred name</dt>
                  <dd>{student.preferredName ?? '—'}</dd>
                </div>
                <div>
                  <dt>Date of birth</dt>
                  <dd>{student.dateOfBirth}</dd>
                </div>
                <div>
                  <dt>Gender</dt>
                  <dd>{student.gender ?? '—'}</dd>
                </div>
                <div>
                  <dt>Contact email</dt>
                  <dd>{student.contactEmail ?? '—'}</dd>
                </div>
                <div className="ms-sdp-dl-wide">
                  <dt>Address</dt>
                  <dd>{student.addressLine ?? '—'}</dd>
                </div>
                <div>
                  <dt>Nationality</dt>
                  <dd>{student.nationality ?? '—'}</dd>
                </div>
                <div>
                  <dt>Religion</dt>
                  <dd>{student.religion ?? '—'}</dd>
                </div>
                <div>
                  <dt>State of origin</dt>
                  <dd>{student.stateOfOrigin ?? '—'}</dd>
                </div>
                <div>
                  <dt>Transport this term</dt>
                  <dd>
                    {student.transportThisTerm ?? '—'}
                    <span className="ms-sdp-fees-sub">From bursary / fee accounts</span>
                  </dd>
                </div>
                <div>
                  <dt>Library books out</dt>
                  <dd>{student.libraryBooksOut ?? '—'}</dd>
                </div>
                <div>
                  <dt>Hostel this term</dt>
                  <dd>{student.hostelThisTerm ?? '—'}</dd>
                </div>
                <div className="ms-sdp-dl-wide">
                  <dt>Notes</dt>
                  <dd>{student.notes ?? '—'}</dd>
                </div>
                <div className="ms-sdp-dl-wide">
                  <dt>Fee payment risk (from bursary)</dt>
                  <dd>
                    <span className={`ms-sdp-risk-badge ${riskBadgeClass(risk.effective)}`}>
                      {risk.label}
                    </span>
                    {risk.detail ? (
                      <span className="ms-sdp-risk-detail">{risk.detail}</span>
                    ) : null}
                  </dd>
                </div>
                {student.withdrawalOn ? (
                  <div className="ms-sdp-dl-wide">
                    <dt>Withdrawal</dt>
                    <dd>
                      {student.withdrawalOn}
                      {student.withdrawalReason ? ` · ${student.withdrawalReason}` : ''}
                    </dd>
                  </div>
                ) : null}
                {student.graduatedOn ? (
                  <div className="ms-sdp-dl-wide">
                    <dt>Graduated</dt>
                    <dd>
                      {student.graduatedOn}
                      {student.graduationNotes ? ` · ${student.graduationNotes}` : ''}
                    </dd>
                  </div>
                ) : null}
                {student.sourceApplicationId ? (
                  <div className="ms-sdp-dl-wide">
                    <dt>Source application</dt>
                    <dd>
                      <a href={`/app/admissions/${student.sourceApplicationId}`}>Open application</a>
                    </dd>
                  </div>
                ) : null}
              </dl>
            )}
          </div>
          {customEntries.length > 0 ? (
            <div className="ms-sdp-custom">
              <h3>Custom fields</h3>
              <dl className="ms-sdp-dl">
                {customEntries.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === 'guardian' ? (
        <section className="ms-sdp-panel" aria-labelledby={`${uid}-gua`}>
          <h2 id={`${uid}-gua`} className="ms-sdp-panel-title">
            Guardian Bio
          </h2>
          <p className="ms-sdp-note">
            Links are school-local. A relationship is not guardian portal access.
          </p>
          {bundle.guardians.length === 0 ? (
            <p className="ms-sdp-empty">No guardians linked.</p>
          ) : (
            <ul className="ms-sdp-card-list">
              {bundle.guardians.map((l) => (
                <li key={l.id} className="ms-sdp-card">
                  <strong>
                    {l.guardian.givenName} {l.guardian.familyName}
                  </strong>
                  <span className="ms-sdp-card-meta">{l.relationship}</span>
                  {l.guardian.email ? <span>{l.guardian.email}</span> : null}
                  {l.guardian.phone ? <span>{l.guardian.phone}</span> : null}
                </li>
              ))}
            </ul>
          )}
          {caps.canEditProfile ? (
            <form className="ms-sdp-form ms-sdp-form-block" onSubmit={addGuardian}>
              <h3 className="ms-sdp-subhead">Add guardian</h3>
              <div className="ms-sdp-form-grid">
                <TextField
                  id={`${uid}-ggn`}
                  label="Given name"
                  value={gGiven}
                  onChange={(e) => setGGiven(e.target.value)}
                  required
                  disabled={busy}
                />
                <TextField
                  id={`${uid}-gfn`}
                  label="Family name"
                  value={gFamily}
                  onChange={(e) => setGFamily(e.target.value)}
                  required
                  disabled={busy}
                />
                <TextField
                  id={`${uid}-gem`}
                  label="Email"
                  type="email"
                  value={gEmail}
                  onChange={(e) => setGEmail(e.target.value)}
                  disabled={busy}
                />
                <TextField
                  id={`${uid}-gph`}
                  label="Phone"
                  value={gPhone}
                  onChange={(e) => setGPhone(e.target.value)}
                  disabled={busy}
                />
              </div>
              <label className="ms-label" htmlFor={`${uid}-grel`}>
                Relationship
              </label>
              <select
                id={`${uid}-grel`}
                className="ms-input"
                value={gRel}
                onChange={(e) => setGRel(e.target.value)}
                disabled={busy}
              >
                {['father', 'mother', 'parent', 'guardian', 'other'].map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <div className="ms-sdp-form-actions">
                <Button type="submit" disabled={busy}>
                  Link guardian
                </Button>
              </div>
            </form>
          ) : null}
        </section>
      ) : null}

      {tab === 'enrollment' ? (
        <section className="ms-sdp-panel" aria-labelledby={`${uid}-enr`}>
          <h2 id={`${uid}-enr`} className="ms-sdp-panel-title">
            Enrollment
          </h2>
          {bundle.currentFormTeacher ? (
            <p className="ms-sdp-note ms-sdp-note-staff">
              Current form teacher: <strong>{bundle.currentFormTeacher.displayName}</strong>
            </p>
          ) : null}
          {bundle.enrolments.length === 0 ? (
            <p className="ms-sdp-empty">No enrolments recorded.</p>
          ) : (
            <ul className="ms-sdp-card-list">
              {bundle.enrolments.map((en) => (
                <li
                  key={en.id}
                  className={`ms-sdp-card${en.isCurrent ? ' ms-sdp-card-current' : ''}`}
                >
                  <strong>
                    {en.className ?? en.classGroupId}
                    {en.isCurrent ? ' · Current class' : ''}
                  </strong>
                  <span className="ms-sdp-card-meta">
                    {[en.gradeName, en.yearName].filter(Boolean).join(' · ') || '—'}
                  </span>
                  <span>
                    enrolled from {en.startedOn}
                    {en.endedOn ? ` · ended ${en.endedOn}` : ''}
                  </span>
                  {en.assignedTeacher?.displayName ? (
                    <span className="ms-sdp-card-meta">
                      Teacher: {en.assignedTeacher.displayName}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {tab === 'behavior' ? (
        <section className="ms-sdp-panel" aria-labelledby={`${uid}-beh`}>
          <h2 id={`${uid}-beh`} className="ms-sdp-panel-title">
            Behavior
          </h2>
          {isStaff ? (
            <p className="ms-sdp-note ms-sdp-note-staff">
              Staff only: behaviour and discipline notes stay inside the school workspace. They are
              not shown on the guardian or student portal.
            </p>
          ) : (
            <p className="ms-sdp-note">Behaviour records are limited to authorised school staff.</p>
          )}
          {caps.canWriteCare ? (
            <form className="ms-sdp-form ms-sdp-form-block" onSubmit={addBehaviour}>
              <h3 className="ms-sdp-subhead">Commendation or concern</h3>
              <div className="ms-sdp-form-grid">
                <label className="ms-label" htmlFor={`${uid}-bkind`}>
                  Kind
                  <select
                    id={`${uid}-bkind`}
                    className="ms-input"
                    value={behKind}
                    onChange={(e) => {
                      setBehKind(e.target.value as 'commendation' | 'concern');
                      setBehCategoryId('');
                    }}
                    disabled={busy}
                  >
                    <option value="commendation">commendation</option>
                    <option value="concern">concern</option>
                  </select>
                </label>
                {bundle.behaviour.pointsEnabled ? (
                  <label className="ms-label" htmlFor={`${uid}-bcat`}>
                    Category
                    <select
                      id={`${uid}-bcat`}
                      className="ms-input"
                      value={behCategoryId}
                      onChange={(e) => setBehCategoryId(e.target.value)}
                      required
                      disabled={busy}
                    >
                      <option value="">Choose category</option>
                      {(bundle.behaviour.categories ?? [])
                        .filter((c) => c.kind === behKind)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.points} pts)
                          </option>
                        ))}
                    </select>
                  </label>
                ) : null}
                <TextField
                  id={`${uid}-bon`}
                  label="When"
                  type="date"
                  value={behOn}
                  onChange={(e) => setBehOn(e.target.value)}
                  required
                  disabled={busy}
                />
              </div>
              <label className="ms-label" htmlFor={`${uid}-bbody`}>
                What happened
              </label>
              <textarea
                id={`${uid}-bbody`}
                className="ms-input ms-sdp-textarea"
                value={behBody}
                onChange={(e) => setBehBody(e.target.value)}
                required
                disabled={busy}
                rows={3}
              />
              <div className="ms-sdp-form-actions">
                <Button type="submit" disabled={busy}>
                  Save record
                </Button>
              </div>
            </form>
          ) : null}
          {bundle.behaviour.records.length === 0 ? (
            <p className="ms-sdp-empty">No behaviour records yet.</p>
          ) : (
            <ul className="ms-sdp-card-list">
              {bundle.behaviour.records.map((r) => (
                <li key={r.id} className="ms-sdp-card">
                  <strong className={`ms-sdp-beh-${r.kind}`}>{r.kind}</strong>
                  <span className="ms-sdp-card-meta">{r.happenedOn}</span>
                  {r.categoryName ? (
                    <span className="ms-sdp-card-meta">
                      {r.categoryName}
                      {r.points != null ? ` · ${r.points} pts` : ''}
                    </span>
                  ) : null}
                  <span>{r.body}</span>
                </li>
              ))}
            </ul>
          )}
          {caps.canWriteCare ? (
            <form className="ms-sdp-form ms-sdp-form-block" onSubmit={addDiscipline}>
              <h3 className="ms-sdp-subhead">Propose discipline</h3>
              <div className="ms-sdp-form-grid">
                <label className="ms-label" htmlFor={`${uid}-dtype`}>
                  Action type
                  <select
                    id={`${uid}-dtype`}
                    className="ms-input"
                    value={discType}
                    onChange={(e) =>
                      setDiscType(
                        e.target.value as 'warning' | 'detention' | 'suspension' | 'exclusion',
                      )
                    }
                    disabled={busy}
                  >
                    <option value="warning">warning</option>
                    <option value="detention">detention</option>
                    <option value="suspension">suspension</option>
                    <option value="exclusion">exclusion</option>
                  </select>
                </label>
                <TextField
                  id={`${uid}-ds`}
                  label="Starts on"
                  type="date"
                  value={discStart}
                  onChange={(e) => setDiscStart(e.target.value)}
                  disabled={busy}
                />
                <TextField
                  id={`${uid}-de`}
                  label="Ends on"
                  type="date"
                  value={discEnd}
                  onChange={(e) => setDiscEnd(e.target.value)}
                  disabled={busy}
                />
              </div>
              <label className="ms-label" htmlFor={`${uid}-dreason`}>
                Staff-only reason
              </label>
              <textarea
                id={`${uid}-dreason`}
                className="ms-input ms-sdp-textarea"
                value={discReason}
                onChange={(e) => setDiscReason(e.target.value)}
                required
                disabled={busy}
                rows={3}
              />
              <div className="ms-sdp-form-actions">
                <Button type="submit" disabled={busy}>
                  Propose action
                </Button>
              </div>
            </form>
          ) : null}
          {bundle.behaviour.discipline.length > 0 ? (
            <ul className="ms-sdp-card-list">
              {bundle.behaviour.discipline.map((d) => (
                <li key={d.id} className="ms-sdp-card">
                  <strong>
                    {d.actionType} · {d.status}
                  </strong>
                  <span className="ms-sdp-card-meta">
                    {[d.startsOn, d.endsOn].filter(Boolean).join(' → ') || 'dates TBD'}
                  </span>
                  <span>{d.reasonStaffOnly}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {tab === 'health' ? (
        <section className="ms-sdp-panel" aria-labelledby={`${uid}-health`}>
          <h2 id={`${uid}-health`} className="ms-sdp-panel-title">
            Health
          </h2>
          <p className="ms-sdp-note">
            Health notes are visible to authorised school staff with care access. Share only what
            carers need for duty of care — do not invent medical advice here.
          </p>
          {caps.canWriteCare ? (
            <form className="ms-sdp-form ms-sdp-form-block" onSubmit={addHealthRecord}>
              <h3 className="ms-sdp-subhead">Add health record</h3>
              <div className="ms-sdp-form-grid">
                <TextField
                  id={`${uid}-hon`}
                  label="Record date"
                  type="date"
                  value={healthOn}
                  onChange={(e) => setHealthOn(e.target.value)}
                  required
                  disabled={busy}
                />
              </div>
              <label className="ms-label" htmlFor={`${uid}-hsum`}>
                Summary
              </label>
              <textarea
                id={`${uid}-hsum`}
                className="ms-input ms-sdp-textarea"
                value={healthSummary}
                onChange={(e) => setHealthSummary(e.target.value)}
                required
                disabled={busy}
                rows={2}
              />
              <label className="ms-label" htmlFor={`${uid}-hnote`}>
                Teacher note (optional)
              </label>
              <textarea
                id={`${uid}-hnote`}
                className="ms-input ms-sdp-textarea"
                value={healthNote}
                onChange={(e) => setHealthNote(e.target.value)}
                disabled={busy}
                rows={2}
              />
              <div className="ms-sdp-form-actions">
                <Button type="submit" disabled={busy}>
                  Save health record
                </Button>
              </div>
            </form>
          ) : null}
          {bundle.health.records.length === 0 ? (
            <p className="ms-sdp-empty">No health records.</p>
          ) : (
            <ul className="ms-sdp-card-list">
              {bundle.health.records.map((r) => (
                <li key={r.id} className="ms-sdp-card">
                  <strong>{r.recordOn}</strong>
                  <span>{r.summary}</span>
                  {r.teacherNote ? <span className="ms-sdp-card-meta">{r.teacherNote}</span> : null}
                </li>
              ))}
            </ul>
          )}
          {caps.canWriteCare ? (
            <form className="ms-sdp-form ms-sdp-form-block" onSubmit={addVaccination}>
              <h3 className="ms-sdp-subhead">Add vaccination</h3>
              <div className="ms-sdp-form-grid">
                <TextField
                  id={`${uid}-vac`}
                  label="Vaccine name"
                  value={vacName}
                  onChange={(e) => setVacName(e.target.value)}
                  required
                  disabled={busy}
                />
                <TextField
                  id={`${uid}-vacon`}
                  label="Given on"
                  type="date"
                  value={vacOn}
                  onChange={(e) => setVacOn(e.target.value)}
                  required
                  disabled={busy}
                />
              </div>
              <div className="ms-sdp-form-actions">
                <Button type="submit" disabled={busy}>
                  Save vaccination
                </Button>
              </div>
            </form>
          ) : null}
          {bundle.health.vaccinations.length > 0 ? (
            <ul className="ms-sdp-card-list">
              {bundle.health.vaccinations.map((v) => (
                <li key={v.id} className="ms-sdp-card">
                  <strong>{v.vaccineName}</strong>
                  <span className="ms-sdp-card-meta">{v.givenOn}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ms-sdp-empty">No vaccinations recorded.</p>
          )}
          {caps.canWriteCare ? (
            <form className="ms-sdp-form ms-sdp-form-block" onSubmit={addSickbay}>
              <h3 className="ms-sdp-subhead">Sickbay visit</h3>
              <div className="ms-sdp-form-grid">
                <TextField
                  id={`${uid}-sickon`}
                  label="Visited on"
                  type="date"
                  value={sickOn}
                  onChange={(e) => setSickOn(e.target.value)}
                  required
                  disabled={busy}
                />
              </div>
              <TextField
                id={`${uid}-sickr`}
                label="Reason"
                value={sickReason}
                onChange={(e) => setSickReason(e.target.value)}
                required
                disabled={busy}
              />
              <TextField
                id={`${uid}-sicko`}
                label="Outcome"
                value={sickOutcome}
                onChange={(e) => setSickOutcome(e.target.value)}
                disabled={busy}
              />
              <div className="ms-sdp-form-actions">
                <Button type="submit" disabled={busy}>
                  Save sickbay visit
                </Button>
              </div>
            </form>
          ) : null}
          {bundle.health.sickbayVisits.length > 0 ? (
            <ul className="ms-sdp-card-list">
              {bundle.health.sickbayVisits.map((v) => (
                <li key={v.id} className="ms-sdp-card">
                  <strong>{v.visitedOn}</strong>
                  <span>{v.reason}</span>
                  {v.outcome ? <span className="ms-sdp-card-meta">{v.outcome}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {tab === 'life' && caps.canViewLifeGoals ? (
        <section className="ms-sdp-panel" aria-labelledby={`${uid}-life`}>
          <h2 id={`${uid}-life`} className="ms-sdp-panel-title">
            Life Goals
          </h2>
          {bundle.lifeGoals.length === 0 ? (
            <p className="ms-sdp-empty">No life goals yet.</p>
          ) : (
            <ul className="ms-sdp-card-list">
              {bundle.lifeGoals.map((g) => (
                <li key={g.id} className="ms-sdp-card">
                  <strong>{g.title}</strong>
                  <span className="ms-sdp-card-meta">
                    {g.status}
                    {g.targetOn ? ` · target ${g.targetOn}` : ''}
                  </span>
                  {g.detail ? <span>{g.detail}</span> : null}
                </li>
              ))}
            </ul>
          )}
          {caps.canWriteLifeGoals ? (
            <form className="ms-sdp-form ms-sdp-form-block" onSubmit={addLifeGoal}>
              <h3 className="ms-sdp-subhead">Add life goal</h3>
              <TextField
                id={`${uid}-gt`}
                label="Title"
                value={goalTitle}
                onChange={(e) => setGoalTitle(e.target.value)}
                required
                disabled={busy}
              />
              <label className="ms-label" htmlFor={`${uid}-gd`}>
                Detail
              </label>
              <textarea
                id={`${uid}-gd`}
                className="ms-input ms-sdp-textarea"
                value={goalDetail}
                onChange={(e) => setGoalDetail(e.target.value)}
                disabled={busy}
                rows={2}
              />
              <TextField
                id={`${uid}-gto`}
                label="Target date"
                type="date"
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                disabled={busy}
              />
              <div className="ms-sdp-form-actions">
                <Button type="submit" disabled={busy}>
                  Save goal
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={resetLifeGoalForm}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : null}
        </section>
      ) : null}

      {tab === 'teachers' ? (
        <section className="ms-sdp-panel" aria-labelledby={`${uid}-pt`}>
          <h2 id={`${uid}-pt`} className="ms-sdp-panel-title">
            Previous Teachers
          </h2>
          {bundle.previousTeachers.length === 0 ? (
            <p className="ms-sdp-empty">No previous teachers recorded yet.</p>
          ) : (
            <ul className="ms-sdp-card-list">
              {bundle.previousTeachers.map((t) => (
                <li key={t.id} className="ms-sdp-card">
                  <strong>{t.staffDisplayName}</strong>
                  <span className="ms-sdp-card-meta">
                    {t.className}
                    {t.academicYearName ? ` · ${t.academicYearName}` : ''}
                  </span>
                  <span>
                    {t.startedOn ? `${t.startedOn} → ` : ''}
                    {t.endedOn}
                    {t.reason ? ` · ${t.reason}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {tab === 'fees' && caps.canViewFees ? (
        <section className="ms-sdp-panel" aria-labelledby={`${uid}-fees`}>
          <h2 id={`${uid}-fees`} className="ms-sdp-panel-title">
            Fees &amp; Accounts
          </h2>
          {!bundle.feeAccounts || bundle.feeAccounts.rows.length === 0 ? (
            <p className="ms-sdp-empty">No fee accounts for this student yet.</p>
          ) : (
            <>
              <div className="ms-sdp-fees-summary" aria-label="Fee account summary">
                <div>
                  <span className="ms-sdp-fees-summary-label">Owing</span>
                  <strong>{bundle.feeAccounts.summary.owingCount}</strong>
                </div>
                <div>
                  <span className="ms-sdp-fees-summary-label">Paid</span>
                  <strong>{bundle.feeAccounts.summary.paidCount}</strong>
                </div>
                <div>
                  <span className="ms-sdp-fees-summary-label">Promised</span>
                  <strong>{bundle.feeAccounts.summary.promisedCount}</strong>
                </div>
                <div>
                  <span className="ms-sdp-fees-summary-label">Outstanding</span>
                  <strong>{nairaLabel(bundle.feeAccounts.summary.outstandingKobo)}</strong>
                </div>
                <div>
                  <span className="ms-sdp-fees-summary-label">Next due</span>
                  <strong>{bundle.feeAccounts.summary.nextDueOn ?? '—'}</strong>
                </div>
                <div>
                  <span className="ms-sdp-fees-summary-label">Fee risk</span>
                  <strong>
                    <span className={`ms-sdp-risk-badge ${riskBadgeClass(risk.effective)}`}>
                      {risk.label}
                    </span>
                  </strong>
                </div>
                <div>
                  <span className="ms-sdp-fees-summary-label">Transport</span>
                  <strong>{student.transportThisTerm ?? '—'}</strong>
                </div>
              </div>
              <div className="ms-sdp-fees-table-wrap">
                <table className="ms-sdp-fees-table">
                  <thead>
                    <tr>
                      <th scope="col">Description / Invoice</th>
                      <th scope="col">Term / Year</th>
                      <th scope="col">Total</th>
                      <th scope="col">Outstanding</th>
                      <th scope="col">Status</th>
                      <th scope="col">School bus</th>
                      <th scope="col">Due / Next due</th>
                      <th scope="col">Promise note</th>
                      {canEditFees ? <th scope="col">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {bundle.feeAccounts.rows.map((row) => {
                      const editable =
                        canEditFees &&
                        (row.accountStatus === 'owing' || row.accountStatus === 'promised');
                      const editingPromise = promiseInvoiceId === row.invoiceId;
                      return (
                        <tr key={row.invoiceId}>
                          <td>
                            <strong>{row.description || row.invoiceNumber}</strong>
                            <div className="ms-sdp-fees-sub">{row.invoiceNumber}</div>
                          </td>
                          <td>
                            {[row.termName, row.yearName].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td>{nairaLabel(row.totalKobo)}</td>
                          <td>{nairaLabel(row.outstandingKobo)}</td>
                          <td>
                            <span
                              className={`ms-sdp-status-pill ${feeStatusClass(row.accountStatus)}`}
                            >
                              {row.accountStatusLabel}
                            </span>
                          </td>
                          <td>
                            {row.accountStatus === 'voided' ? (
                              '—'
                            ) : canEditFees ? (
                              <label className="ms-sdp-transport-toggle">
                                <input
                                  type="checkbox"
                                  checked={Boolean(row.usesSchoolTransport)}
                                  disabled={busy}
                                  onChange={(e) =>
                                    void setTransportOptIn(row.invoiceId, e.target.checked)
                                  }
                                />
                                <span>{row.usesSchoolTransport ? 'Yes' : 'No'}</span>
                              </label>
                            ) : (
                              row.usesSchoolTransport ? 'Yes' : 'No'
                            )}
                          </td>
                          <td>
                            <div>{row.dueOn}</div>
                            {row.nextDueOn && row.nextDueOn !== row.dueOn ? (
                              <div className="ms-sdp-fees-sub">Next {row.nextDueOn}</div>
                            ) : null}
                            {row.promisedPayOn ? (
                              <div className="ms-sdp-fees-sub">Promise {row.promisedPayOn}</div>
                            ) : null}
                          </td>
                          <td>
                            {editingPromise ? (
                              <form className="ms-sdp-promise-form" onSubmit={savePromise}>
                                <TextField
                                  id={`${uid}-prom-on-${row.invoiceId}`}
                                  label="Promise date"
                                  type="date"
                                  value={promisePayOn}
                                  onChange={(e) => setPromisePayOn(e.target.value)}
                                  disabled={busy}
                                />
                                <label
                                  className="ms-label"
                                  htmlFor={`${uid}-prom-note-${row.invoiceId}`}
                                >
                                  Note
                                </label>
                                <textarea
                                  id={`${uid}-prom-note-${row.invoiceId}`}
                                  className="ms-input ms-sdp-textarea"
                                  value={promiseNote}
                                  onChange={(e) => setPromiseNote(e.target.value)}
                                  disabled={busy}
                                  rows={2}
                                />
                                <div className="ms-sdp-form-actions">
                                  <Button type="submit" disabled={busy}>
                                    Save promise
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={cancelPromiseEdit}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </form>
                            ) : (
                              row.promisedNote || '—'
                            )}
                          </td>
                          {canEditFees ? (
                            <td>
                              {editable && !editingPromise ? (
                                <div className="ms-sdp-form-actions">
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={() => startPromiseEdit(row)}
                                  >
                                    {row.promisedPayOn ? 'Edit promise' : 'Set promise'}
                                  </Button>
                                  {row.promisedPayOn ? (
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      disabled={busy}
                                      onClick={() => void clearPromise(row.invoiceId)}
                                    >
                                      Clear
                                    </Button>
                                  ) : null}
                                </div>
                              ) : null}
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      ) : null}

      {modal === 'withdraw' ? (
        <div className="ms-stu-modal-root" role="presentation">
          <button
            type="button"
            className="ms-stu-modal-backdrop"
            aria-label="Close withdraw"
            onClick={closeModal}
          />
          <div
            className="ms-stu-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-w-title`}
          >
            <header className="ms-stu-modal-head">
              <div>
                <p className="ms-stu-modal-kicker">Lifecycle</p>
                <h2 id={`${uid}-w-title`}>Do you really want to withdraw &quot;{name}&quot;?</h2>
                <p className="ms-stu-modal-sub">
                  Mark &quot;{name}&quot; as withdrawn. They will no longer appear in the active
                  roster.
                </p>
              </div>
              <button type="button" className="ms-stu-modal-close" onClick={closeModal} disabled={busy}>
                Close
              </button>
            </header>
            <form className="ms-stu-modal-body" onSubmit={submitWithdraw}>
              {modalErr ? (
                <Alert tone="error" role="alert">
                  {modalErr}
                </Alert>
              ) : null}
              {modalMsg ? <Alert role="status">{modalMsg}</Alert> : null}
              <TextField
                id={`${uid}-w-on`}
                label="Withdrawal Date"
                type="date"
                value={withdrawalOn}
                onChange={(e) => setWithdrawalOn(e.target.value)}
                required
                disabled={busy || !!modalMsg}
              />
              <label className="ms-label" htmlFor={`${uid}-w-reason`}>
                Reason for withdrawal
              </label>
              <textarea
                id={`${uid}-w-reason`}
                className="ms-input ms-sdp-textarea"
                value={withdrawalReason}
                onChange={(e) => setWithdrawalReason(e.target.value)}
                required
                disabled={busy || !!modalMsg}
                rows={3}
              />
              <div className="ms-stu-modal-actions">
                <Button type="submit" disabled={busy || !!modalMsg}>
                  Confirm withdraw
                </Button>
                <Button type="button" variant="secondary" onClick={closeModal} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {modal === 'graduate' ? (
        <div className="ms-stu-modal-root" role="presentation">
          <button
            type="button"
            className="ms-stu-modal-backdrop"
            aria-label="Close graduate"
            onClick={closeModal}
          />
          <div
            className="ms-stu-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-g-title`}
          >
            <header className="ms-stu-modal-head">
              <div>
                <p className="ms-stu-modal-kicker">Lifecycle</p>
                <h2 id={`${uid}-g-title`}>Do you want to graduate &quot;{name}&quot;?</h2>
                <p className="ms-stu-modal-sub">
                  Mark &quot;{name}&quot; as graduated. They will move to the graduated cohort.
                </p>
              </div>
              <button type="button" className="ms-stu-modal-close" onClick={closeModal} disabled={busy}>
                Close
              </button>
            </header>
            <form className="ms-stu-modal-body" onSubmit={submitGraduate}>
              {modalErr ? (
                <Alert tone="error" role="alert">
                  {modalErr}
                </Alert>
              ) : null}
              {modalMsg ? <Alert role="status">{modalMsg}</Alert> : null}
              <TextField
                id={`${uid}-grad-on`}
                label="Graduated on"
                type="date"
                value={graduatedOn}
                onChange={(e) => setGraduatedOn(e.target.value)}
                required
                disabled={busy || !!modalMsg}
              />
              <label className="ms-label" htmlFor={`${uid}-grad-more`}>
                More Details
              </label>
              <textarea
                id={`${uid}-grad-more`}
                className="ms-input ms-sdp-textarea"
                value={gradMore}
                onChange={(e) => setGradMore(e.target.value)}
                disabled={busy || !!modalMsg}
                rows={3}
              />
              <div className="ms-stu-modal-actions">
                <Button type="submit" disabled={busy || !!modalMsg}>
                  Confirm graduate
                </Button>
                <Button type="button" variant="secondary" onClick={closeModal} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {modal === 'promote' ? (
        <div className="ms-stu-modal-root" role="presentation">
          <button
            type="button"
            className="ms-stu-modal-backdrop"
            aria-label="Close promote"
            onClick={closeModal}
          />
          <div
            className="ms-stu-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-p-title`}
          >
            <header className="ms-stu-modal-head">
              <div>
                <p className="ms-stu-modal-kicker">Lifecycle</p>
                <h2 id={`${uid}-p-title`}>Want to promote &quot;{name}&quot;?</h2>
                <p className="ms-stu-modal-sub">
                  Move &quot;{name}&quot; to the next class and optionally assign a new class
                  teacher. Current enrolment ends; a new enrolment starts on the promotion date.
                </p>
              </div>
              <button type="button" className="ms-stu-modal-close" onClick={closeModal} disabled={busy}>
                Close
              </button>
            </header>
            <form className="ms-stu-modal-body" onSubmit={submitPromote}>
              {modalErr ? (
                <Alert tone="error" role="alert">
                  {modalErr}
                </Alert>
              ) : null}
              {modalMsg ? <Alert role="status">{modalMsg}</Alert> : null}
              <TextField
                id={`${uid}-prom-on`}
                label="Date of promotion"
                type="date"
                value={promotedOn}
                onChange={(e) => setPromotedOn(e.target.value)}
                required
                disabled={busy || !!modalMsg}
              />
              <div className="ms-sdp-promote-flow">
                <div className="ms-sdp-promote-box">
                  <span className="ms-sdp-promote-label">Current class</span>
                  <p className="ms-sdp-promote-value">
                    {bundle.promote.currentClass
                      ? `${bundle.promote.currentClass.name}${
                          bundle.promote.currentClass.gradeName
                            ? ` · ${bundle.promote.currentClass.gradeName}`
                            : ''
                        }`
                      : '—'}
                  </p>
                </div>
                <span className="ms-sdp-promote-arrow" aria-hidden="true">
                  →
                </span>
                <div className="ms-sdp-promote-box">
                  <label className="ms-label" htmlFor={`${uid}-new-class`}>
                    New Class
                  </label>
                  <select
                    id={`${uid}-new-class`}
                    className="ms-input"
                    value={newClassId}
                    onChange={(e) => onNewClassChange(e.target.value)}
                    required
                    disabled={busy || !!modalMsg || bundle.promote.options.length === 0}
                  >
                    {bundle.promote.options.length === 0 ? (
                      <option value="">No promote options</option>
                    ) : (
                      bundle.promote.options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} · {o.gradeName} (+{o.stepAbove})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
              <label className="ms-label" htmlFor={`${uid}-new-teacher`}>
                New Class Teacher
              </label>
              <select
                id={`${uid}-new-teacher`}
                className="ms-input"
                value={newTeacherId}
                onChange={(e) => setNewTeacherId(e.target.value)}
                disabled={busy || !!modalMsg}
              >
                <option value="">— optional —</option>
                {bundle.promote.teachers.map((t) => (
                  <option key={t.staffProfileId} value={t.staffProfileId}>
                    {t.displayName}
                  </option>
                ))}
              </select>
              <div className="ms-stu-modal-actions">
                <Button
                  type="submit"
                  disabled={busy || !!modalMsg || !newClassId || bundle.promote.options.length === 0}
                >
                  Confirm promote
                </Button>
                <Button type="button" variant="secondary" onClick={closeModal} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {modal === 'transferClass' ? (
        <div className="ms-stu-modal-root" role="presentation">
          <button
            type="button"
            className="ms-stu-modal-backdrop"
            aria-label="Close class transfer"
            onClick={closeModal}
          />
          <div className="ms-stu-modal" role="dialog" aria-modal="true" aria-labelledby={`${uid}-tc-title`}>
            <header className="ms-stu-modal-head">
              <div>
                <p className="ms-stu-modal-kicker">Lifecycle</p>
                <h2 id={`${uid}-tc-title`}>Transfer &quot;{name}&quot; to another class?</h2>
                <p className="ms-stu-modal-sub">
                  Same school year. History of the current class is kept. This is not a promotion.
                </p>
              </div>
              <button type="button" className="ms-stu-modal-close" onClick={closeModal} disabled={busy}>
                Close
              </button>
            </header>
            <form className="ms-stu-modal-body" onSubmit={submitTransferClass}>
              {modalErr ? (
                <Alert tone="error" role="alert">
                  {modalErr}
                </Alert>
              ) : null}
              {modalMsg ? <Alert role="status">{modalMsg}</Alert> : null}
              <TextField
                id={`${uid}-tc-on`}
                label="Transfer date"
                type="date"
                value={transferOn}
                onChange={(e) => setTransferOn(e.target.value)}
                required
                disabled={busy || !!modalMsg}
              />
              <label className="ms-label" htmlFor={`${uid}-tc-class`}>
                New class
              </label>
              <select
                id={`${uid}-tc-class`}
                className="ms-input"
                value={transferClassId}
                onChange={(e) => setTransferClassId(e.target.value)}
                required
                disabled={busy || !!modalMsg}
              >
                <option value="">Select class</option>
                {(bundle.classTransfer?.options ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} · {o.gradeName}
                  </option>
                ))}
              </select>
              <div className="ms-stu-modal-actions">
                <Button type="submit" disabled={busy || !!modalMsg || !transferClassId}>
                  Confirm class transfer
                </Button>
                <Button type="button" variant="secondary" onClick={closeModal} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {modal === 'transferOut' ? (
        <div className="ms-stu-modal-root" role="presentation">
          <button
            type="button"
            className="ms-stu-modal-backdrop"
            aria-label="Close transfer out"
            onClick={closeModal}
          />
          <div className="ms-stu-modal" role="dialog" aria-modal="true" aria-labelledby={`${uid}-to-title`}>
            <header className="ms-stu-modal-head">
              <div>
                <p className="ms-stu-modal-kicker">Lifecycle</p>
                <h2 id={`${uid}-to-title`}>Transfer &quot;{name}&quot; out of this school?</h2>
                <p className="ms-stu-modal-sub">
                  Marks the student transferred. Academic and fee history stay in this school. Not a
                  live send to another school database.
                </p>
              </div>
              <button type="button" className="ms-stu-modal-close" onClick={closeModal} disabled={busy}>
                Close
              </button>
            </header>
            <form className="ms-stu-modal-body" onSubmit={submitTransferOut}>
              {modalErr ? (
                <Alert tone="error" role="alert">
                  {modalErr}
                </Alert>
              ) : null}
              {modalMsg ? <Alert role="status">{modalMsg}</Alert> : null}
              <TextField
                id={`${uid}-to-on`}
                label="Transfer date"
                type="date"
                value={transferOn}
                onChange={(e) => setTransferOn(e.target.value)}
                required
                disabled={busy || !!modalMsg}
              />
              <TextField
                id={`${uid}-to-dest`}
                label="Destination school"
                value={transferDestination}
                onChange={(e) => setTransferDestination(e.target.value)}
                required
                disabled={busy || !!modalMsg}
              />
              <label className="ms-label" htmlFor={`${uid}-to-reason`}>
                Reason
              </label>
              <textarea
                id={`${uid}-to-reason`}
                className="ms-input ms-sdp-textarea"
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                required
                disabled={busy || !!modalMsg}
                rows={3}
              />
              <div className="ms-stu-modal-actions">
                <Button type="submit" disabled={busy || !!modalMsg}>
                  Confirm transfer out
                </Button>
                <Button type="button" variant="secondary" onClick={closeModal} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
