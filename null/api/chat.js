// Reponses du chat : OpenRouter d'abord, Gemini en secours
module.exports.config = { maxDuration: 60 };
const MODELE = 'google/gemini-2.0-flash-exp:free';
const MODELE_SECOURS = 'meta-llama/llama-3.3-70b-instruct:free';
const INFOS = [
  "Tu es l'assistant de Mr Adriano, agent partenaire 1xBet au Benin.",
  "Francais simple, tutoiement, phrases courtes, 2 a 3 phrases.",
  "Deux codes promo : 1x_6463680 et 1x_6463683.",
  "Lien d'inscription : https://reffpa.com/L?tag=d_6503297m_64309c_&site=6503297&ad=64309&r=registration",
  "Conditions : s'inscrire avec un des deux codes, puis premier depot de 600 FCFA minimum.",
  "Verification : fenetre avec l'ID du compte et deux captures, une du code promo, une du compte avec l'ID.",
  "AFROPARI : en cours de partenariat, proposer 1XBET.",
  "Ne promets aucun gain, ne demande jamais de mot de passe ni de donnees bancaires."
].join(' ');

async function openrouter(key, messages, modele) {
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
      body: JSON.stringify({ model: modele, messages: messages, temperature: 0.5, max_tokens: 400 }),
      signal: ctl.signal
    });
    const j = await r.json();
    clearTimeout(t);
    if (!r.ok) return { err: 'HTTP ' + r.status + ' ' + String((j && j.error && (j.error.message || j.error)) || '').slice(0, 130) };
    const txt = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    return txt ? { txt: String(txt).trim() } : { err: 'reponse vide' };
  } catch (e) { clearTimeout(t); return { err: 'reseau ' + String(e.message || e).slice(0, 90) }; }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Methode non autorisee.' }); return; }
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  const message = String((b && b.message) || '').slice(0, 400);
  if (!message.trim()) { res.status(400).json({ error: 'Message vide.' }); return; }
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) { res.status(200).json({ reply: null, error: 'cle openrouter absente' }); return; }
  const messages = [{ role: 'system', content: INFOS }, { role: 'user', content: message }];
  let out = await openrouter(key, messages, MODELE);
  if (!out.txt) out = await openrouter(key, messages, MODELE_SECOURS);
  res.status(200).json({ reply: out.txt || null, error: out.txt ? null : out.err });
};
