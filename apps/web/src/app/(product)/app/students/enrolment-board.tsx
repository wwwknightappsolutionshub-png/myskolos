import Link from 'next/link';

export type EnrolmentBoard = {
  yearName: string | null;
  termName: string | null;
  enrolled: number;
  newThisTerm: number;
  capacityPercent: number | null;
  activeClasses: number;
  transferredThisTerm: number;
  byStage: Array<{ stage: string; count: number }>;
  byClass: Array<{
    classGroupId: string;
    name: string;
    gradeName: string | null;
    educationStage: string | null;
    campusName: string | null;
    capacity: number | null;
    enrolled: number;
    status: string;
    formTeacher: string | null;
  }>;
  byStatus: Array<{ status: string; count: number }>;
};

const STAGE_LABEL: Record<string, string> = {
  KG: 'KG',
  PRIMARY: 'Primary',
  JSS: 'JSS',
  SSS: 'SSS',
  OTHER: 'Other',
};

function statusCount(board: EnrolmentBoard, status: string): number {
  return board.byStatus.find((row) => row.status === status)?.count ?? 0;
}

export function EnrolmentBoardView({ board }: { board: EnrolmentBoard }) {
  const stageMax = Math.max(1, ...board.byStage.map((row) => row.count));
  const classMax = Math.max(1, ...board.byClass.map((row) => row.enrolled));
  return (
    <section className="ms-enrol" aria-label="Enrolment overview">
      <div className="ms-enrol-kpis">
        <article>
          <p>Active pupils</p>
          <strong>{board.enrolled}</strong>
          <span>{board.yearName ?? 'No current year'}</span>
        </article>
        <article>
          <p>New this term</p>
          <strong>{board.newThisTerm}</strong>
          <span>{board.termName ?? 'No term covers today'}</span>
        </article>
        <article>
          <p>Class capacity</p>
          <strong>{board.capacityPercent == null ? '—' : `${board.capacityPercent}%`}</strong>
          <span>Filled seats where a capacity is set</span>
        </article>
        <article>
          <p>Active classes</p>
          <strong>{board.activeClasses}</strong>
          <span>
            {statusCount(board, 'inactive')} inactive · {board.transferredThisTerm} transferred this
            term
          </span>
        </article>
      </div>
      <div className="ms-enrol-grid">
        <article>
          <h2>KG–SSS</h2>
          <ul className="ms-enrol-stages">
            {board.byStage.map((row) => (
              <li key={row.stage}>
                <span>{STAGE_LABEL[row.stage] ?? row.stage}</span>
                <span className="ms-enrol-track" aria-hidden="true">
                  <span style={{ width: `${(row.count / stageMax) * 100}%` }} />
                </span>
                <strong>{row.count}</strong>
              </li>
            ))}
          </ul>
        </article>
        <article>
          <h2>By class</h2>
          {board.byClass.length === 0 ? (
            <p className="ms-enrol-empty">No classes on the current academic year.</p>
          ) : (
            <ul className="ms-enrol-classes">
              {board.byClass.slice(0, 8).map((row) => (
                <li key={row.classGroupId}>
                  <span>{row.gradeName ? `${row.gradeName} · ${row.name}` : row.name}</span>
                  <span className="ms-enrol-track" aria-hidden="true">
                    <span style={{ width: `${(row.enrolled / classMax) * 100}%` }} />
                  </span>
                  <strong>{row.enrolled}</strong>
                </li>
              ))}
            </ul>
          )}
        </article>
        <article>
          <h2>Open</h2>
          <ul className="ms-enrol-links">
            <li>
              <Link href="/app/students">Student directory</Link>
            </li>
            <li>
              <Link href="/app/admissions">Admissions</Link>
            </li>
            <li>
              <Link href="/app/imports">Bulk enrolment</Link>
            </li>
            <li>
              <Link href="/app/academics">Classes</Link>
            </li>
          </ul>
        </article>
      </div>
    </section>
  );
}
