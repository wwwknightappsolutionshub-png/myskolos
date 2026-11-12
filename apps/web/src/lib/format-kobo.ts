/** Print a kobo amount (the smallest naira unit) as the public price. */
export function formatKobo(kobo: number): string {
  const naira = Math.trunc(Number(kobo) || 0) / 100;
  const formatted = naira.toLocaleString('en-NG', { maximumFractionDigits: 0 });
  return `₦${formatted}`;
}

export function formatStudentCap(cap: number): string {
  return `Up to ${Math.trunc(Number(cap) || 0).toLocaleString('en-NG')} students`;
}
