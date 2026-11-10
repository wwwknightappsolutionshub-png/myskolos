export type TimeOfDay = 'Morning' | 'Afternoon' | 'Evening';

/** Local clock bands for dashboard greetings (not timezone-policy). */
export function timeOfDay(now: Date = new Date()): TimeOfDay {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return 'Morning';
  if (hour >= 12 && hour < 17) return 'Afternoon';
  return 'Evening';
}

/**
 * Dashboard greeting: "Good Morning Ada" (Morning / Afternoon / Evening).
 */
export function dayGreeting(displayName: string | null | undefined, now: Date = new Date()): string {
  const name = displayName?.trim() || 'there';
  return `Good ${timeOfDay(now)} ${name}`;
}

/** Home brief greeting: "Good evening, Ada". */
export function briefGreeting(displayName: string | null | undefined, now: Date = new Date()): string {
  const first = (displayName?.trim() || 'there').split(/\s+/)[0];
  return `Good ${timeOfDay(now).toLowerCase()}, ${first}`;
}
