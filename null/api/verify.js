// Verification en 4 etapes : capture, code promo, ID, registre
const REGISTRY = 'https://adriano-ids.donalddh02.workers.dev/check?id=';
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

const PROMPT = [
  "Tu analyses une capture d'ecran envoyee par un utilisateur qui dit s'etre inscrit sur 1xBet.",
  "Reponds STRICTEMENT en JSON avec ces cles :",
  "ecran (booleen : l'image montre-t-elle bien une interface 1xBet, compte, inscription ou confirmation),",
  "code (booleen : un code promotionnel est-il visible sur la capture),",
  "code_vu (chaine : le code promo lisible, ou vide),",
  "id_vu (chaine : le numero de compte ou identifiant joueur visible, chiffres seulement, ou vide).",
  "Si l'image n'est pas une capture, est floue, ne concerne pas 1xBet, ou ne montre qu'une page d'accueil sans compte : ecran=false.",
  "Aucun texte hors JSON."
].join(' ');

function send(res, code, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(code).json(body);
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Methode non autorisee.' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const image = (body && body.image) || '';
  const id = String((body && body.id) || '').replace(/\s/g, '');
  const code = String((body && body.code) || '');
  if (!id) return send(res, 400, { error: 'ID de compte manquant.' });

  const checks = [];

  // 1 a 3 : lecture de la capture par l'IA
  let ai = null, aiError = '';
  const key = process.env.GEMINI_API_KEY;
  const m = /^data:([^;]+);base64,(.+)$/i.exec(image);
  if (!key) aiError = "L'analyse d'image n'est pas encore activee.";
  else if (!m) aiError = 'Capture manquante ou illisible.';
  else {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + MODEL + ':generateContent?key=' + key, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: m[1], data: m[2] } }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' }
        })
      });
      const data = await r.json();
      if (!r.ok) aiError = 'Analyse impossible pour le moment.';
      else {
        let raw = '';
        try { raw = data.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join(''); } catch (e) { raw = ''; }
        try { ai = JSON.parse(raw); } catch (e) {
          const mm = /\{[\s\S]*\}/.exec(raw || '');
          if (mm) { try { ai = JSON.parse(mm[0]); } catch (e2) { ai = null; } }
        }
        if (!ai) aiError = "L'analyse n'a rien renvoye de lisible.";
      }
    } catch (e) { aiError = "Le service d'analyse ne repond pas."; }
  }

  const idDigits = id.replace(/\D/g, '');
  const idVu = ai ? String(ai.id_vu || '').replace(/\D/g, '') : '';
  const codeVu = ai ? String(ai.code_vu || '').trim() : '';

  checks.push({ key: 'capture', label: 'Capture 1xBet reconnue', ok: ai ? !!ai.ecran : null });
  checks.push({ key: 'code', label: 'Code promo visible sur la capture', ok: ai ? !!ai.code : null,
    note: codeVu ? ('Code lu : ' + codeVu) : (ai && !ai.code ? 'Aucun code lisible' : '') });
  checks.push({ key: 'id', label: 'ID visible et identique', ok: ai ? (!!idVu && idDigits.length > 0 && idVu.indexOf(idDigits) >= 0) : null,
    note: idVu ? ('ID lu : ' + idVu) : '' });

  // 4 : le registre des inscriptions
  let found = false, record = null;
  try {
    const rr = await fetch(REGISTRY + encodeURIComponent(id), { headers: { 'cache-control': 'no-cache' } });
    if (rr.ok) { const j = await rr.json(); found = !!(j && j.found); record = j && j.record; }
  } catch (e) {}
  checks.push({ key: 'registre', label: 'ID present dans mes inscriptions', ok: found });

  const failed = checks.filter(function (c) { return c.ok === false; });
  const pending = checks.filter(function (c) { return c.ok === null; });
  let verdict = 'incertain';
  if (failed.length === 0 && pending.length === 0) verdict = 'valide';
  else if (failed.length > 0) verdict = 'refuse';

  let message = '';
  if (verdict === 'valide') message = 'Compte verifie : capture, code promo et ID concordent.';
  else if (failed.length) {
    const f = failed[0];
    if (f.key === 'capture') message = "L'image ne montre pas un compte 1xBet : renvoie une capture de ton compte apres inscription.";
    else if (f.key === 'code') message = "Le code promo n'apparait pas sur la capture : renvoie une capture ou le code choisi est visible.";
    else if (f.key === 'id') message = "L'ID de ton compte n'est pas lisible ou ne correspond pas a celui saisi.";
    else message = "Cet ID n'apparait pas encore dans mes inscriptions 1xBet. Verifie le code promo utilise, ou attends quelques minutes.";
  } else message = aiError || "Verification incomplete, reessaie dans un instant.";

  send(res, 200, { verdict, checks, message, source: 'registre+ia', record: record ? { code: record.code, date: record.date } : null });
};
