// Analyse d'une capture d'inscription 1xBet par IA (Gemini vision)
// Nécessite la variable d'environnement GEMINI_API_KEY sur Vercel.
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const REGISTRY = 'https://adriano-ids.donalddh02.workers.dev/check?id=';

const PROMPT = [
  "Tu vérifies une capture d'écran envoyée par un utilisateur qui dit s'être inscrit sur 1xBet.",
  "Regarde attentivement l'image. Détermine si elle montre une inscription ou un compte 1xBet réellement créé :",
  "page de compte, profil, solde, message de bienvenue, confirmation d'inscription, ou écran 1xBet clairement identifiable.",
  "Refuse si : l'image n'est pas une capture d'écran, ne concerne pas 1xBet, est floue ou illisible, montre seulement la page d'accueil sans compte, ou montre un autre bookmaker.",
  "Réponds STRICTEMENT en JSON avec les clés : verdict (\"valide\", \"refuse\" ou \"incertain\"), message (une phrase en français tutoyant l'utilisateur, 20 mots max).",
].join(' ');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Méthode non autorisée.' });
    return;
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    res.status(200).json({ verdict: 'incertain', message: "Ton ID n'est pas encore dans ma liste d'inscriptions. Vérifie le code promo, ou réessaie dans quelques minutes." });
    return;
  }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const image = (body && body.image) || '';
  const id = String((body && body.id) || '').replace(/\s/g, '');
  // 1) Le registre des inscriptions envoyees par le postback 1xBet
  try {
    const r = await fetch(REGISTRY + encodeURIComponent(id), { headers: { 'cache-control': 'no-cache' } });
    if (r.ok) {
      const j = await r.json();
      if (j && j.found) {
        res.status(200).json({ verdict: 'valide', source: 'registre', message: 'Ton ID figure bien dans mes inscriptions 1xBet, avec le code ' + ((j.record && j.record.code) || 'partenaire') + '.' });
        return;
      }
    }
  } catch (e) {}

  const code = String((body && body.code) || '');
  if (!image || !id) {
    res.status(400).json({ error: 'ID de compte ou capture manquante.' });
    return;
  }
  const m = /^data:([^;]+);base64,(.+)$/i.exec(image);
  if (!m) { res.status(400).json({ error: 'Format de capture non reconnu.' }); return; }
  const mime = m[1], b64 = m[2];
  if (b64.length > 6_000_000) { res.status(413).json({ error: 'Capture trop lourde, réduis-la.' }); return; }

  const text = PROMPT + ' Contexte fourni : ID de compte ' + id + (code ? ', code promo ' + code : '') + '.';
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + MODEL + ':generateContent?key=' + key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text }, { inline_data: { mime_type: mime, data: b64 } }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
    });
    const data = await r.json();
    if (!r.ok) {
      res.status(200).json({ verdict: 'incertain', message: "Ton ID n'est pas encore dans ma liste et je n'arrive pas à lire la capture. Réessaie dans un instant." });
      return;
    }
    const raw = data && data.candidates && data.candidates[0] && data.candidates[0].content
      && data.candidates[0].content.parts && data.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('');
    let out = null;
    try { out = JSON.parse(raw); } catch (e) {
      const mm = /\{[\s\S]*\}/.exec(raw || '');
      if (mm) { try { out = JSON.parse(mm[0]); } catch (e2) { out = null; } }
    }
    if (!out || !out.verdict) { res.status(502).json({ error: "L'analyse n'a pas renvoyé de résultat lisible." }); return; }
    const verdict = ['valide', 'refuse', 'incertain'].indexOf(out.verdict) >= 0 ? out.verdict : 'incertain';
    res.status(200).json({ verdict, message: String(out.message || '').slice(0, 300) });
  } catch (e) {
    res.status(502).json({ error: "Le service d'analyse ne répond pas. Réessaie dans un instant." });
  }
};
