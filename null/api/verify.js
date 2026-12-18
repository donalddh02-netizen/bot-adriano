// Verification des deux captures + registre (chaine Gemini puis OpenRouter)
module.exports.config = { maxDuration: 60 };
const OR_VISION = ['google/gemma-4-31b-it:free'];
const GEMINI_MODELES = ['gemini-flash-lite-latest', 'gemini-flash-latest'];
const DELAI = 9000;
const REGISTRY = 'https://adriano-ids.donalddh02.workers.dev/check?id=';

const P1 = "Capture 1 : formulaire ou page 1xBet d'inscription montrant le code promotionnel utilise. Reponds STRICTEMENT en JSON : {\"est_1xbet\": true/false, \"code_vu\": \"le code lu ou vide\"}. Si l'image ne montre pas 1xBet, est_1xbet vaut false. Aucun texte hors JSON.";
const P2 = "Capture 2 : compte 1xBet de l'utilisateur montrant son identifiant joueur. Reponds STRICTEMENT en JSON : {\"est_1xbet\": true/false, \"id_vu\": \"chiffres seulement ou vide\"}. Si l'image ne montre pas 1xBet, est_1xbet vaut false. Aucun texte hors JSON.";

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
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }, { inlineData: img }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 300, responseMimeType: 'application/json' }
        }),
        signal: ctl.signal
      });
      const j = await r.json();
      clearTimeout(t);
      if (!r.ok) { err = 'Gemini ' + r.status + ' ' + String((j && j.error && j.error.message) || '').slice(0, 100); }
      else {
        const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
        const raw = parts.map(function (p) { return p.text || ''; }).join('');
        const out = extraireJson(raw);
        if (out) return { ai: out };
        err = 'Gemini reponse illisible';
      }
    } catch (e) { clearTimeout(t); err = 'Gemini reseau ' + String(e.message || e).slice(0, 70); }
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
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + cle,
          'HTTP-Referer': 'https://bot-adriano.vercel.app',
          'X-Title': 'Mr Adriano'
        },
        body: JSON.stringify({
          model: OR_VISION[i],
          messages: [{ role: 'user', content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: 'data:' + img.mimeType + ';base64,' + img.data } }
          ] }],
          temperature: 0,
          max_tokens: 300
        }),
        signal: ctl.signal
      });
      const j = await r.json();
      clearTimeout(t);
      const choix = (j && j.choices && j.choices[0]) || null;
      const raw = choix && choix.message && choix.message.content;
      if (r.ok && raw) {
        const out = extraireJson(String(raw));
        if (out) return { ai: out };
        err = 'OpenRouter reponse illisible';
      } else {
        err = 'OpenRouter ' + r.status + ' ' + String((j && j.error && (j.error.message || j.error)) || '').slice(0, 100);
      }
    } catch (e) { clearTimeout(t); err = 'OpenRouter reseau ' + String(e.message || e).slice(0, 70); }
  }
  return { err: err };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Methode non autorisee.' }); return; }
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  const id = String((b && b.id) || '').replace(/\s/g, '');
  if (!id) { res.status(400).json({ error: 'ID de compte manquant.' }); return; }
  const a = imageDe(b && b.imageCode), bb = imageDe(b && b.imageId);
  const orKey = process.env.OPENROUTER_API_KEY;
  const gemKey = process.env.GEMINI_API_KEY;
  let ai = null, aiError = '';
  if (!orKey && !gemKey) aiError = 'Analyse non configuree.';
  else if (!a || !bb) aiError = 'Il manque une des deux captures.';
  else {
    const erreurs = [];
    // Etape 1 : Gemini lit la capture du code promo
    let e1 = null;
    if (gemKey) {
      const r1 = await viaGeminiImage(gemKey, a, P1);
      if (r1 && r1.ai) e1 = r1.ai; else if (r1 && r1.err) erreurs.push(r1.err);
    }
    if (!e1 && orKey) {
      const r1b = await viaOpenRouterImage(orKey, a, P1);
      if (r1b && r1b.ai) e1 = r1b.ai; else if (r1b && r1b.err) erreurs.push(r1b.err);
    }
    if (!e1) {
      aiError = erreurs.join(' | ') || 'Analyse indisponible.';
    } else if (e1.est_1xbet === false) {
      // Feu rouge : inutile de lire la seconde capture
      ai = { code_ecran: false, code_vu: String(e1.code_vu || ''), id_ecran: false, id_vu: '' };
    } else {
      // Etape 2 : OpenRouter lit la capture du compte
      let e2 = null;
      const l2 = [];
      if (orKey) l2.push(viaOpenRouterImage(orKey, bb, P2));
      if (gemKey) l2.push(viaGeminiImage(gemKey, bb, P2));
      const r2s = await Promise.all(l2);
      for (let k = 0; k < r2s.length; k++) {
        if (r2s[k] && r2s[k].ai && !e2) e2 = r2s[k].ai;
        else if (r2s[k] && r2s[k].err) erreurs.push(r2s[k].err);
      }
      if (e2) {
        ai = {
          code_ecran: true,
          code_vu: String(e1.code_vu || ''),
          id_ecran: !!e2.est_1xbet,
          id_vu: String(e2.id_vu || '')
        };
      } else {
        // Capture 1 validee quand meme : on garde son resultat
        ai = { code_ecran: true, code_vu: String(e1.code_vu || ''), id_ecran: null, id_vu: '' };
        aiError = erreurs.join(' | ');
      }
    }
  }
  const idDigits = id.replace(/\D/g, '');
  const idVu = ai ? String(ai.id_vu || '').replace(/\D/g, '') : '';
  const codeVu = ai ? String(ai.code_vu || '').trim() : '';
  const checks = [
    { key: 'ecran_code', label: 'Capture 1 : code promo sur 1xBet', ok: ai ? !!ai.code_ecran : null },
    { key: 'code', label: 'Code promo lisible', ok: ai ? !!ai.code_ecran && !!codeVu : null, note: codeVu ? 'lu : ' + codeVu : '' },
    { key: 'ecran_id', label: 'Capture 2 : compte et ID sur 1xBet', ok: ai ? (ai.id_ecran === null ? null : !!ai.id_ecran) : null },
    { key: 'id', label: 'ID identique a celui saisi', ok: (ai && ai.id_ecran === null) ? null : (ai ? (!!idVu && idDigits.length > 0 && idVu.indexOf(idDigits) >= 0) : null), note: idVu ? 'lu : ' + idVu : '' }
  ];
  let found = false, record = null;
  try {
    const rr = await fetch(REGISTRY + encodeURIComponent(id));
    if (rr.ok) { const j = await rr.json(); found = !!j.found; record = j.record; }
  } catch (e) {}
  checks.push({ key: 'registre', label: 'ID present dans mes inscriptions', ok: found });
  var depot = null;
  if (record && record.raw) {
    var dv = String(record.raw.depot == null ? '' : record.raw.depot).replace(',', '.').replace(/[^0-9.]/g, '');
    if (dv) { var dn = parseFloat(dv); if (isFinite(dn)) depot = dn; }
  }
  checks.push({ key: 'depot', label: 'Premier depot d au moins 600 F', ok: found ? (depot === null ? null : depot >= 600) : false, note: depot === null ? (found ? 'montant non transmis' : '') : (Math.round(depot) + ' F') });
  const failed = checks.filter(function (c) { return c.ok === false; });
  const attente = checks.filter(function (c) { return c.ok === null; });
  let verdict = 'incertain';
  if (!failed.length && !attente.length) verdict = 'valide';
  else if (failed.length) verdict = 'refuse';
  let message = '';
  if (verdict === 'valide') message = 'Compte verifie : code promo, ID et registre concordent.';
  else if (failed.length) {
    const k = failed[0].key;
    if (k === 'ecran_code') message = "La capture 1 ne montre pas 1xBet avec le code promo.";
    else if (k === 'code') message = 'Le code promo est illisible sur la capture 1.';
    else if (k === 'ecran_id') message = "La capture 2 ne montre pas ton compte 1xBet avec l'ID.";
    else if (k === 'id') message = "L'ID lu sur la capture ne correspond pas a celui saisi.";
    else if (k === 'registre') message = "Ton inscription n'est pas encore dans mon registre. Les IDs et les depots sont actualises toutes les 2 heures : patiente environ 2 heures, puis relance la verification.";
    else if (k === 'depot') message = 'Le premier depot doit etre d au moins 600 F.';
    else message = 'Un controle a echoue.';
  } else {
    message = 'Verification incomplete : ' + attente.map(function (c) { return c.label; }).join(', ') + '.';
  }
  if (aiError && verdict !== 'valide') message = message + ' (' + aiError.slice(0, 160) + ')';
  res.status(200).json({ version: 'v17', verdict: verdict, message: message, checks: checks, ia_error: aiError, record: record });
};
