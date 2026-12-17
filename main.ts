// World's Worst Alarm Clock: Wake the Cat
// Hands the finished picture to the gate: validates the bundled JPEG
// (whole file, exactly 1024x1024, at most 1 MiB) and writes it out
// as /output/entry.png, which the scorer accepts as PNG or JPEG.

import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BYTES = 1_048_576; // 1 MiB gate cap
const SIDE = 1024;

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "picture.jpg");
const outDir = process.env.OUTPUT_DIR ?? "/output";
const target = join(outDir, "entry.png");

function fail(reason: string): never {
  console.error(`alarm-cat: ${reason}`);
  process.exit(1);
}

// Walk JPEG markers until a Start-Of-Frame segment gives the dimensions.
function jpegSize(buf: Buffer): { width: number; height: number } {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    fail("picture.jpg is not a JPEG (missing SOI marker)");
  }
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) fail(`corrupt JPEG at offset ${i}`);
    const marker = buf[i + 1];
    if (marker === 0xd9) break; // EOI before any frame
    const segLen = buf.readUInt16BE(i + 2);
    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + segLen;
  }
  return fail("no JPEG frame header found");
}

if (!existsSync(source)) fail(`missing ${source}`);
const picture = readFileSync(source);

if (picture.length === 0) fail("picture.jpg is empty");
if (picture.length > MAX_BYTES) {
  fail(`picture.jpg is ${picture.length} bytes, over the ${MAX_BYTES}-byte cap`);
}
if (picture[picture.length - 2] !== 0xff || picture[picture.length - 1] !== 0xd9) {
  fail("picture.jpg is truncated (missing EOI marker)");
}

const { width, height } = jpegSize(picture);
if (width !== SIDE || height !== SIDE) {
  fail(`picture is ${width}x${height}, gate wants ${SIDE}x${SIDE}`);
}

mkdirSync(outDir, { recursive: true });
// Write to a temp file and rename, so an interrupted run can never
// leave a half-written entry.png for the gate to reject; then confirm
// the landed file is byte-for-byte the size we validated.
const staging = join(outDir, ".entry.png.tmp");
writeFileSync(staging, picture);
renameSync(staging, target);
if (statSync(target).size !== picture.length) {
  fail("written entry.png size does not match the validated picture");
}
console.log(`alarm-cat: wrote ${target} (${width}x${height}, ${picture.length} bytes)`);
