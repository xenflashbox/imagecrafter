import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A corgi in a natural oil pet portrait by ImageCrafter";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app";
const ART_URL = "https://images.imagecrafter.app/gallery/v4/after/d-dog-corgi--oil-painting.jpg";

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          backgroundColor: "#faf7f2",
          color: "#1c1714",
        }}
      >
        <div
          style={{
            width: 728,
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            padding: "64px 70px",
          }}
        >
          <div
            style={{
              fontSize: 19,
              fontWeight: 700,
              letterSpacing: 5,
              color: "#a4442a",
            }}
          >
            IMAGECRAFTER
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              marginTop: 38,
              fontSize: 57,
              fontWeight: 600,
              lineHeight: 1.12,
            }}
          >
            <span>Your pet,</span>
            <span>painted from</span>
            <span>one photo.</span>
          </div>
          <div
            style={{
              width: 62,
              height: 3,
              marginTop: 34,
              backgroundColor: "#a4442a",
            }}
          />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              marginTop: 25,
              fontSize: 22,
              lineHeight: 1.35,
              color: "rgba(28, 23, 20, 0.78)",
            }}
          >
            <span>Compare three styles for dogs and cats.</span>
            <span>Preview yours free before you buy.</span>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            width: 472,
            height: "100%",
            backgroundColor: "#f2ece2",
            borderLeft: "2px solid rgba(164, 68, 42, 0.38)",
          }}
        >
          <img
            src={ART_URL}
            width={472}
            height={size.height}
            style={{ width: 472, height: size.height, objectFit: "cover" }}
          />
        </div>
      </div>
    ),
    size,
  );
}
