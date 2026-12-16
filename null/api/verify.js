// Verification des deux captures + registre
const REGISTRY = 'https://adriano-ids.donalddh02.workers.dev/check?id=';
const MODELS = ['gemini-3.5-flash', 'gemini-flash-latest'];
async function appelGemini(key, payload, ms) {
  for (let i = 0; i < MODELS.length; i++) {
    const ctl = new AbortController();
    const t = setTimeout(function () { ctl.abort(); }, ms || 4500);
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + MODELS[i] + ':generateContent?key=' + key, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: ctl.signal
      });
      const data = await r.json();
      clearTimeout(t);
      if (!r.ok) { global.__err = MODELS[i] + ' ' + r.status + ' ' + String((data && data.error && data.error.message) || '').slice(0, 110); continue; }
      return data;
    } catch (e) { clearTimeout(t); }
  }
  return null;
}
function base64Of(u) { const m = /^data:([^;]+);base64,(.+)$/i.exec(u || ''); return m ? { mime: m[1], data: m[2] } : null; }

const PROMPT = [
  "Tu recois deux captures d'un utilisateur qui s'est inscrit sur 1xBet.",
  "La premiere doit montrer le code promotionnel utilise ; la seconde le compte avec son identifiant joueur.",
  "Reponds STRICTEMENT en JSON : code_ecran (booleen), code_vu (chaine), id_ecran (booleen), id_vu (chiffres seulement).",
  "Si une image est floue ou ne concerne pas 1xBet, le booleen correspondant est false. Aucun texte hors JSON."
].join(' ');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Methode non autorisee.' }); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const id = String((body && body.id) || '').replace(/\s/g, '');
  const imgCode = base64Of(body && body.imageCode);
  const imgId = base64Of(body && body.imageId);
  if (!id) { res.status(400).json({ error: 'ID de compte manquant.' }); return; }
  const key = process.env.GEMINI_API_KEY;
  let ai = null, aiError = '';
  if (!key) aiError = 'Analyse indisponible.';
  else if (!imgCode || !imgId) aiError = 'Il manque une des deux captures.';
  else {
    const data = await appelGemini(key, {
      contents: [{ parts: [
        { text: PROMPT },
        { text: 'Premiere image : capture du code promo.' },
        { inline_data: { mime_type: imgCode.mime, data: imgCode.data } },
        { text: 'Seconde image : capture du compte avec l identifiant.' },
        { inline_data: { mime_type: imgId.mime, data: imgId.data } }
      ] }],
      generationConfig: { temperature: 0 }
    }, 4500);
    if (!data) aiError = 'Analyse : ' + (global.__err || 'indisponible');
    else {
      let raw = '';
      try { raw = data.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join(''); } catch (e) { raw = ''; }
      try { ai = JSON.parse(raw); } catch (e) { const m = /\{[\s\S]*\}/.exec(raw || ''); if (m) { try { ai = JSON.parse(m[0]); } catch (e2) { ai = null; } } }
      if (!ai) aiError = 'Analyse illisible.';
    }
  }
  const idDigits = id.replace(/\D/g, '');
  const idVu = ai ? String(ai.id_vu || '').replace(/\D/g, '') : '';
  const codeVu = ai ? String(ai.code_vu || '').trim() : '';
  const checks = [];
  checks.push({ key: 'ecran_code', label: 'Capture 1 : code promo sur 1xBet', ok: ai ? !!ai.code_ecran : null });
  checks.push({ key: 'code', label: 'Code promo lisible', ok: ai ? !!ai.code_ecran && !!codeVu : null, note: codeVu ? ('lu : ' + codeVu) : '' });
  checks.push({ key: 'ecran_id', label: 'Capture 2 : compte et ID sur 1xBet', ok: ai ? !!ai.id_ecran : null });
  checks.push({ key: 'id', label: 'ID identique a celui saisi', ok: ai ? (!!idVu && idDigits.length > 0 && idVu.indexOf(idDigits) >= 0) : null, note: idVu ? ('lu : ' + idVu) : '' });
  let found = false, record = null;
  try {
    const rr = await fetch('https://adriano-ids.donalddh02.workers.dev/check?id=' + encodeURIComponent(id));
    if (rr.ok) { const j = await rr.json(); found = !!(j && j.found); record = j && j.record; }
  } catch (e) {}
  checks.push({ key: 'registre', label: 'ID present dans mes inscriptions', ok: found });
  const failed = checks.filter(function (c) { return c.ok === false; });
  const pending = checks.filter(function (c) { return c.ok === null; });
  let verdict = 'incertain';
  if (!failed.length && !pending.length) verdict = 'valide';
  else if (failed.length) verdict = 'refuse';
  let message = '';
  if (verdict === 'valide') message = 'Compte verifie : code promo, ID et registre concordent.';
  else if (failed.length) {
    const k = failed[0].key;
    if (k === 'ecran_code') message = 'La premiere capture ne montre pas 1xBet avec le code promo.';
    else if (k === 'code') message = 'Le code promo est illisible sur la premiere capture.';
    else if (k === 'ecran_id') message = 'La seconde capture ne montre pas ton compte 1xBet avec l ID.';
    else if (k === 'id') message = 'L ID lu ne correspond pas a celui saisi.';
    else message = 'Cet ID n apparait pas encore dans mes inscriptions 1xBet.';
  } else message = aiError || 'Verification incomplete, reessaie.';
  res.status(200).json({ version: 'v12', dbg: { code: imgCode ? imgCode.data.length : 0, id: imgId ? imgId.data.length : 0, mime: imgCode ? imgCode.mime : '' }, verdict, checks, ia_error: ai ? null : aiError, message, record: record ? { code: record.code, date: record.date } : null });
};
