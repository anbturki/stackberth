import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

const BARS = [
  {
    left: "22%",
    top: "58%",
    width: "48%",
    height: "12%",
    background: "#efeaff",
  },
  {
    left: "22%",
    top: "43%",
    width: "48%",
    height: "12%",
    background: "#efeaff",
  },
  {
    left: "34%",
    top: "28%",
    width: "48%",
    height: "12%",
    background: "#9b87ff",
  },
];

export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        background: "#16121f",
      }}
    >
      {BARS.map((b) => (
        <div
          key={b.top}
          style={{ position: "absolute", display: "flex", ...b }}
        />
      ))}
    </div>,
    { ...size },
  );
}
