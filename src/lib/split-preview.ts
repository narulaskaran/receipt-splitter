import { formatCurrency } from "@/lib/currency";
import { formatDisplayDate } from "@/lib/date-utils";
import {
  deserializeSplitData,
  validateSplitDataDetailed,
  type SharedSplitData,
} from "@/lib/split-sharing";

/**
 * Link previews (iMessage, Slack, WhatsApp...) for shared /split links.
 *
 * The page metadata points at /api/og/split with only the fields the image
 * shows. The phone number is left out: preview images are fetched and cached
 * by third parties (Apple, Meta, Slack), and the image doesn't need it.
 */

export const SPLIT_PREVIEW_IMAGE_PATH = "/api/og/split";

const PREVIEW_FIELDS = [
  "names",
  "amounts",
  "total",
  "note",
  "currency",
  "date",
] as const;

// deserializeSplitData requires a valid phone; the image URL has none.
const PLACEHOLDER_PHONE = "5555555555";

export interface SplitPreview {
  title: string;
  description: string;
  note: string;
  total: string;
  date: string | null;
  people: { name: string; amount: string }[];
  callToAction: string;
}

type SearchParamsInput =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

function toURLSearchParams(input: SearchParamsInput): URLSearchParams {
  if (input instanceof URLSearchParams) {
    return input;
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) {
      params.set(key, first);
    }
  }
  return params;
}

function parseSplit(params: URLSearchParams): SharedSplitData | null {
  const data = deserializeSplitData(params);
  if (!data || !validateSplitDataDetailed(data).isValid) {
    return null;
  }
  return data;
}

function peopleLabel(count: number): string {
  return count === 1 ? "1 person" : `${count} people`;
}

function buildPreview(data: SharedSplitData): SplitPreview {
  const total = formatCurrency(data.total, data.currency);
  const count = data.names.length;
  const venmo = data.currency === "USD";
  return {
    title: `${data.note}: ${total} split ${count} ${count === 1 ? "way" : "ways"}`,
    description: venmo
      ? `Find your name and pay your share with Venmo in one tap. ${peopleLabel(count)}, no app or account needed.`
      : `Find your name to see what you owe. ${peopleLabel(count)}, no app or account needed.`,
    note: data.note,
    total,
    date: data.date ? formatDisplayDate(data.date) : null,
    people: data.names.map((name, i) => ({
      name,
      amount: formatCurrency(data.amounts[i], data.currency),
    })),
    callToAction: venmo ? "Tap to pay" : "Tap to see what you owe",
  };
}

/** Preview for a full /split query string (as sent to the page). */
export function getSplitPreview(input: SearchParamsInput): SplitPreview | null {
  const data = parseSplit(toURLSearchParams(input));
  return data ? buildPreview(data) : null;
}

/** Query string for the preview image: the page's fields minus the phone. */
export function splitPreviewImageQuery(input: SearchParamsInput): string {
  const source = toURLSearchParams(input);
  const params = new URLSearchParams();
  for (const field of PREVIEW_FIELDS) {
    const value = source.get(field);
    if (value) {
      params.set(field, value);
    }
  }
  return params.toString();
}

/**
 * Preview from the image route's query (no phone). Only the preview fields
 * are read, so extra params (cache busters, `receipts`) are ignored.
 */
export function getSplitPreviewForImage(
  params: URLSearchParams
): SplitPreview | null {
  const fields = new URLSearchParams(splitPreviewImageQuery(params));
  fields.set("phone", PLACEHOLDER_PHONE);
  return getSplitPreview(fields);
}

// What the image draws. Kept here (not in the route file, which may only
// export handlers) so it can be unit tested.

const MAX_IMAGE_ROWS = 4;

// The bundled Geist font has no ₩, ₺ or full-width ￥ (ja-JP formatting), and
// Satori draws a box for missing glyphs. Fall back to ¥ and currency codes.
const MISSING_GLYPHS: [string, string][] = [
  ["\uFFE5", "\u00A5"],
  ["\u20A9", "KRW\u00A0"],
  ["\u20BA", "TRY\u00A0"],
];

export function drawable(text: string): string {
  return MISSING_GLYPHS.reduce((s, [from, to]) => s.replaceAll(from, to), text);
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** First user-perceived character (keeps flags and emoji sequences whole). */
export function avatarInitial(name: string): string {
  const first = graphemes.segment(name)[Symbol.iterator]().next().value;
  return first ? first.segment.toUpperCase() : "";
}

export interface SplitPreviewImage {
  heading: string;
  note: string;
  summary: string;
  callToAction: string;
  rows: { initial: string; name: string; amount: string }[];
  hidden: number;
}

/**
 * The image's content. `anonymous` drops the note and names, for when the
 * user's text can't be drawn (Satori throws on some scripts, e.g. Arabic).
 */
export function splitPreviewImage(
  preview: SplitPreview,
  { anonymous = false }: { anonymous?: boolean } = {}
): SplitPreviewImage {
  const count = preview.people.length;
  const shown = preview.people.slice(
    0,
    count > MAX_IMAGE_ROWS ? MAX_IMAGE_ROWS - 1 : MAX_IMAGE_ROWS
  );
  return {
    heading: preview.date ?? "Receipt Splitter",
    note: anonymous ? "Your split" : preview.note,
    summary: `${drawable(preview.total)} total · ${peopleLabel(count)}`,
    callToAction: preview.callToAction,
    rows: shown.map((person, i) => {
      const name = anonymous ? `Person ${i + 1}` : person.name;
      return {
        initial: anonymous ? String(i + 1) : avatarInitial(name),
        name,
        amount: drawable(person.amount),
      };
    }),
    hidden: count - shown.length,
  };
}
