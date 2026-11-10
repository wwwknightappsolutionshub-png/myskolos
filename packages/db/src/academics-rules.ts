/** Inclusive calendar-date overlap. Engineering default (not a board calendar rule). */
export function dateRangesOverlap(
  aStartsOn: string,
  aEndsOn: string,
  bStartsOn: string,
  bEndsOn: string,
): boolean {
  return aStartsOn <= bEndsOn && bStartsOn <= aEndsOn;
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function rangeContained(
  innerStart: string,
  innerEnd: string,
  outerStart: string,
  outerEnd: string,
): boolean {
  return innerStart >= outerStart && innerEnd <= outerEnd;
}

/** Inclusive: startsOn ≤ on ≤ endsOn (ISO YYYY-MM-DD lexicographic). */
export function dateInInclusiveRange(on: string, startsOn: string, endsOn: string): boolean {
  return on >= startsOn && on <= endsOn;
}

export type DatedWindow = { id: string; startsOn: string; endsOn: string };

/**
 * Pick the window that contains `on`. If several match, prefer the latest startsOn
 * (then latest endsOn, then id) so overlapping drafts resolve deterministically.
 */
export function pickWindowContainingDate(
  windows: readonly DatedWindow[],
  on: string,
): string | null {
  const hits = windows.filter((w) => dateInInclusiveRange(on, w.startsOn, w.endsOn));
  if (hits.length === 0) return null;
  hits.sort(
    (a, b) =>
      b.startsOn.localeCompare(a.startsOn) ||
      b.endsOn.localeCompare(a.endsOn) ||
      b.id.localeCompare(a.id),
  );
  return hits[0]!.id;
}
