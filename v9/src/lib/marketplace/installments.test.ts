import { describe, expect, it } from "vitest";
import { validateAndCalculateInstallment } from "./installments";

describe("validateAndCalculateInstallment", () => {
  it("calculates 0% interest monthly installments accurately", () => {
    const result = validateAndCalculateInstallment({
      productPrice: 120000,
      downPayment: 30000,
      durationMonths: 9,
      annualInterestRate: 0,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.breakdown.financedAmount).toBe(90000);
    expect(result.breakdown.monthlyInstallment).toBe(10000);
    expect(result.breakdown.totalInterest).toBe(0);
    expect(result.breakdown.totalCostWithDownPayment).toBe(120000);
  });

  it("calculates reducing-balance monthly installments when interest rate > 0", () => {
    const result = validateAndCalculateInstallment({
      productPrice: 100000,
      downPayment: 20000,
      durationMonths: 12,
      annualInterestRate: 12,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 80,000 financed at 1% per month for 12 months => ~7107.90/mo
    expect(result.breakdown.financedAmount).toBe(80000);
    expect(result.breakdown.monthlyInstallment).toBeCloseTo(7107.9, 1);
    expect(result.breakdown.totalInterest).toBeGreaterThan(0);
    expect(result.breakdown.totalCostWithDownPayment).toBeCloseTo(
      20000 + result.breakdown.monthlyInstallment * 12,
      2
    );
  });

  it("rejects negative down payment", () => {
    const res = validateAndCalculateInstallment({
      productPrice: 100000,
      downPayment: -100,
      durationMonths: 12,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/negative/i);
  });

  it("rejects down payment exceeding or equal to product price", () => {
    const over = validateAndCalculateInstallment({
      productPrice: 100000,
      downPayment: 120000,
      durationMonths: 12,
    });
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error).toMatch(/exceed/i);

    const equal = validateAndCalculateInstallment({
      productPrice: 100000,
      downPayment: 100000,
      durationMonths: 12,
    });
    expect(equal.ok).toBe(false);
  });

  it("rejects invalid duration or interest rate", () => {
    expect(
      validateAndCalculateInstallment({
        productPrice: 50000,
        downPayment: 5000,
        durationMonths: 0,
      }).ok
    ).toBe(false);

    expect(
      validateAndCalculateInstallment({
        productPrice: 50000,
        downPayment: 5000,
        durationMonths: 12.5,
      }).ok
    ).toBe(false);

    expect(
      validateAndCalculateInstallment({
        productPrice: 50000,
        downPayment: 5000,
        durationMonths: 12,
        annualInterestRate: -5,
      }).ok
    ).toBe(false);

    expect(
      validateAndCalculateInstallment({
        productPrice: 50000,
        downPayment: 5000,
        durationMonths: 12,
        annualInterestRate: 150,
      }).ok
    ).toBe(false);
  });
});
