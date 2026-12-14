// ── TIR À LA CORDE — logique pure (sans React, sans Supabase), testée par node --test ──
// Position de la corde : bonnes réponses de l'équipe A (par élève) moins celles de l'équipe B.
// L'historique par question sert aux animations : tension, super-tir, perte d'équilibre, chute.

export const SUPER_STREAK = 3;     // questions gagnées d'affilée pour déclencher le super-tir
const EPS = 1e-9;

// Écart de bonnes réponses (par élève) qui fait gagner
export const tugMax = (n) => Math.max(3, Math.round((n || 10) * 0.4));

// Quel moment animer, d'après la DERNIÈRE question corrigée.
// kind : idle (personne ne marque) · pull (une équipe tire) · clash (les deux marquent : tension) · super (3e victoire d'affilée)
// team : équipe qui gagne la question · stumble : équipe qui perd l'équilibre (0 bonne réponse face à une équipe qui marque)
export function tugMoment(history) {
  if (!history || history.length === 0) return { key: "start", kind: "idle", team: null, stumble: null, streak: 0, gain: 0 };
  const last = history[history.length - 1];
  const sign = (h) => (h.delta > EPS ? "A" : h.delta < -EPS ? "B" : null);
  const team = sign(last);
  let streak = 0;
  if (team) for (let i = history.length - 1; i >= 0 && sign(history[i]) === team; i--) streak++;
  const both = last.okA > 0 && last.okB > 0;
  const other = team === "A" ? "B" : team === "B" ? "A" : null;
  const stumble = team && (team === "A" ? last.okB : last.okA) === 0 ? other : null;
  const kind = team && streak >= SUPER_STREAK ? "super" : both ? "clash" : team ? "pull" : "idle";
  return { key: `${last.q}:${last.okA}:${last.okB}`, kind, team, stumble: kind === "super" ? other : stumble, streak, gain: Math.abs(last.delta) };
}

// État complet à partir des joueurs (avec équipe) et des réponses corrigées
export function tugState(players, answers, max) {
  const size = { A: players.filter((p) => p.team === "A").length, B: players.filter((p) => p.team === "B").length };
  const team = Object.fromEntries(players.map((p) => [p.id, p.team]));
  const byQ = new Map();
  answers.forEach((a) => {
    const t = team[a.player_id];
    if (a.correct == null || !t) return;
    const o = byQ.get(a.q_index) || { A: 0, B: 0 };
    if (a.correct) o[t] += 1;
    byQ.set(a.q_index, o);
  });
  const history = [...byQ.entries()].sort((x, y) => x[0] - y[0]).map(([q, o]) => {
    const a = size.A ? o.A / size.A : 0, b = size.B ? o.B / size.B : 0;
    return { q, okA: o.A, okB: o.B, a, b, delta: a - b };
  });
  const raw = history.reduce((s, h) => s + h.delta, 0);
  const tot = { A: history.reduce((s, h) => s + h.okA, 0), B: history.reduce((s, h) => s + h.okB, 0) };
  return {
    raw, max, pos: Math.max(-max, Math.min(max, raw)), size, tot, history,
    moment: tugMoment(history),
    won: Math.abs(raw) >= max /* même règle que le serveur (_tug_won) */, leader: raw > EPS ? "A" : raw < -EPS ? "B" : null,
  };
}

// Issue affichée par l'arène : chute du perdant + célébration du gagnant
export function tugOutcome({ finished, won, leader }) {
  if (!finished && !won) return null;
  if (!leader) return finished ? { draw: true } : null;
  return { winner: leader, loser: leader === "A" ? "B" : "A" };
}

// Texte court décrivant le moment (fil d'actualité de l'écran prof)
export function momentText(m, names) {
  const n = (t) => names?.[t] || (t === "A" ? "L'équipe bleue" : "L'équipe rouge");
  if (!m || m.kind === "idle") return m?.key === "start" ? "Prêts… tirez !" : "Personne ne marque : la corde ne bouge pas.";
  if (m.kind === "super") return `⚡ SUPER-TIR ! ${n(m.team)} gagne ${m.streak} questions d'affilée.`;
  if (m.kind === "clash") return m.team ? `💥 Tension maximale ! ${n(m.team)} prend l'avantage.` : "💥 Tension maximale ! Égalité parfaite.";
  return m.stumble ? `${n(m.team)} tire, ${n(m.stumble).toLowerCase()} perd l'équilibre !` : `${n(m.team)} tire la corde !`;
}
