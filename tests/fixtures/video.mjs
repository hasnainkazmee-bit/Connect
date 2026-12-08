import { readFile } from "node:fs/promises";

// ISO BMFF permits a free-space box. Keep the fixture tiny in Git while testing
// actual playable MP4s that cross the proxy, database and former video limits.
export async function mp4OfSize(size) {
  const clip = await readFile("tests/fixtures/clip.mp4");
  if (size <= clip.length) return clip;
  const padding = size - clip.length;
  if (padding < 8 || padding > 0xffffffff) throw Error("Invalid MP4 test size");
  const file = Buffer.alloc(size);
  clip.copy(file);
  file.writeUInt32BE(padding, clip.length);
  file.write("free", clip.length + 4, "ascii");
  return file;
}
