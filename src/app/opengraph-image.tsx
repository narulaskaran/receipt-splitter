import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { APP_ICON_BLUE as BLUE } from "@/lib/pwa";

// Link preview image for the app itself (e.g. someone texting the homepage).
// Shared /split links override it with a per-split image (api/og/split).
// The blue is the app icon's.

export const alt = "Receipt Splitter: snap the receipt, split instantly.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const BLUE_DARK = "#1a5fc0";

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
          padding: 72,
          backgroundColor: BLUE,
          backgroundImage: `linear-gradient(135deg, ${BLUE} 0%, ${BLUE_DARK} 100%)`,
          color: "white",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            flex: 1,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <div
              style={{
                display: "flex",
                borderRadius: 26,
                boxShadow: "0 0 0 3px rgba(255,255,255,0.45)",
              }}
            >
              <img src={iconSrc} width={88} height={88} alt="" />
            </div>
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
            <div style={{ display: "flex" }}>Split instantly.</div>
          </div>
          <div
            style={{
              display: "flex",
              alignSelf: "flex-start",
              padding: "22px 36px",
              borderRadius: 999,
              backgroundColor: "white",
              color: BLUE_DARK,
              fontSize: 34,
            }}
          >
            Split a bill →
          </div>
        </div>
      </div>
    ),
    size
  );
}
