/* eslint-disable react-refresh/only-export-components */
// ── TIR À LA CORDE V2 — arène cartoon « 3D » en calques indépendants ──
// Décor fixe (WebP) · plateformes · fosse de boue · 2 × 3 personnages animés · corde mobile ·
// foulard central · particules (poussière, éclaboussures) · interface des scores (HTML).
// Tout est en SVG + CSS (aucune bibliothèque) : animations GPU-friendly, fluides sur les PC du lycée.
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import "./TugArena.css";

export const TEAMS = {
  A: { name: "Équipe Bleue", short: "BLEUE", color: "#2563eb", dot: "🔵" },
  B: { name: "Équipe Rouge", short: "ROUGE", color: "#e11d48", dot: "🔴" },
};

// ── Géométrie de la scène (unités du viewBox 1920 × 680) ──
const VB_W = 1920, VB_H = 680;
const FLOOR = 515;                  // niveau des pieds sur les plateformes
const ROPE_Y = 368;                 // hauteur des mains
const MAX_SHIFT = 180;              // décalage maximal : le premier de l'équipe perdante arrive au bord de la fosse
const PIT = { cx: 960, cy: 590, rx: 172, ry: 50 };
const TEAM_X = { A: [630, 450, 270], B: [1290, 1470, 1650] };   // [devant, milieu, derrière]
const FALL_X = { A: [1060, 960, 860], B: [860, 960, 1060] };    // points de chute dans la boue
const FALL_Y = 108;                 // enfoncement dans la boue (jusqu'à la taille)

