// Enregistrement manuel d'un ID dans le registre adriano-ids
const REG = process.env.REGISTRY_URL || 'https://adriano-ids.donalddh02.workers.dev';

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Methode non autorisee.' }); return; }
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  b = b || {};
  const adminPin = process.env.ADMIN_PIN || '';
  const token = process.env.REGISTRY_TOKEN || '';
  if (!adminPin || !token) { res.status(500).json({ error: 'Espace admin non configure.' }); return; }
  if (String(b.pin || '').trim() !== adminPin) { res.status(401).json({ error: 'Code incorrect.' }); return; }
  const id = String(b.id || '').replace(/\s/g, '');
  if (!/^[0-9]{5,}$/.test(id)) { res.status(400).json({ error: 'ID invalide : chiffres uniquement, 5 minimum.' }); return; }
  const depot = Math.max(0, Math.round(Number(b.depot) || 0));
  const url = REG + '/postback?token=' + encodeURIComponent(token) + '&id=' + encodeURIComponent(id) + '&depot=' + depot + '&subid=admin';
  try {
    const r = await fetch(url);
    const txt = await r.text();
    let j = {};
    try { j = JSON.parse(txt); } catch (e) { j = { raw: txt }; }
    if (!r.ok || (j && j.ok === false)) {
      res.status(502).json({ error: (j && (j.error || j.message)) || 'Le registre a refuse.', detail: String(txt).slice(0, 200) });
      return;
    }
    res.status(200).json({ ok: true, id: id, depot: depot, registre: j });
  } catch (e) {
    res.status(502).json({ error: 'Registre injoignable.' });
  }
};
