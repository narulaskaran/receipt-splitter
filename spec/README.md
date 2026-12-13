# Cross-platform conformance spec

Every client (web today; iOS and Android later) must produce the same results for
the app's core logic: split math, currency conversion, share links and payment links.
This folder is the single source of truth for that behavior, written as
language-neutral JSON so each platform's test suite can run the same cases.

## Fixture format

Each file in `conformance/` is one module:

```json
{
  "description": "What this module covers",
  "cases": [
    { "id": "to-minor/usd", "fn": "toMinorUnits", "args": [12.34, "USD"], "expected": 1234 }
  ]
}
```

- `id`: stable, unique within the file. Never reuse an id for a different behavior.
- `fn`: the operation's name. Each platform maps it to its own implementation.
- `args`: positional arguments, as JSON.
- `expected`: the exact result, compared with deep equality.
- `note` (optional): why the case exists, for edge cases that are easy to get wrong.
- `knownBug` (optional): `true` when the expected value pins a known defect. Every
  platform must still match it, so links and totals agree, but the case will change
  when the bug is fixed. Don't build on it.

## Runners

- Web: `src/lib/conformance.test.ts` runs every case with Jest (`npm test`).
- iOS / Android: to come. They must load these files as-is, not copies.

## API contract

`api/parse-receipt.schema.json` describes `POST /api/parse-receipt`: the request,
the success body, the error body and the status codes. Every `normalizeParsedReceipt`
fixture's output is checked against it.

## Changing behavior

Change the fixture first, then make every platform pass it. A fixture change in a
PR is a behavior change for all platforms and should be reviewed as one.

## Numbers

Money arguments are plain JSON numbers because the app's own inputs are binary
doubles on every platform. Rounding applies to the number's shortest round-trip
decimal form, which is what JavaScript, Swift (`"\(double)"`) and Kotlin
(`toString()`) all print. A native runner should build its decimal from that
string, for example `Decimal(string: "\(double)")`, not by multiplying the double.
Java and Kotlin print `1.0E7` and up in exponent form; `BigDecimal` parses that exactly.

## Share links

Link query strings are compared as decoded `[key, value]` pairs, so an encoder may
write a space as `+` or `%20`; decoders must accept both.

## Rounding

Money rounds half away from zero on the decimal value (Decimal.js `ROUND_HALF_UP`),
not on the binary floating-point value: `toMinorUnits(1.005, "USD")` is `101`.

JSON has no `NaN` or `Infinity`, so non-finite inputs aren't covered here. On the
web they convert to `0`; each platform tests that in its own suite.
