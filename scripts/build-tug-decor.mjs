// Génère le décor FIXE du tir à la corde (ciel, montagnes, forêt, collines, rochers) en WebP.
// Seul le décor immobile est « aplati » en image : plateformes, boue, personnages, corde et foulard
// restent des éléments SVG indépendants et animés (src/TugArena.jsx).
//
// Usage (sharp n'est pas une dépendance du site, on l'installe à la volée) :
//   npm i --no-save sharp && node scripts/build-tug-decor.mjs
// Sortie : public/tug/decor.webp (1920×680). Pour retoucher le décor, modifier ce script puis le relancer.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const W = 1920, H = 680;
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../public/tug");

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const r = (a, b) => a + rnd() * (b - a);
const f = (n) => Math.round(n * 10) / 10;

// Montagne stylisée « 3D » : face éclairée à gauche (soleil en haut à gauche), face ombrée à droite, neige
function mountain(x, peak, w, base, c, snow) {
  const L = x - w, R = x + w * r(0.85, 1.15), mid = x + r(-0.12, 0.12) * w;
  let s = `<path d="M${f(L)} ${base} L${f(x)} ${f(peak)} L${f(R)} ${base} Z" fill="${c.dark}"/>`;
  s += `<path d="M${f(L)} ${base} L${f(x)} ${f(peak)} L${f(mid)} ${base} Z" fill="${c.lit}"/>`;
  if (snow) {
    const h = (base - peak) * r(0.22, 0.3), y = peak + h;
    const lx = x - (x - L) * (h / (base - peak)), rx = x + (R - x) * (h / (base - peak));
    const zig = [];
    for (let i = 1; i < 5; i++) zig.push(`${f(rx - (rx - lx) * i / 5)} ${f(y + (i % 2 ? r(6, 16) : r(-6, 2)))}`);
    s += `<path d="M${f(x)} ${f(peak)} L${f(rx)} ${f(y)} L${zig.join(" L")} L${f(lx)} ${f(y)} Z" fill="#eef4fb"/>`;
    s += `<path d="M${f(x)} ${f(peak)} L${f(rx)} ${f(y)} L${f((x + rx) / 2)} ${f(y + 8)} Z" fill="#c9d7ea"/>`;
  }
  return s;
}

// Sapin cartoon en deux tons (côté éclairé / côté ombre), trois étages
function pine(x, y, h, dark, lit) {
  const w = h * 0.36;
  let s = `<rect x="${f(x - h * 0.03)}" y="${f(y - h * 0.12)}" width="${f(h * 0.06)}" height="${f(h * 0.14)}" fill="#5b3b23"/>`;
  for (let k = 0; k < 3; k++) {
    const top = y - h + k * h * 0.26, bot = y - h * 0.08 - (2 - k) * h * 0.22, ww = w * (0.55 + k * 0.25);
    s += `<path d="M${f(x)} ${f(top)} L${f(x + ww)} ${f(bot)} L${f(x - ww)} ${f(bot)} Z" fill="${dark}"/>`;
    s += `<path d="M${f(x)} ${f(top)} L${f(x)} ${f(bot)} L${f(x - ww)} ${f(bot)} Z" fill="${lit}"/>`;
  }
  return s;
}

// Rocher : bloc ombré + facette éclairée + reflet
function rock(x, y, s) {
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">
    <ellipse cx="0" cy="4" rx="62" ry="12" fill="#000" opacity=".18"/>
    <path d="M-58 4 C-62 -22 -40 -48 -8 -52 C24 -56 52 -36 58 -10 C62 4 50 6 0 6 C-40 6 -56 8 -58 4Z" fill="#7d7a76"/>
    <path d="M-50 -6 C-50 -28 -32 -44 -8 -46 C10 -47 22 -40 26 -30 C8 -30 -14 -22 -26 -2Z" fill="#a8a49e"/>
    <path d="M-30 -30 C-22 -38 -10 -41 0 -40" stroke="#d6d2cb" stroke-width="5" stroke-linecap="round" fill="none"/>
    <path d="M58 -10 C62 4 50 6 0 6 C24 -2 44 -12 52 -30 C56 -24 58 -18 58 -10Z" fill="#5d5a57"/>
  </g>`;
}

function bush(x, y, s, c1, c2) {
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">
    <ellipse cx="0" cy="2" rx="58" ry="10" fill="#000" opacity=".15"/>
    <circle cx="-30" cy="-16" r="24" fill="${c1}"/><circle cx="28" cy="-14" r="26" fill="${c1}"/><circle cx="0" cy="-30" r="30" fill="${c1}"/>
    <circle cx="-36" cy="-22" r="13" fill="${c2}"/><circle cx="-8" cy="-42" r="15" fill="${c2}"/><circle cx="18" cy="-28" r="11" fill="${c2}"/>
  </g>`;
}

