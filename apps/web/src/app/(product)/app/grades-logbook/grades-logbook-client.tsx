'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type ClassRow = {
  id: string;
  name: string;
  academicYearId: string;
  educationStage: string;
  yearName: string;
  band: 'lower' | 'higher';
  sheetModePref?: 'auto' | 'subject' | 'combined';
};
type TermRow = {
  id: string;
  name: string;
  academicYearId: string;
  startsOn: string;
  endsOn: string;
  yearName?: string;
};
type SubjectRow = {
  offeringId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string | null;
  teacherAssigned: boolean;
  teachingAssignmentId?: string | null;
  staffProfileId?: string | null;
};
type StaffOption = {
  id: string;
  staffNumber: string;
  givenName: string;
  familyName: string;
  employmentStatus?: string;
  accountId?: string | null;
};
type Component = {
  key: string;
  label: string;
  maxScore: number;
  weight: number;
  sequenceNo: number;
  overridden: boolean;
};
type Caps = {
  canView: boolean;
  canEnterMarks: boolean;
  canEditMaxScores: boolean;
  canComment: boolean;
  canSignOff: boolean;
  canConfirmSignOff: boolean;
  canUnlock: boolean;
  canRecomputePositions: boolean;
  via: string;
};
type SheetRow = {
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  classPosition: number | null;
  classTermPercent: number | null;
  signedOffAt?: string | null;
  subjects: Array<{
    offeringId: string;
    subjectName: string;
    subjectCode: string;
    scores: Record<string, number | null>;
    termPercent: number | null;
    gradeLabel: string | null;
    position: number | null;
    comment: { draftText: string | null; acceptedText: string | null; status: string } | null;
  }>;
};
type SheetPayload = {
  sheetId: string;
  sheetMode: 'subject' | 'combined';
  sheetModePref?: 'auto' | 'subject' | 'combined';
  class: { id: string; name: string; educationStage: string; band: string; yearName: string };
  term: { id: string; name: string; yearName: string };
  offering: { id: string; subjectName: string; subjectCode: string } | null;
  components: Component[];
  rows: SheetRow[];
  signOff: {
    subjectSignedOffAt: string | null;
    formConfirmedAt: string | null;
    locked: boolean;
  };
  lastEditedAt?: string | null;
  positionsComputedAt?: string | null;
  capabilities: Caps;
};

type MarkKey = string; // studentId:offeringId:componentKey

function markKey(studentId: string, offeringId: string, componentKey: string): MarkKey {
  return `${studentId}:${offeringId}:${componentKey}`;
}

function displayName(r: SheetRow): string {
  const given = r.preferredName?.trim() || r.givenName;
  return `${r.familyName}, ${given}`;
}

/** Drop a leading "COMP" prefix from scheme/override labels (UI only). */
function componentDisplayLabel(label: string): string {
  return label.replace(/^\s*COMP[\s:_-]*/i, '').trim() || label;
}

/** Allow empty / decimal typing, but never store a value above maxScore. */
function sanitizeMarkInput(raw: string, maxScore: number): string {
  const cleaned = raw.replace(/[^\d.]/g, '');
  const firstDot = cleaned.indexOf('.');
  const normalized =
    firstDot === -1
      ? cleaned
      : cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, '');
  if (normalized === '' || normalized === '.') return normalized === '.' ? '0.' : '';
  const n = Number(normalized);
  if (!Number.isFinite(n)) return '';
  if (n < 0) return '0';
  if (n > maxScore) return String(maxScore);
  // Keep trailing decimal while typing (e.g. "12.")
  if (normalized.endsWith('.') && n <= maxScore) return normalized;
  return normalized;
}

function formatStamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

type YearRow = {
  id: string;
  name: string;
  isCurrent: boolean;
  status: string;
  classCount: number;
};

