import assert from "node:assert/strict";
import { test } from "node:test";
import { quizForGame, secondsRemaining } from "./liveResume.js";

const question = { type: "qcm", q: "Quelle est l’échelle ?", time: 20, answers: ["1:20", "1:50"], correct: 1 };
const quiz = { title: "Lecture de plan", questions: [question] };
const published = { answers: question.answers, q: question.q, time: 20, type: "qcm" };
const game = { titre: quiz.title, total: 1, status: "question", q_index: 0, question: published };

test("retrouve le QCM d'une partie existante en comparant la question publiée", () => {
  const other = { ...quiz, questions: [{ ...question, q: "Quelle est la cote ?" }] };
  assert.equal(quizForGame(game, [other, quiz]), quiz);
});

test("en automatique, vérifie aussi les questions suivantes", () => {
  const second = { ...question, q: "Où est la coupe ?" };
  const fullQuiz = { ...quiz, questions: [question, second] };
  const other = { ...quiz, questions: [question, { ...second, q: "Où est la façade ?" }] };
  const autoGame = { ...game, total: 2, questions: [published, { ...published, q: second.q }] };
  assert.equal(quizForGame(autoGame, [other, fullQuiz]), fullQuiz);
});

test("évite une correction au hasard quand plusieurs quiz correspondent", () => {
  const other = { ...quiz, questions: [{ ...question, correct: 0 }] };
  assert.equal(quizForGame(game, [other, quiz]), null);
});

test("ouvre un bilan même si le quiz d’origine a été supprimé", () => {
  assert.deepEqual(quizForGame({ ...game, status: "finished" }, []), { title: quiz.title, questions: [] });
});

test("retrouve le temps restant sans redémarrer le chrono", () => {
  const start = "2026-12-14T08:00:00Z";
  assert.equal(secondsRemaining(start, 20, Date.parse(start) + 8500), 12);
  assert.equal(secondsRemaining(start, 20, Date.parse(start) + 22000), 0);
});
