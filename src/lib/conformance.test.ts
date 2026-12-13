// Runs the cross-platform conformance fixtures in spec/conformance/ against
// the web implementation. See spec/README.md for the format.
import fs from "fs";
import path from "path";
import { fromMinorUnits, isSupportedCurrency, toMinorUnits } from "./currency";
import {
  calculatePersonTotals,
  calculateSubtotal,
  distributeEqualShares,
  fixMultiQuantityPrices,
  normalizeParsedReceipt,
} from "./receipt-utils";
import { receiptSchema } from "./receipt-schema";
import { z } from "zod";
import {
  deserializeSplitData,
  isValidPhoneNumber,
  serializeSplitData,
  validateSplitDataDetailed,
  type SharedReceiptBreakdown,
  type SharedSplitData,
} from "./split-sharing";
import {
  formatVenmoNote,
  generateVenmoLink,
  generateVenmoWebLink,
} from "./venmo-utils";
import type { Person, PersonItemAssignment, Receipt } from "@/types";

type Fn = (...args: never[]) => unknown;
interface Case {
  id: string;
  fn: string;
  args: unknown[];
  expected: unknown;
  knownBug?: boolean;
}

/**
 * What each person owes, in minor units (what users see and pay).
 * `assignments` is [itemIndex, shares][]; people are the ids that appear in it.
 */
function splitTotals(receipt: Receipt, assignments: [number, PersonItemAssignment[]][]) {
  const ids = [...new Set(assignments.flatMap(([, shares]) => shares.map((s) => s.personId)))];
  const people = ids.map((id) => ({ id, name: id, items: [] }) as unknown as Person);
  const minor = (amount = 0) => toMinorUnits(amount, receipt.currency);
  return Object.fromEntries(
    calculatePersonTotals(receipt, people, new Map(assignments)).map((p) => [
      p.id,
      {
        items: minor(p.totalBeforeTax),
        tax: minor(p.tax),
        fees: minor(p.fees),
        tip: minor(p.tip),
        total: minor(p.finalTotal),
      },
    ])
  );
}

interface ShareInput {
  people: { name: string; total: number }[];
  note: string;
  phone: string;
  currency: string;
  date?: string;
  receipts?: SharedReceiptBreakdown[];
}

/** A split's share-link query as decoded [key, value] pairs, in order. */
function encodeShareQuery(s: ShareInput) {
  const people = s.people.map(
    (p, i) => ({ id: String(i), name: p.name, finalTotal: p.total }) as unknown as Person
  );
  const params = serializeSplitData(people, s.note, s.phone, s.currency, s.date, s.receipts);
  return [...params.entries()];
}

const OPERATIONS: Record<string, Fn> = {
  toMinorUnits,
  fromMinorUnits,
  isSupportedCurrency,
  splitTotals,
  distributeEqualShares,
  calculateSubtotal,
  fixMultiQuantityPrices,
  encodeShareQuery,
  decodeShareQuery: (query: string) => deserializeSplitData(new URLSearchParams(query)),
  shareErrors: (data: SharedSplitData) => validateSplitDataDetailed(data).errors,
  generateVenmoLink,
  generateVenmoWebLink,
  formatVenmoNote,
  isValidPhoneNumber,
  // Validates like the route does first, so args are raw model output.
  normalizeParsedReceipt: (output: unknown) => normalizeParsedReceipt(receiptSchema.parse(output)),
};

const apiSchema = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../../spec/api/parse-receipt.schema.json"), "utf8")
);
const apiReceipt = z.fromJSONSchema({ ...apiSchema, $ref: "#/$defs/receipt" });

const dir = path.join(__dirname, "../../spec/conformance");
const files = fs.readdirSync(dir).filter((file) => file.endsWith(".json"));
if (files.length === 0) throw new Error(`No fixtures found in ${dir}`);

describe.each(files)("conformance: %s", (file) => {
  const { cases } = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as {
    cases: Case[];
  };

  it("has well-formed cases with unique ids", () => {
    expect(cases.length).toBeGreaterThan(0);
    for (const c of cases) {
      expect(Array.isArray(c.args) && "expected" in c).toBe(true);
    }
    const ids = cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  const titled = cases.map((c) => ({ ...c, title: c.knownBug ? `${c.id} [known bug]` : c.id }));
  it.each(titled)("$title", ({ fn, args, expected }) => {
    const operation = OPERATIONS[fn];
    if (!operation) throw new Error(`Unknown fn "${fn}": add it to OPERATIONS`);
    const actual = operation(...(args as never[]));
    expect(actual).toEqual(expected);
    const { normalizedReceipt, allItemsFiltered } = (actual ?? {}) as Record<string, unknown>;
    if (fn === "normalizeParsedReceipt" && !allItemsFiltered) {
      expect(apiReceipt.safeParse(normalizedReceipt).error).toBeUndefined();
    }
  });
});
