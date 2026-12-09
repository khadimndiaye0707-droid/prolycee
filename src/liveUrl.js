// ── Adresse élève d'une partie live : UNE seule source, utilisée par le QR code, le lien affiché et le bouton « Copier ».
// Ouvre /jouer sur la bonne session ; l'accès fermé du site (code élève) s'applique comme pour tout le site.
export function studentJoinUrl(pin, origin = globalThis.location?.origin || "") {
  return `${origin}/jouer?pin=${encodeURIComponent(String(pin ?? "").trim())}`;
}

// Code de partie lu dans l'adresse (6 chiffres) ; "" si absent ou invalide.
export function pinFromSearch(search) {
  const p = new URLSearchParams(search || "").get("pin") || "";
  return /^\d{6}$/.test(p.trim()) ? p.trim() : "";
}

// Copie dans le presse-papiers (avec repli pour les navigateurs/ENT qui bloquent l'API moderne).
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch { return false; }
  }
}