export function GradesLogbookClient({
  isAdmin,
  initialYears,
  terms,
}: {
  isAdmin: boolean;
  initialYears: YearRow[];
  terms: TermRow[];
}) {
  const [years] = useState(initialYears);
  const [academicYearId, setAcademicYearId] = useState('');
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [loadingClasses, setLoadingClasses] = useState(false);
  const [classId, setClassId] = useState('');
  const [termId, setTermId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [sheetMode, setSheetMode] = useState<'subject' | 'combined' | null>(null);
  const [sheetModePref, setSheetModePref] = useState<'auto' | 'subject' | 'combined'>('auto');
  const [listCaps, setListCaps] = useState<Caps | null>(null);
  const [offeringId, setOfferingId] = useState('');
  const [sheet, setSheet] = useState<SheetPayload | null>(null);
  const [draft, setDraft] = useState<Record<MarkKey, string>>({});
  const [includeComments, setIncludeComments] = useState(false);
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [subjectsEpoch, setSubjectsEpoch] = useState(0);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  /** Admin/owner: subject index first; only load the mark sheet after Open gradebook. */
  const [adminSheetOpen, setAdminSheetOpen] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [assignOfferingId, setAssignOfferingId] = useState<string | null>(null);
  const [assignStaffId, setAssignStaffId] = useState('');
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
  const [loadingStaff, setLoadingStaff] = useState(false);

  const selectedClass = classes.find((c) => c.id === classId) ?? null;
  const matchingTerms = useMemo(
    () => (academicYearId ? terms.filter((t) => t.academicYearId === academicYearId) : []),
    [terms, academicYearId],
  );
  const needsOffering =
    sheetMode === 'subject' ||
    (sheetMode == null &&
      (sheetModePref === 'subject' ||
        (sheetModePref === 'auto' && selectedClass?.band === 'higher')));
  const showAdminSubjectIndex =
    isAdmin && Boolean(academicYearId && classId && termId) && !adminSheetOpen;

  useEffect(() => {
    setClassId('');
    setTermId('');
    setSheet(null);
    setSubjects([]);
    setSheetMode(null);
    setSheetModePref('auto');
    setOfferingId('');
    setAdminSheetOpen(false);
  }, [academicYearId]);

  useEffect(() => {
    setTermId('');
    setSheet(null);
    setSubjects([]);
    setSheetMode(null);
    setOfferingId('');
    setAdminSheetOpen(false);
  }, [classId]);

  useEffect(() => {
    if (!classId) {
      setSheetModePref('auto');
      return;
    }
    const klass = classes.find((c) => c.id === classId);
    if (klass?.sheetModePref) setSheetModePref(klass.sheetModePref);
  }, [classId, classes]);

  useEffect(() => {
    setSheet(null);
    setOfferingId('');
    setAdminSheetOpen(false);
  }, [termId]);

  useEffect(() => {
    let cancelled = false;
    async function loadYearClasses() {
      if (!academicYearId) {
        setClasses([]);
        return;
      }
      setLoadingClasses(true);
      setError(null);
      try {
        const params = new URLSearchParams({ academicYearId });
        const res = await browserApi(`/grades-logbook/classes?${params}`, {
          method: 'GET',
          csrf: false,
        });
        if (!res.ok) {
          if (!cancelled) setError('Could not load classes for this academic year.');
          return;
        }
        const data = (await res.json()) as { classes: ClassRow[] };
        if (cancelled) return;
        setClasses(data.classes);
      } finally {
        if (!cancelled) setLoadingClasses(false);
      }
    }
    void loadYearClasses();
    return () => {
      cancelled = true;
    };
  }, [academicYearId]);

  const loadSubjects = useCallback(async () => {
    if (!classId || !termId) {
      setSubjects([]);
      setSheet(null);
      setSheetMode(null);
      setOfferingId('');
      return;
    }
    setLoadingSubjects(true);
    setSheetMode(null);
    setError(null);
    try {
      const params = new URLSearchParams({ academicTermId: termId, classGroupId: classId });
      const res = await browserApi(`/grades-logbook/subjects?${params}`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        setError('Could not load subjects for this class and term.');
        setSubjects([]);
        setSheetMode(null);
        return;
      }
      const data = (await res.json()) as {
        subjects: SubjectRow[];
        sheetMode: 'subject' | 'combined';
        sheetModePref?: 'auto' | 'subject' | 'combined';
        capabilities: Caps;
      };
      setSubjects(data.subjects);
      setSheetMode(data.sheetMode);
      setSheetModePref(data.sheetModePref ?? 'auto');
      setListCaps(data.capabilities);
      if (data.sheetMode === 'combined') {
        setOfferingId('');
      } else {
        setOfferingId((prev) =>
          data.subjects.some((s) => s.offeringId === prev) ? prev : '',
        );
      }
      setSubjectsEpoch((n) => n + 1);
    } finally {
      setLoadingSubjects(false);
    }
  }, [classId, termId]);

  useEffect(() => {
    void loadSubjects();
  }, [loadSubjects]);

  const loadSheet = useCallback(async () => {
    if (!classId || !termId || loadingSubjects || sheetMode == null) {
      return;
    }
    // School admin/owner: stay on subject list until they open a gradebook.
    if (isAdmin && !adminSheetOpen) {
      setSheet(null);
      return;
    }
    // Subject sheets need an offering. Admin "Open gradebook" always passes offeringId.
    // Combined class default (no offering) opens the multi-subject sheet.
    const openAsSubject = Boolean(offeringId) && (needsOffering || isAdmin);
    if (!openAsSubject && sheetMode === 'subject') {
      setSheet(null);
      return;
    }
    setLoadingSheet(true);
    setError(null);
    try {
      const params = new URLSearchParams({ academicTermId: termId, classGroupId: classId });
      if (openAsSubject) {
        params.set('offeringId', offeringId);
      }
      const res = await browserApi(`/grades-logbook/sheets?${params}`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Could not open gradebook sheet.');
        setSheet(null);
        return;
      }
      const data = (await res.json()) as SheetPayload;
      setSheet(data);
      const next: Record<MarkKey, string> = {};
      const comments: Record<string, string> = {};
      for (const row of data.rows) {
        for (const sub of row.subjects) {
          for (const c of data.components) {
            const v = sub.scores[c.key];
            next[markKey(row.studentId, sub.offeringId, c.key)] = v == null ? '' : String(v);
          }
          const ck = `${row.studentId}:${sub.offeringId}`;
          comments[ck] =
            sub.comment?.draftText ?? sub.comment?.acceptedText ?? '';
        }
      }
      setDraft(next);
      setCommentDrafts(comments);
      setSelectedStudentIds([]);
      setStudentSearch('');
    } finally {
      setLoadingSheet(false);
    }
  }, [
    classId,
    termId,
    offeringId,
    sheetMode,
    loadingSubjects,
    needsOffering,
    subjectsEpoch,
    isAdmin,
    adminSheetOpen,
  ]);

  function openAdminSubjectGradebook(nextOfferingId: string) {
    setMessage(null);
    setError(null);
    setAssignOfferingId(null);
    setOfferingId(nextOfferingId);
    setAdminSheetOpen(true);
  }

  async function openAssignTeacher(offeringIdVal: string) {
    setError(null);
    setMessage(null);
    setAssignOfferingId(offeringIdVal);
    setAssignStaffId('');
    if (staffOptions.length) return;
    setLoadingStaff(true);
    try {
      const res = await browserApi('/staff', { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Could not load staff list for teacher assignment.');
        setAssignOfferingId(null);
        return;
      }
      const data = (await res.json()) as { staff?: StaffOption[] };
      setStaffOptions(
        (data.staff ?? []).filter(
          (s) => (!s.employmentStatus || s.employmentStatus === 'active') && s.accountId,
        ),
      );
    } finally {
      setLoadingStaff(false);
    }
  }

  async function saveTeacherAssignment(e: FormEvent) {
    e.preventDefault();
    if (!assignOfferingId || !assignStaffId || !isAdmin) return;
    const subject = subjects.find((s) => s.offeringId === assignOfferingId);
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (subject?.teachingAssignmentId) {
        const endRes = await browserApi(`/teaching-assignments/${subject.teachingAssignmentId}`, {
          method: 'PATCH',
          csrf: true,
          body: JSON.stringify({
            status: 'ended',
            endsOn: new Date().toISOString().slice(0, 10),
          }),
        });
        if (!endRes.ok) {
          const body = (await endRes.json().catch(() => null)) as { message?: string } | null;
          setError(body?.message ?? 'Could not replace the existing teacher assignment.');
          return;
        }
      }
      const res = await browserApi('/teaching-assignments', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          staffProfileId: assignStaffId,
          classSubjectOfferingId: assignOfferingId,
          startsOn: new Date().toISOString().slice(0, 10),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Could not assign teacher to this subject.');
        return;
      }
      setMessage('Teacher assigned.');
      setAssignOfferingId(null);
      setAssignStaffId('');
      await loadSubjects();
    } finally {
      setBusy(false);
    }
  }

  function backToAdminSubjects() {
    setAdminSheetOpen(false);
    setSheet(null);
    setOfferingId('');
    setMessage(null);
    setStudentSearch('');
    setSelectedStudentIds([]);
  }

  const filteredRows = useMemo(() => {
    if (!sheet) return [];
    const q = studentSearch.trim().toLowerCase();
    if (!q) return sheet.rows;
    return sheet.rows.filter((r) => {
      const admission = r.admissionNumber.toLowerCase();
      const surname = r.familyName.toLowerCase();
      const given = (r.preferredName?.trim() || r.givenName).toLowerCase();
      return admission.includes(q) || surname.includes(q) || given.includes(q) || displayName(r).toLowerCase().includes(q);
    });
  }, [sheet, studentSearch]);

  const searchSuggestions = useMemo(() => {
    if (!sheet || studentSearch.trim().length < 1) return [];
    const q = studentSearch.trim().toLowerCase();
    return sheet.rows
      .filter((r) => {
        const admission = r.admissionNumber.toLowerCase();
        const surname = r.familyName.toLowerCase();
        return admission.includes(q) || surname.startsWith(q) || surname.includes(q);
      })
      .slice(0, 8);
  }, [sheet, studentSearch]);

  useEffect(() => {
    void loadSheet();
  }, [loadSheet]);

  // Local + server draft autosave (enter-marks only; size-capped payload)
  useEffect(() => {
    if (!sheet?.sheetId || !sheet.capabilities.canEnterMarks) return;
    const key = `gradebook-draft:${sheet.sheetId}`;
    const payload = { marks: draft };
    let serialized = '';
    try {
      serialized = JSON.stringify(payload);
      if (serialized.length > 180_000) return;
      localStorage.setItem(key, serialized);
    } catch {
      /* ignore quota */
    }
    const t = setTimeout(() => {
      void browserApi(`/grades-logbook/sheets/${sheet.sheetId}/draft`, {
        method: 'PUT',
        csrf: true,
        body: serialized || JSON.stringify(payload),
      });
    }, 1500);
    return () => clearTimeout(t);
  }, [draft, sheet?.sheetId, sheet?.capabilities.canEnterMarks]);

  async function saveMarks(e?: FormEvent, onlyStudentId?: string) {
    e?.preventDefault();
    if (!sheet?.capabilities.canEnterMarks) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const marks: Array<{
        studentId: string;
        offeringId: string;
        componentKey: string;
        score: number | null;
      }> = [];
      const maxByKey = new Map(sheet.components.map((c) => [c.key, c.maxScore]));
      for (const [key, raw] of Object.entries(draft)) {
        const [studentId, offeringIdVal, componentKey] = key.split(':');
        if (!studentId || !offeringIdVal || !componentKey) continue;
        if (onlyStudentId && studentId !== onlyStudentId) continue;
        const trimmed = raw.trim();
        if (trimmed === '' || trimmed === '.') {
          marks.push({
            studentId,
            offeringId: offeringIdVal,
            componentKey,
            score: null,
          });
          continue;
        }
        const maxScore = maxByKey.get(componentKey) ?? Number.POSITIVE_INFINITY;
        let score = Number(trimmed);
        if (!Number.isFinite(score) || score < 0) score = 0;
        if (score > maxScore) score = maxScore;
        marks.push({
          studentId,
          offeringId: offeringIdVal,
          componentKey,
          score,
        });
      }
      if (!marks.length) {
        setError(onlyStudentId ? 'No marks to save for this student.' : 'No marks to save.');
        return;
      }
      const res = await browserApi(`/grades-logbook/sheets/${sheet.sheetId}/marks`, {
        method: 'PUT',
        csrf: true,
        body: JSON.stringify({ marks }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Marks were not saved.');
        return;
      }
      const data = (await res.json()) as SheetPayload;
      setSheet(data);
      setMessage(onlyStudentId ? 'Student marks saved.' : 'Marks saved.');
      try {
        localStorage.removeItem(`gradebook-draft:${sheet.sheetId}`);
      } catch {
        /* ignore */
      }
    } finally {
      setBusy(false);
    }
  }

  async function signOffStudents(studentIds: string[]) {
    if (!sheet?.capabilities.canSignOff || !studentIds.length) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/grades-logbook/sheets/${sheet.sheetId}/student-sign-off`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ studentIds }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(b?.message ?? 'Could not sign off selected students.');
        return;
      }
      const data = (await res.json()) as SheetPayload;
      setSheet(data);
      setSelectedStudentIds([]);
      setMessage(
        studentIds.length === 1
          ? 'Student signed off.'
          : `${studentIds.length} students signed off.`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function unlockStudents(studentIds: string[]) {
    if (!sheet || !studentIds.length) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/grades-logbook/sheets/${sheet.sheetId}/student-unlock`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ studentIds }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(b?.message ?? 'Could not unlock selected students.');
        return;
      }
      const data = (await res.json()) as SheetPayload;
      setSheet(data);
      setSelectedStudentIds([]);
      setMessage('Selected students unlocked for editing.');
    } finally {
      setBusy(false);
    }
  }

  function exportSheetCsv() {
    if (!sheet) return;
    const headers = [
      'Admission',
      'Student',
      ...sheet.components.map((c) => `${componentDisplayLabel(c.label)} /${c.maxScore}`),
      'Total %',
      'Grade',
      'Position',
      'Signed off',
    ];
    const lines = [headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(',')];
    for (const row of filteredRows) {
      const primary = row.subjects[0];
      const cells: string[] = [
        row.admissionNumber,
        displayName(row),
        ...sheet.components.map((c) => {
          const off = primary?.offeringId ?? offeringId;
          const raw = draft[markKey(row.studentId, off, c.key)];
          return raw ?? '';
        }),
        String(
          sheet.sheetMode === 'combined'
            ? row.classTermPercent ?? ''
            : primary?.termPercent ?? '',
        ),
        primary?.gradeLabel ?? '',
        String(
          sheet.sheetMode === 'combined'
            ? row.classPosition ?? ''
            : primary?.position ?? '',
        ),
        row.signedOffAt ? 'Yes' : 'No',
      ];
      lines.push(cells.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const subjectBit = sheet.offering?.subjectCode ?? sheet.offering?.subjectName ?? 'combined';
    a.href = url;
    a.download = `gradebook-${sheet.class.name}-${subjectBit}-${sheet.term.name}.csv`.replace(
      /\s+/g,
      '-',
    );
    a.click();
    URL.revokeObjectURL(url);
  }

  async function postAction(path: string, okMsg: string, body?: unknown) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(path, {
        method: 'POST',
        csrf: true,
        body: body != null ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(b?.message ?? 'Action failed.');
        return;
      }
      // Prefer refreshed sheet payload when the action returns one (sign-off / unlock).
      const data = (await res.json().catch(() => null)) as SheetPayload | { computedAt?: string } | null;
      if (data && typeof data === 'object' && 'sheetId' in data && data.sheetId) {
        setSheet(data as SheetPayload);
        const next: Record<MarkKey, string> = {};
        const comments: Record<string, string> = {};
        for (const row of (data as SheetPayload).rows) {
          for (const sub of row.subjects) {
            for (const c of (data as SheetPayload).components) {
              const v = sub.scores[c.key];
              next[markKey(row.studentId, sub.offeringId, c.key)] = v == null ? '' : String(v);
            }
            const ck = `${row.studentId}:${sub.offeringId}`;
            comments[ck] = sub.comment?.draftText ?? sub.comment?.acceptedText ?? '';
          }
        }
        setDraft(next);
        setCommentDrafts(comments);
      } else {
        await loadSheet();
      }
      setMessage(okMsg);
    } finally {
      setBusy(false);
    }
  }

  async function saveComment(studentId: string, offeringIdVal: string, accept: boolean, draftWithAi = false) {
    if (!sheet) return;
    const ck = `${studentId}:${offeringIdVal}`;
    const student = sheet.rows.find((r) => r.studentId === studentId);
    const sub = student?.subjects.find((s) => s.offeringId === offeringIdVal);
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/grades-logbook/sheets/${sheet.sheetId}/comments`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          studentId,
          offeringId: offeringIdVal,
          draftText: commentDrafts[ck] ?? '',
          accept,
          draftWithAi,
          context: {
            studentName: student ? displayName(student) : 'Student',
            subjectName: sub?.subjectName ?? sheet.offering?.subjectName ?? 'Subject',
            gradeLabel: sub?.gradeLabel ?? null,
            termPercent: sub?.termPercent ?? null,
          },
        }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(b?.message ?? 'Comment was not saved.');
        return;
      }
      const data = (await res.json()) as { draftText?: string };
      if (data.draftText != null) {
        setCommentDrafts((prev) => ({ ...prev, [ck]: data.draftText! }));
      }
      setMessage(accept ? 'Comment accepted on logbook.' : draftWithAi ? 'AI draft ready — review then Accept.' : 'Comment draft saved.');
      if (accept) await loadSheet();
    } finally {
      setBusy(false);
    }
  }

  function printSheet() {
    window.print();
  }

  const canEnter = Boolean(sheet?.capabilities.canEnterMarks);

  return (
    <div className="ms-glb">
      <style>{`
        .ms-glb { display: grid; gap: 1rem; }
        .ms-glb-toolbar { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: end; }
        .ms-glb-field { display: grid; gap: 0.35rem; min-width: 10rem; }
        .ms-glb-field label { font-size: 0.85rem; font-weight: 600; color: var(--ms-navy); }
        .ms-glb-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .ms-glb-table-wrap { overflow: auto; border: 1px solid var(--ms-line); border-radius: 12px; background: #fff; }
        .ms-glb-table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
        .ms-glb-table th, .ms-glb-table td { border-bottom: 1px solid var(--ms-line); padding: 0.45rem 0.55rem; text-align: left; white-space: nowrap; }
        .ms-glb-table th { background: #f6f3eb; position: sticky; top: 0; z-index: 1; }
        .ms-glb-score {
          width: 4.5rem; padding: 0.4rem 0.5rem; border-radius: 10px; border: 1px solid var(--ms-line);
          font: inherit; background: #fff; color: var(--ms-ink); appearance: textfield; -moz-appearance: textfield;
        }
        .ms-glb-score:focus { outline: 2px solid var(--ms-cyan); outline-offset: 1px; border-color: var(--ms-cyan); }
        .ms-glb-score:disabled { background: #f3f5f7; color: #6b7280; }
        .ms-glb-score::-webkit-outer-spin-button,
        .ms-glb-score::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        .ms-glb-comp-head { font-weight: 700; color: var(--ms-navy); }
        .ms-glb-comp-max { color: #5b6472; font-size: 0.78rem; font-weight: 500; margin-top: 0.15rem; }
        .ms-glb-meta { color: #5b6472; font-size: 0.9rem; }
        .ms-glb-comment { min-width: 14rem; }
        .ms-glb-comment textarea { width: 100%; min-height: 2.6rem; font: inherit; border-radius: 8px; border: 1px solid var(--ms-line); padding: 0.35rem; }
        .ms-glb-chip { display: inline-block; padding: 0.15rem 0.5rem; border-radius: 999px; background: #eef6f0; font-size: 0.8rem; font-weight: 600; }
        .ms-glb-btn {
          appearance: none; border: 1px solid transparent; border-radius: 8px; padding: 0.5rem 0.9rem;
          font: inherit; font-weight: 600; font-size: 0.9rem; cursor: pointer;
          display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; min-height: 40px;
        }
        .ms-glb-btn:disabled { opacity: 0.55; cursor: not-allowed; }
        .ms-glb-btn:focus-visible { outline: 3px solid var(--ms-cyan); outline-offset: 2px; }
        .ms-glb-btn-save { background: var(--ms-blue); color: #fff; border-color: var(--ms-blue); }
        .ms-glb-btn-save:hover:not(:disabled) { background: #003f6e; border-color: #003f6e; }
        .ms-glb-btn-ghost {
          background: #fff; color: var(--ms-navy); border-color: var(--ms-line);
        }
        .ms-glb-btn-ghost:hover:not(:disabled) { background: var(--ms-surface-subtle); }
        .ms-glb-btn-ai { background: var(--ms-navy); color: #fff; border-color: var(--ms-navy); }
        .ms-glb-btn-ai:hover:not(:disabled) { background: #00152a; }
        .ms-glb-btn-accept { background: var(--ms-blue); color: #fff; border-color: var(--ms-blue); }
        .ms-glb-btn-accept:hover:not(:disabled) { background: #003f6e; }
        .ms-glb-btn-row { padding: 0.3rem 0.55rem; min-height: 32px; font-size: 0.8rem; }
        .ms-glb-print-toggle { display: inline-flex; align-items: center; gap: 0.4rem; color: var(--ms-navy); font-weight: 600; font-size: 0.92rem; }
        .ms-glb-search-wrap { position: relative; min-width: min(100%, 18rem); flex: 1 1 14rem; }
        .ms-glb-search-wrap input { width: 100%; }
        .ms-glb-suggest {
          position: absolute; z-index: 5; left: 0; right: 0; top: calc(100% + 4px);
          background: #fff; border: 1px solid var(--ms-line); border-radius: 8px;
          box-shadow: var(--ms-shadow); max-height: 14rem; overflow: auto;
        }
        .ms-glb-suggest button {
          display: block; width: 100%; text-align: left; background: none; border: 0;
          padding: 0.55rem 0.75rem; font: inherit; cursor: pointer; color: var(--ms-ink);
        }
        .ms-glb-suggest button:hover, .ms-glb-suggest button:focus-visible { background: var(--ms-surface-subtle); }
        .ms-glb-status-row {
          display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between;
          gap: 0.5rem 1.25rem; margin-top: 0.45rem; width: 100%;
        }
        .ms-glb-status-row > .ms-glb-meta { margin: 0; }
        .ms-glb-toolbar-meta {
          display: flex; flex-wrap: wrap; gap: 0.5rem 1.25rem; margin-left: auto; text-align: right;
        }
        .ms-glb-signed { font-size: 0.75rem; font-weight: 600; color: var(--ms-blue); }
        .ms-glb-subject-table-wrap { overflow: auto; border: 1px solid var(--ms-line); border-radius: 8px; background: #fff; }
        .ms-glb-subject-table { width: 100%; border-collapse: collapse; font-size: 0.92rem; }
        .ms-glb-subject-table th, .ms-glb-subject-table td {
          padding: 0.75rem 1rem; text-align: left; border-bottom: 1px solid var(--ms-line); vertical-align: middle;
        }
        .ms-glb-subject-table th {
          background: var(--ms-surface-subtle); color: var(--ms-navy); font-weight: 700; font-size: 0.82rem;
          text-transform: uppercase; letter-spacing: 0.02em;
        }
        .ms-glb-subject-table tr:last-child td { border-bottom: 0; }
        .ms-glb-subject-name { font-weight: 600; color: var(--ms-navy); }
        .ms-glb-subject-teacher { color: #5b6472; }
        .ms-glb-subject-link {
          background: none; border: 0; padding: 0; margin: 0; text-align: left;
          font: inherit; font-weight: 600; color: var(--ms-blue); cursor: pointer;
          text-decoration: underline; text-underline-offset: 2px;
        }
        .ms-glb-subject-link:hover { color: var(--ms-navy); }
        .ms-glb-subject-link:focus-visible { outline: 3px solid var(--ms-cyan); outline-offset: 2px; border-radius: 4px; }
        .ms-glb-assign-panel {
          margin-top: 1rem; padding: 0.9rem 1rem; border: 1px solid var(--ms-line);
          border-radius: 8px; background: var(--ms-surface-subtle);
          display: grid; gap: 0.75rem;
        }
        .ms-glb-assign-row { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: end; }
        .ms-glb-back { background: none; border: 0; padding: 0; color: var(--ms-navy); font: inherit; font-weight: 600; cursor: pointer; margin-bottom: 0.35rem; }
        .ms-glb-back:hover { text-decoration: underline; }
        @media print {
          .ms-nav, .ms-session-bar, .ms-glb-toolbar, .ms-glb-actions, .ms-dash-actions, .ms-dash-dest, .ms-glb-back { display: none !important; }
          .ms-glb-table-wrap { border: 0; }
          .ms-glb-hide-comments .ms-glb-comment-col { display: none !important; }
        }
      `}</style>

      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      {!(isAdmin && adminSheetOpen) ? (
      <div className="ms-card ms-glb-toolbar">
        <div className="ms-glb-field" style={{ minWidth: '14rem' }}>
          <label htmlFor="glb-year">Academic year</label>
          <select
            id="glb-year"
            className="ms-input"
            value={academicYearId}
            onChange={(e) => setAcademicYearId(e.target.value)}
          >
            <option value="">Select one</option>
            {years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.name}
                {y.isCurrent ? ' (current)' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="ms-glb-field">
          <label htmlFor="glb-class">Class</label>
          <select
            id="glb-class"
            className="ms-input"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            disabled={!academicYearId || loadingClasses}
          >
            <option value="">Select one</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="ms-glb-field">
          <label htmlFor="glb-term">Term</label>
          <select
            id="glb-term"
            className="ms-input"
            value={termId}
            onChange={(e) => setTermId(e.target.value)}
            disabled={!classId}
          >
            <option value="">Select one</option>
            {matchingTerms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        {isAdmin && classId ? (
          <div className="ms-glb-field" style={{ minWidth: '16rem' }}>
            <label htmlFor="glb-layout">Sheet layout</label>
            <select
              id="glb-layout"
              className="ms-input"
              value={sheetModePref}
              disabled={busy || !classId}
              onChange={(e) => {
                const next = e.target.value as 'auto' | 'subject' | 'combined';
                void (async () => {
                  setBusy(true);
                  setError(null);
                  setMessage(null);
                  try {
                    const res = await browserApi('/grades-logbook/class-prefs', {
                      method: 'PUT',
                      csrf: true,
                      body: JSON.stringify({ classGroupId: classId, sheetMode: next }),
                    });
                    if (!res.ok) {
                      const body = (await res.json().catch(() => null)) as { message?: string } | null;
                      setError(body?.message ?? 'Could not save sheet layout.');
                      return;
                    }
                    const data = (await res.json()) as {
                      sheetMode: 'subject' | 'combined';
                      pref: 'auto' | 'subject' | 'combined';
                    };
                    setSheetModePref(data.pref);
                    setSheetMode(data.sheetMode);
                    setClasses((prev) =>
                      prev.map((c) =>
                        c.id === classId ? { ...c, sheetModePref: data.pref } : c,
                      ),
                    );
                    setAdminSheetOpen(false);
                    setSheet(null);
                    setOfferingId('');
                    setMessage(
                      data.sheetMode === 'combined'
                        ? 'Sheet layout saved: combined multi-subject.'
                        : 'Sheet layout saved: one sheet per subject.',
                    );
                    setSubjectsEpoch((n) => n + 1);
                    if (termId) void loadSubjects();
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
            >
              <option value="auto">Auto (by stage)</option>
              <option value="combined">Combined multi-subject</option>
              <option value="subject">One sheet per subject</option>
            </select>
          </div>
        ) : null}
        {!isAdmin && classId && termId && needsOffering ? (
          <div className="ms-glb-field">
            <label htmlFor="glb-subject">Subject</label>
            <select
              id="glb-subject"
              className="ms-input"
              value={offeringId}
              onChange={(e) => setOfferingId(e.target.value)}
              disabled={loadingSubjects || subjects.length === 0}
            >
              <option value="">Select one</option>
              {subjects.map((s) => (
                <option key={s.offeringId} value={s.offeringId}>
                  {s.subjectCode} — {s.subjectName}
                  {s.teacherName ? ` · ${s.teacherName}` : ' · unassigned'}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {!isAdmin && classId && termId && sheetMode === 'combined' ? (
          <p className="ms-glb-meta">Combined multi-subject sheet</p>
        ) : null}
        {!academicYearId || !classId || !termId ? (
          <p className="ms-glb-meta">Select academic year, class and term to continue.</p>
        ) : null}
        {listCaps ? (
          <span className="ms-glb-chip">Access: {listCaps.via.replace('_', ' ')}</span>
        ) : null}
      </div>
      ) : null}

      {showAdminSubjectIndex ? (
        <div className="ms-card">
          {loadingSubjects ? (
            <p className="ms-glb-meta">Loading subjects…</p>
          ) : subjects.length === 0 && sheetMode !== 'combined' ? (
            <p className="ms-glb-meta">No subjects are offered for this class yet.</p>
          ) : (
            <div className="ms-glb-subject-table-wrap">
              <table className="ms-glb-subject-table">
                <thead>
                  <tr>
                    <th scope="col">Subject</th>
                    <th scope="col">Teacher</th>
                    <th scope="col">View Details</th>
                  </tr>
                </thead>
                <tbody>
                  {sheetMode === 'combined' ? (
                    <tr>
                      <td className="ms-glb-subject-name">Combined multi-subject sheet</td>
                      <td className="ms-glb-subject-teacher">All subjects in one sheet</td>
                      <td className="ms-glb-meta">—</td>
                    </tr>
                  ) : null}
                  {subjects.map((s) => (
                    <tr key={s.offeringId}>
                      <td>
                        <button
                          type="button"
                          className="ms-glb-subject-link"
                          onClick={() => openAdminSubjectGradebook(s.offeringId)}
                        >
                          {s.subjectName}
                        </button>
                      </td>
                      <td>
                        <div className="ms-glb-subject-teacher">
                          {s.teacherName?.trim() ? s.teacherName : 'No teacher assigned'}
                        </div>
                        {isAdmin ? (
                          <button
                            type="button"
                            className="ms-glb-btn ms-glb-btn-ghost ms-glb-btn-row"
                            style={{ marginTop: '0.35rem' }}
                            disabled={busy}
                            onClick={() => void openAssignTeacher(s.offeringId)}
                          >
                            {s.teacherAssigned ? 'Change teacher' : 'Assign teacher'}
                          </button>
                        ) : null}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ms-glb-btn ms-glb-btn-ghost ms-glb-btn-row"
                          onClick={() => openAdminSubjectGradebook(s.offeringId)}
                        >
                          Click to review
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {assignOfferingId && isAdmin ? (
            <form className="ms-glb-assign-panel" onSubmit={(e) => void saveTeacherAssignment(e)}>
              <strong style={{ color: 'var(--ms-navy)' }}>
                Assign teacher —{' '}
                {subjects.find((s) => s.offeringId === assignOfferingId)?.subjectName ?? 'Subject'}
              </strong>
              <div className="ms-glb-assign-row">
                <div className="ms-glb-field" style={{ minWidth: '16rem', flex: '1 1 14rem' }}>
                  <label htmlFor="glb-assign-staff">Teacher</label>
                  <select
                    id="glb-assign-staff"
                    className="ms-input"
                    value={assignStaffId}
                    disabled={loadingStaff || busy}
                    onChange={(e) => setAssignStaffId(e.target.value)}
                    required
                  >
                    <option value="">
                      {loadingStaff ? 'Loading staff…' : 'Select teacher'}
                    </option>
                    {staffOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.familyName}, {s.givenName} ({s.staffNumber})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="ms-glb-btn ms-glb-btn-save"
                  disabled={busy || loadingStaff || !assignStaffId}
                >
                  Save assignment
                </button>
                <button
                  type="button"
                  className="ms-glb-btn ms-glb-btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    setAssignOfferingId(null);
                    setAssignStaffId('');
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}

      {sheet ? (
        <div className={`ms-card ${includeComments ? '' : 'ms-glb-hide-comments'}`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div style={{ minWidth: '12rem', flex: '1 1 14rem' }}>
              {isAdmin ? (
                <button type="button" className="ms-glb-back" onClick={backToAdminSubjects}>
                  ← All subjects
                </button>
              ) : null}
              <h3 style={{ margin: 0 }}>
                {isAdmin && sheet.offering
                  ? `${sheet.offering.subjectName} — ${sheet.class.name}`
                  : isAdmin && sheet.sheetMode === 'combined'
                    ? `Combined sheet — ${sheet.class.name}`
                    : `${sheet.class.name} · ${sheet.term.name}${
                        sheet.offering ? ` · ${sheet.offering.subjectCode} ${sheet.offering.subjectName}` : ''
                      }`}
              </h3>
            </div>
            <div className="ms-glb-actions">
              {canEnter ? (
                <button
                  type="button"
                  className="ms-glb-btn ms-glb-btn-save"
                  disabled={busy}
                  onClick={() => void saveMarks()}
                >
                  Save
                </button>
              ) : null}
              {sheet.capabilities.canSignOff ? (
                <button
                  type="button"
                  className="ms-glb-btn ms-glb-btn-ghost"
                  disabled={busy || selectedStudentIds.length === 0}
                  onClick={() => void signOffStudents(selectedStudentIds)}
                >
                  Sign off selected
                </button>
              ) : null}
              {sheet.capabilities.canSignOff ? (
                <button
                  type="button"
                  className="ms-glb-btn ms-glb-btn-ghost"
                  disabled={busy}
                  onClick={() =>
                    void postAction(
                      `/grades-logbook/sheets/${sheet.sheetId}/sign-off`,
                      'Class sheet signed off.',
                    )
                  }
                >
                  Sign off class
                </button>
              ) : null}
              {sheet.capabilities.canUnlock && selectedStudentIds.length > 0 ? (
                <button
                  type="button"
                  className="ms-glb-btn ms-glb-btn-ghost"
                  disabled={busy}
                  onClick={() => void unlockStudents(selectedStudentIds)}
                >
                  Unlock selected
                </button>
              ) : null}
              {sheet.capabilities.canConfirmSignOff ? (
                <button
                  type="button"
                  className="ms-glb-btn ms-glb-btn-ghost"
                  disabled={busy}
                  onClick={() =>
                    void postAction(
                      `/grades-logbook/sheets/${sheet.sheetId}/confirm-sign-off`,
                      'Form teacher confirmed — sheet locked.',
                    )
                  }
                >
                  Confirm sign-off
                </button>
              ) : null}
              {sheet.capabilities.canUnlock ? (
                <button
                  type="button"
                  className="ms-glb-btn ms-glb-btn-ghost"
                  disabled={busy}
                  onClick={() =>
                    void postAction(
                      `/grades-logbook/sheets/${sheet.sheetId}/unlock`,
                      'Sheet unlocked.',
                    )
                  }
                >
                  Unlock class
                </button>
              ) : null}
              {sheet.capabilities.canRecomputePositions ? (
                <button
                  type="button"
                  className="ms-glb-btn ms-glb-btn-ghost"
                  disabled={busy}
                  onClick={() =>
                    void postAction(`/grades-logbook/positions/recompute`, 'Positions recomputed.', {
                      classGroupId: classId,
                      academicTermId: termId,
                      scope: sheetMode === 'subject' ? 'subject' : 'class',
                      offeringId: sheetMode === 'subject' ? offeringId : null,
                    })
                  }
                >
                  Recompute positions
                </button>
              ) : null}
              <label className="ms-glb-print-toggle">
                <input
                  type="checkbox"
                  checked={includeComments}
                  onChange={(e) => setIncludeComments(e.target.checked)}
                />
                Print comments
              </label>
              <button type="button" className="ms-glb-btn ms-glb-btn-ghost" onClick={exportSheetCsv}>
                Export
              </button>
              <button type="button" className="ms-glb-btn ms-glb-btn-ghost" onClick={printSheet}>
                Print
              </button>
            </div>
          </div>

          <div className="ms-glb-status-row">
            <p className="ms-glb-meta">
              {isAdmin ? sheet.term.name : null}
              {isAdmin ? ' · ' : null}
              {sheet.signOff.locked
                ? 'Locked after sign-off'
                : sheet.signOff.subjectSignedOffAt
                  ? 'Subject signed off — awaiting form confirmation'
                  : 'Open for entry'}
              {sheet.capabilities.via ? ` · via ${sheet.capabilities.via}` : ''}
            </p>
            <div className="ms-glb-toolbar-meta">
              <span className="ms-glb-meta">Last edit: {formatStamp(sheet.lastEditedAt)}</span>
              <span className="ms-glb-meta">
                Positions recomputed: {formatStamp(sheet.positionsComputedAt)}
              </span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.75rem',
              alignItems: 'end',
              marginTop: '0.85rem',
            }}
          >
            <div className="ms-glb-field ms-glb-search-wrap">
              <label htmlFor="glb-student-search">Search students</label>
              <input
                id="glb-student-search"
                className="ms-input"
                type="search"
                placeholder="Admission number or surname…"
                value={studentSearch}
                autoComplete="off"
                onChange={(e) => setStudentSearch(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => {
                  window.setTimeout(() => setSearchFocused(false), 150);
                }}
              />
              {searchFocused && searchSuggestions.length > 0 ? (
                <div className="ms-glb-suggest" role="listbox">
                  {searchSuggestions.map((r) => (
                    <button
                      key={r.studentId}
                      type="button"
                      role="option"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setStudentSearch(r.familyName);
                        setSearchFocused(false);
                      }}
                    >
                      {r.admissionNumber} · {displayName(r)}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <p className="ms-glb-meta" style={{ margin: 0 }}>
              Showing {filteredRows.length} of {sheet.rows.length}
            </p>
          </div>

          {loadingSheet ? <p className="ms-glb-meta">Loading sheet…</p> : null}

          <div className="ms-glb-table-wrap" style={{ marginTop: '1rem' }}>
            <table className="ms-glb-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Select all visible students"
                      checked={
                        filteredRows.length > 0 &&
                        filteredRows.every((r) => selectedStudentIds.includes(r.studentId))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedStudentIds(filteredRows.map((r) => r.studentId));
                        } else {
                          setSelectedStudentIds([]);
                        }
                      }}
                    />
                  </th>
                  <th>#</th>
                  <th>Admission</th>
                  <th>Student</th>
                  {sheet.sheetMode === 'combined'
                    ? sheet.rows[0]?.subjects.map((sub) =>
                        sheet.components.map((c) => (
                          <th key={`${sub.offeringId}:${c.key}`}>
                            <div className="ms-glb-comp-head">
                              {sub.subjectName} · {componentDisplayLabel(c.label)} /{c.maxScore}
                            </div>
                            <div className="ms-glb-comp-max">Out of {c.maxScore}</div>
                          </th>
                        )),
                      )
                    : sheet.components.map((c) => (
                        <th key={c.key}>
                          <div className="ms-glb-comp-head">
                            {componentDisplayLabel(c.label)} /{c.maxScore}
                          </div>
                          <div className="ms-glb-comp-max">Out of {c.maxScore}</div>
                        </th>
                      ))}
                  <th>Total %</th>
                  <th>Grade</th>
                  <th>Pos</th>
                  <th>Actions</th>
                  {includeComments ? <th className="ms-glb-comment-col">Comment</th> : null}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row, idx) => {
                  const primary = row.subjects[0];
                  const rowLocked = Boolean(row.signedOffAt) || !canEnter;
                  return (
                    <tr key={row.studentId}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${displayName(row)}`}
                          checked={selectedStudentIds.includes(row.studentId)}
                          onChange={(e) => {
                            setSelectedStudentIds((prev) =>
                              e.target.checked
                                ? [...prev, row.studentId]
                                : prev.filter((id) => id !== row.studentId),
                            );
                          }}
                        />
                      </td>
                      <td>{idx + 1}</td>
                      <td>{row.admissionNumber}</td>
                      <td>
                        {displayName(row)}
                        {row.signedOffAt ? (
                          <div className="ms-glb-signed">Signed off</div>
                        ) : null}
                      </td>
                      {sheet.sheetMode === 'combined'
                        ? row.subjects.flatMap((sub) =>
                            sheet.components.map((c) => {
                              const k = markKey(row.studentId, sub.offeringId, c.key);
                              return (
                                <td key={k}>
                                  <input
                                    className="ms-glb-score"
                                    type="text"
                                    inputMode="decimal"
                                    autoComplete="off"
                                    aria-label={`${componentDisplayLabel(c.label)} (max ${c.maxScore})`}
                                    disabled={rowLocked}
                                    value={draft[k] ?? ''}
                                    onChange={(e) =>
                                      setDraft((prev) => ({
                                        ...prev,
                                        [k]: sanitizeMarkInput(e.target.value, c.maxScore),
                                      }))
                                    }
                                    onBlur={(e) => {
                                      const next = sanitizeMarkInput(e.target.value, c.maxScore);
                                      if (next.endsWith('.')) {
                                        setDraft((prev) => ({
                                          ...prev,
                                          [k]: next.slice(0, -1),
                                        }));
                                      }
                                    }}
                                  />
                                </td>
                              );
                            }),
                          )
                        : sheet.components.map((c) => {
                            const off = primary?.offeringId ?? offeringId;
                            const k = markKey(row.studentId, off, c.key);
                            return (
                              <td key={k}>
                                <input
                                  className="ms-glb-score"
                                  type="text"
                                  inputMode="decimal"
                                  autoComplete="off"
                                  aria-label={`${componentDisplayLabel(c.label)} (max ${c.maxScore})`}
                                  disabled={rowLocked}
                                  value={draft[k] ?? ''}
                                  onChange={(e) =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      [k]: sanitizeMarkInput(e.target.value, c.maxScore),
                                    }))
                                  }
                                  onBlur={(e) => {
                                    const next = sanitizeMarkInput(e.target.value, c.maxScore);
                                    if (next.endsWith('.')) {
                                      setDraft((prev) => ({
                                        ...prev,
                                        [k]: next.slice(0, -1),
                                      }));
                                    }
                                  }}
                                />
                              </td>
                            );
                          })}
                      <td>
                        {sheet.sheetMode === 'combined'
                          ? row.classTermPercent ?? '—'
                          : primary?.termPercent ?? '—'}
                      </td>
                      <td>{primary?.gradeLabel ?? '—'}</td>
                      <td>
                        {sheet.sheetMode === 'combined'
                          ? row.classPosition ?? '—'
                          : primary?.position ?? '—'}
                      </td>
                      <td>
                        <div className="ms-glb-actions">
                          {canEnter && !row.signedOffAt ? (
                            <button
                              type="button"
                              className="ms-glb-btn ms-glb-btn-save ms-glb-btn-row"
                              disabled={busy}
                              onClick={() => void saveMarks(undefined, row.studentId)}
                            >
                              Save
                            </button>
                          ) : null}
                          {sheet.capabilities.canSignOff && !row.signedOffAt ? (
                            <button
                              type="button"
                              className="ms-glb-btn ms-glb-btn-ghost ms-glb-btn-row"
                              disabled={busy}
                              onClick={() => void signOffStudents([row.studentId])}
                            >
                              Sign off
                            </button>
                          ) : null}
                          {row.signedOffAt && (sheet.capabilities.canUnlock || isAdmin) ? (
                            <button
                              type="button"
                              className="ms-glb-btn ms-glb-btn-ghost ms-glb-btn-row"
                              disabled={busy}
                              onClick={() => void unlockStudents([row.studentId])}
                            >
                              Unlock
                            </button>
                          ) : null}
                        </div>
                      </td>
                      {includeComments ? (
                        <td className="ms-glb-comment ms-glb-comment-col">
                          {sheet.capabilities.canComment && primary ? (
                            <div style={{ display: 'grid', gap: '0.35rem' }}>
                              <textarea
                                value={commentDrafts[`${row.studentId}:${primary.offeringId}`] ?? ''}
                                disabled={Boolean(row.signedOffAt)}
                                onChange={(e) =>
                                  setCommentDrafts((prev) => ({
                                    ...prev,
                                    [`${row.studentId}:${primary.offeringId}`]: e.target.value,
                                  }))
                                }
                              />
                              <div className="ms-glb-actions">
                                <button
                                  type="button"
                                  className="ms-glb-btn ms-glb-btn-ai ms-glb-btn-row"
                                  disabled={busy || Boolean(row.signedOffAt)}
                                  onClick={() =>
                                    void saveComment(row.studentId, primary.offeringId, false, true)
                                  }
                                >
                                  Draft comments
                                </button>
                                <button
                                  type="button"
                                  className="ms-glb-btn ms-glb-btn-accept ms-glb-btn-row"
                                  disabled={busy || Boolean(row.signedOffAt)}
                                  onClick={() =>
                                    void saveComment(row.studentId, primary.offeringId, true)
                                  }
                                >
                                  Accept
                                </button>
                              </div>
                            </div>
                          ) : (
                            primary?.comment?.acceptedText ?? primary?.comment?.draftText ?? '—'
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

        </div>
      ) : showAdminSubjectIndex ? null : loadingSubjects || loadingSheet ? (
        <p className="ms-glb-meta">Loading…</p>
      ) : !academicYearId || !classId || !termId ? (
        <p className="ms-glb-meta">Select academic year, class and term to continue.</p>
      ) : !isAdmin && needsOffering && !offeringId ? (
        <p className="ms-glb-meta">Select a subject to open the gradebook.</p>
      ) : (
        <p className="ms-glb-meta">Open a gradebook to enter marks.</p>
      )}
    </div>
  );
}
