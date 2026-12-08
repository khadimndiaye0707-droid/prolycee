import fs from "node:fs"; import { PNG } from "pngjs"; import jsQR from "jsqr";
const png = PNG.sync.read(fs.readFileSync(process.argv[2]));
const r = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
console.log(r ? r.data : "NOQR");
