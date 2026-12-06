import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { PWA_BACKGROUND_LIGHT } from "@/lib/pwa";

// Link preview image for the app itself (e.g. someone texting the homepage).
// Shared /split links override it with a per-split image (api/og/split).

export const alt = "Receipt Splitter: snap the receipt, everyone pays their share.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#0a0a0a";

export default async function Image() {
  const icon = await readFile(join(process.cwd(), "public/icon-512.png"));
  const iconSrc = `data:image/png;base64,${icon.toString("base64")}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          backgroundColor: PWA_BACKGROUND_LIGHT,
          color: INK,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <img src={iconSrc} width={88} height={88} alt="" />
          <div style={{ display: "flex", fontSize: 40 }}>Receipt Splitter</div>
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: 84,
            lineHeight: 1.1,
            letterSpacing: -2.5,
          }}
        >
          <div style={{ display: "flex" }}>Snap the receipt.</div>
          <div style={{ display: "flex" }}>Everyone pays their share.</div>
        </div>
        <div
          style={{
            display: "flex",
            alignSelf: "flex-start",
            padding: "22px 36px",
            borderRadius: 999,
            backgroundColor: INK,
            color: "white",
            fontSize: 34,
          }}
        >
          Split a bill →
        </div>
      </div>
    ),
    size
  );
}
