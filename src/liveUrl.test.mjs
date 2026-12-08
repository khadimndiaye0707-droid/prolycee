// Adresse élève : une seule source pour le QR code, le lien affiché et la copie.   node --test src/liveUrl.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { studentJoinUrl, pinFromSearch } from "./liveUrl.js";

test("l'adresse élève pointe vers /jouer avec le code de la session", () => {
  assert.equal(studentJoinUrl("123456", "https://2guntann.fr"), "https://2guntann.fr/jouer?pin=123456");
});
test("l'adresse n'est jamais celle de l'écran prof", () => {
  assert.ok(!studentJoinUrl("123456", "https://2guntann.fr").includes("/#"));
  assert.ok(studentJoinUrl("123456", "https://2guntann.fr").includes("/jouer"));
});
test("le code est nettoyé et encodé", () => {
  assert.equal(studentJoinUrl(" 12 34 ", "https://x.fr"), "https://x.fr/jouer?pin=12%2034");
});
test("lecture du code depuis l'adresse (QR code et lien donnent le même résultat)", () => {
  const u = new URL(studentJoinUrl("654321", "https://2guntann.fr"));
  assert.equal(pinFromSearch(u.search), "654321");
});
test("code absent ou invalide → vide", () => {
  assert.equal(pinFromSearch(""), "");
  assert.equal(pinFromSearch("?pin=abc"), "");
  assert.equal(pinFromSearch("?pin=12345"), "");
});
