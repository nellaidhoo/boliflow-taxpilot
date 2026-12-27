export const GST_RATES = [8, 17] as const;
export type GstRate = (typeof GST_RATES)[number];

export const GST_RATE_LABELS: Record<GstRate, string> = {
  8: "8% (General GST)",
  17: "17% (Tourism TGST)",
};

export const MIRA_INPUT_RATE_COLUMNS = [6, 8, 12, 16, 17] as const;

export const MAX_INVOICE_BYTES = 5 * 1024 * 1024;

const TIN_PATTERN = /^\d{7}GST\d{3}$/i;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_AMOUNT = 9_999_999_999.99;

export type TaxLineInput = {
  rate: number;
  taxableAmount: number;
  gstAmount: number;
};

export type SaleCheckInput = {
  saleDate: string;
  reference: string;
  customerTin?: string | null;
  taxLines: readonly TaxLineInput[];
  zeroRatedAmount: number;
  exemptAmount: number;
};

export type SaleIssue = {
  level: "error" | "warning";
  message: string;
};

export type ReturnData = {
  business: { id: string; name: string; tin: string; sector: string };
  inputRows: {
    serial: number;
    purchaseId: string;
    supplierTin: string;
    supplierName: string;
    invoiceNumber: string;
    invoiceDate: string;
    totalExclGst: number;
    gstByRate: Record<number, number>;
  }[];
  taxInvoiceRows: {
    saleId: string;
    customerTin: string;
    customerName: string;
    invoiceNumber: string;
    invoiceDate: string;
    valueByRate: Record<number, number>;
    zeroRated: number;
    exempt: number;
    outOfScope: number;
  }[];
  otherTransactions: {
    valueByRate: Record<number, number>;
    zeroRated: number;
    exempt: number;
    outOfScope: number;
  };
  summary: {
    standardRatedByRate: { rate: number; value: number; gst: number }[];
    zeroRated: number;
    exempt: number;
    totalSupplies: number;
    outputTax: number;
    inputTax: number;
    netGst: number;
  };
  issues: { level: "error" | "warning" | "info"; message: string }[];
};

export function roundMvr(value: number): number {
  return Math.round(value * 100) / 100;
}

export function sumTaxLines(taxLines: readonly Pick<TaxLineInput, "taxableAmount" | "gstAmount">[]) {
  const taxable = roundMvr(taxLines.reduce((sum, line) => sum + line.taxableAmount, 0));
  const gst = roundMvr(taxLines.reduce((sum, line) => sum + line.gstAmount, 0));
  return { taxable, gst, total: roundMvr(taxable + gst) };
}

export function saleTotals(sale: Pick<SaleCheckInput, "taxLines" | "zeroRatedAmount" | "exemptAmount">) {
  const { taxable, gst } = sumTaxLines(sale.taxLines);
  const netTotal = roundMvr(taxable + sale.zeroRatedAmount + sale.exemptAmount);
  return {
    taxable,
    gst,
    netTotal,
    grossTotal: roundMvr(netTotal + gst),
  };
}

export function getSaleIssues(sale: SaleCheckInput): SaleIssue[] {
  const issues: SaleIssue[] = [];

  if (!DATE_ONLY_PATTERN.test(sale.saleDate)) {
    issues.push({ level: "error", message: "Enter a valid sale date." });
  }
  if (!sale.reference.trim()) {
    issues.push({ level: "error", message: "Enter an invoice or report reference number." });
  }

  const trimmedTin = sale.customerTin?.trim() ?? "";
  if (trimmedTin && !TIN_PATTERN.test(trimmedTin)) {
    issues.push({
      level: "warning",
      message: "Customer TIN does not match the 13-character MIRA format (e.g. 1234567GST501). This sale will be grouped under other transactions.",
    });
  }

  if (
    sale.taxLines.length === 0 &&
    sale.zeroRatedAmount === 0 &&
    sale.exemptAmount === 0
  ) {
    issues.push({ level: "error", message: "Enter at least one sale amount." });
  }

  const hasInvalidLine = sale.taxLines.some(
    (line) =>
      !(GST_RATES as readonly number[]).includes(line.rate) ||
      !Number.isFinite(line.taxableAmount) ||
      !Number.isFinite(line.gstAmount) ||
      line.taxableAmount < 0 ||
      line.gstAmount < 0 ||
      line.taxableAmount > MAX_AMOUNT ||
      line.gstAmount > MAX_AMOUNT,
  );
  if (hasInvalidLine) {
    issues.push({ level: "error", message: "One or more GST lines have an invalid rate or amount." });
  }

  if (
    !Number.isFinite(sale.zeroRatedAmount) ||
    !Number.isFinite(sale.exemptAmount) ||
    sale.zeroRatedAmount < 0 ||
    sale.exemptAmount < 0 ||
    sale.zeroRatedAmount > MAX_AMOUNT ||
    sale.exemptAmount > MAX_AMOUNT
  ) {
    issues.push({ level: "error", message: "Zero-rated and exempt amounts must be non-negative MVR values." });
  }

  for (const line of sale.taxLines) {
    if (line.taxableAmount > 0 && (GST_RATES as readonly number[]).includes(line.rate)) {
      const expectedGst = roundMvr((line.taxableAmount * line.rate) / 100);
      if (Math.abs(line.gstAmount - expectedGst) > 1) {
        issues.push({
          level: "warning",
          message: `GST at ${line.rate}% differs from expected MVR ${expectedGst.toFixed(2)}.`,
        });
      }
    }
  }

  return issues;
}
