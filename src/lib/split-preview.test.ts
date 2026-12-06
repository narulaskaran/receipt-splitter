import {
  getSplitPreview,
  getSplitPreviewForImage,
  splitPreviewImageQuery,
} from "./split-preview";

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
      callToAction: "Tap to pay your share",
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
});
