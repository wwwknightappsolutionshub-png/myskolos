'use client';

import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Year = {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  status: string;
  isCurrent: boolean;
};
type Grade = {
  id: string;
  code: string;
  displayName: string;
  educationStage: string;
  sequenceNo: number;
  active: boolean;
};
type Klass = {
  id: string;
  academicYearId: string;
  gradeLevelId: string;
  campusId: string;
  name: string;
  capacity: number | null;
};
type Campus = {
  id: string;
  code: string;
  name: string;
  status: string;
  isDefault: boolean;
};
type Arm = {
  id: string;
  classGroupId: string;
  code: string;
  name: string;
  capacity?: number | null;
  status: string;
};
type Term = {
  id: string;
  academicYearId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  sequenceNo: number;
  status: string;
  isCurrent: boolean;
};
type Subject = {
  id: string;
  code: string;
  name: string;
  subjectGroup: string | null;
  active: boolean;
};
type Offering = {
  id: string;
  classGroupId: string;
  subjectId: string;
  academicYearId: string;
};

type AcadTab = 'calendar' | 'structure' | 'subjects' | 'grading' | 'boundaries';

type GradingComponentRow = {
  clientId: string;
  key: string;
  label: string;
  weight: string;
};

type GradingScheme = {
  id: string;
  name: string;
  status: string;
  isCurrent: boolean;
  components: Array<{
    id: string;
    key: string;
    label: string;
    weight: number;
    sequenceNo: number;
  }>;
  weightsTotal: number;
};

type GradeBandRow = {
  clientId: string;
  gradeLabel: string;
  minScore: string;
  maxScore: string;
  remark: string;
};

type GradeBoundaries = {
  id: string;
  name: string;
  status: string;
  isCurrent: boolean;
  coversZeroToHundred: boolean;
  bands: Array<{
    id: string;
    gradeLabel: string;
    minScore: number;
    maxScore: number;
    remark: string;
    sequenceNo: number;
  }>;
};

function toGradingDraftRows(
  components: GradingScheme['components'],
): GradingComponentRow[] {
  return components.map((c) => ({
    clientId: c.id,
    key: c.key,
    label: c.label,
    weight: String(c.weight),
  }));
}

function toBoundaryDraftRows(bands: GradeBoundaries['bands']): GradeBandRow[] {
  return bands.map((b) => ({
    clientId: b.id,
    gradeLabel: b.gradeLabel,
    minScore: String(b.minScore),
    maxScore: String(b.maxScore),
    remark: b.remark,
  }));
}

/** Client-side check: inclusive integer bands tile 0–100 with no gaps/overlaps. */
function bandsCoverZeroToHundred(rows: GradeBandRow[]): boolean {
  if (rows.length < 1) return false;
  const parsed = rows.map((r) => ({
    min: Number(r.minScore),
    max: Number(r.maxScore),
  }));
  if (parsed.some((b) => !Number.isInteger(b.min) || !Number.isInteger(b.max) || b.min > b.max)) {
    return false;
  }
  const sorted = [...parsed].sort((a, b) => a.min - b.min || a.max - b.max);
  if (sorted[0]!.min !== 0 || sorted[sorted.length - 1]!.max !== 100) return false;
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i]!.min !== sorted[i - 1]!.max + 1) return false;
  }
  return true;
}

function toggleAdd(current: string | null, next: string): string | null {
  return current === next ? null : next;
}

/** Attachment-friendly stage labels; MDS stores KG for nursery years. */
function stageLabel(stage: string): string {
  if (stage === 'KG') return 'Nursery';
  if (stage === 'PRIMARY') return 'Primary';
  return stage;
}

function statusPillClass(status: string): string {
  const s = status.toLowerCase();
  if (s === 'active') return 'ms-acad-pill ms-acad-pill-on';
  if (s === 'closed') return 'ms-acad-pill ms-acad-pill-off';
  return 'ms-acad-pill ms-acad-pill-draft';
}

