import localFont from "next/font/local";

const display = localFont({
  src: [
    { path: "./fonts/fraunces-normal-560.woff2", weight: "560 650", style: "normal" },
    { path: "./fonts/fraunces-italic-560.woff2", weight: "560", style: "italic" },
  ],
  variable: "--font-permit-display",
  display: "swap",
  fallback: ["Palatino", "Iowan Old Style", "Palatino Linotype", "serif"],
});

const body = localFont({
  src: [
    { path: "./fonts/newsreader-normal-400.woff2", weight: "400 550", style: "normal" },
    { path: "./fonts/newsreader-italic-400.woff2", weight: "400", style: "italic" },
  ],
  variable: "--font-permit-body",
  display: "swap",
  fallback: ["Palatino", "Iowan Old Style", "Palatino Linotype", "serif"],
});

const mono = localFont({
  src: [
    { path: "./fonts/dmmono-normal-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/dmmono-normal-500.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-permit-mono",
  display: "swap",
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
});

/** Letterpress serif, text serif, and a monospace for hashes. Latin subsets, SIL OFL. */
export const permitFontClass = `${display.variable} ${body.variable} ${mono.variable}`;
