// Reponses libres du chat avec les informations de Mr Adriano
module.exports.config = { maxDuration: 30 };
const OR_MODELES = ['z-ai/glm-5.3:free', 'nvidia/nemotron-3-ultra-550b-a55b:free'];
const GEMINI_MODELES = ['gemini-3.5-flash-lite', 'gemini-3.5-flash'];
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

async function viaOpenRouter(cle, message) {
  let err = '';
  for (let i = 0; i < OR_MODELES.length; i++) {
    const ctl = new AbortController();
    const timer = setTimeout(function () { ctl.abort(); }, 20000);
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
          model: OR_MODELES[i],
          messages: [{ role: 'system', content: INFOS }, { role: 'user', content: message }],
          temperature: 0.5,
          max_tokens: 400
        }),
        signal: ctl.signal
      });
      const data = await r.json();
      clearTimeout(timer);
      const choix = (data && data.choices && data.choices[0]) || null;
      const txt = choix && choix.message && choix.message.content;
      if (r.ok && txt && String(txt).trim()) return { out: String(txt).trim() };
      err = 'OpenRouter HTTP ' + r.status + ' ' + String((data && data.error && (data.error.message || data.error)) || '').slice(0, 120);
    } catch (e) { clearTimeout(timer); err = 'OpenRouter reseau ' + String(e.message || e).slice(0, 90); }
  }
  return { err: err };
}

async function viaGemini(cle, message) {
  let err = '';
  for (let mi = 0; mi < GEMINI_MODELES.length; mi++) {
    const ctl = new AbortController();
    const timer = setTimeout(function () { ctl.abort(); }, 20000);
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + GEMINI_MODELES[mi] + ':generateContent?key=' + cle, {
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
      if (!r.ok) { err = 'Gemini HTTP ' + r.status + ' ' + String((data && data.error && data.error.message) || '').slice(0, 120); }
      else {
        const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
        const txt = parts.map(function (p) { return p.text || ''; }).join('').trim();
        if (txt) return { out: txt };
        err = 'Gemini vide';
      }
    } catch (e) { clearTimeout(timer); err = 'Gemini reseau ' + String(e.message || e).slice(0, 90); }
  }
  return { err: err };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Methode non autorisee.' }); return; }
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  const message = String((b && b.message) || '').slice(0, 400);
  if (!message.trim()) { res.status(400).json({ error: 'Message vide.' }); return; }
  const orKey = process.env.OPENROUTER_API_KEY;
  const gemKey = process.env.GEMINI_API_KEY;
  if (!orKey && !gemKey) { res.status(200).json({ reply: null, error: 'cle absente' }); return; }
  let out = null, err = '';
  if (orKey) { const r = await viaOpenRouter(orKey, message); if (r.out) out = r.out; else err = r.err || ''; }
  if (!out && gemKey) { const r2 = await viaGemini(gemKey, message); if (r2.out) out = r2.out; else err = (err ? err + ' | ' : '') + (r2.err || ''); }
  const moteur = out ? (orKey ? 'openrouter' : 'gemini') : null;
  res.status(200).json({ reply: out || null, moteur: moteur, error: out ? null : (err || 'vide') });
};