export function AcademicsClient({
  canEdit,
  initialTab,
  initialYears,
  initialGrades,
  initialClasses,
  initialCampuses,
  initialArms,
  initialTerms,
  initialSubjects,
  initialOfferings,
  initialGradingScheme,
  initialGradeBoundaries,
}: {
  canEdit: boolean;
  initialTab?: AcadTab;
  initialYears: Year[];
  initialGrades: Grade[];
  initialClasses: Klass[];
  initialCampuses: Campus[];
  initialArms: Arm[];
  initialTerms: Term[];
  initialSubjects: Subject[];
  initialOfferings: Offering[];
  initialGradingScheme: GradingScheme;
  initialGradeBoundaries: GradeBoundaries;
}) {
  const router = useRouter();
  const id = useId();
  const [years, setYears] = useState(initialYears);
  const [grades, setGrades] = useState(initialGrades);
  const [classes, setClasses] = useState(initialClasses);
  const [campuses, setCampuses] = useState(initialCampuses);
  const [arms, setArms] = useState(initialArms);
  const [terms, setTerms] = useState(initialTerms);
  const [subjects, setSubjects] = useState(initialSubjects);
  const [offerings, setOfferings] = useState(initialOfferings);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [subjectQuery, setSubjectQuery] = useState('');
  const [tab, setTab] = useState<AcadTab>(initialTab ?? 'calendar');
  const [addForm, setAddForm] = useState<string | null>(null);
  const [expandedArmClassIds, setExpandedArmClassIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const [yearName, setYearName] = useState('2026/2027');
  const [startsOn, setStartsOn] = useState('2026-09-01');
  const [endsOn, setEndsOn] = useState('2027-07-31');
  const [yearStatus, setYearStatus] = useState('draft');
  const [editingYearId, setEditingYearId] = useState<string | null>(null);
  const [selectedYearId, setSelectedYearId] = useState<string | null>(null);
  const [viewingYearId, setViewingYearId] = useState<string | null>(null);
  const [gradeCode, setGradeCode] = useState('jss3');
  const [gradeName, setGradeName] = useState('JSS 3');
  const [gradeStage, setGradeStage] = useState('JSS');
  const [gradeSeq, setGradeSeq] = useState('11');
  const [editingGradeId, setEditingGradeId] = useState<string | null>(null);
  const [className, setClassName] = useState('JSS1 A');
  const [classYearId, setClassYearId] = useState(initialYears[0]?.id ?? '');
  const [classGradeId, setClassGradeId] = useState(initialGrades[0]?.id ?? '');
  const [classCampusId, setClassCampusId] = useState(
    initialCampuses.find((c) => c.isDefault)?.id ?? initialCampuses[0]?.id ?? '',
  );
  const [armClassId, setArmClassId] = useState(initialClasses[0]?.id ?? '');
  const [armCode, setArmCode] = useState('A');
  const [armName, setArmName] = useState('Arm A');
  const structureModalCloseRef = useRef<HTMLButtonElement>(null);
  const [termYearId, setTermYearId] = useState(initialYears[0]?.id ?? '');
  const [termName, setTermName] = useState('Term 1');
  const [termStarts, setTermStarts] = useState('2026-09-01');
  const [termEnds, setTermEnds] = useState('2026-12-15');
  const [termSeq, setTermSeq] = useState('1');
  const [termStatus, setTermStatus] = useState('draft');
  const [editingTermId, setEditingTermId] = useState<string | null>(null);
  const [selectedTermId, setSelectedTermId] = useState<string | null>(null);
  const [viewingTermId, setViewingTermId] = useState<string | null>(null);
  const [subjectCode, setSubjectCode] = useState('MTH');
  const [subjectName, setSubjectName] = useState('Mathematics');
  const [subjectGroup, setSubjectGroup] = useState('Core');
  const [boardYearId, setBoardYearId] = useState(
    () => initialYears.find((y) => y.isCurrent)?.id ?? initialYears[0]?.id ?? '',
  );
  const [gradingScheme, setGradingScheme] = useState(initialGradingScheme);
  const [gradingName, setGradingName] = useState(initialGradingScheme.name);
  const [gradingRows, setGradingRows] = useState<GradingComponentRow[]>(() =>
    toGradingDraftRows(initialGradingScheme.components),
  );
  const [gradeBoundaries, setGradeBoundaries] = useState(initialGradeBoundaries);
  const [boundariesName, setBoundariesName] = useState(initialGradeBoundaries.name);
  const [boundaryRows, setBoundaryRows] = useState<GradeBandRow[]>(() =>
    toBoundaryDraftRows(initialGradeBoundaries.bands),
  );

  useEffect(() => {
    if (
      addForm !== 'year' &&
      addForm !== 'term' &&
      addForm !== 'grade' &&
      addForm !== 'class' &&
      addForm !== 'arm'
    ) {
      return;
    }
    structureModalCloseRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') {
        if (addForm === 'year') {
          setAddForm(null);
          resetYearForm();
        } else if (addForm === 'term') {
          setAddForm(null);
          resetTermForm();
        } else if (addForm === 'grade') {
          setEditingGradeId(null);
          setAddForm(null);
          setGradeCode('jss3');
          setGradeName('JSS 3');
          setGradeStage('JSS');
          setGradeSeq('11');
        } else {
          setAddForm(null);
        }
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [addForm]);

  async function refresh() {
    const [y, g, c, camp, arm, t, s, o, gs, gb] = await Promise.all([
      browserApi('/school/academic-years', { method: 'GET', csrf: false }),
      browserApi('/school/grade-levels', { method: 'GET', csrf: false }),
      browserApi('/school/classes', { method: 'GET', csrf: false }),
      browserApi('/school/campuses', { method: 'GET', csrf: false }),
      browserApi('/school/class-arms', { method: 'GET', csrf: false }),
      browserApi('/school/academic-terms', { method: 'GET', csrf: false }),
      browserApi('/school/subjects', { method: 'GET', csrf: false }),
      browserApi('/school/class-subject-offerings', { method: 'GET', csrf: false }),
      browserApi('/school/grading-scheme', { method: 'GET', csrf: false }),
      browserApi('/school/grading-boundaries', { method: 'GET', csrf: false }),
    ]);
    if (y.ok) {
      const data = (await y.json()) as { academicYears: Year[] };
      setYears(data.academicYears);
      if (!classYearId && data.academicYears[0]) setClassYearId(data.academicYears[0].id);
      if (!termYearId && data.academicYears[0]) setTermYearId(data.academicYears[0].id);
    }
    if (g.ok) {
      const data = (await g.json()) as { gradeLevels: Grade[] };
      setGrades(data.gradeLevels);
      if (!classGradeId && data.gradeLevels[0]) setClassGradeId(data.gradeLevels[0].id);
    }
    if (camp.ok) {
      const data = (await camp.json()) as { campuses: Campus[] };
      setCampuses(data.campuses);
      if (!classCampusId) {
        const def = data.campuses.find((x) => x.isDefault) ?? data.campuses[0];
        if (def) setClassCampusId(def.id);
      }
    }
    if (c.ok) {
      const data = (await c.json()) as { classes: Klass[] };
      setClasses(data.classes);
      if (!armClassId && data.classes[0]) setArmClassId(data.classes[0].id);
    }
    if (arm.ok) {
      const data = (await arm.json()) as { arms: Arm[] };
      setArms(data.arms);
    }
    if (t.ok) {
      const data = (await t.json()) as { academicTerms: Term[] };
      setTerms(data.academicTerms);
    }
    if (s.ok) {
      const data = (await s.json()) as { subjects: Subject[] };
      setSubjects(data.subjects);
    }
    if (o.ok) {
      const data = (await o.json()) as { offerings: Offering[] };
      setOfferings(data.offerings);
    }
    if (gs.ok) {
      const data = (await gs.json()) as { gradingScheme: GradingScheme };
      setGradingScheme(data.gradingScheme);
      setGradingName(data.gradingScheme.name);
      setGradingRows(toGradingDraftRows(data.gradingScheme.components));
    }
    if (gb.ok) {
      const data = (await gb.json()) as { gradeBoundaries: GradeBoundaries };
      setGradeBoundaries(data.gradeBoundaries);
      setBoundariesName(data.gradeBoundaries.name);
      setBoundaryRows(toBoundaryDraftRows(data.gradeBoundaries.bands));
    }
  }

  async function afterOk(msg: string) {
    setMessage(msg);
    setAddForm(null);
    await refresh();
    router.refresh();
  }

  async function readApiError(res: Response, fallback: string): Promise<string> {
    try {
      const body = (await res.json()) as { message?: string | string[]; code?: string };
      const raw = body.message;
      const msg = Array.isArray(raw) ? raw.join(' ') : raw;
      if (typeof msg === 'string' && msg.trim()) {
        if (/^Cannot DELETE /i.test(msg)) {
          return 'Delete failed: the API did not recognise this delete route. Confirm the API is running the latest build, then try again.';
        }
        return msg;
      }
      if (body.code === 'ACADEMIC_YEAR_DUPLICATE') {
        return 'An academic year with this name already exists. Choose a different name.';
      }
      if (
        body.code === 'ACADEMIC_YEAR_IN_USE' ||
        body.code === 'TERM_IN_USE' ||
        body.code === 'GRADE_IN_USE' ||
        body.code === 'ARM_IN_USE'
      ) {
        return msg || fallback;
      }
      if (body.code) return `${fallback} (${body.code})`;
    } catch {
      /* ignore non-JSON */
    }
    return fallback;
  }

  function resetYearForm() {
    setEditingYearId(null);
    setYearName('2026/2027');
    setStartsOn('2026-09-01');
    setEndsOn('2027-07-31');
    setYearStatus('draft');
  }

  function closeYearModal() {
    setAddForm(null);
    resetYearForm();
  }

  function beginEditYear(y: Year) {
    setViewingYearId(null);
    setSelectedYearId(y.id);
    setEditingYearId(y.id);
    setAddForm('year');
    setYearName(y.name);
    setStartsOn(y.startsOn);
    setEndsOn(y.endsOn);
    setYearStatus(y.status);
  }

  function viewYear(y: Year) {
    setSelectedYearId(y.id);
    setViewingYearId(y.id);
    setEditingYearId(null);
    if (addForm === 'year') setAddForm(null);
  }

  function preferredTermYearId(): string {
    const current = years.find((y) => y.isCurrent);
    if (current) return current.id;
    if (selectedYearId && years.some((y) => y.id === selectedYearId)) return selectedYearId;
    const active = years.find((y) => y.status === 'active');
    if (active) return active.id;
    return years[0]?.id ?? '';
  }

  function defaultTermDatesForYear(yearId: string): { starts: string; ends: string } {
    const y = years.find((x) => x.id === yearId);
    if (!y) return { starts: '2026-09-01', ends: '2026-12-15' };
    // First term defaults to the year start, capped at ~one school term window.
    const starts = y.startsOn;
    const tentativeEnd = (() => {
      const d = new Date(`${y.startsOn}T12:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + 3);
      d.setUTCDate(d.getUTCDate() - 1);
      return d.toISOString().slice(0, 10);
    })();
    const ends = tentativeEnd > y.endsOn ? y.endsOn : tentativeEnd;
    return { starts, ends: ends < starts ? y.endsOn : ends };
  }

  function applyTermYear(yearId: string) {
    setTermYearId(yearId);
    const dates = defaultTermDatesForYear(yearId);
    setTermStarts(dates.starts);
    setTermEnds(dates.ends);
  }

  function resetTermForm() {
    setEditingTermId(null);
    setTermName('Term 1');
    setTermSeq('1');
    setTermStatus('draft');
    const yearId = preferredTermYearId();
    applyTermYear(yearId);
  }

  function closeTermModal() {
    setAddForm(null);
    resetTermForm();
  }

  function beginEditTerm(t: Term) {
    setViewingTermId(null);
    setSelectedTermId(t.id);
    setEditingTermId(t.id);
    setAddForm('term');
    setTermYearId(t.academicYearId);
    setTermName(t.name);
    setTermStarts(t.startsOn);
    setTermEnds(t.endsOn);
    setTermSeq(String(t.sequenceNo));
    setTermStatus(t.status);
  }

  function viewTerm(t: Term) {
    setSelectedTermId(t.id);
    setViewingTermId(t.id);
    setEditingTermId(null);
    if (addForm === 'term') setAddForm(null);
  }

  async function saveYear(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (editingYearId) {
        const res = await browserApi(`/school/academic-years/${editingYearId}`, {
          method: 'PATCH',
          csrf: true,
          body: JSON.stringify({
            name: yearName,
            startsOn,
            endsOn,
            status: yearStatus,
          }),
        });
        if (!res.ok) {
          setError(await readApiError(res, 'Academic year was not updated.'));
          return;
        }
        setAddForm(null);
        resetYearForm();
        await afterOk('Academic year updated.');
        return;
      }
      const res = await browserApi('/school/academic-years', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ name: yearName, startsOn, endsOn }),
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Academic year was not created.'));
        return;
      }
      setAddForm(null);
      resetYearForm();
      await afterOk('Academic year created.');
    } catch {
      setError(editingYearId ? 'Academic year was not updated.' : 'Academic year was not created.');
    } finally {
      setBusy(false);
    }
  }

  async function setYearCurrent(yearId: string, label: string) {
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/academic-years/${yearId}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ isCurrent: true }),
      });
      if (!res.ok) {
        setError(await readApiError(res, `Could not make “${label}” the current year.`));
        return;
      }
      await afterOk(`“${label}” is now the current year.`);
    } catch {
      setError(`Could not make “${label}” the current year.`);
    } finally {
      setBusy(false);
    }
  }

  async function removeYear(yearId: string, label: string) {
    if (!canEdit) return;
    if (!window.confirm(`Delete academic year “${label}”? This only works if nothing uses it yet.`)) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/academic-years/${yearId}`, {
        method: 'DELETE',
        csrf: true,
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Academic year was not deleted.'));
        return;
      }
      if (selectedYearId === yearId) setSelectedYearId(null);
      if (viewingYearId === yearId) setViewingYearId(null);
      if (editingYearId === yearId) {
        setAddForm(null);
        resetYearForm();
      }
      await afterOk('Academic year deleted.');
    } catch {
      setError('Academic year was not deleted.');
    } finally {
      setBusy(false);
    }
  }

  async function saveTerm(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (editingTermId) {
        const year = years.find((y) => y.id === termYearId);
        if (
          year &&
          (termStarts < year.startsOn || termEnds > year.endsOn || termEnds < termStarts)
        ) {
          setError(
            `Term dates must sit inside “${year.name}” (${year.startsOn} → ${year.endsOn}).`,
          );
          return;
        }
        const res = await browserApi(`/school/academic-terms/${editingTermId}`, {
          method: 'PATCH',
          csrf: true,
          body: JSON.stringify({
            name: termName,
            startsOn: termStarts,
            endsOn: termEnds,
            sequenceNo: Number(termSeq),
            status: termStatus,
          }),
        });
        if (!res.ok) {
          const apiErr = await readApiError(res, 'Term was not updated.');
          if (year && /sit inside the academic year/i.test(apiErr)) {
            setError(
              `Term dates must sit inside “${year.name}” (${year.startsOn} → ${year.endsOn}).`,
            );
          } else {
            setError(apiErr);
          }
          return;
        }
        setAddForm(null);
        resetTermForm();
        await afterOk('Term updated.');
        return;
      }
      const year = years.find((y) => y.id === termYearId);
      if (
        year &&
        (termStarts < year.startsOn || termEnds > year.endsOn || termEnds < termStarts)
      ) {
        setError(
          `Term dates must sit inside “${year.name}” (${year.startsOn} → ${year.endsOn}).`,
        );
        return;
      }
      const res = await browserApi('/school/academic-terms', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          academicYearId: termYearId,
          name: termName,
          startsOn: termStarts,
          endsOn: termEnds,
          sequenceNo: Number(termSeq),
        }),
      });
      if (!res.ok) {
        const apiErr = await readApiError(res, 'Term was not created.');
        if (year && /sit inside the academic year/i.test(apiErr)) {
          setError(
            `Term dates must sit inside “${year.name}” (${year.startsOn} → ${year.endsOn}).`,
          );
        } else {
          setError(apiErr);
        }
        return;
      }
      setAddForm(null);
      resetTermForm();
      await afterOk('Term created.');
    } catch {
      setError(editingTermId ? 'Term was not updated.' : 'Term was not created.');
    } finally {
      setBusy(false);
    }
  }

  async function setTermCurrent(termId: string, label: string) {
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/academic-terms/${termId}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ isCurrent: true }),
      });
      if (!res.ok) {
        setError(await readApiError(res, `Could not make “${label}” the current term.`));
        return;
      }
      await afterOk(`“${label}” is now the current term.`);
    } catch {
      setError(`Could not make “${label}” the current term.`);
    } finally {
      setBusy(false);
    }
  }

  async function removeTerm(termId: string, label: string) {
    if (!canEdit) return;
    if (!window.confirm(`Delete term “${label}”? This only works if nothing uses it yet.`)) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/academic-terms/${termId}`, {
        method: 'DELETE',
        csrf: true,
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Term was not deleted.'));
        return;
      }
      if (selectedTermId === termId) setSelectedTermId(null);
      if (viewingTermId === termId) setViewingTermId(null);
      if (editingTermId === termId) {
        setAddForm(null);
        resetTermForm();
      }
      await afterOk('Term deleted.');
    } catch {
      setError('Term was not deleted.');
    } finally {
      setBusy(false);
    }
  }

  function beginEditGrade(g: Grade) {
    setEditingGradeId(g.id);
    setAddForm('grade');
    setGradeCode(g.code);
    setGradeName(g.displayName);
    setGradeStage(g.educationStage);
    setGradeSeq(String(g.sequenceNo));
  }

  function cancelGradeForm() {
    setEditingGradeId(null);
    setAddForm(null);
    setGradeCode('jss3');
    setGradeName('JSS 3');
    setGradeStage('JSS');
    setGradeSeq('11');
  }

  function closeStructureModal() {
    if (addForm === 'grade') {
      cancelGradeForm();
      return;
    }
    if (addForm === 'class' || addForm === 'arm') {
      setAddForm(null);
    }
  }

  function openNewDesignationModal() {
    setEditingGradeId(null);
    setGradeCode('jss3');
    setGradeName('JSS 3');
    setGradeStage('JSS');
    setGradeSeq('11');
    setAddForm('grade');
  }

  async function saveGrade(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (editingGradeId) {
        const res = await browserApi(`/school/grade-levels/${editingGradeId}`, {
          method: 'PATCH',
          csrf: true,
          body: JSON.stringify({
            displayName: gradeName,
            educationStage: gradeStage,
            sequenceNo: Number(gradeSeq),
          }),
        });
        if (!res.ok) {
          setError(await readApiError(res, 'Class was not updated.'));
          return;
        }
        setEditingGradeId(null);
        setAddForm(null);
        await afterOk('Class updated.');
        return;
      }
      const res = await browserApi('/school/grade-levels', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          code: gradeCode,
          displayName: gradeName,
          educationStage: gradeStage,
          sequenceNo: Number(gradeSeq),
        }),
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Class was not created.'));
        return;
      }
      setAddForm(null);
      await afterOk('Class created.');
    } catch {
      setError(editingGradeId ? 'Class was not updated.' : 'Class was not created.');
    } finally {
      setBusy(false);
    }
  }

  async function setGradeActive(gradeId: string, active: boolean, label: string) {
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/grade-levels/${gradeId}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ active }),
      });
      if (!res.ok) {
        setError(
          await readApiError(
            res,
            active ? 'Class was not reactivated.' : 'Class was not deactivated.',
          ),
        );
        return;
      }
      await afterOk(active ? `${label} reactivated.` : `${label} deactivated.`);
    } catch {
      setError(active ? 'Class was not reactivated.' : 'Class was not deactivated.');
    } finally {
      setBusy(false);
    }
  }

  async function removeGrade(gradeId: string, label: string) {
    if (!canEdit) return;
    if (
      !window.confirm(
        `Delete class “${label}”? This only works if no year classes or applications use it. Prefer Deactivate if it is already in use.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/grade-levels/${gradeId}`, {
        method: 'DELETE',
        csrf: true,
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Class was not deleted.'));
        return;
      }
      if (editingGradeId === gradeId) cancelGradeForm();
      await afterOk('Class deleted.');
    } catch {
      setError('Class was not deleted.');
    } finally {
      setBusy(false);
    }
  }

  async function createClass(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/school/classes', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          name: className,
          academicYearId: classYearId,
          gradeLevelId: classGradeId,
          campusId: classCampusId || null,
        }),
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Class was not created.'));
        return;
      }
      await afterOk('Class created.');
    } catch {
      setError('Class was not created.');
    } finally {
      setBusy(false);
    }
  }

  async function createArm(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/school/class-arms', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          classGroupId: armClassId,
          code: armCode,
          name: armName,
        }),
      });
      if (!res.ok) {
        setError(
          await readApiError(res, 'Arm was not created. Check uniqueness within the class.'),
        );
        return;
      }
      await afterOk('Class arm created.');
    } catch {
      setError('Arm was not created.');
    } finally {
      setBusy(false);
    }
  }

  async function deactivateArm(armId: string) {
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/class-arms/${armId}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ status: 'inactive' }),
      });
      if (!res.ok) {
        setError('Arm was not deactivated.');
        return;
      }
      setMessage('Arm deactivated.');
      await refresh();
      router.refresh();
    } catch {
      setError('Arm was not deactivated.');
    } finally {
      setBusy(false);
    }
  }

  async function removeArm(armId: string, label: string) {
    if (!canEdit) return;
    if (
      !window.confirm(
        `Delete arm “${label}”? This only works if no enrolments use it. Prefer Deactivate if learners are linked.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/class-arms/${armId}`, {
        method: 'DELETE',
        csrf: true,
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Arm was not deleted.'));
        return;
      }
      setArms((prev) => prev.filter((arm) => arm.id !== armId));
      await afterOk('Arm deleted.');
    } catch {
      setError('Arm was not deleted.');
    } finally {
      setBusy(false);
    }
  }

  async function createSubjectRecord(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/school/subjects', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          code: subjectCode,
          name: subjectName,
          subjectGroup: subjectGroup || null,
        }),
      });
      if (!res.ok) {
        setError('Subject was not created.');
        return;
      }
      await afterOk('Subject created.');
    } catch {
      setError('Subject was not created.');
    } finally {
      setBusy(false);
    }
  }

  async function setSubjectActive(subjectId: string, active: boolean) {
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/subjects/${subjectId}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ active }),
      });
      if (!res.ok) {
        setError('Subject was not updated.');
        return;
      }
      setMessage(
        active
          ? 'Subject reactivated.'
          : 'Subject marked inactive. Existing class offerings were kept.',
      );
      await refresh();
      router.refresh();
    } catch {
      setError('Subject was not updated.');
    } finally {
      setBusy(false);
    }
  }

  async function saveGradingScheme(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/school/grading-scheme', {
        method: 'PUT',
        csrf: true,
        body: JSON.stringify({
          name: gradingName,
          components: gradingRows.map((row, index) => ({
            key: row.key,
            label: row.label,
            weight: Number(row.weight),
            sequenceNo: index + 1,
          })),
        }),
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Grading scheme was not saved.'));
        return;
      }
      const data = (await res.json()) as { gradingScheme: GradingScheme };
      setGradingScheme(data.gradingScheme);
      setGradingName(data.gradingScheme.name);
      setGradingRows(toGradingDraftRows(data.gradingScheme.components));
      setMessage('Grading scheme saved.');
      router.refresh();
    } catch {
      setError('Grading scheme was not saved.');
    } finally {
      setBusy(false);
    }
  }

  function moveGradingRow(index: number, direction: -1 | 1) {
    setGradingRows((rows) => {
      const next = [...rows];
      const target = index + direction;
      if (target < 0 || target >= next.length) return rows;
      const tmp = next[index]!;
      next[index] = next[target]!;
      next[target] = tmp;
      return next;
    });
  }

  function updateGradingRow(
    clientId: string,
    patch: Partial<Pick<GradingComponentRow, 'key' | 'label' | 'weight'>>,
  ) {
    setGradingRows((rows) =>
      rows.map((row) => (row.clientId === clientId ? { ...row, ...patch } : row)),
    );
  }

  function addGradingRow() {
    setGradingRows((rows) => [
      ...rows,
      {
        clientId: `new-${Date.now()}-${rows.length}`,
        key: `comp${rows.length + 1}`,
        label: `Component ${rows.length + 1}`,
        weight: '0',
      },
    ]);
  }

  function removeGradingRow(clientId: string) {
    setGradingRows((rows) => (rows.length <= 1 ? rows : rows.filter((r) => r.clientId !== clientId)));
  }

  async function saveGradeBoundaries(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/school/grading-boundaries', {
        method: 'PUT',
        csrf: true,
        body: JSON.stringify({
          name: boundariesName,
          bands: boundaryRows.map((row, index) => ({
            gradeLabel: row.gradeLabel,
            minScore: Number(row.minScore),
            maxScore: Number(row.maxScore),
            remark: row.remark,
            sequenceNo: index + 1,
          })),
        }),
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Grade boundaries were not saved.'));
        return;
      }
      const data = (await res.json()) as { gradeBoundaries: GradeBoundaries };
      setGradeBoundaries(data.gradeBoundaries);
      setBoundariesName(data.gradeBoundaries.name);
      setBoundaryRows(toBoundaryDraftRows(data.gradeBoundaries.bands));
      setMessage('Grade boundaries saved.');
      router.refresh();
    } catch {
      setError('Grade boundaries were not saved.');
    } finally {
      setBusy(false);
    }
  }

  function updateBoundaryRow(
    clientId: string,
    patch: Partial<Pick<GradeBandRow, 'gradeLabel' | 'minScore' | 'maxScore' | 'remark'>>,
  ) {
    setBoundaryRows((rows) =>
      rows.map((row) => (row.clientId === clientId ? { ...row, ...patch } : row)),
    );
  }

  function addBoundaryRow() {
    setBoundaryRows((rows) => [
      ...rows,
      {
        clientId: `new-band-${Date.now()}-${rows.length}`,
        gradeLabel: '',
        minScore: '0',
        maxScore: '0',
        remark: '',
      },
    ]);
  }

  function removeBoundaryRow(clientId: string) {
    setBoundaryRows((rows) =>
      rows.length <= 1 ? rows : rows.filter((r) => r.clientId !== clientId),
    );
  }

  async function assignSubjectToClass(classGroupId: string, subjectId: string) {
    if (!canEdit || !classGroupId || !subjectId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/school/class-subject-offerings', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ classGroupId, subjectId }),
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Subject was not assigned to this class.'));
        return;
      }
      await afterOk('Subject assigned to class.');
    } catch {
      setError('Subject was not assigned to this class.');
    } finally {
      setBusy(false);
    }
  }

  async function removeOffering(offeringId: string, subjectLabel?: string) {
    if (!canEdit) return;
    const label = subjectLabel ? `“${subjectLabel}”` : 'this subject';
    if (!window.confirm(`Remove ${label} from this class?`)) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/class-subject-offerings/${offeringId}`, {
        method: 'DELETE',
        csrf: true,
      });
      if (!res.ok) {
        setError('Offering was not removed.');
        return;
      }
      setMessage('Subject removed from class.');
      await refresh();
      router.refresh();
    } catch {
      setError('Offering was not removed.');
    } finally {
      setBusy(false);
    }
  }

  async function removeClass(classId: string) {
    if (!canEdit) return;
    if (!window.confirm('Delete this class?')) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/classes/${classId}`, {
        method: 'DELETE',
        csrf: true,
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Class was not deleted. Empty classes can be deleted; classes still in use cannot.'));
        return;
      }
      setMessage('Class deleted.');
      await refresh();
      router.refresh();
    } catch {
      setError('Class was not deleted. Empty classes can be deleted; classes still in use cannot.');
    } finally {
      setBusy(false);
    }
  }

  const filteredSubjects = subjects.filter((s) => {
    const q = subjectQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      s.code.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      (s.subjectGroup ?? '').toLowerCase().includes(q)
    );
  });

  const boardYear =
    years.find((y) => y.id === boardYearId) ??
    years.find((y) => y.isCurrent) ??
    years[0] ??
    null;
  const effectiveBoardYearId = boardYear?.id ?? '';
  const boardClasses = [...classes]
    .filter((c) => !effectiveBoardYearId || c.academicYearId === effectiveBoardYearId)
    .sort((a, b) => {
      const ga = grades.find((g) => g.id === a.gradeLevelId)?.sequenceNo ?? 999;
      const gb = grades.find((g) => g.id === b.gradeLevelId)?.sequenceNo ?? 999;
      return ga - gb || a.name.localeCompare(b.name);
    });

  function classBoardTitle(klass: Klass): string {
    return grades.find((g) => g.id === klass.gradeLevelId)?.displayName ?? klass.name;
  }

  const gradingWeightsTotal = Math.round(
    gradingRows.reduce((sum, row) => sum + (Number(row.weight) || 0), 0) * 100,
  ) / 100;
  const gradingWeightsOk = gradingWeightsTotal === 100;
  const boundariesTileOk = bandsCoverZeroToHundred(boundaryRows);

  function selectTab(next: AcadTab) {
    setTab(next);
    setAddForm(null);
  }

  return (
    <div className="ms-acad">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}
      {!canEdit ? <Alert>Only school administrators can change academic structure.</Alert> : null}

      <div className="ms-acad-stats" aria-label="Academics summary">
        <div className="ms-acad-stat">
          <strong>{years.length}</strong>
          <span>Years</span>
        </div>
        <div className="ms-acad-stat">
          <strong>{terms.length}</strong>
          <span>Terms</span>
        </div>
        <div className="ms-acad-stat">
          <strong>{grades.length}</strong>
          <span>Classes</span>
        </div>
        <div className="ms-acad-stat">
          <strong>{classes.length}</strong>
          <span>Classes</span>
        </div>
        <div className="ms-acad-stat">
          <strong>{subjects.length}</strong>
          <span>Subjects</span>
        </div>
        <div className="ms-acad-stat">
          <strong>{offerings.length}</strong>
          <span>Offerings</span>
        </div>
      </div>

      <div className="ms-acad-tabs" role="tablist" aria-label="Academics sections">
        {(
          [
            ['calendar', 'Calendar'],
            ['structure', 'Structure'],
            ['subjects', 'Subjects'],
            ['grading', 'Grading Scheme'],
            ['boundaries', 'Grading Boundaries'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            className="ms-acad-tab"
            aria-selected={tab === key}
            onClick={() => selectTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'calendar' ? (
        <div className="ms-acad-panel" role="tabpanel">
          <section className="ms-acad-block" aria-labelledby={`${id}-years`}>
            <div className="ms-acad-block-head">
              <h2 id={`${id}-years`}>Academic years</h2>
              {canEdit ? (
                <button
                  type="button"
                  className="ms-acad-add ms-acad-add-primary"
                  disabled={busy}
                  onClick={() => {
                    resetYearForm();
                    setViewingYearId(null);
                    setAddForm('year');
                  }}
                >
                  + Add
                </button>
              ) : null}
            </div>
            <p className="ms-acad-hint">
              Mark one year as current for the school. Only one year can be active at a time;
              others stay draft (or closed). When today falls between a year’s start and end dates,
              that year becomes current automatically (draft → active).
            </p>
            {years.length === 0 ? (
              <p className="ms-acad-empty">No years yet.</p>
            ) : (
              <div className="ms-acad-table-wrap">
                <table className="ms-acad-table ms-acad-table-select">
                  <thead>
                    <tr>
                      <th scope="col">Label</th>
                      <th scope="col">Starts</th>
                      <th scope="col">Ends</th>
                      <th scope="col">Status</th>
                      <th scope="col">Current</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {years.map((y) => (
                      <tr
                        key={y.id}
                        data-status={y.status}
                        data-selected={selectedYearId === y.id ? 'true' : undefined}
                        tabIndex={0}
                        onClick={() => setSelectedYearId(y.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedYearId(y.id);
                          }
                        }}
                      >
                        <td>
                          <strong>{y.name}</strong>
                        </td>
                        <td className="ms-acad-num">{y.startsOn}</td>
                        <td className="ms-acad-num">{y.endsOn}</td>
                        <td>
                          <span className={statusPillClass(y.status)}>{y.status}</span>
                        </td>
                        <td>
                          {y.isCurrent ? (
                            <span className="ms-acad-pill ms-acad-pill-current">Yes</span>
                          ) : canEdit && y.status !== 'closed' ? (
                            <button
                              type="button"
                              className="ms-acad-btn ms-acad-btn-current"
                              disabled={busy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void setYearCurrent(y.id, y.name);
                              }}
                            >
                              Make current
                            </button>
                          ) : (
                            <span className="ms-acad-muted">No</span>
                          )}
                        </td>
                        <td>
                          <div className="ms-acad-actions">
                            <button
                              type="button"
                              className="ms-acad-btn"
                              disabled={busy}
                              onClick={(e) => {
                                e.stopPropagation();
                                viewYear(y);
                              }}
                            >
                              View
                            </button>
                            {canEdit ? (
                              <>
                                <button
                                  type="button"
                                  className="ms-acad-btn"
                                  disabled={busy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    beginEditYear(y);
                                  }}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="ms-acad-btn ms-acad-btn-danger"
                                  disabled={busy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void removeYear(y.id, y.name);
                                  }}
                                >
                                  Delete
                                </button>
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {viewingYearId
              ? (() => {
                  const y = years.find((x) => x.id === viewingYearId);
                  if (!y) return null;
                  return (
                    <div className="ms-acad-detail" role="region" aria-label="Year details">
                      <div className="ms-acad-detail-head">
                        <h3>{y.name}</h3>
                        <button
                          type="button"
                          className="ms-acad-inline"
                          onClick={() => setViewingYearId(null)}
                        >
                          Close
                        </button>
                      </div>
                      <dl className="ms-acad-dl">
                        <div>
                          <dt>Starts</dt>
                          <dd>{y.startsOn}</dd>
                        </div>
                        <div>
                          <dt>Ends</dt>
                          <dd>{y.endsOn}</dd>
                        </div>
                        <div>
                          <dt>Status</dt>
                          <dd>
                            <span className={statusPillClass(y.status)}>{y.status}</span>
                          </dd>
                        </div>
                        <div>
                          <dt>Current year</dt>
                          <dd>{y.isCurrent ? 'Yes' : 'No'}</dd>
                        </div>
                      </dl>
                    </div>
                  );
                })()
              : null}
            {canEdit && addForm === 'year' ? (
              <div className="ms-acad-modal-root" role="presentation">
                <button
                  type="button"
                  className="ms-acad-modal-backdrop"
                  aria-label={editingYearId ? 'Close edit academic year' : 'Close add academic year'}
                  onClick={closeYearModal}
                />
                <div
                  className="ms-acad-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={`${id}-year-modal-title`}
                >
                  <header className="ms-acad-modal-head">
                    <div>
                      <p className="ms-acad-modal-kicker">Calendar</p>
                      <h2 id={`${id}-year-modal-title`}>
                        {editingYearId ? 'Edit academic year' : 'Add academic year'}
                      </h2>
                      <p className="ms-acad-modal-sub">
                        Set the school year label and date range. One year can be marked current.
                      </p>
                    </div>
                    <button
                      ref={structureModalCloseRef}
                      type="button"
                      className="ms-acad-modal-close"
                      onClick={closeYearModal}
                      disabled={busy}
                    >
                      Close
                    </button>
                  </header>
                  <form className="ms-acad-modal-body ms-acad-form" onSubmit={saveYear}>
                    <TextField
                      id={`${id}-year-name`}
                      label="Label"
                      value={yearName}
                      onChange={(e) => setYearName(e.target.value)}
                      required
                      disabled={busy}
                      placeholder="2026/2027"
                      hint="Must be unique in this school (max 100)."
                      maxLength={100}
                    />
                    <div className="ms-acad-form-row">
                      <TextField
                        id={`${id}-starts`}
                        label="Starts"
                        type="date"
                        value={startsOn}
                        onChange={(e) => setStartsOn(e.target.value)}
                        required
                        disabled={busy}
                        hint="First day (YYYY-MM-DD)."
                      />
                      <TextField
                        id={`${id}-ends`}
                        label="Ends"
                        type="date"
                        value={endsOn}
                        onChange={(e) => setEndsOn(e.target.value)}
                        required
                        disabled={busy}
                        hint="Last day; after start."
                      />
                    </div>
                    {editingYearId ? (
                      <>
                        <label className="ms-label" htmlFor={`${id}-ystatus`}>
                          Status
                        </label>
                        <select
                          id={`${id}-ystatus`}
                          className="ms-input"
                          value={yearStatus}
                          disabled={busy}
                          onChange={(e) => setYearStatus(e.target.value)}
                        >
                          {['draft', 'active', 'closed'].map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        <p className="ms-acad-hint">
                          Setting a year to active demotes any other active year to draft.
                        </p>
                      </>
                    ) : null}
                    <div className="ms-acad-modal-actions">
                      <Button type="submit" disabled={busy}>
                        {editingYearId ? 'Save year' : 'Create year'}
                      </Button>
                      <button
                        type="button"
                        className="ms-acad-add"
                        disabled={busy}
                        onClick={closeYearModal}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            ) : null}
          </section>

          <section className="ms-acad-block" aria-labelledby={`${id}-terms`}>
            <div className="ms-acad-block-head">
              <h2 id={`${id}-terms`}>Terms</h2>
              {canEdit ? (
                <button
                  type="button"
                  className="ms-acad-add ms-acad-add-primary"
                  disabled={busy || years.length === 0}
                  onClick={() => {
                    resetTermForm();
                    setViewingTermId(null);
                    setAddForm('term');
                  }}
                >
                  + Add
                </button>
              ) : null}
            </div>
            <p className="ms-acad-hint">
              Mark one term as current for the school. When today falls between a term’s start and
              end dates, that term becomes current automatically (draft → active).
            </p>
            {terms.length === 0 ? (
              <p className="ms-acad-empty">No terms yet.</p>
            ) : (
              <div className="ms-acad-table-wrap">
                <table className="ms-acad-table ms-acad-table-select">
                  <thead>
                    <tr>
                      <th scope="col">Label</th>
                      <th scope="col">Starts</th>
                      <th scope="col">Ends</th>
                      <th scope="col">Status</th>
                      <th scope="col">Current</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {terms.map((t) => {
                      const year = years.find((y) => y.id === t.academicYearId);
                      return (
                        <tr
                          key={t.id}
                          data-status={t.status}
                          data-selected={selectedTermId === t.id ? 'true' : undefined}
                          tabIndex={0}
                          onClick={() => setSelectedTermId(t.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedTermId(t.id);
                            }
                          }}
                        >
                          <td>
                            <strong>{t.name}</strong>
                            {year ? <span className="ms-acad-sub">{year.name}</span> : null}
                          </td>
                          <td className="ms-acad-num">{t.startsOn}</td>
                          <td className="ms-acad-num">{t.endsOn}</td>
                          <td>
                            <span className={statusPillClass(t.status)}>{t.status}</span>
                          </td>
                          <td>
                            {t.isCurrent ? (
                              <span className="ms-acad-pill ms-acad-pill-current">Yes</span>
                            ) : canEdit && t.status !== 'closed' ? (
                              <button
                                type="button"
                                className="ms-acad-btn ms-acad-btn-current"
                                disabled={busy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void setTermCurrent(t.id, t.name);
                                }}
                              >
                                Make current
                              </button>
                            ) : (
                              <span className="ms-acad-muted">No</span>
                            )}
                          </td>
                          <td>
                            <div className="ms-acad-actions">
                              <button
                                type="button"
                                className="ms-acad-btn"
                                disabled={busy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  viewTerm(t);
                                }}
                              >
                                View
                              </button>
                              {canEdit ? (
                                <>
                                  <button
                                    type="button"
                                    className="ms-acad-btn"
                                    disabled={busy}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      beginEditTerm(t);
                                    }}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    className="ms-acad-btn ms-acad-btn-danger"
                                    disabled={busy}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void removeTerm(t.id, t.name);
                                    }}
                                  >
                                    Delete
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {viewingTermId
              ? (() => {
                  const t = terms.find((x) => x.id === viewingTermId);
                  if (!t) return null;
                  const year = years.find((y) => y.id === t.academicYearId);
                  return (
                    <div className="ms-acad-detail" role="region" aria-label="Term details">
                      <div className="ms-acad-detail-head">
                        <h3>{t.name}</h3>
                        <button
                          type="button"
                          className="ms-acad-inline"
                          onClick={() => setViewingTermId(null)}
                        >
                          Close
                        </button>
                      </div>
                      <dl className="ms-acad-dl">
                        <div>
                          <dt>Academic year</dt>
                          <dd>{year?.name ?? '—'}</dd>
                        </div>
                        <div>
                          <dt>Starts</dt>
                          <dd>{t.startsOn}</dd>
                        </div>
                        <div>
                          <dt>Ends</dt>
                          <dd>{t.endsOn}</dd>
                        </div>
                        <div>
                          <dt>Status</dt>
                          <dd>
                            <span className={statusPillClass(t.status)}>{t.status}</span>
                          </dd>
                        </div>
                        <div>
                          <dt>Sequence</dt>
                          <dd>{t.sequenceNo}</dd>
                        </div>
                        <div>
                          <dt>Current term</dt>
                          <dd>{t.isCurrent ? 'Yes' : 'No'}</dd>
                        </div>
                      </dl>
                    </div>
                  );
                })()
              : null}
            {canEdit && addForm === 'term' ? (
              <div className="ms-acad-modal-root" role="presentation">
                <button
                  type="button"
                  className="ms-acad-modal-backdrop"
                  aria-label={editingTermId ? 'Close edit term' : 'Close add term'}
                  onClick={closeTermModal}
                />
                <div
                  className="ms-acad-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={`${id}-term-modal-title`}
                >
                  <header className="ms-acad-modal-head">
                    <div>
                      <p className="ms-acad-modal-kicker">Calendar</p>
                      <h2 id={`${id}-term-modal-title`}>
                        {editingTermId ? 'Edit term' : 'Add term'}
                      </h2>
                      <p className="ms-acad-modal-sub">
                        Link the term to an academic year and set its date range.
                      </p>
                    </div>
                    <button
                      ref={structureModalCloseRef}
                      type="button"
                      className="ms-acad-modal-close"
                      onClick={closeTermModal}
                      disabled={busy}
                    >
                      Close
                    </button>
                  </header>
                  <form className="ms-acad-modal-body ms-acad-form" onSubmit={saveTerm}>
                    <label className="ms-label" htmlFor={`${id}-tyear`}>
                      Academic year
                    </label>
                    <select
                      id={`${id}-tyear`}
                      className="ms-input"
                      value={termYearId}
                      disabled={busy || years.length === 0 || Boolean(editingTermId)}
                      onChange={(e) => applyTermYear(e.target.value)}
                      required
                    >
                      {years.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.name} ({y.startsOn} → {y.endsOn})
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const y = years.find((x) => x.id === termYearId);
                      return y ? (
                        <p className="ms-acad-hint">
                          Term dates must fall within {y.startsOn} → {y.endsOn}.
                        </p>
                      ) : null;
                    })()}
                    <TextField
                      id={`${id}-tname`}
                      label="Label"
                      value={termName}
                      onChange={(e) => setTermName(e.target.value)}
                      required
                      disabled={busy}
                      placeholder="Term 1"
                      hint="Term label (max 100)."
                      maxLength={100}
                    />
                    <div className="ms-acad-form-row">
                      <TextField
                        id={`${id}-tstarts`}
                        label="Starts"
                        type="date"
                        value={termStarts}
                        onChange={(e) => setTermStarts(e.target.value)}
                        required
                        disabled={busy}
                        hint="Start date."
                      />
                      <TextField
                        id={`${id}-tends`}
                        label="Ends"
                        type="date"
                        value={termEnds}
                        onChange={(e) => setTermEnds(e.target.value)}
                        required
                        disabled={busy}
                        hint="End date."
                      />
                    </div>
                    <TextField
                      id={`${id}-tseq`}
                      label="Sequence"
                      type="number"
                      value={termSeq}
                      onChange={(e) => setTermSeq(e.target.value)}
                      required
                      disabled={busy}
                      placeholder="1"
                      hint="Order in the year (1+)."
                      min={1}
                    />
                    {editingTermId ? (
                      <>
                        <label className="ms-label" htmlFor={`${id}-tstatus`}>
                          Status
                        </label>
                        <select
                          id={`${id}-tstatus`}
                          className="ms-input"
                          value={termStatus}
                          disabled={busy}
                          onChange={(e) => setTermStatus(e.target.value)}
                        >
                          {['draft', 'active', 'closed'].map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </>
                    ) : null}
                    <div className="ms-acad-modal-actions">
                      <Button type="submit" disabled={busy || !termYearId}>
                        {editingTermId ? 'Save term' : 'Create term'}
                      </Button>
                      <button
                        type="button"
                        className="ms-acad-add"
                        disabled={busy}
                        onClick={closeTermModal}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {tab === 'structure' ? (
        <div className="ms-acad-panel" role="tabpanel">
          <section className="ms-acad-block" aria-labelledby={`${id}-class-designation`}>
            <div className="ms-acad-block-head">
              <h2 id={`${id}-class-designation`}>Class Designation</h2>
              {canEdit ? (
                <button
                  type="button"
                  className="ms-acad-add"
                  disabled={busy}
                  onClick={openNewDesignationModal}
                >
                  Add
                </button>
              ) : null}
            </div>
            <p className="ms-acad-hint">
              School ladder (KG 1–SSS 3) loads when empty. Deactivate to hide from new year classes
              without deleting history.
            </p>
            {grades.length === 0 ? (
              <p className="ms-acad-empty">No class designations yet.</p>
            ) : (
              <div className="ms-acad-table-wrap ms-acad-table-wrap-sticky">
                <table className="ms-acad-table">
                  <thead>
                    <tr>
                      <th scope="col">Order</th>
                      <th scope="col">Name</th>
                      <th scope="col">Code</th>
                      <th scope="col">Stage</th>
                      <th scope="col">Status</th>
                      {canEdit ? <th scope="col">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {grades.map((g) => (
                      <tr key={g.id} data-inactive={g.active ? undefined : 'true'}>
                        <td className="ms-acad-num">{g.sequenceNo}</td>
                        <td>
                          <strong>{g.displayName}</strong>
                        </td>
                        <td>
                          <code className="ms-acad-code">{g.code}</code>
                        </td>
                        <td>{stageLabel(g.educationStage)}</td>
                        <td>
                          <span
                            className={
                              g.active ? 'ms-acad-pill ms-acad-pill-on' : 'ms-acad-pill ms-acad-pill-off'
                            }
                          >
                            {g.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        {canEdit ? (
                          <td>
                            <div className="ms-acad-actions">
                              <button
                                type="button"
                                className="ms-acad-btn"
                                disabled={busy}
                                onClick={() => beginEditGrade(g)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="ms-acad-btn"
                                disabled={busy}
                                onClick={() => void setGradeActive(g.id, !g.active, g.displayName)}
                              >
                                {g.active ? 'Deactivate' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                className="ms-acad-btn ms-acad-btn-danger"
                                disabled={busy}
                                onClick={() => void removeGrade(g.id, g.displayName)}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canEdit && addForm === 'grade' ? (
              <div className="ms-acad-modal-root" role="presentation">
                <button
                  type="button"
                  className="ms-acad-modal-backdrop"
                  aria-label="Close class designation"
                  onClick={closeStructureModal}
                />
                <div
                  className="ms-acad-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={`${id}-grade-modal-title`}
                >
                  <header className="ms-acad-modal-head">
                    <div>
                      <p className="ms-acad-modal-kicker">Class Designation</p>
                      <h2 id={`${id}-grade-modal-title`}>
                        {editingGradeId ? 'Edit designation' : 'Add designation'}
                      </h2>
                    </div>
                    <button
                      ref={structureModalCloseRef}
                      type="button"
                      className="ms-acad-modal-close"
                      onClick={closeStructureModal}
                      disabled={busy}
                    >
                      Close
                    </button>
                  </header>
                  <form className="ms-acad-modal-body ms-acad-form" onSubmit={saveGrade}>
                    <div className="ms-acad-form-row">
                      <TextField
                        id={`${id}-gcode`}
                        label="Code"
                        value={gradeCode}
                        onChange={(e) => setGradeCode(e.target.value)}
                        required
                        disabled={busy || Boolean(editingGradeId)}
                        placeholder="jss3"
                        hint={
                          editingGradeId
                            ? 'Code cannot change after create.'
                            : 'Short unique code (max 32).'
                        }
                        maxLength={32}
                      />
                      <TextField
                        id={`${id}-gseq`}
                        label="Order"
                        type="number"
                        value={gradeSeq}
                        onChange={(e) => setGradeSeq(e.target.value)}
                        required
                        disabled={busy}
                        placeholder="11"
                        hint="Sort order in the ladder."
                        min={0}
                      />
                    </div>
                    <TextField
                      id={`${id}-gname`}
                      label="Display name"
                      value={gradeName}
                      onChange={(e) => setGradeName(e.target.value)}
                      required
                      disabled={busy}
                      placeholder="JSS 3"
                      hint="Human-readable name (max 100)."
                      maxLength={100}
                    />
                    <label className="ms-label" htmlFor={`${id}-gstage`}>
                      Education stage
                    </label>
                    <select
                      id={`${id}-gstage`}
                      className="ms-input"
                      value={gradeStage}
                      disabled={busy}
                      onChange={(e) => setGradeStage(e.target.value)}
                    >
                      {['KG', 'PRIMARY', 'JSS', 'SSS', 'OTHER'].map((s) => (
                        <option key={s} value={s}>
                          {stageLabel(s)} ({s})
                        </option>
                      ))}
                    </select>
                    <div className="ms-acad-modal-actions">
                      <Button type="submit" disabled={busy}>
                        {editingGradeId ? 'Save designation' : 'Create designation'}
                      </Button>
                      <button
                        type="button"
                        className="ms-acad-add"
                        disabled={busy}
                        onClick={closeStructureModal}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            ) : null}
          </section>

          <section className="ms-acad-block" aria-labelledby={`${id}-class-arms`}>
            <div className="ms-acad-block-head">
              <h2 id={`${id}-class-arms`}>Class Arms</h2>
              {canEdit ? (
                <button
                  type="button"
                  className="ms-acad-add"
                  disabled={busy || years.length === 0 || grades.length === 0}
                  onClick={() => setAddForm('class')}
                >
                  Add year class
                </button>
              ) : null}
            </div>
            <p className="ms-acad-hint">
              Sections or streams (A, B, …) under each year class. With a year and campus but no year
              classes yet, one “A” arm per designation (e.g. KG 1A / kg1-a) is created automatically.
            </p>
            {classes.length === 0 ? (
              <p className="ms-acad-empty">
                No year classes yet
                {years.length === 0
                  ? ' — create an academic year first.'
                  : campuses.length === 0
                    ? ' — add a campus first.'
                    : '.'}
              </p>
            ) : (
              <div className="ms-acad-arm-stack">
                {[...classes]
                  .sort((a, b) => {
                    const ga = grades.find((g) => g.id === a.gradeLevelId)?.sequenceNo ?? 999;
                    const gb = grades.find((g) => g.id === b.gradeLevelId)?.sequenceNo ?? 999;
                    return ga - gb || a.name.localeCompare(b.name);
                  })
                  .map((klass) => {
                    const classArms = arms.filter((a) => a.classGroupId === klass.id);
                    const grade = grades.find((g) => g.id === klass.gradeLevelId);
                    const title = grade?.displayName ?? klass.name;
                    const expanded = expandedArmClassIds.has(klass.id);
                    const panelId = `${id}-arm-panel-${klass.id}`;
                    return (
                      <div
                        key={klass.id}
                        className="ms-acad-arm-card"
                        data-expanded={expanded ? 'true' : 'false'}
                      >
                        <div className="ms-acad-arm-card-head">
                          <button
                            type="button"
                            className="ms-acad-arm-toggle"
                            aria-expanded={expanded}
                            aria-controls={panelId}
                            onClick={() => {
                              setExpandedArmClassIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(klass.id)) next.delete(klass.id);
                                else next.add(klass.id);
                                return next;
                              });
                            }}
                          >
                            <span className="ms-acad-arm-chevron" aria-hidden="true" />
                            <span className="ms-acad-arm-toggle-label">
                              <strong>{title}</strong>
                              <span className="ms-acad-arm-count">
                                · {classArms.length} arm{classArms.length === 1 ? '' : 's'}
                              </span>
                            </span>
                          </button>
                          <div className="ms-acad-actions">
                            {canEdit ? (
                              <button
                                type="button"
                                className="ms-acad-add"
                                disabled={busy}
                                onClick={() => {
                                  setArmClassId(klass.id);
                                  setArmCode('b');
                                  setArmName(`${title}B`);
                                  setAddForm('arm');
                                  setExpandedArmClassIds((prev) => {
                                    if (prev.has(klass.id)) return prev;
                                    const next = new Set(prev);
                                    next.add(klass.id);
                                    return next;
                                  });
                                }}
                              >
                                Add arm
                              </button>
                            ) : null}
                            {canEdit ? (
                              <button
                                type="button"
                                className="ms-acad-btn ms-acad-btn-danger"
                                disabled={busy}
                                onClick={() => void removeClass(klass.id)}
                              >
                                Delete year class
                              </button>
                            ) : null}
                          </div>
                        </div>
                        {expanded ? (
                          <div id={panelId} className="ms-acad-arm-panel" role="region" aria-label={`${title} arms`}>
                            {classArms.length === 0 ? (
                              <p className="ms-acad-empty">No arms in this class.</p>
                            ) : (
                              <div className="ms-acad-table-wrap">
                                <table className="ms-acad-table">
                                  <thead>
                                    <tr>
                                      <th scope="col">Name</th>
                                      <th scope="col">Code</th>
                                      <th scope="col">Capacity</th>
                                      <th scope="col">Class teacher</th>
                                      <th scope="col">Status</th>
                                      {canEdit ? <th scope="col">Actions</th> : null}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {classArms.map((a) => (
                                      <tr key={a.id}>
                                        <td>
                                          <strong>{a.name}</strong>
                                        </td>
                                        <td>
                                          <code className="ms-acad-code">{a.code}</code>
                                        </td>
                                        <td>{a.capacity ?? '—'}</td>
                                        <td>—</td>
                                        <td>
                                          <span
                                            className={
                                              a.status === 'active'
                                                ? 'ms-acad-pill ms-acad-pill-on'
                                                : 'ms-acad-pill ms-acad-pill-off'
                                            }
                                          >
                                            {a.status === 'active' ? 'Active' : 'Inactive'}
                                          </span>
                                        </td>
                                        {canEdit ? (
                                          <td>
                                            <div className="ms-acad-actions">
                                              {a.status === 'active' ? (
                                                <button
                                                  type="button"
                                                  className="ms-acad-btn"
                                                  disabled={busy}
                                                  onClick={() => void deactivateArm(a.id)}
                                                >
                                                  Deactivate
                                                </button>
                                              ) : null}
                                              <button
                                                type="button"
                                                className="ms-acad-btn ms-acad-btn-danger"
                                                disabled={busy}
                                                onClick={() => void removeArm(a.id, a.name)}
                                              >
                                                Delete
                                              </button>
                                            </div>
                                          </td>
                                        ) : null}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
              </div>
            )}
            {canEdit && addForm === 'class' ? (
              <div className="ms-acad-modal-root" role="presentation">
                <button
                  type="button"
                  className="ms-acad-modal-backdrop"
                  aria-label="Close add year class"
                  onClick={closeStructureModal}
                />
                <div
                  className="ms-acad-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={`${id}-class-modal-title`}
                >
                  <header className="ms-acad-modal-head">
                    <div>
                      <p className="ms-acad-modal-kicker">Class Arms</p>
                      <h2 id={`${id}-class-modal-title`}>Add year class</h2>
                      <p className="ms-acad-modal-sub">
                        Creates the year class; the default A arm can follow automatically when empty.
                      </p>
                    </div>
                    <button
                      ref={structureModalCloseRef}
                      type="button"
                      className="ms-acad-modal-close"
                      onClick={closeStructureModal}
                      disabled={busy}
                    >
                      Close
                    </button>
                  </header>
                  <form className="ms-acad-modal-body ms-acad-form" onSubmit={createClass}>
                    <TextField
                      id={`${id}-cname`}
                      label="Class name"
                      value={className}
                      onChange={(e) => setClassName(e.target.value)}
                      required
                      disabled={busy}
                      placeholder="JSS 1"
                      hint="Class group name (max 100)."
                      maxLength={100}
                    />
                    <label className="ms-label" htmlFor={`${id}-cyear`}>
                      Academic year
                    </label>
                    <select
                      id={`${id}-cyear`}
                      className="ms-input"
                      value={classYearId}
                      disabled={busy || years.length === 0}
                      onChange={(e) => setClassYearId(e.target.value)}
                      required
                    >
                      {years.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.name}
                        </option>
                      ))}
                    </select>
                    <label className="ms-label" htmlFor={`${id}-cgrade`}>
                      Class designation
                    </label>
                    <select
                      id={`${id}-cgrade`}
                      className="ms-input"
                      value={classGradeId}
                      disabled={busy || grades.length === 0}
                      onChange={(e) => setClassGradeId(e.target.value)}
                      required
                    >
                      {grades.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.code} — {g.displayName}
                          {g.active ? '' : ' (inactive)'}
                        </option>
                      ))}
                    </select>
                    <label className="ms-label" htmlFor={`${id}-ccampus`}>
                      Campus
                    </label>
                    <select
                      id={`${id}-ccampus`}
                      className="ms-input"
                      value={classCampusId}
                      disabled={busy || campuses.length === 0}
                      onChange={(e) => setClassCampusId(e.target.value)}
                      required
                    >
                      {campuses
                        .filter((c) => c.status === 'active')
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.name}
                            {c.isDefault ? ' (default)' : ''}
                          </option>
                        ))}
                    </select>
                    <div className="ms-acad-modal-actions">
                      <Button
                        type="submit"
                        disabled={busy || !classYearId || !classGradeId || !classCampusId}
                      >
                        Create year class
                      </Button>
                      <button
                        type="button"
                        className="ms-acad-add"
                        disabled={busy}
                        onClick={closeStructureModal}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            ) : null}
            {canEdit && addForm === 'arm'
              ? (() => {
                  const klass = classes.find((c) => c.id === armClassId);
                  const grade = klass
                    ? grades.find((g) => g.id === klass.gradeLevelId)
                    : undefined;
                  const classLabel = grade?.displayName ?? klass?.name ?? 'Year class';
                  return (
                    <div className="ms-acad-modal-root" role="presentation">
                      <button
                        type="button"
                        className="ms-acad-modal-backdrop"
                        aria-label="Close add arm"
                        onClick={closeStructureModal}
                      />
                      <div
                        className="ms-acad-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby={`${id}-arm-modal-title`}
                      >
                        <header className="ms-acad-modal-head">
                          <div>
                            <p className="ms-acad-modal-kicker">Class Arms</p>
                            <h2 id={`${id}-arm-modal-title`}>Add arm</h2>
                            <p className="ms-acad-modal-sub">{classLabel}</p>
                          </div>
                          <button
                            ref={structureModalCloseRef}
                            type="button"
                            className="ms-acad-modal-close"
                            onClick={closeStructureModal}
                            disabled={busy}
                          >
                            Close
                          </button>
                        </header>
                        <form className="ms-acad-modal-body ms-acad-form" onSubmit={createArm}>
                          <label className="ms-label" htmlFor={`${id}-arm-class`}>
                            Year class
                          </label>
                          <select
                            id={`${id}-arm-class`}
                            className="ms-input"
                            value={armClassId}
                            disabled={busy || classes.length === 0}
                            onChange={(e) => setArmClassId(e.target.value)}
                            required
                          >
                            {classes.map((c) => {
                              const g = grades.find((x) => x.id === c.gradeLevelId);
                              return (
                                <option key={c.id} value={c.id}>
                                  {g?.displayName ?? c.name}
                                </option>
                              );
                            })}
                          </select>
                          <div className="ms-acad-form-row">
                            <TextField
                              id={`${id}-arm-code`}
                              label="Arm code"
                              value={armCode}
                              onChange={(e) => setArmCode(e.target.value)}
                              required
                              disabled={busy}
                              placeholder="kg1-a"
                              hint="Unique within class (max 32)."
                              maxLength={32}
                            />
                            <TextField
                              id={`${id}-arm-name`}
                              label="Arm name"
                              value={armName}
                              onChange={(e) => setArmName(e.target.value)}
                              required
                              disabled={busy}
                              placeholder="KG 1A"
                              hint="Display name (max 100)."
                              maxLength={100}
                            />
                          </div>
                          <div className="ms-acad-modal-actions">
                            <Button type="submit" disabled={busy || !armClassId}>
                              Create arm
                            </Button>
                            <button
                              type="button"
                              className="ms-acad-add"
                              disabled={busy}
                              onClick={closeStructureModal}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      </div>
                    </div>
                  );
                })()
              : null}
          </section>

          
        </div>
      ) : null}

      {tab === 'subjects' ? (
        <div className="ms-acad-panel" role="tabpanel">
          <section className="ms-acad-block" aria-labelledby={`${id}-subjects`}>
            <div className="ms-acad-block-head">
              <h2 id={`${id}-subjects`}>Catalogue</h2>
              {canEdit ? (
                <button
                  type="button"
                  className="ms-acad-add"
                  disabled={busy}
                  onClick={() => setAddForm((c) => toggleAdd(c, 'subject'))}
                >
                  {addForm === 'subject' ? 'Close' : 'Add'}
                </button>
              ) : null}
            </div>
            <p className="ms-acad-hint">
              Defaults load from public Nigerian curriculum sources (Wikipedia Education in Nigeria
              + NERDC basic/senior offerings) for the KG 1–SSS 3 ladder. Missing codes are filled
              automatically; edit or deactivate as needed — not an official curriculum claim.
            </p>
            <TextField
              id={`${id}-sfilter`}
              label="Filter"
              value={subjectQuery}
              onChange={(e) => setSubjectQuery(e.target.value)}
              placeholder="MATH or Sciences"
              hint="Filter by code, name, or group."
            />
            {subjects.length === 0 ? (
              <p className="ms-acad-empty">No subjects yet.</p>
            ) : filteredSubjects.length === 0 ? (
              <p className="ms-acad-empty">No subjects match this filter.</p>
            ) : (
              <ul className="ms-acad-rows ms-acad-rows-catalogue">
                {filteredSubjects.map((s) => (
                  <li key={s.id}>
                    <strong>{s.code}</strong>
                    <span>
                      {s.name}
                      {s.subjectGroup ? ` · ${s.subjectGroup}` : ''}
                      {!s.active ? ' · inactive' : ''}
                      {canEdit ? (
                        <>
                          {' '}
                          <button
                            type="button"
                            className="ms-acad-inline"
                            disabled={busy}
                            onClick={() => void setSubjectActive(s.id, !s.active)}
                          >
                            {s.active ? 'Inactive' : 'Reactivate'}
                          </button>
                        </>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {canEdit && addForm === 'subject' ? (
              <form className="ms-acad-form" onSubmit={createSubjectRecord}>
                <div className="ms-acad-form-row">
                  <TextField
                    id={`${id}-scode`}
                    label="Code"
                    value={subjectCode}
                    onChange={(e) => setSubjectCode(e.target.value)}
                    required
                    disabled={busy}
                    placeholder="MATH"
                    autoCapitalize="characters"
                    hint="Unique code (max 32)."
                    maxLength={32}
                  />
                  <TextField
                    id={`${id}-sgroup`}
                    label="Group (optional)"
                    value={subjectGroup}
                    onChange={(e) => setSubjectGroup(e.target.value)}
                    disabled={busy}
                    placeholder="Sciences"
                    hint="Optional group (max 80)."
                    maxLength={80}
                  />
                </div>
                <TextField
                  id={`${id}-sname`}
                  label="Name"
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                  required
                  disabled={busy}
                  placeholder="Mathematics"
                  hint="Subject title (max 120)."
                  maxLength={120}
                />
                <Button type="submit" disabled={busy}>
                  Create subject
                </Button>
              </form>
            ) : null}
          </section>

          <section className="ms-acad-block ms-acad-board-block" aria-labelledby={`${id}-board`}>
            <div className="ms-acad-block-head">
              <h2 id={`${id}-board`}>Class–subject board</h2>
            </div>
            <p className="ms-acad-hint">
              Kanban view of subjects taught in each year class. Add from the catalogue into a
              column; remove a card to unlink. This is the class offering list for the year — not a
              timetable or official curriculum map.
            </p>
            <div className="ms-acad-board-toolbar">
              <label className="ms-label" htmlFor={`${id}-board-year`}>
                Academic year
              </label>
              <select
                id={`${id}-board-year`}
                className="ms-input ms-acad-board-year"
                value={effectiveBoardYearId}
                disabled={busy || years.length === 0}
                onChange={(e) => setBoardYearId(e.target.value)}
              >
                {years.length === 0 ? (
                  <option value="">No years yet</option>
                ) : (
                  years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                      {y.isCurrent ? ' (current)' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>
            {years.length === 0 ? (
              <p className="ms-acad-empty">Create an academic year first.</p>
            ) : boardClasses.length === 0 ? (
              <p className="ms-acad-empty">
                No year classes for this year yet — add them under Structure → Class Arms.
              </p>
            ) : (
              <div className="ms-acad-kanban" role="list">
                {boardClasses.map((klass) => {
                  const title = classBoardTitle(klass);
                  const classOfferings = offerings.filter((o) => o.classGroupId === klass.id);
                  const linkedIds = new Set(classOfferings.map((o) => o.subjectId));
                  const available = subjects.filter((s) => s.active && !linkedIds.has(s.id));
                  return (
                    <article
                      key={klass.id}
                      className="ms-acad-kanban-col"
                      role="listitem"
                      aria-label={`${title} subjects`}
                    >
                      <header className="ms-acad-kanban-col-head">
                        <h3>{title}</h3>
                        <span className="ms-acad-arm-count">
                          {classOfferings.length} subject
                          {classOfferings.length === 1 ? '' : 's'}
                        </span>
                      </header>
                      <ul className="ms-acad-kanban-cards">
                        {classOfferings.length === 0 ? (
                          <li className="ms-acad-kanban-empty">No subjects linked</li>
                        ) : (
                          classOfferings.map((o) => {
                            const subject = subjects.find((s) => s.id === o.subjectId);
                            return (
                              <li key={o.id} className="ms-acad-kanban-card">
                                <div className="ms-acad-kanban-card-main">
                                  <strong>{subject?.code ?? '—'}</strong>
                                  <span>{subject?.name ?? 'Unknown subject'}</span>
                                  {subject?.subjectGroup ? (
                                    <em className="ms-acad-kanban-group">{subject.subjectGroup}</em>
                                  ) : null}
                                </div>
                                {canEdit ? (
                                  <button
                                    type="button"
                                    className="ms-acad-kanban-remove"
                                    disabled={busy}
                                    aria-label={`Remove ${subject?.name ?? 'subject'} from ${title}`}
                                    onClick={() =>
                                      void removeOffering(o.id, subject?.name ?? subject?.code)
                                    }
                                  >
                                    Remove
                                  </button>
                                ) : null}
                              </li>
                            );
                          })
                        )}
                      </ul>
                      {canEdit ? (
                        <div className="ms-acad-kanban-add">
                          <select
                            id={`${id}-add-${klass.id}`}
                            className="ms-input"
                            aria-label={`Add subject to ${title}`}
                            value=""
                            disabled={busy || available.length === 0}
                            onChange={(e) => {
                              const subjectId = e.target.value;
                              e.target.value = '';
                              if (subjectId) void assignSubjectToClass(klass.id, subjectId);
                            }}
                          >
                            <option value="">
                              {available.length === 0 ? 'All subjects linked' : 'Add subject…'}
                            </option>
                            {available.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.code} — {s.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {tab === 'grading' ? (
        <div className="ms-acad-panel" role="tabpanel">
          <section className="ms-acad-block" aria-labelledby={`${id}-grading`}>
            <div className="ms-acad-block-head">
              <h2 id={`${id}-grading`}>Grading scheme</h2>
            </div>
            <p className="ms-acad-hint">
              Define how each subject’s term score is split across continuous assessment and exams.
              Weights must total exactly 100. Gradebook report cards use this scheme. ASM-01
              result snapshots use each assessment’s own weight field instead. Neither is an
              official WAEC or ministry formula.
            </p>
            <form className="ms-acad-grading-form" onSubmit={saveGradingScheme}>
              <TextField
                id={`${id}-grading-name`}
                label="Scheme name"
                value={gradingName}
                onChange={(e) => setGradingName(e.target.value)}
                required
                disabled={busy || !canEdit}
                maxLength={100}
                hint="Shown to admins when reviewing academic setup."
              />
              <div className="ms-acad-table-wrap ms-acad-grading-table-wrap">
                <table className="ms-acad-table ms-acad-grading-table">
                  <thead>
                    <tr>
                      <th scope="col">Order</th>
                      <th scope="col">Key</th>
                      <th scope="col">Label</th>
                      <th scope="col">Weight</th>
                      {canEdit ? <th scope="col">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {gradingRows.map((row, index) => (
                      <tr key={row.clientId}>
                        <td>
                          <div className="ms-acad-grading-order">
                            <span className="ms-acad-num">{index + 1}</span>
                            {canEdit ? (
                              <span className="ms-acad-grading-move">
                                <button
                                  type="button"
                                  className="ms-acad-btn"
                                  disabled={busy || index === 0}
                                  aria-label="Move up"
                                  onClick={() => moveGradingRow(index, -1)}
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  className="ms-acad-btn"
                                  disabled={busy || index === gradingRows.length - 1}
                                  aria-label="Move down"
                                  onClick={() => moveGradingRow(index, 1)}
                                >
                                  ↓
                                </button>
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          <input
                            className="ms-input"
                            value={row.key}
                            disabled={busy || !canEdit}
                            maxLength={32}
                            aria-label={`Key for row ${index + 1}`}
                            onChange={(e) =>
                              updateGradingRow(row.clientId, { key: e.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="ms-input"
                            value={row.label}
                            disabled={busy || !canEdit}
                            maxLength={80}
                            aria-label={`Label for row ${index + 1}`}
                            onChange={(e) =>
                              updateGradingRow(row.clientId, { label: e.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="ms-input ms-acad-grading-weight"
                            type="number"
                            min={0}
                            max={100}
                            step={1}
                            value={row.weight}
                            disabled={busy || !canEdit}
                            aria-label={`Weight for row ${index + 1}`}
                            onChange={(e) =>
                              updateGradingRow(row.clientId, { weight: e.target.value })
                            }
                          />
                        </td>
                        {canEdit ? (
                          <td>
                            <button
                              type="button"
                              className="ms-acad-btn ms-acad-btn-danger"
                              disabled={busy || gradingRows.length <= 1}
                              aria-label={`Delete ${row.label || row.key}`}
                              onClick={() => removeGradingRow(row.clientId)}
                            >
                              Delete
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="ms-acad-grading-foot">
                {canEdit ? (
                  <button
                    type="button"
                    className="ms-acad-add"
                    disabled={busy || gradingRows.length >= 20}
                    onClick={addGradingRow}
                  >
                    + Add component
                  </button>
                ) : (
                  <span />
                )}
                <span
                  className={
                    gradingWeightsOk
                      ? 'ms-acad-grading-total ms-acad-grading-total-ok'
                      : 'ms-acad-grading-total ms-acad-grading-total-bad'
                  }
                >
                  Weights total: {gradingWeightsTotal} / 100
                  {gradingScheme.id ? ` · saved ${gradingScheme.weightsTotal}/100` : ''}
                </span>
                {canEdit ? (
                  <Button type="submit" disabled={busy || !gradingWeightsOk}>
                    Save scheme
                  </Button>
                ) : null}
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {tab === 'boundaries' ? (
        <div className="ms-acad-panel" role="tabpanel">
          <section className="ms-acad-block" aria-labelledby={`${id}-boundaries`}>
            <div className="ms-acad-block-head">
              <h2 id={`${id}-boundaries`}>Grading Boundaries</h2>
            </div>
            <p className="ms-acad-hint">
              Map total scores to letter grades. The bands must cover 0–100 with no gaps or
              overlaps. The default is the common WAEC nine-point presentation — edit it to
              match your school. Configuration only; report-card letter grades are not applied
              yet.
            </p>
            <form className="ms-acad-grading-form" onSubmit={saveGradeBoundaries}>
              <TextField
                id={`${id}-boundaries-name`}
                label="Boundary set name"
                value={boundariesName}
                onChange={(e) => setBoundariesName(e.target.value)}
                required
                disabled={busy || !canEdit}
                maxLength={100}
                hint="Shown to admins when reviewing academic setup."
              />
              <div className="ms-acad-table-wrap ms-acad-grading-table-wrap">
                <table className="ms-acad-table ms-acad-grading-table ms-acad-boundaries-table">
                  <thead>
                    <tr>
                      <th scope="col">Grade</th>
                      <th scope="col">Min</th>
                      <th scope="col">Max</th>
                      <th scope="col">Remark</th>
                      {canEdit ? <th scope="col"> </th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {boundaryRows.map((row, index) => (
                      <tr key={row.clientId}>
                        <td>
                          <input
                            className="ms-input ms-acad-boundary-grade"
                            value={row.gradeLabel}
                            disabled={busy || !canEdit}
                            maxLength={16}
                            aria-label={`Grade for band ${index + 1}`}
                            onChange={(e) =>
                              updateBoundaryRow(row.clientId, { gradeLabel: e.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="ms-input ms-acad-boundary-score"
                            type="number"
                            min={0}
                            max={100}
                            step={1}
                            value={row.minScore}
                            disabled={busy || !canEdit}
                            aria-label={`Minimum score for band ${index + 1}`}
                            onChange={(e) =>
                              updateBoundaryRow(row.clientId, { minScore: e.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="ms-input ms-acad-boundary-score"
                            type="number"
                            min={0}
                            max={100}
                            step={1}
                            value={row.maxScore}
                            disabled={busy || !canEdit}
                            aria-label={`Maximum score for band ${index + 1}`}
                            onChange={(e) =>
                              updateBoundaryRow(row.clientId, { maxScore: e.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="ms-input"
                            value={row.remark}
                            disabled={busy || !canEdit}
                            maxLength={80}
                            aria-label={`Remark for band ${index + 1}`}
                            onChange={(e) =>
                              updateBoundaryRow(row.clientId, { remark: e.target.value })
                            }
                          />
                        </td>
                        {canEdit ? (
                          <td>
                            <button
                              type="button"
                              className="ms-acad-btn ms-acad-btn-danger"
                              disabled={busy || boundaryRows.length <= 1}
                              aria-label={`Delete ${row.gradeLabel || `band ${index + 1}`}`}
                              onClick={() => removeBoundaryRow(row.clientId)}
                            >
                              Delete
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="ms-acad-grading-foot">
                {canEdit ? (
                  <button
                    type="button"
                    className="ms-acad-add"
                    disabled={busy || boundaryRows.length >= 30}
                    onClick={addBoundaryRow}
                  >
                    + Add band
                  </button>
                ) : (
                  <span />
                )}
                <span
                  className={
                    boundariesTileOk
                      ? 'ms-acad-grading-total ms-acad-grading-total-ok'
                      : 'ms-acad-grading-total ms-acad-grading-total-bad'
                  }
                >
                  {boundariesTileOk ? 'Ranges tile 0–100' : 'Ranges must tile 0–100'}
                  {gradeBoundaries.id
                    ? gradeBoundaries.coversZeroToHundred
                      ? ' · saved OK'
                      : ' · saved incomplete'
                    : ''}
                </span>
                {canEdit ? (
                  <Button type="submit" disabled={busy || !boundariesTileOk}>
                    Save boundaries
                  </Button>
                ) : null}
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </div>
  );
}