const PALETTE = {
  A: { light: "#6aa6ff", base: "#2563eb", dark: "#1e3a8a", pants: "#1e3a8a", pantsLight: "#3654b0", trim: "#93c5fd" },
  B: { light: "#ff8aa0", base: "#e11d48", dark: "#881337", pants: "#7f1d1d", pantsLight: "#a33232", trim: "#fecdd3" },
};
const KIDS = {
  A: [{ skin: "#f2c9a1", hair: "#3b2414", style: 0 }, { skin: "#8a5636", hair: "#1b1210", style: 2 }, { skin: "#d9a273", hair: "#6b3d1e", style: 1 }],
  B: [{ skin: "#c98e62", hair: "#1b1210", style: 1 }, { skin: "#f2d0b0", hair: "#b5651d", style: 2 }, { skin: "#6e4128", hair: "#140d0a", style: 0 }],
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function shade(hex, k) {   // k < 0 assombrit, k > 0 éclaircit
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
  return `#${c.map((v) => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k).toString(16).padStart(2, "0")).join("")}`;
}

// Expressions : visage « effort » par défaut, puis choc, joie, étourdi
const FACE = { idle: "effort", pull: "effort", super: "effort", clash: "effort", drag: "shock", stumble: "shock", teeter: "shock", fall: "dizzy", dance: "happy", draw: "shock" };

// ── Personnage (orienté vers la droite, pieds en 0,0) ──
// pass = "body" : tout sauf le bras avant ; pass = "hands" : bras avant + poing, dessiné PAR-DESSUS la corde.
function Shoe({ x, y, sole }) {
  return <g>
    <path d={`M${x - 17} ${y + 3} q0 -15 14 -15 h9 q17 2 19 15 z`} fill="#f8fafc" stroke="#94a3b8" strokeWidth="2.5" />
    <rect x={x - 18} y={y + 1} width="38" height="7" rx="3.5" fill={sole} />
  </g>;
}

function Hair({ style, color, team }) {
  const c = color, hi = shade(color, 0.25);
  if (style === 0) return <g>   {/* cheveux bouclés */}
    {[[-22, -66, 20], [-2, -78, 21], [20, -74, 17], [-36, -46, 17], [36, -64, 12], [-30, -28, 11]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill={c} />)}
    <circle cx="-8" cy="-84" r="8" fill={hi} opacity=".55" />
  </g>;
  if (style === 1) return <g>   {/* casquette de cheveux + élastique (queue dessinée derrière la tête) */}
    <path d="M-42 -34 C-46 -84 30 -100 48 -52 C30 -68 4 -72 -18 -58 C-30 -50 -38 -42 -42 -34Z" fill={c} />
    <path d="M-24 -74 C-10 -82 10 -84 24 -78" stroke={hi} strokeWidth="4" fill="none" strokeLinecap="round" opacity=".6" />
    <circle cx="-38" cy="-60" r="6" fill={PALETTE[team].base} />
  </g>;
  return <g>   {/* cheveux courts + bandeau d'équipe */}
    <path d="M-42 -36 C-44 -80 26 -96 46 -58 C28 -70 0 -72 -24 -62 C-34 -56 -40 -46 -42 -36Z" fill={c} />
    <path d="M-40 -50 C-10 -66 20 -68 46 -60" stroke={PALETTE[team].base} strokeWidth="10" fill="none" strokeLinecap="round" />
    <path d="M-40 -53 C-10 -69 20 -71 46 -63" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" opacity=".7" />
  </g>;
}

function Face() {
  const ink = "#1f1308";
  return <g className="ta-face">
    <g className="f-effort">
      <path d="M11 -59 L27 -52 M32 -53 L47 -59" stroke={ink} strokeWidth="4.5" strokeLinecap="round" />
      <ellipse cx="20" cy="-46" rx="5.5" ry="3.5" fill="#fff" /><circle cx="22" cy="-46" r="2.6" fill={ink} />
      <ellipse cx="39" cy="-46" rx="5.5" ry="3.5" fill="#fff" /><circle cx="41" cy="-46" r="2.6" fill={ink} />
      <rect x="22" y="-30" width="24" height="12" rx="4" fill="#fff" stroke={ink} strokeWidth="2.5" />
      <path d="M22 -24 H46 M30 -30 V-18 M38 -30 V-18" stroke={ink} strokeWidth="1.6" />
    </g>
    <g className="f-shock">
      <path d="M12 -64 q8 -6 15 -1 M33 -64 q8 -5 14 1" stroke={ink} strokeWidth="4" fill="none" strokeLinecap="round" />
      <circle cx="20" cy="-48" r="7.5" fill="#fff" stroke={ink} strokeWidth="1.5" /><circle cx="22" cy="-48" r="2.6" fill={ink} />
      <circle cx="39" cy="-48" r="7.5" fill="#fff" stroke={ink} strokeWidth="1.5" /><circle cx="41" cy="-48" r="2.6" fill={ink} />
      <ellipse cx="34" cy="-23" rx="7" ry="9" fill="#5b1414" /><ellipse cx="34" cy="-18" rx="4.5" ry="3" fill="#f87171" />
    </g>
    <g className="f-happy">
      <path d="M13 -62 q7 -5 14 -1 M33 -63 q7 -4 13 1" stroke={ink} strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M14 -45 q6 -9 12 0 M33 -45 q6 -9 12 0" stroke={ink} strokeWidth="4.5" fill="none" strokeLinecap="round" />
      <path d="M20 -31 q15 20 30 0 z" fill="#5b1414" /><path d="M27 -23 q8 6 15 0 q-7 -4 -15 0z" fill="#f87171" />
    </g>
    <g className="f-dizzy">
      <path d="M15 -52 l10 10 M25 -52 l-10 10 M34 -52 l10 10 M44 -52 l-10 10" stroke={ink} strokeWidth="4" strokeLinecap="round" />
      <path d="M22 -22 q4 -6 8 0 t8 0 t8 0" stroke={ink} strokeWidth="3.5" fill="none" strokeLinecap="round" />
    </g>
  </g>;
}

const Kid = memo(function Kid({ team, i, pass }) {
  const k = KIDS[team][i], P = PALETTE[team];
  const skinDark = shade(k.skin, -0.18);
  const backArm = <g transform="translate(-2 -170)"><g className="ta-arms">
    <path d="M0 0 Q26 24 60 30" stroke={skinDark} strokeWidth="17" fill="none" strokeLinecap="round" />
    <circle cx="2" cy="4" r="14" fill={P.dark} />
    <circle cx="60" cy="30" r="11" fill={skinDark} />
  </g></g>;
  const frontArm = <g transform="translate(8 -166)"><g className="ta-arms">
    <path d="M0 0 Q30 26 62 34" stroke={k.skin} strokeWidth="18" fill="none" strokeLinecap="round" />
    <path d="M2 -2 Q28 20 56 28" stroke={shade(k.skin, 0.22)} strokeWidth="5" fill="none" strokeLinecap="round" opacity=".6" />
    <circle cx="3" cy="3" r="15" fill={P.base} /><circle cx="-1" cy="-1" r="7" fill={P.light} opacity=".6" />
    <circle cx="62" cy="34" r="12.5" fill={k.skin} stroke={skinDark} strokeWidth="2" />
    <path d="M57 28 q6 -2 10 3" stroke={skinDark} strokeWidth="2" fill="none" />
  </g></g>;

  if (pass === "hands") return <g className="ta-body">{frontArm}</g>;

  return <g className="ta-body">
    {/* jambes (pivot à la hanche) */}
    <g transform="translate(0 -98)">
      <g className="ta-leg ta-leg-b">
        <path d="M0 0 L-20 50 L-38 94" stroke={shade(P.pants, -0.25)} strokeWidth="30" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Shoe x={-36} y={96} sole={P.dark} />
      </g>
      <g className="ta-leg ta-leg-f">
        <path d="M0 0 L28 44 L46 94" stroke={P.pants} strokeWidth="30" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M-6 2 L20 42 L36 86" stroke={P.pantsLight} strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity=".8" />
        <Shoe x={50} y={96} sole={P.dark} />
      </g>
    </g>
    {backArm}
    {/* buste en volume : dégradé + bande latérale + numéro */}
    <g transform="translate(0 -98)">
      <path d="M-33 8 C-38 -30 -40 -60 -31 -76 C-20 -92 22 -94 33 -78 C42 -60 40 -30 35 8 Z" fill={`url(#ta-j${team})`} />
      <path d="M-33 8 C-38 -30 -40 -60 -31 -76 L-22 -80 C-28 -56 -28 -24 -24 8Z" fill={P.dark} opacity=".35" />
      <path d="M-4 -90 L8 -74 L20 -90" stroke="#fff" strokeWidth="4" fill="none" strokeLinejoin="round" />
      <path d="M26 -74 C32 -50 32 -20 28 6" stroke={P.trim} strokeWidth="5" fill="none" strokeLinecap="round" />
      <text x={team === "B" ? -4 : 4} y="-30" transform={team === "B" ? "scale(-1 1)" : undefined} textAnchor="middle" fontSize="30" fontWeight="900" fill="#fff" fontFamily="system-ui, sans-serif" opacity=".92">{i + 1}</text>
      <rect x="-35" y="-2" width="71" height="12" rx="6" fill={P.dark} />
      <g className="ta-mud"><ellipse cx="-8" cy="-40" rx="16" ry="11" fill="#5b3a1c" /><ellipse cx="18" cy="-60" rx="9" ry="7" fill="#6b4524" /><circle cx="-20" cy="-14" r="7" fill="#5b3a1c" /></g>
    </g>
    {/* tête (pivot au cou) */}
    <g transform="translate(6 -176)"><g className="ta-head">
      <rect x="-9" y="-10" width="18" height="14" rx="5" fill={skinDark} />
      {k.style === 1 && <path d="M-34 -58 C-70 -60 -84 -26 -66 -6 C-62 -24 -52 -40 -36 -44Z" fill={k.hair} />}
      <circle cx="4" cy="-40" r="44" fill={`url(#ta-s${team}${i})`} />
      <ellipse cx="-17" cy="-36" rx="8" ry="11" fill={skinDark} />
      <ellipse cx="48" cy="-36" rx="5" ry="6.5" fill={skinDark} />
      <ellipse cx="24" cy="-27" rx="7" ry="4.5" fill="#f87171" opacity=".35" className="ta-blush" />
      <Hair style={k.style} color={k.hair} team={team} />
      <Face />
      <path className="ta-sweat" d="M-30 -70 q-7 11 0 15 q7 -4 0 -15z" fill="#bfe8ff" stroke="#60a5fa" strokeWidth="1.5" />
      <g className="ta-mud"><ellipse cx="30" cy="-12" rx="13" ry="8" fill="#5b3a1c" /><circle cx="-4" cy="-70" r="8" fill="#6b4524" /><ellipse cx="14" cy="-58" rx="6" ry="4" fill="#5b3a1c" /></g>
    </g></g>
  </g>;
});

// Un membre d'équipe : position fixe, puis groupe animé (chute, saut…) ; l'équipe rouge est en miroir.
function Member({ team, i, pass, fall }) {
  const x = TEAM_X[team][i];
  const style = { "--i": i, "--fx": `${fall?.dx ?? 0}px`, "--fy": `${FALL_Y}px` };
  return <g transform={`translate(${x} ${FLOOR})`}>
    <g transform={team === "B" ? "scale(-1 1)" : undefined}>
      {pass === "body" && <ellipse className="ta-shadow" cx="4" cy="2" rx="56" ry="11" fill="#000" opacity=".25" style={style} />}
      <g className="ta-char" style={style}>
        {pass === "body" && <g className="ta-dust">
          {[[-44, -6, 12], [-26, -14, 9], [-60, -12, 8]].map(([cx, cy, r], j) => <circle key={j} cx={cx} cy={cy} r={r} fill="#d6c4a2" />)}
        </g>}
        <Kid team={team} i={i} pass={pass} />
      </g>
    </g>
  </g>;
}

function Platform({ side }) {
  const P = PALETTE[side];
  const L = side === "A";
  const top = L ? "-40,492 790,492 806,540 -40,540" : "1130,492 1960,492 1960,540 1114,540";
  const sideFace = L ? "790,492 806,540 806,632 790,596" : "1130,492 1114,540 1114,632 1130,596";
  const x0 = L ? -40 : 1114, w = L ? 846 : 846;
  const seams = Array.from({ length: 12 }, (_, k) => x0 + 70 * (k + 1)).filter((x) => x < x0 + w - 10);
  return <g>
    <rect x={x0} y="628" width={w} height="22" fill="#000" opacity=".18" />
    <polygon points={top} fill="url(#ta-wood-top)" />
    {[504, 516, 528].map((y) => <line key={y} x1={L ? -40 : 1124} y1={y} x2={L ? 796 : 1960} y2={y} stroke="#9b6a36" strokeWidth="2" opacity=".6" />)}
    <line x1={L ? -40 : 1114} y1="540" x2={L ? 806 : 1960} y2="540" stroke="#f2c58e" strokeWidth="4" />
    <rect x={x0} y="542" width={w} height="90" fill="url(#ta-wood-front)" />
    {seams.map((x) => <line key={x} x1={x} y1="542" x2={x} y2="632" stroke="#4a2c12" strokeWidth="3" opacity=".55" />)}
    <rect x={x0} y="552" width={w} height="22" fill={P.base} />
    <rect x={x0} y="552" width={w} height="22" fill="url(#ta-stripes)" />
    <rect x={x0} y="552" width={w} height="5" fill="#fff" opacity=".35" />
    <polygon points={sideFace} fill="#5a371a" />
    {/* ligne blanche de bord de plateforme */}
    <line x1={L ? 770 : 1150} y1="494" x2={L ? 786 : 1134} y2="538" stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity=".85" />
  </g>;
}

function Trophy({ x }) {
  return <g transform={`translate(${x} 196) scale(.72)`}><g className="ta-trophy">
    <g className="ta-rays">{Array.from({ length: 12 }, (_, k) => <rect key={k} x="-5" y="-150" width="10" height="70" rx="5" fill="#fde68a" opacity=".55" transform={`rotate(${k * 30})`} />)}</g>
    <path d="M-62 -58 C-100 -58 -96 -4 -42 -2 M62 -58 C100 -58 96 -4 42 -2" stroke="url(#ta-gold)" strokeWidth="13" fill="none" />
    <path d="M-60 -74 H60 C60 -10 34 18 0 22 C-34 18 -60 -10 -60 -74Z" fill="url(#ta-gold)" stroke="#a16207" strokeWidth="3" />
    <path d="M-40 -66 C-40 -30 -28 -6 -12 4" stroke="#fff7cc" strokeWidth="8" fill="none" strokeLinecap="round" opacity=".7" />
    <rect x="-12" y="20" width="24" height="28" fill="url(#ta-gold)" />
    <rect x="-44" y="46" width="88" height="22" rx="5" fill="#7c4a12" /><rect x="-30" y="51" width="60" height="10" rx="3" fill="#facc15" />
    <path d="M0 -58 l7 14 15 2 -11 11 3 15 -14 -7 -14 7 3 -15 -11 -11 15 -2z" fill="#fff7cc" />
  </g></g>;
}

// Éclaboussures de boue (une gerbe par personnage qui tombe)
function Splash({ x, delay }) {
  const drops = Array.from({ length: 12 }, (_, k) => {
    const a = Math.PI * (0.08 + (0.84 * k) / 11), sp = 70 + ((k * 37) % 50);
    return { dx: Math.round(Math.cos(a) * sp * 1.4), dy: -Math.round(Math.sin(a) * sp * 1.3), r: 5 + (k % 4) * 2.5 };
  });
  return <g transform={`translate(${x} ${PIT.cy - 4})`} style={{ "--d": `${delay}s` }}>
    <ellipse className="ta-ring" cx="0" cy="0" rx="60" ry="14" fill="none" stroke="#3d2410" strokeWidth="6" />
    {drops.map((d, k) => <circle key={k} className="ta-drop" r={d.r} fill={k % 3 ? "#5b3a1c" : "#7a5230"} style={{ "--dx": `${d.dx}px`, "--dy": `${d.dy}px` }} />)}
  </g>;
}

const BITS = Array.from({ length: 24 }, (_, i) => {
  const rnd = (k) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  return { l: Math.round(rnd(1) * 100), d: (rnd(2) * 1.6).toFixed(2), t: (2.4 + rnd(3) * 2).toFixed(2), c: ["#facc15", "#2563eb", "#e11d48", "#16a34a", "#fff"][i % 5], r: Math.round(rnd(4) * 360) };
});
export function Confetti() {
  return <div className="nb-confetti" aria-hidden="true">
    {BITS.map((b, i) => <i key={i} style={{ left: `${b.l}%`, background: b.c, animationDelay: `${b.d}s`, animationDuration: `${b.t}s`, transform: `rotate(${b.r}deg)` }} />)}
  </div>;
}

const BANNER = {
  super: (n) => `⚡ SUPER-TIR ${n} !`,
  clash: () => "💥 TENSION MAXIMALE !",
  pull: (n) => `💪 ${n} TIRE !`,
};

// Actions par équipe, d'après le moment en cours (tugMoment) et l'issue (tugOutcome)
function teamActs(moment, live, outcome, t) {
  if (outcome?.winner) return { [outcome.winner]: "dance", [outcome.loser]: "fall" };
  if (outcome?.draw) return { A: "draw", B: "draw" };
  const near = Math.abs(t) >= 0.75 ? (t > 0 ? "B" : "A") : null;   // l'équipe au bord de la fosse vacille
  const base = { A: near === "A" ? "teeter" : "idle", B: near === "B" ? "teeter" : "idle" };
  if (!live || !moment) return base;
  const { kind, team, stumble } = moment;
  const other = team === "A" ? "B" : "A";
  if (kind === "clash") return { A: "clash", B: "clash" };
  if (kind === "super") return { [team]: "super", [other]: "stumble" };
  if (kind === "pull") return { [team]: "pull", [other]: stumble ? "stumble" : "drag" };
  return base;
}

// ════════════════════════════════════════════════════════════════
//  Arène — pos > 0 : l'équipe bleue (gauche) gagne du terrain et attire le foulard à gauche.
//  Props optionnelles : moment (tugMoment), outcome (tugOutcome), scores {A,B}, names {A,B}, info, timer,
//  confetti (false si l'écran appelant gère ses propres confettis),
//  replay (rejoue le dernier moment au montage : écran élève qui n'apparaît qu'à la correction).
// ════════════════════════════════════════════════════════════════
export function Rope({ pos = 0, max = 3, big, moment, outcome, scores, names, info, timer, replay, confetti = true }) {
  const t = clamp(max ? pos / max : 0, -1, 1);
  const shift = -t * MAX_SHIFT;
  const key = moment?.key ?? "start";
  const [seen, setSeen] = useState(replay ? null : key);   // à l'ouverture, on ne rejoue le dernier moment que si replay
  const live = !!moment && key !== seen;
  useEffect(() => {
    if (!live) return;
    const id = setTimeout(() => setSeen(key), 1900);
    return () => clearTimeout(id);
  }, [live, key]);

  const acts = teamActs(moment, live, outcome, t);
  // Nouveau moment : on relance les animations des équipes sans recréer les 12 personnages (plus léger)
  const svgRef = useRef(null);
  const actSig = `${acts.A}|${acts.B}|${key}`;
  useLayoutEffect(() => {
    svgRef.current?.querySelectorAll(".ta-team").forEach((el) => {
      if (typeof el.getAnimations !== "function") return;
      el.getAnimations({ subtree: true }).forEach((a) => { a.cancel(); a.play(); });
    });
  }, [actSig]);
  const nm = { A: names?.A || TEAMS.A.name, B: names?.B || TEAMS.B.name };
  const kind = outcome ? "outcome" : live ? moment.kind : "idle";
  const lead = pos === 0 ? null : pos > 0 ? "A" : "B";
  const fallOf = (team, i) => {
    if (acts[team] !== "fall") return null;
    const wx = TEAM_X[team][i] + shift, target = FALL_X[team][i];
    return { dx: Math.round(team === "A" ? target - wx : wx - target) };
  };
  const sag = kind === "clash" ? 1 : 16;
  const ropeD = `M150 ${ROPE_Y} Q960 ${ROPE_Y + sag * 2} 1770 ${ROPE_Y}`;
  const order = [2, 1, 0];   // de l'arrière vers l'avant
  const banner = live && !outcome && BANNER[moment.kind]?.(nm[moment.team]?.toUpperCase() || "");
  const ariaLabel = outcome?.winner ? `${nm[outcome.winner]} gagne, ${nm[outcome.loser]} tombe dans la boue`
    : outcome?.draw ? "Égalité" : lead ? `La corde est du côté de l'${nm[lead]}` : "Corde au centre";

  return (
    <div className={`ta-scene${big ? " ta-big" : ""}`} data-kind={kind} role="img" aria-label={ariaLabel}>
      <svg ref={svgRef} className="ta-svg" viewBox={`0 0 ${VB_W} ${VB_H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          {["A", "B"].map((tm) => <linearGradient key={tm} id={`ta-j${tm}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={PALETTE[tm].light} /><stop offset=".45" stopColor={PALETTE[tm].base} /><stop offset="1" stopColor={PALETTE[tm].dark} />
          </linearGradient>)}
          {["A", "B"].flatMap((tm) => KIDS[tm].map((k, i) => <radialGradient key={tm + i} id={`ta-s${tm}${i}`} cx=".38" cy=".32" r=".75">
            <stop offset="0" stopColor={shade(k.skin, 0.28)} /><stop offset=".55" stopColor={k.skin} /><stop offset="1" stopColor={shade(k.skin, -0.22)} />
          </radialGradient>))}
          <linearGradient id="ta-wood-top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d9a466" /><stop offset="1" stopColor="#b9834a" /></linearGradient>
          <linearGradient id="ta-wood-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#94622f" /><stop offset="1" stopColor="#5e3a1a" /></linearGradient>
          <pattern id="ta-stripes" width="28" height="22" patternUnits="userSpaceOnUse" patternTransform="skewX(-30)"><rect width="10" height="22" fill="#fff" opacity=".28" /></pattern>
          <radialGradient id="ta-mudg" gradientUnits="userSpaceOnUse" cx={PIT.cx} cy={PIT.cy - 8} r={PIT.rx} gradientTransform={`translate(${PIT.cx} ${PIT.cy}) scale(1 .32) translate(${-PIT.cx} ${-PIT.cy})`}>
            <stop offset="0" stopColor="#8a5c33" /><stop offset=".7" stopColor="#5e3b1b" /><stop offset="1" stopColor="#3f2610" />
          </radialGradient>
          <linearGradient id="ta-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff1a8" /><stop offset=".45" stopColor="#facc15" /><stop offset="1" stopColor="#b7791f" /></linearGradient>
          <radialGradient id="ta-auraA"><stop offset="0" stopColor="#60a5fa" stopOpacity=".75" /><stop offset="1" stopColor="#60a5fa" stopOpacity="0" /></radialGradient>
          <radialGradient id="ta-auraB"><stop offset="0" stopColor="#fb7185" stopOpacity=".75" /><stop offset="1" stopColor="#fb7185" stopOpacity="0" /></radialGradient>
          <clipPath id="ta-lipclip"><rect x="806" y="0" width="308" height={VB_H} /></clipPath>
        </defs>

        {/* 1. Décor fixe (WebP) + nuages */}
        <rect width={VB_W} height={VB_H} fill="#93d1f5" />
        <image href="/tug/decor.webp" width={VB_W} height={VB_H} preserveAspectRatio="xMidYMid slice" />
        <g className="ta-clouds">
          {[[520, 70, 1], [1080, 120, 0.8], [1580, 60, 1.15]].map(([x, y, s], k) => <g key={k} transform={`translate(${x} ${y}) scale(${s})`}><g className="ta-cloud" style={{ "--k": k }}>
            <ellipse cx="0" cy="10" rx="80" ry="24" fill="#fff" opacity=".95" /><circle cx="-30" cy="0" r="28" fill="#fff" /><circle cx="14" cy="-12" r="36" fill="#fff" /><circle cx="48" cy="4" r="24" fill="#fff" />
            <ellipse cx="0" cy="24" rx="70" ry="9" fill="#d6ecfa" />
          </g></g>)}
        </g>

        {/* 2. Fosse de boue (fond) */}
        <ellipse cx={PIT.cx} cy={PIT.cy + 6} rx={PIT.rx + 22} ry={PIT.ry + 16} fill="#4b2f16" />
        <ellipse cx={PIT.cx} cy={PIT.cy} rx={PIT.rx} ry={PIT.ry} fill="url(#ta-mudg)" />
        <ellipse cx={PIT.cx - 52} cy={PIT.cy - 18} rx="52" ry="8" fill="#fff" opacity=".18" />
        <g className="ta-bubbles">{[[920, 598, 0], [1012, 586, 1], [972, 608, 2], [880, 584, 3]].map(([x, y, k]) => <circle key={k} className="ta-bubble" cx={x} cy={y} r="7" fill="#8a5c33" stroke="#a87445" strokeWidth="2" style={{ "--k": k }} />)}</g>

        {/* 3. Plateformes */}
        <Platform side="A" />
        <Platform side="B" />

        {/* piquet central (repère du milieu) */}
        <g><rect x="953" y="440" width="14" height="160" rx="4" fill="#7a4a1f" /><rect x="953" y="440" width="5" height="160" fill="#a46b35" /><path d="M946 440 h28 l-14 -22z" fill="#fff" stroke="#111" strokeWidth="3" /></g>

        {/* 4. Calque mobile : équipes + corde + foulard (+ trophée) */}
        <g className="ta-mover" style={{ transform: `translateX(${shift.toFixed(1)}px)` }}>
          {outcome?.winner && <Trophy x={TEAM_X[outcome.winner][1]} />}
          {["A", "B"].map((tm) => <g key={tm} className="ta-team" data-team={tm} data-act={acts[tm]} data-face={FACE[acts[tm]]}>
            <ellipse className="ta-aura" cx={TEAM_X[tm][1]} cy="420" rx="330" ry="170" fill={`url(#ta-aura${tm})`} />
            <g className="ta-speed">{[0, 1, 2, 3].map((k) => <rect key={k} x={tm === "A" ? TEAM_X.A[2] - 140 : TEAM_X.B[0]} y={290 + k * 48} width="420" height="7" rx="3.5" fill="#fff" opacity=".8" style={{ "--k": k }} />)}</g>
            <g>{order.map((i) => <Member key={i} team={tm} i={i} pass="body" fall={fallOf(tm, i)} />)}</g>
          </g>)}

          <g className="ta-rope" data-act={kind === "clash" ? "clash" : undefined} data-out={outcome ? "1" : undefined}>
            <path d={ropeD} stroke="#5c3510" strokeWidth="15" fill="none" strokeLinecap="round" />
            <path d={ropeD} stroke="#c58b45" strokeWidth="9" fill="none" strokeLinecap="round" />
            <path d={ropeD} stroke="#f0c487" strokeWidth="4" strokeDasharray="10 12" fill="none" />
            <path d={ropeD} stroke="#5c3510" strokeWidth="2.5" strokeDasharray="3 19" strokeDashoffset="6" fill="none" />
            {/* foulard central */}
            <g transform={`translate(960 ${ROPE_Y + sag})`}><g className="ta-scarf">
              <path className="ta-tail" d="M-4 4 C-16 30 -2 52 -18 82 L-2 84 C6 56 -4 34 6 6Z" fill="#facc15" stroke="#a16207" strokeWidth="2.5" />
              <path className="ta-tail ta-tail2" d="M4 4 C18 28 12 50 26 76 L40 70 C24 48 26 26 12 2Z" fill="#fde047" stroke="#a16207" strokeWidth="2.5" />
              <circle r="13" fill="#facc15" stroke="#a16207" strokeWidth="3" /><path d="M-6 -4 q6 -6 12 0" stroke="#fff7cc" strokeWidth="3" fill="none" />
            </g></g>
          </g>

          {/* bras avant + poings par-dessus la corde (mêmes animations que le corps) */}
          {["A", "B"].map((tm) => <g key={tm} className="ta-team" data-team={tm} data-act={acts[tm]}>
            <g>{order.map((i) => <Member key={i} team={tm} i={i} pass="hands" fall={fallOf(tm, i)} />)}</g>
          </g>)}

        </g>

        {/* 5. Bord avant de la fosse : les personnages tombés s'enfoncent dans la boue */}
        <g clipPath="url(#ta-lipclip)">
          <path d={`M${PIT.cx - PIT.rx - 22} ${PIT.cy - 4} A${PIT.rx + 22} ${PIT.ry + 16} 0 0 0 ${PIT.cx + PIT.rx + 22} ${PIT.cy - 4} Z`} fill="#4b2f16" />
          <path d={`M${PIT.cx - PIT.rx} ${PIT.cy - 6} A${PIT.rx} ${PIT.ry} 0 0 0 ${PIT.cx + PIT.rx} ${PIT.cy - 6} Z`} fill="url(#ta-mudg)" />
          <path d={`M${PIT.cx - PIT.rx + 30} ${PIT.cy - 6} Q${PIT.cx} ${PIT.cy + 4} ${PIT.cx + PIT.rx - 30} ${PIT.cy - 6}`} stroke="#3a220c" strokeWidth="3" fill="none" opacity=".5" />
        </g>

        {/* 6. Particules : éclaboussures de la chute */}
        {outcome?.loser && <g key={`splash${outcome.loser}`}>{[0, 1, 2].map((i) => <Splash key={i} x={FALL_X[outcome.loser][i]} delay={1.05 + i * 0.18} />)}</g>}
      </svg>

      {/* 7. Interface des scores */}
      <div className="ta-hud">
        {["A", "B"].map((tm) => <div key={tm} className={`ta-card ta-card-${tm}`} data-lead={lead === tm || undefined}>
          <span className="ta-card-name">{nm[tm]}</span>
          {scores && <b className="ta-card-score num">{scores[tm]}</b>}
          {moment?.team === tm && moment.streak >= 2 && <span className="ta-streak" aria-label={`${moment.streak} questions gagnées d'affilée`}>🔥×{moment.streak}</span>}
        </div>)}
        <div className="ta-mid">
          {info && <div className="ta-info">{info}</div>}
          <div className="ta-meter" aria-hidden="true"><span className="ta-meter-a" /><span className="ta-meter-b" /><i style={{ left: `${(50 - t * 50).toFixed(1)}%` }} /></div>
          {timer != null && <div className="ta-timer num" data-low={timer <= 5 || undefined}>{timer}</div>}
        </div>
      </div>
      {banner && <div key={key} className="ta-banner" data-kind={moment.kind} data-team={moment.team || undefined}>{banner}</div>}
      {outcome?.winner && <div className="ta-banner ta-banner-win" data-team={outcome.winner}>🏆 {nm[outcome.winner].toUpperCase()} GAGNE !</div>}
      {outcome?.draw && <div className="ta-banner ta-banner-win">🤝 ÉGALITÉ !</div>}
      {outcome?.winner && confetti && <Confetti />}
    </div>
  );
}
