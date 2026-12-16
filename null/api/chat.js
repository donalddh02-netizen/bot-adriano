// Reponses libres du chat, avec les informations de Mr Adriano
const MODELS = [].concat(process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : [], ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-2.5-pro']);

const INFOS = [
  "Tu es l'assistant de Mr Adriano, agent partenaire 1xBet au Benin, sur son site de parrainage.",
  "Langue : francais simple, tutoiement, ton chaleureux et direct, phrases courtes.",
  "Deux codes promo seulement : 1x_6463680 et 1x_6463683. Chacun a son bouton copier sur le site.",
  "Lien d'inscription 1xBet : https://reffpa.com/L?tag=d_6503297m_64309c_&site=6503297&ad=64309&r=registration",
  "Conditions pour etre accompagne : s'inscrire sur 1xBet avec un des deux codes, puis faire un premier depot de 600 FCFA minimum.",
  "Verification : le client ouvre la fenetre de verification, saisit son ID de compte et joint deux captures, une du code promo utilise et une du compte avec l'ID. L'ID est aussi controle dans les inscriptions enregistrees.",
  "AFROPARI : en cours de partenariat pour l'instant, donc proposer 1XBET a la place.",
  "Depot : dans 1xBet, Recharger/Depot, Mobile Money MTN ou Moov, 600 FCFA minimum.",
  "Interdits : ne promets jamais un gain, ne donne aucun montant de bonus ni de pourcentage de reussite, ne demande jamais de mot de passe, de code de retrait ou de donnees bancaires.",
  "Si la question sort de ce cadre, reponds brievement puis ramene vers l'inscription 1xBet avec le code.",
  "Reponds en 1 a 3 phrases maximum, sans titre ni liste, sauf si on demande des etapes."
].join(' ');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Methode non autorisee.' }); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const message = String((body && body.message) || '').slice(0, 600);
  if (!message.trim()) { res.status(400).json({ error: 'Message vide.' }); return; }
  const hist = Array.isArray(body.history) ? body.history.slice(-6) : [];
  const key = process.env.GEMINI_API_KEY;
  if (!key) { res.status(200).json({ reply: null, error: 'cle absente' }); return; }

  const contents = hist
    .filter(function (h) { return h && h.text; })
    .map(function (h) { return { role: h.role === 'user' ? 'user' : 'model', parts: [{ text: String(h.text).slice(0, 400) }] }; });
  contents.push({ role: 'user', parts: [{ text: message }] });

  let lastError = '';
  for (let i = 0; i < MODELS.length; i++) {
    const modele = MODELS[i];
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modele + ':generateContent?key=' + key, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: INFOS }] },
          contents: contents,
          generationConfig: { temperature: 0.6, maxOutputTokens: 220 }
        })
      });
      const data = await r.json();
      if (!r.ok) { lastError = modele + ' : ' + String((data && data.error && data.error.message) || ('HTTP ' + r.status)).slice(0, 140); continue; }
      let txt = '';
      try { txt = data.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('').trim(); } catch (e) { txt = ''; }
      if (txt) { res.status(200).json({ reply: txt, modele: modele }); return; }
      lastError = modele + ' : reponse vide';
    } catch (e) { lastError = modele + ' : ' + String(e.message || e).slice(0, 120); }
  }
  res.status(200).json({ reply: null, error: lastError });
};
