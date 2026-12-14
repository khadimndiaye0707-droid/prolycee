import { test } from "node:test";
import assert from "node:assert/strict";
import { tugState, tugMoment, tugOutcome, tugMax, momentText } from "./tugLogic.js";

const players = [
  { id: 1, team: "A" }, { id: 2, team: "A" },
  { id: 3, team: "B" }, { id: 4, team: "B" },
];
const ans = (rows) => rows.map(([player_id, q_index, correct]) => ({ player_id, q_index, correct }));

test("aucune réponse : corde au centre, moment de départ", () => {
  const s = tugState(players, [], 4);
  assert.equal(s.pos, 0);
  assert.equal(s.leader, null);
  assert.equal(s.moment.kind, "idle");
  assert.equal(s.moment.key, "start");
});

test("déplacement proportionnel aux bonnes réponses par élève", () => {
  const s = tugState(players, ans([[1, 0, true], [2, 0, false], [3, 0, false], [4, 0, false]]), 4);
  assert.equal(s.pos, 0.5);
  assert.equal(s.leader, "A");
  assert.equal(s.moment.kind, "pull");
  assert.equal(s.moment.team, "A");
  assert.equal(s.moment.stumble, "B");   // B n'a rien trouvé alors que A a marqué
  assert.deepEqual(s.tot, { A: 1, B: 0 });
});

test("deux bonnes réponses simultanées : tension, pas de perte d'équilibre", () => {
  const s = tugState(players, ans([[1, 0, true], [2, 0, true], [3, 0, true], [4, 0, false]]), 4);
  assert.equal(s.moment.kind, "clash");
  assert.equal(s.moment.team, "A");
  assert.equal(s.moment.stumble, null);
});

test("égalité parfaite sur une question : tension sans gagnant", () => {
  const s = tugState(players, ans([[1, 0, true], [3, 0, true]]), 4);
  assert.equal(s.moment.kind, "clash");
  assert.equal(s.moment.team, null);
  assert.equal(s.pos, 0);
});

test("trois questions gagnées d'affilée : super-tir", () => {
  const rows = [];
  for (let q = 0; q < 3; q++) rows.push([1, q, true], [3, q, false]);
  const s = tugState(players, ans(rows), 4);
  assert.equal(s.moment.kind, "super");
  assert.equal(s.moment.streak, 3);
  assert.equal(s.moment.stumble, "B");
});

test("la série est cassée par une question perdue", () => {
  const s = tugState(players, ans([[1, 0, true], [1, 1, true], [3, 2, true], [1, 3, true]]), 9);
  assert.equal(s.moment.kind, "pull");
  assert.equal(s.moment.streak, 1);
});

test("victoire : position bornée et issue avec perdant", () => {
  const rows = [];
  for (let q = 0; q < 5; q++) rows.push([1, q, true], [2, q, true]);
  const s = tugState(players, ans(rows), 3);
  assert.equal(s.won, true);
  assert.equal(s.pos, 3);
  assert.deepEqual(tugOutcome({ finished: false, won: s.won, leader: s.leader }), { winner: "A", loser: "B" });
});

test("fin de partie à égalité", () => {
  assert.deepEqual(tugOutcome({ finished: true, won: false, leader: null }), { draw: true });
  assert.equal(tugOutcome({ finished: false, won: false, leader: "A" }), null);
});

test("réponses non corrigées ou joueurs sans équipe ignorés", () => {
  const s = tugState([...players, { id: 9, team: null }], [{ player_id: 1, q_index: 0, correct: null }, { player_id: 9, q_index: 0, correct: true }], 4);
  assert.equal(s.history.length, 0);
});

test("tugMax et textes", () => {
  assert.equal(tugMax(10), 4);
  assert.equal(tugMax(2), 3);
  assert.match(momentText(tugMoment([{ q: 0, okA: 0, okB: 2, delta: -1 }])), /rouge/i);
  assert.match(momentText({ kind: "super", team: "A", streak: 3 }, { A: "Les Archis" }), /Les Archis/);
});
