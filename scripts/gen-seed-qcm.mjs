// Génère supabase/seed/qcm-premiere-lecture-plans.sql à partir du JSON : ajoute le QCM « Lecture de plans »
// à la bibliothèque (table quizzes) SANS rien écraser (n'insère que si aucun quiz de ce titre n'existe).
// Usage : node scripts/gen-seed-qcm.mjs
import fs from "node:fs";
import { normalizeQuestion } from "../src/quizLogic.js";
const raw = JSON.parse(fs.readFileSync("supabase/seed/qcm-premiere-lecture-plans.json", "utf8"));
const questions = raw.questions.map((r) => {
  const { question, errors } = normalizeQuestion(r);
  if (errors.length) throw new Error(`${raw.titre}: ${errors.join(", ")}`);
  return question;
});
const tag = "$qcm$"; // guillemets dollar : aucun échappement nécessaire
const sql = `-- QCM « ${raw.titre} » (1ère TBAA) : ajouté à la bibliothèque. Idempotent : ne fait rien si un quiz de ce titre existe déjà.
-- Fichier généré par scripts/gen-seed-qcm.mjs — ne pas modifier à la main.
insert into quizzes (titre, classe, theme, questions)
select ${tag}${raw.titre}${tag}, 'premiere', 'Lecture de plans', ${tag}${JSON.stringify(questions)}${tag}::jsonb
where not exists (select 1 from quizzes where titre = ${tag}${raw.titre}${tag});
`;
fs.writeFileSync("supabase/seed/qcm-premiere-lecture-plans.sql", sql);
console.log(`ok : ${questions.length} questions`);
