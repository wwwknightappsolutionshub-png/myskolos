/**
 * Owner-approved Nigeria PIT monthly PAYE.
 * Policy code: myskolos.paye.ng.pit.monthly.v1
 * CRA = ₦200,000 + 20% of annualised gross. Bands as stored on paye_policy_bands.
 * This is a school-configured statutory engine, not a FIRS filing product.
 */

export type PayeBand = {
  minAnnualKobo: number;
  maxAnnualKobo: number | null;
  rateBp: number;
};

export type PayePolicy = {
  code: string;
  reliefFixedKobo: number;
  reliefPercent: number;
  monthsPerYear: number;
  bands: PayeBand[];
};

export const DEFAULT_PAYE_POLICY: PayePolicy = {
  code: 'myskolos.paye.ng.pit.monthly.v1',
  reliefFixedKobo: 20_000_000,
  reliefPercent: 20,
  monthsPerYear: 12,
  bands: [
    { minAnnualKobo: 0, maxAnnualKobo: 30_000_000, rateBp: 700 },
    { minAnnualKobo: 30_000_000, maxAnnualKobo: 60_000_000, rateBp: 1100 },
    { minAnnualKobo: 60_000_000, maxAnnualKobo: 110_000_000, rateBp: 1500 },
    { minAnnualKobo: 110_000_000, maxAnnualKobo: 160_000_000, rateBp: 1900 },
    { minAnnualKobo: 160_000_000, maxAnnualKobo: 320_000_000, rateBp: 2100 },
    { minAnnualKobo: 320_000_000, maxAnnualKobo: null, rateBp: 2400 },
  ],
};

export function computeAnnualPayeKobo(annualGrossKobo: number, policy: PayePolicy = DEFAULT_PAYE_POLICY): number {
  if (!Number.isInteger(annualGrossKobo) || annualGrossKobo < 0) return 0;
  const cra =
    policy.reliefFixedKobo + Math.floor((annualGrossKobo * policy.reliefPercent) / 100);
  const taxable = Math.max(0, annualGrossKobo - cra);
  let tax = 0;
  let remaining = taxable;
  const bands = [...policy.bands].sort((a, b) => a.minAnnualKobo - b.minAnnualKobo);
  for (const band of bands) {
    if (remaining <= 0) break;
    const ceiling = band.maxAnnualKobo ?? Number.MAX_SAFE_INTEGER;
    const width = ceiling - band.minAnnualKobo;
    if (taxable <= band.minAnnualKobo) continue;
    const slice = Math.min(remaining, Math.max(0, Math.min(taxable, ceiling) - band.minAnnualKobo));
    const use = Math.min(slice, width, remaining);
    if (use > 0) {
      tax += Math.floor((use * band.rateBp) / 10000);
      remaining -= use;
    }
  }
  return tax;
}

export function computeMonthlyPayeKobo(
  monthlyGrossKobo: number,
  policy: PayePolicy = DEFAULT_PAYE_POLICY,
): number {
  if (!Number.isInteger(monthlyGrossKobo) || monthlyGrossKobo <= 0) return 0;
  const annual = monthlyGrossKobo * policy.monthsPerYear;
  return Math.floor(computeAnnualPayeKobo(annual, policy) / policy.monthsPerYear);
}
