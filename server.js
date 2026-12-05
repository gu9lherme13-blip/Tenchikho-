require('dotenv').config();
const express = require('express');
const session = require('express-session');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const API = 'https://discord.com/api/v10';
const CLIENT_ID = process.env.DISCORD_CLIENT_ID || process.env.DISCORD_APPLICATION_ID || process.env.BOT_CLIENT_ID || '';
const BOT_CLIENT_ID = process.env.BOT_CLIENT_ID || process.env.DISCORD_APPLICATION_ID || process.env.DISCORD_CLIENT_ID || CLIENT_ID;
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || '';
const BOT_TOKEN = process.env.DISCORD_BOT_TOKEN || '';
const REDIRECT_URI = process.env.DISCORD_REDIRECT_URI || '';
const INVITE_PERMISSIONS = process.env.BOT_INVITE_PERMISSIONS || '1100349566038';
const DB_FILE = path.join(__dirname, 'data', 'records.json');

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(session({
  name: 'tenchikho.sid',
  secret: process.env.SESSION_SECRET || crypto.randomBytes(48).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 60 * 60 * 1000 }
}));
app.use(express.static(__dirname, { index: false }));

function readDb() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { return { records: [] }; }
}
function writeDb(db) {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}
function configured() {
  return Boolean(CLIENT_ID && CLIENT_SECRET && REDIRECT_URI);
}
function safeReturnPath(value) {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}
async function discordRequest(url, options = {}) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.message || `Discord API respondeu ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
}
async function refreshUserToken(req) {
  const auth = req.session.discord;
  if (!auth?.refresh_token || !CLIENT_ID || !CLIENT_SECRET) return false;
  const form = new URLSearchParams({
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    grant_type: 'refresh_token',
    refresh_token: auth.refresh_token
  });
  const refreshed = await discordRequest(`${API}/oauth2/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form
  });
  req.session.discord = { ...auth, access_token: refreshed.access_token, refresh_token: refreshed.refresh_token || auth.refresh_token, expires_at: Date.now() + (refreshed.expires_in || 604800) * 1000 };
  return true;
}
async function userGuilds(req) {
  let auth = req.session.discord;
  if (!auth?.access_token) return [];
  if (auth.expires_at && auth.expires_at < Date.now() + 30000) await refreshUserToken(req);
  auth = req.session.discord;
  try {
    return await discordRequest(`${API}/users/@me/guilds`, { headers: { Authorization: `Bearer ${auth.access_token}` } });
  } catch (error) {
    if (error.status === 401 && await refreshUserToken(req)) {
      return discordRequest(`${API}/users/@me/guilds`, { headers: { Authorization: `Bearer ${req.session.discord.access_token}` } });
    }
    throw error;
  }
}
async function checkBotInGuild(guildId) {
  if (!BOT_TOKEN || !CLIENT_ID) return null;
  try {
    await discordRequest(`${API}/guilds/${guildId}/members/${CLIENT_ID}`, { headers: { Authorization: `Bot ${BOT_TOKEN}` } });
    return true;
  } catch (error) {
    if (error.status === 404) return false;
    return null;
  }
}

app.get('/auth/discord', (req, res) => {
  if (!configured()) return res.status(503).send('Configure DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET e DISCORD_REDIRECT_URI no ambiente do servidor.');
  const state = crypto.randomBytes(24).toString('hex');
  req.session.oauthState = state;
  req.session.returnTo = safeReturnPath(req.query.returnTo);
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'identify guilds',
    state
  });
  res.redirect(`https://discord.com/oauth2/authorize?${params.toString()}`);
});

