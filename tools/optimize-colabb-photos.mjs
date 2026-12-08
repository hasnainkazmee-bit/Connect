import sharp from "sharp";
import {fileURLToPath} from "node:url";
import fs from "node:fs/promises";
const base = new URL("../apps/colabb/public/brand/", import.meta.url);
await fs.mkdir(new URL("optimized/", base), {recursive:true});
for (const name of ["roof", "detail", "planning", "craft"]) {
  for (const width of [480, 960]) {
    const input = await fs.readFile(new URL(`${name}.webp`, base));
    await sharp(input).resize({width, withoutEnlargement:true}).webp({quality:76}).toFile(fileURLToPath(new URL(`optimized/${name}-${width}.webp`, base)));
    await sharp(input).resize({width, withoutEnlargement:true}).avif({quality:48, effort:5}).toFile(fileURLToPath(new URL(`optimized/${name}-${width}.avif`, base)));
  }
}
