export type InstallmentInput = {
  productPrice: number;
  downPayment: number;
  durationMonths: number;
  annualInterestRate?: number;
};

export type InstallmentBreakdown = {
  productPrice: number;
  downPayment: number;
  financedAmount: number;
  durationMonths: number;
  annualInterestRate: number;
  monthlyInstallment: number;
  totalInterest: number;
  totalInstallmentPayable: number;
  totalCostWithDownPayment: number;
};

export type InstallmentValidationResult =
  | { ok: true; breakdown: InstallmentBreakdown }
  | { ok: false; error: string };

export const MIN_DURATION_MONTHS = 1;
export const MAX_DURATION_MONTHS = 120;
export const MAX_ANNUAL_INTEREST_RATE = 100;

export const DOWN_PAYMENT_PERCENTAGE_OPTIONS = [5, 10, 15, 20, 25, 30, 40, 50] as const;

export function formatSellerCode(sellerId: string | number): string {
  const clean = String(sellerId ?? "").replace(/^SS-/i, "").trim();
  return clean ? `SS-${clean}` : "";
}

export function normalizeDownPaymentPercentages(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set<number>();
  for (const entry of raw) {
    const num = Number(entry);
    if (Number.isInteger(num) && num >= 1 && num <= 95) {
      valid.add(num);
    }
  }
  return Array.from(valid).sort((a, b) => a - b);
}

export function calculateDownPaymentAmount(estimatedSystemCost: number, percentage: number): number {
  const cost = Number(estimatedSystemCost);
  const pct = Number(percentage);
  if (!Number.isFinite(cost) || cost <= 0 || !Number.isFinite(pct) || pct <= 0) {
    return 0;
  }
  return round2((cost * pct) / 100);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Single authoritative calculation & validation helper for SolarScope installment plans.
 *
 * Formula:
 * - financedAmount = productPrice - downPayment
 * - If annualInterestRate === 0:
 *     monthlyInstallment = financedAmount / durationMonths
 * - If annualInterestRate > 0 (standard fixed-rate reducing balance):
 *     r = (annualInterestRate / 100) / 12
 *     monthlyInstallment = financedAmount * (r * (1 + r)^n) / ((1 + r)^n - 1)
 */
export function validateAndCalculateInstallment(
  input: InstallmentInput
): InstallmentValidationResult {
  const productPrice = Number(input.productPrice);
  const downPayment = Number(input.downPayment);
  const durationMonths = Number(input.durationMonths);
  const annualInterestRate =
    input.annualInterestRate === undefined || input.annualInterestRate === null
      ? 0
      : Number(input.annualInterestRate);

  if (!Number.isFinite(productPrice) || productPrice <= 0) {
    return { ok: false, error: "Product price must be a positive number." };
  }

  if (!Number.isFinite(downPayment) || downPayment < 0) {
    return { ok: false, error: "Down payment cannot be negative." };
  }

  if (downPayment > productPrice) {
    return { ok: false, error: "Down payment cannot exceed the total product price." };
  }

  if (downPayment === productPrice) {
    return {
      ok: false,
      error: "Down payment must be less than the total product price so a remaining balance exists.",
    };
  }

  if (
    !Number.isInteger(durationMonths) ||
    durationMonths < MIN_DURATION_MONTHS ||
    durationMonths > MAX_DURATION_MONTHS
  ) {
    return {
      ok: false,
      error: `Installment duration must be a whole number between ${MIN_DURATION_MONTHS} and ${MAX_DURATION_MONTHS} months.`,
    };
  }

  if (
    !Number.isFinite(annualInterestRate) ||
    annualInterestRate < 0 ||
    annualInterestRate > MAX_ANNUAL_INTEREST_RATE
  ) {
    return {
      ok: false,
      error: `Interest rate must be between 0% and ${MAX_ANNUAL_INTEREST_RATE}%.`,
    };
  }

  const financedAmount = round2(productPrice - downPayment);
  let monthlyInstallment = 0;

  if (annualInterestRate === 0) {
    monthlyInstallment = round2(financedAmount / durationMonths);
  } else {
    const monthlyRate = annualInterestRate / 100 / 12;
    const factor = Math.pow(1 + monthlyRate, durationMonths);
    monthlyInstallment = round2((financedAmount * (monthlyRate * factor)) / (factor - 1));
  }

  const totalInstallmentPayable = round2(monthlyInstallment * durationMonths);
  const totalInterest = Math.max(0, round2(totalInstallmentPayable - financedAmount));
  const totalCostWithDownPayment = round2(downPayment + totalInstallmentPayable);

  return {
    ok: true,
    breakdown: {
      productPrice: round2(productPrice),
      downPayment: round2(downPayment),
      financedAmount,
      durationMonths,
      annualInterestRate: round2(annualInterestRate),
      monthlyInstallment,
      totalInterest,
      totalInstallmentPayable,
      totalCostWithDownPayment,
    },
  };
}

export type PublicInstallmentPlan = {
  id: string;
  rawId: number;
  sellerId: string;
  productId?: string | null;
  rawProductId?: number | null;
  planTitle: string;
  description: string;
  systemCapacityKw: number;
  estimatedSystemCost: number;
  productTitle?: string | null;
  productCategory?: string | null;
  productBrand?: string | null;
  productImageUrl?: string | null;
  productStock?: number;
  productStatus?: "ACTIVE" | "INACTIVE";
  sellerName: string;
  sellerCompany?: string | null;
  sellerCity?: string | null;
  isActive: boolean;
  totalProductPrice: number;
  downPayment: number;
  financedAmount: number;
  durationMonths: number;
  annualInterestRate: number;
  monthlyInstallment: number;
  totalInterest: number;
  totalInstallmentPayable: number;
  totalCostWithDownPayment: number;
  createdAt: string;
  updatedAt: string;
};
