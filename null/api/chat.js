// Reponses libres du chat avec les informations de Mr Adriano
const MODELS = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];
async function appelGemini(key, payload, ms) {
  for (let i = 0; i < MODELS.length; i++) {
    const ctl = new AbortController();
    const t = setTimeout(function () { ctl.abort(); }, ms || 5000);
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + MODELS[i] + ':generateContent?key=' + key, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: ctl.signal
      });
      const data = await r.json();
      clearTimeout(t);
      if (!r.ok) { global.__lastErr = MODELS[i] + ' ' + r.status + ' ' + String((data && data.error && data.error.message) || '').slice(0, 120); continue; }
      return data;
    } catch (e) { clearTimeout(t); global.__lastErr = MODELS[i] + ' ' + String(e.message || e); }
  }
  return null;
}

const INFOS = [
  "Tu es l'assistant de Mr Adriano, agent partenaire 1xBet au Benin, sur son site de parrainage.",
  "Langue : francais simple, tutoiement, ton chaleureux, phrases courtes.",
  "Deux codes promo seulement : 1x_6463680 et 1x_6463683.",
  "Lien d'inscription 1xBet : https://reffpa.com/L?tag=d_6503297m_64309c_&site=6503297&ad=64309&r=registration",
  "Conditions : s'inscrire avec un des deux codes, puis premier depot de 600 FCFA minimum.",
  "Verification : fenetre de verification avec l'ID du compte et deux captures, une du code promo, une du compte avec l'ID ; l'ID est aussi controle dans les inscriptions enregistrees.",
  "AFROPARI : en cours de partenariat pour l'instant, proposer 1XBET a la place.",
  "Depot : 1xBet, Recharger/Depot, Mobile Money MTN ou Moov, 600 FCFA minimum.",
  "Interdits : ne promets aucun gain, aucun montant de bonus, ne demande jamais mot de passe ni donnees bancaires.",
  "Si la question sort du cadre, reponds brievement puis ramene vers l'inscription 1xBet.",
  "1 a 3 phrases maximum."
].join(' ');

module.exports.config = { maxDuration: 30 };

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Methode non autorisee.' }); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const message = String((body && body.message) || '').slice(0, 500);
  if (!message.trim()) { res.status(400).json({ error: 'Message vide.' }); return; }
  const key = process.env.GEMINI_API_KEY;
  if (!key) { res.status(200).json({ reply: null, error: 'cle absente' }); return; }
  const hist = Array.isArray(body.history) ? body.history.slice(-4) : [];
  const contents = hist.filter(function (h) { return h && h.text; })
    .map(function (h) { return { role: h.role === 'user' ? 'user' : 'model', parts: [{ text: String(h.text).slice(0, 300) }] }; });
  contents.push({ role: 'user', parts: [{ text: message }] });
  const data = await appelGemini(key, {
    systemInstruction: { parts: [{ text: INFOS }] },
    contents: contents,
    generationConfig: { temperature: 0.6, maxOutputTokens: 160 }
  }, 8000);
  let txt = '';
  try { txt = data.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('').trim(); } catch (e) { txt = ''; }
  res.status(200).json({ reply: txt || null, error: txt ? null : (global.__lastErr || 'indisponible') });
};
