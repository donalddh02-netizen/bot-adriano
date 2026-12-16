// Verification etape 1 : deux captures (code promo, ID) + registre
const REGISTRY = 'https://adriano-ids.donalddh02.workers.dev/check?id=';
const MODELS = [].concat(process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : [], ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-2.5-pro']);

const PROMPT = [
  "Tu recois deux captures d'ecran d'un utilisateur qui s'est inscrit sur 1xBet.",
  "La premiere doit montrer le code promotionnel utilise ; la seconde doit montrer le compte avec son numero d'identifiant joueur.",
  "Reponds STRICTEMENT en JSON avec :",
  "code_ecran (booleen : la premiere image est bien une interface 1xBet avec un code promo visible),",
  "code_vu (chaine : le code promo lisible, sinon vide),",
  "id_ecran (booleen : la seconde image est bien une interface 1xBet montrant un identifiant de compte),",
  "id_vu (chaine : l'identifiant joueur lisible, chiffres seulement, sinon vide).",
  "Si une image est floue, n'est pas une capture, ou ne concerne pas 1xBet : le booleen correspondant est false. Aucun texte hors JSON."
].join(' ');

function base64Of(dataUrl) {
  const m = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl || '');
  return m ? { mime: m[1], data: m[2] } : null;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Methode non autorisee.' }); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const id = String((body && body.id) || '').replace(/\s/g, '');
  const imgCode = base64Of(body && body.imageCode);
  const imgId = base64Of(body && body.imageId);
  if (!id) { res.status(400).json({ error: 'ID de compte manquant.' }); return; }

  const checks = [];
  let ai = null, aiError = '';
  const key = process.env.GEMINI_API_KEY;
  if (!key) aiError = "L'analyse d'image n'est pas encore activee.";
  else if (!imgCode || !imgId) aiError = 'Il manque une des deux captures.';
  else {
    try {
      for (let mi = 0; mi < MODELS.length && !ai; mi++) {
        const modele = MODELS[mi];
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modele + ':generateContent?key=' + key, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [
              { text: PROMPT },
              { text: 'Premiere image : capture du code promo.' },
              { inline_data: { mime_type: imgCode.mime, data: imgCode.data } },
              { text: 'Seconde image : capture du compte avec l identifiant.' },
              { inline_data: { mime_type: imgId.mime, data: imgId.data } }
            ] }],
            generationConfig: { temperature: 0 }
          })
        });
        const data = await r.json();
        if (!r.ok) { aiError = modele + ' : ' + String((data && data.error && data.error.message) || ('HTTP ' + r.status)).slice(0, 140); continue; }
        let raw = '';
        try { raw = data.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join(''); } catch (e) { raw = ''; }
        try { ai = JSON.parse(raw); } catch (e) {
          const mm = /\{[\s\S]*\}/.exec(raw || '');
          if (mm) { try { ai = JSON.parse(mm[0]); } catch (e2) { ai = null; } }
        }
        if (ai) aiError = '';
        else aiError = modele + ' : reponse illisible';
      }
    } catch (e) { aiError = "Le service d'analyse ne repond pas."; }
  }

  const idDigits = id.replace(/\D/g, '');
  const idVu = ai ? String(ai.id_vu || '').replace(/\D/g, '') : '';
  const codeVu = ai ? String(ai.code_vu || '').trim() : '';

  checks.push({ key: 'ecran_code', label: 'Capture 1 : code promo sur 1xBet', ok: ai ? !!ai.code_ecran : null });
  checks.push({ key: 'code', label: 'Code promo lisible', ok: ai ? !!ai.code_ecran && !!codeVu : null, note: codeVu ? ('lu : ' + codeVu) : '' });
  checks.push({ key: 'ecran_id', label: 'Capture 2 : compte et ID sur 1xBet', ok: ai ? !!ai.id_ecran : null });
  checks.push({ key: 'id', label: 'ID identique a celui saisi', ok: ai ? (!!idVu && idDigits.length > 0 && idVu.indexOf(idDigits) >= 0) : null, note: idVu ? ('lu : ' + idVu) : '' });

  let found = false, record = null;
  try {
    const rr = await fetch(REGISTRY + encodeURIComponent(id), { headers: { 'cache-control': 'no-cache' } });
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
    if (k === 'ecran_code') message = "La premiere capture ne montre pas 1xBet avec le code promo : renvoie-la.";
    else if (k === 'code') message = "Le code promo n'est pas lisible sur la premiere capture.";
    else if (k === 'ecran_id') message = "La seconde capture ne montre pas ton compte 1xBet avec l'ID.";
    else if (k === 'id') message = "L'ID lu sur la capture ne correspond pas a celui que tu as saisi.";
    else message = "Cet ID n'apparait pas encore dans mes inscriptions 1xBet. Verifie le code promo, ou attends quelques minutes.";
  } else message = aiError || 'Verification incomplete, reessaie.';

  res.status(200).json({ version: 'v9', verdict, checks, ia_essaye: MODELS, message, record: record ? { code: record.code, date: record.date } : null });
};
