/**
 * @jest-environment node
 */
import { generateMetadata } from "./page";

jest.mock("./split-page-client", () => ({ SplitPageClient: () => null }));

const QUERY =
  "names=Jon%2CJane&amounts=1000%2C2000&total=3000&note=Buvette&phone=5551234567&currency=USD";

function metadataFor(query: string) {
  return generateMetadata({
    searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(query))),
  });
}

describe("/split link preview metadata", () => {
  it("describes the split and points at the image without the phone", async () => {
    const metadata = await metadataFor(QUERY);
    expect(metadata.title).toBe("Buvette: $30.00 split 2 ways");
    expect(metadata.openGraph?.title).toBe("Buvette: $30.00 split 2 ways");

    const images = [metadata.openGraph?.images, metadata.twitter?.images].flat();
    expect(images).toHaveLength(2);
    for (const image of images) {
      const url = (image as { url: string }).url;
      expect(url).toMatch(/^\/api\/og\/split\?/);
      expect(url).not.toMatch(/phone|5551234567/);
    }
    expect(JSON.stringify(metadata)).not.toMatch(/5551234567/);
  });

  it("falls back to a generic title for broken links", async () => {
    const metadata = await metadataFor("names=A");
    expect(metadata).toEqual({ title: "Split | Receipt Splitter" });
  });
});
