import { publicQuestion } from "./quizLogic.js";

// Postgres peut renvoyer les clés JSON dans un ordre différent.
function orderedJson(value) {
  if (Array.isArray(value)) return value.map(orderedJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, orderedJson(value[key])]));
  }
  return value;
}

function sameQuestion(question, published) {
  return JSON.stringify(orderedJson(publicQuestion(question))) === JSON.stringify(orderedJson(published));
}

export function quizForGame(game, quizzes) {
  if (game.status === "finished") return { title: game.titre, questions: [] };

  const matches = quizzes.filter((quiz) => {
    if (quiz.title !== game.titre || quiz.questions.length !== game.total) return false;
    if (game.questions?.length) {
      return game.questions.length === quiz.questions.length &&
        quiz.questions.every((question, index) => sameQuestion(question, game.questions[index]));
    }
    return !game.question || (quiz.questions[game.q_index] && sameQuestion(quiz.questions[game.q_index], game.question));
  });
  return matches.length === 1 ? matches[0] : null;
}

export function secondsRemaining(startedAt, duration, now = Date.now()) {
  const started = Date.parse(startedAt);
  return Number.isFinite(started)
    ? Math.max(0, Math.min(duration, Math.ceil((started + duration * 1000 - now) / 1000)))
    : duration;
}
