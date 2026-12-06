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
    callToAction: venmo ? "Tap to pay your share" : "Tap to see what you owe",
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

/** Preview from the image route's query (no phone). */
export function getSplitPreviewForImage(
  params: URLSearchParams
): SplitPreview | null {
  const withPhone = new URLSearchParams(params);
  withPhone.set("phone", PLACEHOLDER_PHONE);
  return getSplitPreview(withPhone);
}
