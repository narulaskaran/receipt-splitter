import { ImageResponse } from "next/og";
import {
  getSplitPreviewForImage,
  splitPreviewImage,
  type SplitPreviewImage,
} from "@/lib/split-preview";
import { APP_ICON_BLUE, PWA_BACKGROUND_LIGHT } from "@/lib/pwa";

// Link preview image for a shared split (1200x630, Open Graph size). The
// query is the split's own fields minus the phone (see split-preview.ts), so
// the same link always renders the same image and can be cached forever.

const INK = "#0a0a0a";
const MUTED = "#71717a";

const PNG_HEADERS = {
  "Content-Type": "image/png",
  "Cache-Control": "public, max-age=31536000, immutable",
};

// ImageResponse renders lazily while streaming, so a Satori failure would cut
// the response off mid-stream. Render to a buffer to catch it here instead.
async function render(image: SplitPreviewImage): Promise<ArrayBuffer> {
  return new ImageResponse(card(image), {
    width: 1200,
    height: 630,
  }).arrayBuffer();
}

export async function GET(request: Request) {
  const preview = getSplitPreviewForImage(new URL(request.url).searchParams);
  if (!preview) {
    return new Response("Invalid split", { status: 400 });
  }

  try {
    return new Response(await render(splitPreviewImage(preview)), {
      headers: PNG_HEADERS,
    });
  } catch (error) {
    // Satori can't draw some scripts (its font loader throws on Arabic, for
    // one). Leave the user's text out rather than send no image at all.
    console.error("Split preview image failed, retrying without names", error);
  }
  try {
    return new Response(
      await render(splitPreviewImage(preview, { anonymous: true })),
      { headers: PNG_HEADERS }
    );
  } catch (error) {
    console.error("Split preview image failed", error);
    return new Response("Could not render preview", {
      status: 500,
      headers: { "Cache-Control": "no-store" },
    });
  }
}

function card(image: SplitPreviewImage) {
  return (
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
            {image.heading}
          </div>
          <div
            style={{
              display: "block",
              fontSize: 76,
              lineHeight: 1.05,
              letterSpacing: -2,
              lineClamp: 2,
              overflow: "hidden",
              wordBreak: "break-word",
            }}
          >
            {image.note}
          </div>
          <div style={{ display: "flex", fontSize: 36, color: MUTED }}>
            {image.summary}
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
          {`${image.callToAction} →`}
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
        {image.rows.map((person, i) => (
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
              {person.initial}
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
        {image.hidden > 0 && (
          <div
            style={{
              display: "flex",
              padding: "20px 0",
              borderTop: "2px solid #ececef",
              fontSize: 30,
              color: MUTED,
            }}
          >
            {`+ ${image.hidden} more`}
          </div>
        )}
      </div>
    </div>
  );
}
