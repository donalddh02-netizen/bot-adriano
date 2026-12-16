// Verification : analyse OpenRouter (vision) + registre
module.exports.config = { maxDuration: 60 };
const MODELES = ['google/gemini-2.0-flash-exp:free', 'qwen/qwen2.5-vl-72b-instruct:free'];
const REGISTRY = 'https://adriano-ids.donalddh02.workers.dev/check?id=';
const PROMPT = [
  "Tu recois deux captures d'un utilisateur inscrit sur 1xBet.",
  "Image 1 : doit montrer le code promotionnel utilise.",
  "Image 2 : doit montrer le compte avec son identifiant joueur.",
  "Reponds STRICTEMENT en JSON : code_ecran (booleen), code_vu (chaine), id_ecran (booleen), id_vu (chiffres seulement).",
  "Si une image est floue ou ne concerne pas 1xBet, le booleen vaut false. Aucun texte hors JSON."
].join(' ');

async function analyser(key, modele, a, b) {
  const ctl = new AbortController();
  const t = setTimeout(function () { ctl.abort(); }, 45000);
  try {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key,
        'HTTP-Referer': 'https://bot-adriano.vercel.app',
        'X-Title': 'Mr Adriano'
      },
      body: JSON.stringify({
        model: modele,
        temperature: 0,
        max_tokens: 300,
        messages: [{ role: 'user', content: [
          { type: 'text', text: PROMPT },
          { type: 'image_url', image_url: { url: a } },
          { type: 'image_url', image_url: { url: b } }
        ] }]
      }),
      signal: ctl.signal
    });
    const j = await r.json();
    clearTimeout(t);
    if (!r.ok) return { err: modele + ' HTTP ' + r.status + ' ' + String((j && j.error && (j.error.message || j.error)) || '').slice(0, 110) };
    const txt = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!txt) return { err: modele + ' reponse vide' };
    const brut = String(txt);
    let out = null;
    try { out = JSON.parse(brut); } catch (e) { const m = /\{[\s\S]*\}/.exec(brut); if (m) { try { out = JSON.parse(m[0]); } catch (e2) {} } }
    return out ? { ai: out } : { err: modele + ' illisible' };
  } catch (e) { clearTimeout(t); return { err: modele + ' reseau ' + String(e.message || e).slice(0, 70) }; }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Methode non autorisee.' }); return; }
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  const id = String((b && b.id) || '').replace(/\s/g, '');
  if (!id) { res.status(400).json({ error: 'ID de compte manquant.' }); return; }
  const a = String((b && b.imageCode) || ''), bb = String((b && b.imageId) || '');
  const key = process.env.OPENROUTER_API_KEY;
  let ai = null, aiError = '';
  if (!key) aiError = 'Cle OpenRouter absente.';
  else if (a.indexOf('base64,') < 0 || bb.indexOf('base64,') < 0) aiError = 'Il manque une des deux captures.';
  else {
    for (let i = 0; i < MODELES.length && !ai; i++) {
      const r = await analyser(key, MODELES[i], a, bb);
      if (r.ai) ai = r.ai; else aiError = r.err;
    }
  }
  const idDigits = id.replace(/\D/g, '');
  const idVu = ai ? String(ai.id_vu || '').replace(/\D/g, '') : '';
  const codeVu = ai ? String(ai.code_vu || '').trim() : '';
  const checks = [
    { key: 'ecran_code', label: 'Capture 1 : code promo sur 1xBet', ok: ai ? !!ai.code_ecran : null },
    { key: 'code', label: 'Code promo lisible', ok: ai ? !!ai.code_ecran && !!codeVu : null, note: codeVu ? 'lu : ' + codeVu : '' },
    { key: 'ecran_id', label: 'Capture 2 : compte et ID sur 1xBet', ok: ai ? !!ai.id_ecran : null },
    { key: 'id', label: 'ID identique a celui saisi', ok: ai ? (!!idVu && idDigits.length > 0 && idVu.indexOf(idDigits) >= 0) : null, note: idVu ? 'lu : ' + idVu : '' }
  ];
  let found = false, record = null;
  try {
    const rr = await fetch(REGISTRY + encodeURIComponent(id));
    if (rr.ok) { const j = await rr.json(); found = !!j.found; record = j.record; }
  } catch (e) {}
  checks.push({ key: 'registre', label: 'ID present dans mes inscriptions', ok: found });
  const failed = checks.filter(function (c) { return c.ok === false; });
  const attente = checks.filter(function (c) { return c.ok === null; });
  let verdict = 'incertain';
  if (!failed.length && !attente.length) verdict = 'valide';
  else if (failed.length) verdict = 'refuse';
  let message = '';
  if (verdict === 'valide') message = 'Compte verifie : code promo, ID et registre concordent.';
  else if (failed.length) {
    const k = failed[0].key;
    if (k === 'ecran_code') message = 'La capture 1 ne montre pas 1xBet avec le code promo.';
    else if (k === 'code') message = 'Le code promo est illisible sur la capture 1.';
    else if (k === 'ecran_id') message = 'La capture 2 ne montre pas ton compte 1xBet avec l ID.';
    else if (k === 'id') message = 'L ID lu ne correspond pas a celui saisi.';
    else message = 'Cet ID n apparait pas encore dans mes inscriptions 1xBet.';
  } else message = aiError || 'Verification incomplete, reessaie.';
  res.status(200).json({ version: 'or1', verdict, checks, ia_error: ai ? null : aiError, message, record: record || null });
};