app.get('/auth/discord/callback', async (req, res) => {
  try {
    if (!configured()) return res.status(503).send('OAuth2 do Discord não configurado.');
    const { code, state, error } = req.query;
    if (error) return res.redirect('/?discord_error=authorization_denied');
    if (!code || !state || !req.session.oauthState || state !== req.session.oauthState) return res.status(400).send('Não foi possível validar a autorização. Tente conectar novamente.');
    delete req.session.oauthState;
    const form = new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: 'authorization_code',
      code: String(code),
      redirect_uri: REDIRECT_URI
    });
    const token = await discordRequest(`${API}/oauth2/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form
    });
    const profile = await discordRequest(`${API}/users/@me`, { headers: { Authorization: `Bearer ${token.access_token}` } });
    req.session.discord = {
      access_token: token.access_token,
      refresh_token: token.refresh_token,
      expires_at: Date.now() + (token.expires_in || 604800) * 1000,
      user: { id: profile.id, username: profile.username, global_name: profile.global_name, avatar: profile.avatar }
    };
    res.redirect(safeReturnPath(req.session.returnTo));
  } catch (error) {
    console.error('Falha no callback OAuth Discord:', error.message);
    res.status(502).send('Falha ao conectar com o Discord. Confira as credenciais e a Redirect URI.');
  }
});

app.get('/api/me', async (req, res) => {
  try {
    if (!req.session.discord?.access_token) return res.json({ authenticated: false, oauthConfigured: configured() });
    const guilds = await userGuilds(req);
    const manageable = guilds.filter(g => {
      try { const p = BigInt(g.permissions || '0'); return (p & 0x8n) === 0x8n || (p & 0x20n) === 0x20n; }
      catch { return false; }
    });
    const result = await Promise.all(manageable.map(async g => ({
      id: g.id,
      name: g.name,
      icon: g.icon,
      owner: Boolean(g.owner),
      botPresent: await checkBotInGuild(g.id)
    })));
    res.json({ authenticated: true, oauthConfigured: configured(), user: req.session.discord.user, guilds: result });
  } catch (error) {
    console.error('Falha ao carregar servidores:', error.message);
    res.status(502).json({ error: 'Não foi possível carregar seus servidores do Discord. Conecte novamente.' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/invite', (req, res) => {
  // O convite do bot não exige login OAuth2 do usuário, Client Secret ou Redirect URI.
  if (!BOT_CLIENT_ID) {
    return res.status(503).type('html').send(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Convite TENCHIKHO</title><body style="margin:0;background:#050008;color:#f3e8ff;font:16px system-ui;display:grid;min-height:100vh;place-items:center;padding:24px;box-sizing:border-box"><main style="max-width:520px;border:1px solid #9333ea;border-radius:22px;padding:26px;background:#10071d;box-shadow:0 0 40px #7e22ce44"><h1 style="color:#c084fc">Convite do TENCHIKHO</h1><p>O botão de convite está pronto, mas falta informar o ID da aplicação do bot na hospedagem.</p><p>No Render, adicione a variável <b>BOT_CLIENT_ID</b> com o Application ID do TENCHIKHO (Discord Developer Portal → General Information) e publique novamente.</p><p>Não é necessário configurar login Discord, Client Secret ou Redirect URI para convidar o bot.</p><a href="/" style="color:#d8b4fe">Voltar ao site</a></main></body></html>`);
  }
  const params = new URLSearchParams({ client_id: BOT_CLIENT_ID, scope: 'bot applications.commands', permissions: INVITE_PERMISSIONS });
  if (/^\d{17,20}$/.test(String(req.query.guild_id || ''))) { params.set('guild_id', String(req.query.guild_id)); params.set('disable_guild_select', 'true'); }
  res.redirect(`https://discord.com/oauth2/authorize?${params.toString()}`);
});

app.post('/actions', (req, res) => {
  const { action, args = {} } = req.body || {};
  const db = readDb();
  if (!['records.list', 'records.create', 'records.replace', 'records.delete'].includes(action)) return res.status(400).json({ error: 'Ação não suportada.' });
  if (action === 'records.list') {
    const collection = String(args.collection || '');
    const records = db.records.filter(r => r.collection === collection).slice(0, Math.min(Number(args.limit) || 100, 500));
    return res.json({ data: { records } });
  }
  if (action === 'records.create') {
    const collection = String(args.collection || '');
    if (!collection || !args.value || typeof args.value !== 'object') return res.status(400).json({ error: 'Coleção e dados são obrigatórios.' });
    if (args.idempotency_key) {
      const old = db.records.find(r => r.collection === collection && r.idempotency_key === args.idempotency_key);
      if (old) return res.json({ data: old });
    }
    const record = { id: crypto.randomUUID(), collection, value: args.value, idempotency_key: args.idempotency_key || null, created_at: new Date().toISOString() };
    db.records.push(record); writeDb(db); return res.json({ data: record });
  }
  const index = db.records.findIndex(r => r.collection === args.collection && r.id === args.id);
  if (index < 0) return res.status(404).json({ error: 'Registro não encontrado.' });
  if (action === 'records.replace') { db.records[index].value = args.value; db.records[index].updated_at = new Date().toISOString(); writeDb(db); return res.json({ data: db.records[index] }); }
  db.records.splice(index, 1); writeDb(db); return res.json({ data: { deleted: true } });
});

app.get('/health', (_req, res) => res.json({ ok: true, service: 'TENCHIKHO API', discordOAuthConfigured: configured(), botInviteConfigured: Boolean(BOT_CLIENT_ID), botTokenConfigured: Boolean(BOT_TOKEN) }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.listen(PORT, () => console.log(`TENCHIKHO online na porta ${PORT}`));
