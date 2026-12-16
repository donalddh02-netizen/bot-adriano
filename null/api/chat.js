// Reponses libres du chat avec les informations de Mr Adriano
module.exports.config = { maxDuration: 30 };
const MODELES = ['gemini-3.5-flash-lite', 'gemini-3.5-flash'];
const INFOS = [
  "Tu es l'assistant de Mr Adriano, agent partenaire 1xBet au Benin.",
  "Francais simple, tutoiement, phrases courtes, 1 a 3 phrases.",
  "Deux codes promo : 1x_6463680 et 1x_6463683.",
  "Lien : https://reffpa.com/L?tag=d_6503297m_64309c_&site=6503297&ad=64309&r=registration",
  "Conditions : s'inscrire avec un des deux codes, puis premier depot de 600 FCFA minimum.",
  "Verification : ID du compte plus deux captures, une du code promo, une du compte avec l'ID.",
  "AFROPARI : en cours de partenariat, proposer 1XBET.",
  "Ne promets aucun gain, ne demande jamais de mot de passe ni donnees bancaires."
].join(' ');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Methode non autorisee.' }); return; }
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  const message = String((b && b.message) || '').slice(0, 400);
  if (!message.trim()) { res.status(400).json({ error: 'Message vide.' }); return; }
  const key = process.env.GEMINI_API_KEY;
  if (!key) { res.status(200).json({ reply: null, error: 'cle absente' }); return; }
  let out = null, err = '';
  for (let mi = 0; mi < MODELES.length && !out; mi++) {
  const ctl = new AbortController();
  const timer = setTimeout(function () { ctl.abort(); }, 20000);
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + MODELES[mi] + ':generateContent?key=' + key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: INFOS }] },
        contents: [{ role: 'user', parts: [{ text: message }] }],
        generationConfig: { temperature: 0.5, maxOutputTokens: 500, thinkingConfig: { thinkingBudget: 0 } }
      }),
      signal: ctl.signal
    });
    const data = await r.json();
    clearTimeout(timer);
    if (!r.ok) { err = 'HTTP ' + r.status + ' ' + String((data && data.error && data.error.message) || '').slice(0, 120); }
    else {
      const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      out = parts.map(function (p) { return p.text || ''; }).join('').trim();
    }
  } catch (e) { clearTimeout(timer); err = 'reseau ' + String(e.message || e).slice(0, 90); }
  }
  res.status(200).json({ reply: out || null, error: out ? null : (err || 'vide') });
};
