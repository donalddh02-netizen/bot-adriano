// Verification du premier depot (etape 2)
module.exports.config = { maxDuration: 60 };
const GEMINI_MODELES = ['gemini-flash-lite-latest'];
const OR_VISION = ['google/gemma-4-31b-it:free'];
const DELAI = 9000;
const REGISTRY = 'https://adriano-ids.donalddh02.workers.dev';
const PROMPT = "Capture 1xBet montrant soit un depot (recu, confirmation, historique), soit le solde du compte apres depot. Reponds STRICTEMENT en JSON : {\"est_1xbet\": true/false, \"montant\": nombre en FCFA du depot ou du solde, ou 0}. Si l'image ne montre pas 1xBet, est_1xbet vaut false. Aucun texte hors JSON.";
function imageDe(u) {
  const s = String(u || '');
  const i = s.indexOf('base64,');
  if (i < 0) return null;
  const mime = (s.slice(5, i).replace(';base64', '') || 'image/jpeg').trim();
  const data = s.slice(i + 7).replace(/\s/g, '');
  return data ? { mimeType: mime, data: data } : null;
}
function extraireJson(raw) {
  let out = null;
  try { out = JSON.parse(raw); } catch (e) {
    const m = /\{[\s\S]*\}/.exec(raw || '');
    if (m) { try { out = JSON.parse(m[0]); } catch (e2) {} }
  }
  return out;
}
async function viaGeminiImage(cle, img, prompt) {
  let err = '';
  for (let mi = 0; mi < GEMINI_MODELES.length; mi++) {
    const ctl = new AbortController();
    const t = setTimeout(function () { ctl.abort(); }, DELAI);
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + GEMINI_MODELES[mi] + ':generateContent?key=' + cle, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inlineData: img }] }], generationConfig: { temperature: 0, maxOutputTokens: 200, responseMimeType: 'application/json' } }),
        signal: ctl.signal
      });
      const j = await r.json(); clearTimeout(t);
      if (!r.ok) { err = 'Gemini ' + r.status; }
      else {
        const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
        const out = extraireJson(parts.map(function (p) { return p.text || ''; }).join(''));
        if (out) return { ai: out };
        err = 'Gemini illisible';
      }
    } catch (e) { clearTimeout(t); err = 'Gemini reseau'; }
  }
  return { err: err };
}
async function viaOpenRouterImage(cle, img, prompt) {
  let err = '';
  for (let i = 0; i < OR_VISION.length; i++) {
    const ctl = new AbortController();
    const t = setTimeout(function () { ctl.abort(); }, DELAI);
    try {
      const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cle, 'HTTP-Referer': 'https://bot-adriano.vercel.app', 'X-Title': 'Mr Adriano' },
        body: JSON.stringify({ model: OR_VISION[i], messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: 'data:' + img.mimeType + ';base64,' + img.data } }] }], temperature: 0, max_tokens: 200 }),
        signal: ctl.signal
      });
      const j = await r.json(); clearTimeout(t);
      const choix = (j && j.choices && j.choices[0]) || null;
      const raw = choix && choix.message && choix.message.content;
      if (r.ok && raw) { const out = extraireJson(String(raw)); if (out) return { ai: out }; err = 'OpenRouter illisible'; }
      else { err = 'OpenRouter ' + r.status; }
    } catch (e) { clearTimeout(t); err = 'OpenRouter reseau'; }
  }
  return { err: err };
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ ok: false, message: 'Methode non autorisee.' }); return; }
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  b = b || {};
  const id = String(b.id || '').replace(/\s/g, '');
  const declare = Math.max(0, Math.round(Number(b.montant) || 0));
  const img = imageDe(b.image);
  if (!id) { res.status(400).json({ ok: false, message: 'ID manquant.' }); return; }
  if (!img) { res.status(400).json({ ok: false, message: 'Ajoute la capture du depot.' }); return; }
  const gemKey = process.env.GEMINI_API_KEY, orKey = process.env.OPENROUTER_API_KEY;
  let ai = null;
  const lances = [];
  if (gemKey) lances.push(viaGeminiImage(gemKey, img, PROMPT));
  if (orKey) lances.push(viaOpenRouterImage(orKey, img, PROMPT));
  const reponses = await Promise.all(lances);
  for (let i = 0; i < reponses.length; i++) { if (!ai && reponses[i] && reponses[i].ai) ai = reponses[i].ai; }
  if (ai && ai.est_1xbet === false) { res.status(200).json({ ok: false, montant: declare, message: 'Cette capture ne montre pas un depot 1xBet.' }); return; }
  let montant = ai ? Math.max(0, Math.round(Number(ai.montant) || 0)) : 0;
  let declareSeul = false;
  if (!montant) { montant = declare; declareSeul = true; }
  if (!montant) { res.status(200).json({ ok: false, montant: 0, message: 'Indique le montant du depot ou ajoute une capture lisible.' }); return; }
  if (montant < 600) { res.status(200).json({ ok: false, montant: montant, message: 'Depot pas encore approuve. Les depots sont actualises toutes les 2 heures : patiente environ 2 heures, puis relance la verification. Montant lu : ' + montant + ' F (minimum 600 F).' }); return; }
  let registre = null, registreKo = false;
  try {
    const ctl = new AbortController();
    const t2 = setTimeout(function () { ctl.abort(); }, 6000);
    const rr = await fetch(REGISTRY + '/check?id=' + encodeURIComponent(id), { signal: ctl.signal });
    clearTimeout(t2);
    if (rr.ok) registre = await rr.json(); else registreKo = true;
  } catch (e) { registreKo = true; }
  if (registreKo || !registre) {
    res.status(200).json({ ok: false, montant: montant, message: 'Le registre ne repond pas pour le moment. Reessaie dans un instant.' });
    return;
  }
  const trouve = !!registre.found;
  let depotReg = null;
  if (trouve) {
    const raw = (registre.record && registre.record.raw) || registre.record || {};
    const dv = String(raw.depot == null ? '' : raw.depot).replace(',', '.').replace(/[^0-9.]/g, '');
    if (dv) { const dn = parseFloat(dv); if (isFinite(dn)) depotReg = dn; }
  }
  if (!trouve) {
    res.status(200).json({ ok: false, montant: montant, registre: false, message: "Ton ID n'est pas encore dans mon registre d'inscriptions. Les IDs et les depots sont actualises toutes les 2 heures : patiente environ 2 heures, puis relance la verification." });
    return;
  }
  if (depotReg !== null && depotReg < 600) {
    res.status(200).json({ ok: false, montant: montant, registre: true, depot: Math.round(depotReg), message: 'Depot pas encore approuve : le registre indique ' + Math.round(depotReg) + ' F. Les depots sont actualises toutes les 2 heures : patiente environ 2 heures, puis relance la verification (minimum 600 F).' });
    return;
  }
  const token = process.env.REGISTRY_TOKEN || '';
  if (token) {
    try { await fetch(REGISTRY + '/postback?token=' + encodeURIComponent(token) + '&id=' + encodeURIComponent(id) + '&depot=' + montant + '&subid=depot'); } catch (e) {}
  }
  res.status(200).json({ ok: true, montant: montant, declare: declareSeul, message: 'ID au registre, depot de ' + montant + ' F' + (declareSeul ? ' (montant declare)' : '') + ' : valide.' });
};
