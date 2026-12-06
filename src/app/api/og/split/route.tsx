import { ImageResponse } from "next/og";
import { getSplitPreviewForImage } from "@/lib/split-preview";
import { APP_ICON_BLUE, PWA_BACKGROUND_LIGHT } from "@/lib/pwa";

// Link preview image for a shared split (1200x630, Open Graph size). The
// query is the split's own fields minus the phone (see split-preview.ts), so
// the same link always renders the same image and can be cached forever.

const MAX_ROWS = 4;
const INK = "#0a0a0a";
const MUTED = "#71717a";

// The bundled Geist font has no ₩, ₺ or full-width ￥ (ja-JP formatting), and
// Satori draws a box for missing glyphs. Fall back to ¥ and currency codes.
const MISSING_GLYPHS: [string, string][] = [
  ["\uFFE5", "\u00A5"],
  ["\u20A9", "KRW\u00A0"],
  ["\u20BA", "TRY\u00A0"],
];

function drawable(text: string): string {
  return MISSING_GLYPHS.reduce((s, [from, to]) => s.replaceAll(from, to), text);
}

export async function GET(request: Request) {
  const parsed = getSplitPreviewForImage(new URL(request.url).searchParams);
  if (!parsed) {
    return new Response("Invalid split", { status: 400 });
  }
  const preview = {
    ...parsed,
    total: drawable(parsed.total),
    people: parsed.people.map((p) => ({ ...p, amount: drawable(p.amount) })),
  };

  const shown = preview.people.slice(
    0,
    preview.people.length > MAX_ROWS ? MAX_ROWS - 1 : MAX_ROWS
  );
  const hidden = preview.people.length - shown.length;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          gap: 48,
          padding: 64,
          backgroundColor: PWA_BACKGROUND_LIGHT,
          color: INK,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            flex: 1,
            minWidth: 0,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "flex", fontSize: 28, color: MUTED }}>
              {preview.date ?? "Receipt Splitter"}
            </div>
            <div
              style={{
                display: "block",
                fontSize: 76,
                lineHeight: 1.05,
                letterSpacing: -2,
                lineClamp: 2,
              }}
            >
              {preview.note}
            </div>
            <div style={{ display: "flex", fontSize: 36, color: MUTED }}>
              {`${preview.total} total · ${preview.people.length} ${
                preview.people.length === 1 ? "person" : "people"
              }`}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              alignSelf: "flex-start",
              alignItems: "center",
              gap: 16,
              padding: "22px 36px",
              borderRadius: 999,
              backgroundColor: APP_ICON_BLUE,
              color: "white",
              fontSize: 34,
            }}
          >
            {`${preview.callToAction} →`}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            width: 460,
            padding: "16px 40px",
            borderRadius: 32,
            backgroundColor: "white",
          }}
        >
          {shown.map((person, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 20,
                padding: "20px 0",
                borderTop: i === 0 ? "none" : "2px solid #ececef",
                fontSize: 32,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 56,
                  height: 56,
                  borderRadius: 999,
                  backgroundColor: PWA_BACKGROUND_LIGHT,
                  fontSize: 26,
                  flexShrink: 0,
                }}
              >
                {Array.from(person.name)[0]?.toUpperCase()}
              </div>
              <div
                style={{
                  display: "block",
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  whiteSpace: "nowrap",
                  textOverflow: "ellipsis",
                }}
              >
                {person.name}
              </div>
              <div style={{ display: "flex", flexShrink: 0 }}>
                {person.amount}
              </div>
            </div>
          ))}
          {hidden > 0 && (
            <div
              style={{
                display: "flex",
                padding: "20px 0",
                borderTop: "2px solid #ececef",
                fontSize: 30,
                color: MUTED,
              }}
            >
              {`+ ${hidden} more`}
            </div>
          )}
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    }
  );
}
