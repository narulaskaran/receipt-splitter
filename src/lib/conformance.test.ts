// Runs the cross-platform conformance fixtures in spec/conformance/ against
// the web implementation. See spec/README.md for the format.
import fs from "fs";
import path from "path";
import { fromMinorUnits, isSupportedCurrency, toMinorUnits } from "./currency";

type Fn = (...args: never[]) => unknown;
interface Case {
  id: string;
  fn: string;
  args: unknown[];
  expected: unknown;
}

const OPERATIONS: Record<string, Fn> = {
  toMinorUnits,
  fromMinorUnits,
  isSupportedCurrency,
};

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

  it.each(cases)("$id", ({ fn, args, expected }) => {
    const operation = OPERATIONS[fn];
    if (!operation) throw new Error(`Unknown fn "${fn}": add it to OPERATIONS`);
    expect(operation(...(args as never[]))).toEqual(expected);
  });
});
