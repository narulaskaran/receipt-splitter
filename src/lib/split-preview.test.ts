import type { Person } from "@/types";
import { serializeSplitData } from "./split-sharing";
import {
  avatarInitial,
  drawable,
  getSplitPreview,
  getSplitPreviewForImage,
  splitPreviewImage,
  splitPreviewImageQuery,
} from "./split-preview";

function person(name: string, finalTotal: number): Person {
  return {
    id: name,
    name,
    items: [],
    totalBeforeTax: finalTotal,
    tax: 0,
    tip: 0,
    finalTotal,
  };
}

function splitWith(count: number): URLSearchParams {
  const names = Array.from({ length: count }, (_, i) => `P${i + 1}`);
  return new URLSearchParams({
    names: names.join(","),
    amounts: names.map(() => "100").join(","),
    total: String(count * 100),
    note: "Lunch",
    phone: "5551234567",
  });
}

const QUERY =
  "names=Jon%2CJane&amounts=1000%2C2000&total=3000&note=Buvette&phone=5551234567&currency=USD&date=2025-09-05";

describe("split link previews", () => {
  it("describes a valid USD split with a Venmo call to action", () => {
    const preview = getSplitPreview(new URLSearchParams(QUERY));
    expect(preview).toMatchObject({
      title: "Buvette: $30.00 split 2 ways",
      total: "$30.00",
      note: "Buvette",
      date: "Fri, Sep 5, 2025",
      callToAction: "Tap to pay",
      people: [
        { name: "Jon", amount: "$10.00" },
        { name: "Jane", amount: "$20.00" },
      ],
    });
    expect(preview?.description).toMatch(/Venmo/);
  });

  it("accepts Next's searchParams object", () => {
    const record = Object.fromEntries(new URLSearchParams(QUERY));
    expect(getSplitPreview(record)?.title).toBe("Buvette: $30.00 split 2 ways");
  });

  it("does not mention Venmo for other currencies", () => {
    const preview = getSplitPreview(
      new URLSearchParams(
        "names=A%2CB&amounts=1500%2C1500&total=3000&note=Sushi&phone=5551234567&currency=JPY"
      )
    );
    expect(preview?.callToAction).toBe("Tap to see what you owe");
    expect(preview?.description).not.toMatch(/Venmo/);
    expect(preview?.title).toMatch(/3,000/);
  });

  it("returns null for broken links", () => {
    expect(getSplitPreview(new URLSearchParams("names=A"))).toBeNull();
    expect(
      getSplitPreview(
        new URLSearchParams(
          "names=A%2CB&amounts=10.00%2C20.00&total=99.99&note=Bad&phone=5551234567"
        )
      )
    ).toBeNull();
  });

  it("leaves the phone number out of the image URL", () => {
    const query = splitPreviewImageQuery(new URLSearchParams(QUERY));
    expect(query).not.toMatch(/phone|5551234567/);
    expect(getSplitPreviewForImage(new URLSearchParams(query))?.title).toBe(
      "Buvette: $30.00 split 2 ways"
    );
  });

  it("ignores extra params on the image route, including receipts", () => {
    const params = new URLSearchParams(splitPreviewImageQuery(new URLSearchParams(QUERY)));
    params.set("receipts", "not json");
    params.set("cachebust", "1");
    expect(getSplitPreviewForImage(params)?.title).toBe(
      "Buvette: $30.00 split 2 ways"
    );
  });

  it("round-trips links made by serializeSplitData", () => {
    const params = serializeSplitData(
      [person("Ken", 4500), person("Aya", 4500)],
      "Izakaya",
      "5551234567",
      "JPY",
      "2026-12-06"
    );
    const preview = getSplitPreview(params);
    expect(preview?.people).toEqual([
      { name: "Aya", amount: "￥4,500" },
      { name: "Ken", amount: "￥4,500" },
    ]);
    expect(
      getSplitPreviewForImage(new URLSearchParams(splitPreviewImageQuery(params)))
    ).toEqual(preview);
  });

  it("uses the singular for one person", () => {
    const preview = getSplitPreview(splitWith(1));
    expect(preview?.title).toBe("Lunch: $1.00 split 1 way");
    expect(preview && splitPreviewImage(preview).summary).toBe(
      "$1.00 total · 1 person"
    );
  });

  it("takes the first value of repeated params", () => {
    const record = {
      ...Object.fromEntries(new URLSearchParams(QUERY)),
      note: ["Buvette", "Other"],
    };
    expect(getSplitPreview(record)?.note).toBe("Buvette");
  });
});

describe("split preview image content", () => {
  it("shows up to 4 people, then 3 rows and a count of the rest", () => {
    for (const [count, rows, hidden] of [
      [4, 4, 0],
      [5, 3, 2],
      [50, 3, 47],
    ]) {
      const image = splitPreviewImage(getSplitPreview(splitWith(count))!);
      expect([image.rows.length, image.hidden]).toEqual([rows, hidden]);
    }
  });

  it("can leave out the note and names", () => {
    const image = splitPreviewImage(getSplitPreview(new URLSearchParams(QUERY))!, {
      anonymous: true,
    });
    expect(image.note).toBe("Your split");
    expect(image.rows.map((row) => [row.initial, row.name])).toEqual([
      ["1", "Person 1"],
      ["2", "Person 2"],
    ]);
  });

  it("replaces currency symbols the font can't draw", () => {
    expect(drawable("￥4,500")).toBe("¥4,500");
    expect(drawable("₩15,000")).toBe("KRW\u00A015,000");
    expect(drawable("₺100,00")).toBe("TRY\u00A0100,00");
    expect(drawable("$1.00 €2,00 £3.00 ₹4.00")).toBe("$1.00 €2,00 £3.00 ₹4.00");
  });

  it("uses the whole first character for avatar initials", () => {
    expect(avatarInitial("karan")).toBe("K");
    expect(avatarInitial("🇺🇸USA")).toBe("🇺🇸");
    expect(avatarInitial("👨‍👩‍👧‍👦Family")).toBe("👨‍👩‍👧‍👦");
    expect(avatarInitial("👋🏽Wave")).toBe("👋🏽");
    expect(avatarInitial("e\u0301clair")).toBe("E\u0301");
  });
});