let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4fa9e8"/><stop offset=".55" stop-color="#93d1f5"/><stop offset="1" stop-color="#d8f1fb"/></linearGradient>
  <radialGradient id="sun"><stop offset="0" stop-color="#fffbe0"/><stop offset=".25" stop-color="#fff3b0" stop-opacity=".9"/><stop offset="1" stop-color="#fff3b0" stop-opacity="0"/></radialGradient>
  <linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d8f1fb" stop-opacity="0"/><stop offset="1" stop-color="#e6f6fc" stop-opacity=".75"/></linearGradient>
  <linearGradient id="hill1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fc65a"/><stop offset="1" stop-color="#5aa63e"/></linearGradient>
  <linearGradient id="meadow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd261"/><stop offset=".5" stop-color="#6cbc45"/><stop offset="1" stop-color="#4f9a33"/></linearGradient>
  <radialGradient id="dirt" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#8a6236"/><stop offset=".7" stop-color="#7a5a35" stop-opacity=".85"/><stop offset="1" stop-color="#6cbc45" stop-opacity="0"/></radialGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#sky)"/>
<circle cx="250" cy="105" r="230" fill="url(#sun)"/>
<circle cx="250" cy="105" r="52" fill="#fffbe6"/>`;

// Montagnes lointaines (bleutées, enneigées)
const far = { lit: "#b9cbe6", dark: "#8ea7cf" };
[[120, 150, 260], [470, 95, 300], [820, 165, 240], [1130, 80, 320], [1480, 140, 280], [1820, 110, 300]]
  .forEach(([x, p, w]) => { svg += mountain(x, p, w, 430, far, true); });
svg += `<rect y="250" width="${W}" height="190" fill="url(#haze)"/>`;
// Montagnes intermédiaires (vert-bleu)
const mid = { lit: "#7fae96", dark: "#5c8c7a" };
[[-20, 250, 220], [330, 230, 260], [700, 270, 230], [1010, 240, 250], [1360, 260, 240], [1690, 225, 260], [2000, 270, 200]]
  .forEach(([x, p, w]) => { svg += mountain(x, p, w, 450, mid, false); });

// Forêt de sapins (trois rangées, de la plus lointaine à la plus proche)
[[395, 46, "#3f7a5a", "#55946e", 26], [418, 62, "#2f6b46", "#3f8a58", 34], [442, 80, "#285f3d", "#37804f", 40]].forEach(([y, h, d, l, step]) => {
  for (let x = -20; x < W + 20; x += step * r(0.7, 1.3)) {
    if (Math.abs(x - 960) < 140 && y > 430) continue;   // trouée derrière la fosse
    svg += pine(x, y + r(-6, 6), h * r(0.8, 1.25), d, l);
  }
});

// Collines puis prairie
svg += `<path d="M0 452 C220 418 420 440 640 432 C860 424 1060 446 1280 436 C1500 426 1720 440 1920 430 L1920 ${H} L0 ${H} Z" fill="url(#hill1)"/>`;
svg += `<path d="M0 470 C300 456 620 474 960 468 C1300 462 1620 474 1920 462 L1920 ${H} L0 ${H} Z" fill="url(#meadow)"/>`;
svg += `<ellipse cx="960" cy="612" rx="300" ry="86" fill="url(#dirt)"/>`;

// Brins d'herbe et fleurs
for (let i = 0; i < 260; i++) {
  const x = r(0, W), y = r(478, H);
  if (Math.abs(x - 960) < 230 && y > 540) continue;
  const h = r(6, 14);
  svg += `<path d="M${f(x)} ${f(y)} l${f(-h * 0.3)} ${f(-h)} M${f(x)} ${f(y)} l${f(h * 0.25)} ${f(-h * 0.9)}" stroke="${rnd() < 0.5 ? "#4b9330" : "#9ad86b"}" stroke-width="2" stroke-linecap="round"/>`;
}
for (let i = 0; i < 46; i++) {
  const x = r(0, W), y = r(486, H - 6);
  if (Math.abs(x - 960) < 240) continue;
  svg += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r(2.5, 4))}" fill="${["#fff7d6", "#ffd84d", "#ff9fb4", "#c8b6ff"][i % 4]}"/>`;
}

// Buissons et rochers (bords de la scène et pieds des plateformes)
svg += bush(60, 486, 1.1, "#3f8a3a", "#5fae4f") + bush(1870, 482, 1.2, "#3f8a3a", "#5fae4f");
svg += bush(560, 478, 0.8, "#468f3d", "#69b556") + bush(1380, 476, 0.85, "#468f3d", "#69b556");
svg += rock(720, 520, 0.9) + rock(1215, 518, 0.75) + rock(40, 672, 1.5) + rock(1880, 676, 1.7) + rock(1720, 470, 0.55) + rock(230, 470, 0.5);
svg += rock(820, 668, 0.55) + rock(1110, 672, 0.6);
svg += `</svg>`;

mkdirSync(OUT, { recursive: true });
const req = createRequire(`${process.cwd()}/`);
const sharp = req("sharp");
const info = await sharp(Buffer.from(svg)).webp({ quality: 82, effort: 6 }).toFile(`${OUT}/decor.webp`);
console.log(`decor.webp ${info.width}×${info.height} — ${Math.round(info.size / 1024)} Ko`);
