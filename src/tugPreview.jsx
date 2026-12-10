// Banc d'essai du tir à la corde V2 (page de développement /tug-preview.html, non incluse dans le build du site).
// Simule une classe de 2 × 4 élèves et passe par la VRAIE logique (tugState / tugOutcome) pour piloter l'arène.
// Paramètres d'URL pour les tests : ?seq=AAXB0&fin=1&max=3  (A, B, X = les deux, 0 = personne)
/* eslint-disable react-refresh/only-export-components */
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { Rope } from "./TugArena";
import { tugState, tugOutcome, momentText } from "./tugLogic";

const PLAYERS = [1, 2, 3, 4].map((id) => ({ id, team: "A" })).concat([5, 6, 7, 8].map((id) => ({ id, team: "B" })));
const OK = { A: [1, 1, 1, 0], B: [1, 1, 0, 0] };   // part de bonnes réponses quand une équipe « répond juste »

function answersFor(q, who) {
  const a = who === "A" || who === "X" ? OK.A : [0, 0, 0, 0];
  const b = who === "B" || who === "X" ? (who === "X" ? [1, 0, 0, 0] : OK.B) : [0, 0, 0, 0];
  return [...a.map((c, k) => ({ player_id: k + 1, q_index: q, correct: !!c })), ...b.map((c, k) => ({ player_id: k + 5, q_index: q, correct: !!c }))];
}
const params = new URLSearchParams(window.location.search);
const initSeq = (params.get("seq") || "").toUpperCase().replace(/[^ABX0]/g, "");
const MAX = Number(params.get("max")) || 3;
const TOTAL = 10;

function Preview() {
  const [seq, setSeq] = useState(initSeq);
  const [fin, setFin] = useState(params.get("fin") === "1");
  const answers = [...seq].flatMap((w, q) => answersFor(q, w));
  const tug = tugState(PLAYERS, answers, MAX);
  const outcome = tugOutcome({ finished: fin, won: tug.won, leader: tug.leader });
  const over = fin || tug.won;
  const play = (w) => { if (!over) setSeq((s) => s + w); };
  const demo = () => {
    setFin(false); setSeq("");
    "AXBAAA".split("").forEach((w, k) => setTimeout(() => setSeq((s) => s + w), 900 + k * 2600));
  };
  return <div style={{ maxWidth: 1400, margin: "0 auto", padding: "1rem" }}>
    <h1 className="page-title" style={{ marginBottom: ".2rem" }}>🪢 Tir à la corde V2 — banc d'essai</h1>
    <p className="hint" style={{ margin: 0 }}>Classe simulée : 4 élèves par équipe · victoire à {MAX} points d'écart · la vraie logique du jeu pilote l'arène.</p>
    <div className="btn-row" style={{ marginTop: ".8rem", flexWrap: "wrap", gap: ".5rem" }}>
      <button type="button" className="nb-btn" style={{ background: "#bfdbfe" }} disabled={over} onClick={() => play("A")}>🔵 Bleue répond juste</button>
      <button type="button" className="nb-btn" style={{ background: "#fecdd3" }} disabled={over} onClick={() => play("B")}>🔴 Rouge répond juste</button>
      <button type="button" className="nb-btn" disabled={over} onClick={() => play("X")}>💥 Les deux répondent juste</button>
      <button type="button" className="nb-btn" disabled={over} onClick={() => play("0")}>😶 Personne ne trouve</button>
      <button type="button" className="nb-btn" disabled={over} onClick={() => setFin(true)}>🏁 Terminer la partie</button>
      <button type="button" className="nb-btn" onClick={demo}>▶ Démo automatique</button>
      <button type="button" className="nb-btn nb-btn-red" onClick={() => { setSeq(""); setFin(false); }}>↺ Réinitialiser</button>
      <button type="button" className="nb-btn" onClick={() => { const el = document.getElementById("nb-monitor"); if (document.fullscreenElement) document.exitFullscreen(); else el?.requestFullscreen?.(); }}>⛶ Plein écran</button>
    </div>
    <div id="nb-monitor" className="nb-monitor nb-flow" style={{ marginTop: ".8rem" }}>
      <Rope big pos={tug.pos} max={tug.max} moment={tug.moment} outcome={outcome} scores={tug.tot}
        info={over ? "Partie terminée" : `Question ${Math.min(seq.length + 1, TOTAL)}/${TOTAL}`} timer={over ? null : 20} />
      <p className="nb-note" role="status">{momentText(tug.moment)} · position {tug.pos.toFixed(2)} / ±{tug.max}</p>
      {/* question d'exemple, mise en page identique à l'écran prof */}
      <div className="card card-accent kh-question">
        <div className="page-meta num">Question {Math.min(seq.length + 1, TOTAL)}/{TOTAL}</div>
        <h2 className="kh-q">Sur un plan au 1/50, un mur de 4 m mesure…</h2>
      </div>
      <div className="kh-grid">
        {["2 cm", "8 cm", "20 cm", "40 cm"].map((a, i) => <div key={i} className="kh-answer" data-state="idle" style={{ "--kh": ["#e74c3c", "#3498db", "#2ecc71", "#f39c12"][i] }}>
          <span className="kh-letter" aria-hidden="true">{"ABCD"[i]}</span><span className="kh-text">{a}</span>
        </div>)}
      </div>
    </div>
    <p className="hint">Astuce : 3 victoires d'affilée déclenchent le super-tir ; la chute dans la boue arrive quand l'écart atteint {MAX} ou en fin de partie.</p>
    <h2 className="section-title" style={{ marginTop: "1.2rem" }}>Vue élève (téléphone)</h2>
    <div style={{ maxWidth: 380 }}><Rope pos={tug.pos} max={tug.max} moment={tug.moment} outcome={outcome} scores={tug.tot} /></div>
  </div>;
}

createRoot(document.getElementById("root")).render(<StrictMode><Preview /></StrictMode>);
