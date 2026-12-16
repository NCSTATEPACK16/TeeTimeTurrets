/**
 * Turns the app icon and launch image (art/brand/app-icon.svg and launch-splash.svg, from
 * art/brand/app_icon.py) into the PNGs the iOS project uses. Chrome draws each SVG; this writes
 * it as an 8-bit RGB PNG with no alpha channel, because App Store Connect rejects an app icon
 * that has one. The launch image goes into all three of the Splash set's files, as the Capacitor
 * template had it.
 *
 * Usage: node tools/appIcon.mjs   (set PUPPETEER_EXECUTABLE_PATH to use a Chrome already
 * installed, as the other headless tools allow)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import puppeteer from "puppeteer";

const ASSETS = "ios/App/App/Assets.xcassets";
const TARGETS = [
  { svg: "art/brand/app-icon.svg", size: 1024, out: [`${ASSETS}/AppIcon.appiconset/AppIcon-512@2x.png`] },
  {
    svg: "art/brand/launch-splash.svg",
    size: 2732,
    out: ["", "-1", "-2"].map((n) => `${ASSETS}/Splash.imageset/splash-2732x2732${n}.png`),
  },
];
/** Under everything, so nothing can come out transparent: the cream of the icon's sky. */
const BACKDROP = "#fff4dc";

/** An 8-bit RGB PNG (colour type 2): signature, IHDR, one IDAT, IEND. */
function encodePng(rgb, width, height) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
});
try {
  const page = await browser.newPage();
  for (const target of TARGETS) {
    const svg = readFileSync(target.svg, "utf8");
    // Drawn into a canvas over the backdrop, and read back as RGB: a screenshot would carry alpha.
    const base64 = await page.evaluate(
      async (text, size, backdrop) => {
        const img = new Image();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const g = canvas.getContext("2d");
        g.fillStyle = backdrop;
        g.fillRect(0, 0, size, size);
        g.drawImage(img, 0, 0, size, size);
        const rgba = g.getImageData(0, 0, size, size).data;
        const rgb = new Uint8Array(size * size * 3);
        for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
          rgb[j] = rgba[i];
          rgb[j + 1] = rgba[i + 1];
          rgb[j + 2] = rgba[i + 2];
        }
        let binary = "";
        for (let i = 0; i < rgb.length; i += 0x8000) binary += String.fromCharCode(...rgb.subarray(i, i + 0x8000));
        return btoa(binary);
      },
      svg,
      target.size,
      BACKDROP,
    );
    const png = encodePng(Buffer.from(base64, "base64"), target.size, target.size);
    for (const out of target.out) writeFileSync(out, png);
    console.log(`${target.svg} -> ${target.out.join(", ")} (${target.size} px, ${(png.length / 1024).toFixed(0)} KB)`);
  }
} finally {
  await browser.close();
}
