import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

/**
 * The iOS app's icon and launch image, as tools/appIcon.mjs writes them into the asset catalog.
 * App Store Connect rejects an app icon with an alpha channel, so every file must be plain RGB at
 * its size. The first pixel proves the art is the sunset's, not Capacitor's white template: in a
 * PNG's first row, every filter type stores the first pixel as it is, so it reads without
 * decoding the rest.
 */
const ASSETS = new URL("../ios/App/App/Assets.xcassets/", import.meta.url);
const CREAM = [0xff, 0xf4, 0xdc];

function readPng(path) {
  const data = readFileSync(new URL(path, ASSETS));
  const chunks = [];
  for (let at = 8; at < data.length; ) {
    const length = data.readUInt32BE(at);
    chunks.push({ type: data.toString("latin1", at + 4, at + 8), body: data.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  const ihdr = chunks.find((c) => c.type === "IHDR").body;
  const pixels = inflateSync(Buffer.concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.body)));
  return {
    width: ihdr.readUInt32BE(0),
    height: ihdr.readUInt32BE(4),
    depth: ihdr[8],
    colourType: ihdr[9],
    transparency: chunks.some((c) => c.type === "tRNS"),
    firstPixel: [...pixels.subarray(1, 4)],
  };
}

describe("iOS app icon and launch image", () => {
  it("has a 1024 px app icon in opaque RGB, of the sunset art", () => {
    const contents = JSON.parse(readFileSync(new URL("AppIcon.appiconset/Contents.json", ASSETS), "utf8"));
    expect(contents.images).toEqual([expect.objectContaining({ filename: "AppIcon-512@2x.png", size: "1024x1024" })]);
    const icon = readPng("AppIcon.appiconset/AppIcon-512@2x.png");
    expect(icon).toMatchObject({ width: 1024, height: 1024, depth: 8, colourType: 2, transparency: false });
    expect(icon.firstPixel).toEqual(CREAM);
  });

  it("has every launch image file at 2732 px in opaque RGB, of the same art", () => {
    const contents = JSON.parse(readFileSync(new URL("Splash.imageset/Contents.json", ASSETS), "utf8"));
    const files = contents.images.map((image) => image.filename);
    expect(files).toHaveLength(3);
    for (const file of files) {
      const splash = readPng(`Splash.imageset/${file}`);
      expect(splash, file).toMatchObject({ width: 2732, height: 2732, depth: 8, colourType: 2, transparency: false });
      expect(splash.firstPixel, file).toEqual(CREAM);
    }
  });
});
