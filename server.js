'use strict';
/*
 * TENCHIKHO — servidor do site/painel
 *
 * - Sem dependências externas (somente módulos nativos do Node 20+).
 * - OAuth2 do Discord (code flow) feito inteiramente no backend.
 * - Sessão em cookie HttpOnly criptografado (AES-256-GCM) com SESSION_SECRET.
 * - Client Secret, Bot Token e tokens do usuário nunca chegam ao navegador.
 */

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ───────────────────────── .env opcional (desenvolvimento local) ─────────────────────────
(function loadDotEnv() {
  try {
    const text = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || line.trim().startsWith('#')) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
  } catch { /* sem .env: usa apenas as variáveis do ambiente */ }
})();

// ───────────────────────── Configuração ─────────────────────────
const env = (name) => String(process.env[name] || '').trim();
const PORT = Number(env('PORT')) || 3000;
const IS_PROD = env('NODE_ENV') === 'production';
const CLIENT_ID = env('DISCORD_CLIENT_ID') || env('BOT_CLIENT_ID') || env('DISCORD_APPLICATION_ID');
const CLIENT_SECRET = env('DISCORD_CLIENT_SECRET');
const BOT_TOKEN = env('DISCORD_BOT_TOKEN');
const REDIRECT_URI = env('DISCORD_REDIRECT_URI');
const SESSION_SECRET = env('SESSION_SECRET');
const INVITE_PERMISSIONS = /^\d+$/.test(env('BOT_INVITE_PERMISSIONS')) ? env('BOT_INVITE_PERMISSIONS') : '1100349566038';
const DATA_DIR = env('DATA_DIR') || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'records.json');

// Endereços do Discord (podem ser trocados apenas nos testes automatizados).
const API_BASE = env('DISCORD_API_BASE') || 'https://discord.com/api/v10';
const AUTHORIZE_URL = env('DISCORD_AUTHORIZE_URL') || 'https://discord.com/oauth2/authorize';
const CDN_BASE = env('DISCORD_CDN_BASE') || 'https://cdn.discordapp.com';

const SESSION_COOKIE = 'tk_session';
const OAUTH_COOKIE = 'tk_oauth';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OAUTH_TTL_MS = 10 * 60 * 1000;
const OAUTH_SCOPES = 'identify guilds';
const BOT_SCOPES = 'bot applications.commands';
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_RECORDS_PER_OWNER = 2000;

function missingForLogin() {
  const missing = [];
  if (!CLIENT_ID) missing.push('DISCORD_CLIENT_ID');
  if (!CLIENT_SECRET) missing.push('DISCORD_CLIENT_SECRET');
  if (!REDIRECT_URI) missing.push('DISCORD_REDIRECT_URI');
  if (!SESSION_SECRET) missing.push('SESSION_SECRET');
  return missing;
}
const loginReady = () => missingForLogin().length === 0;

// ───────────────────────── Criptografia de cookies ─────────────────────────
const keyCache = new Map();
function keyFor(label) {
  if (!keyCache.has(label)) {
    keyCache.set(label, crypto.createHash('sha256').update(`tenchikho|${label}|${SESSION_SECRET}`).digest());
  }
  return keyCache.get(label);
}
function seal(obj, label) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFor(label), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64url');
}
function unseal(text, label) {
  try {
    if (!SESSION_SECRET || !text) return null;
    const buf = Buffer.from(text, 'base64url');
    if (buf.length < 29) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyFor(label), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    const out = Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
    return JSON.parse(out.toString('utf8'));
  } catch { return null; }
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ───────────────────────── Cookies e respostas ─────────────────────────
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
function addCookie(res, name, value, { maxAgeMs, clear } = {}) {
  let c = `${name}=${clear ? '' : value}; Path=/; HttpOnly; SameSite=Lax`;
  if (IS_PROD) c += '; Secure';
  c += clear ? '; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT' : `; Max-Age=${Math.floor(maxAgeMs / 1000)}`;
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : [c]);
}
function sendJson(res, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': data.length, 'Cache-Control': 'no-store' });
  res.end(data);
}
function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}
function sendHtml(res, status, html) {
  const data = Buffer.from(html);
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': data.length, 'Cache-Control': 'no-store' });
  res.end(data);
}
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) { reject(Object.assign(new Error('Corpo da requisição grande demais.'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('JSON inválido.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

// ───────────────────────── Sessão ─────────────────────────
function loadSession(req) {
  const raw = parseCookies(req)[SESSION_COOKIE];
  const s = raw ? unseal(raw, 'session') : null;
  if (!s || !s.u || !s.u.id || !s.exp || s.exp < Date.now()) return null;
  return s;
}
function persistSession(ctx) {
  if (!ctx.session) return;
  ctx.session.exp = Date.now() + SESSION_TTL_MS;
  addCookie(ctx.res, SESSION_COOKIE, seal(ctx.session, 'session'), { maxAgeMs: SESSION_TTL_MS });
  ctx.dirty = false;
}
function destroySession(ctx) {
  addCookie(ctx.res, SESSION_COOKIE, '', { clear: true });
  if (ctx.session) { guildCache.delete(ctx.session.u.id); }
  ctx.session = null;
}

// ───────────────────────── Cliente da API do Discord ─────────────────────────
async function discord(pathname, { method = 'GET', headers = {}, body, token, bot } = {}) {
  const h = { Accept: 'application/json', 'User-Agent': 'TenchikhoDashboard (site, 2.0)', ...headers };
  if (bot) h.Authorization = `Bot ${BOT_TOKEN}`;
  else if (token) h.Authorization = `Bearer ${token}`;
  const res = await fetch(API_BASE + pathname, { method, headers: h, body, signal: AbortSignal.timeout(10000) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* resposta não JSON */ }
  if (!res.ok) {
    const err = new Error((data && data.message) || `Discord respondeu ${res.status}`);
    err.status = res.status; err.discordCode = data && data.code; err.retryAfter = data && data.retry_after;
    throw err;
  }
  return data;
}
const form = (obj) => new URLSearchParams(obj).toString();
const FORM_HEADERS = { 'Content-Type': 'application/x-www-form-urlencoded' };

async function refreshUserToken(ctx) {
  const s = ctx.session;
  if (!s || !s.rt) throw Object.assign(new Error('Sem refresh token.'), { status: 401 });
  const t = await discord('/oauth2/token', {
    method: 'POST', headers: FORM_HEADERS,
    body: form({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: s.rt })
  });
  s.at = t.access_token;
  s.rt = t.refresh_token || s.rt;
  s.ea = Date.now() + (Number(t.expires_in) || 604800) * 1000;
  ctx.dirty = true;
}
async function userToken(ctx) {
  if (!ctx.session.ea || ctx.session.ea - Date.now() < 60 * 1000) await refreshUserToken(ctx);
  return ctx.session.at;
}

// Cache curto para não estourar o limite de requisições do Discord.
const guildCache = new Map(); // userId -> { t, list }
const detailCache = new Map(); // guildId -> { t, data }
let botGuildsCache = { t: 0, set: null, error: null };
const trim = (map, max) => { while (map.size > max) map.delete(map.keys().next().value); };

async function pagedGuilds(fetchPage) {
  const all = []; let after = null;
  for (let i = 0; i < 5; i++) {
    const page = await fetchPage(after);
    if (!Array.isArray(page)) break;
    all.push(...page);
    if (page.length < 200) break;
    after = page[page.length - 1].id;
  }
  return all;
}
async function getUserGuilds(ctx, { force = false } = {}) {
  const uid = ctx.session.u.id;
  const cached = guildCache.get(uid);
  if (!force && cached && Date.now() - cached.t < 45 * 1000) return cached.list;
  const load = async () => {
    const token = await userToken(ctx);
    return pagedGuilds((after) => discord(`/users/@me/guilds?with_counts=true&limit=200${after ? `&after=${after}` : ''}`, { token }));
  };
  let list;
  try { list = await load(); }
  catch (e) {
    if (e.status === 401) { await refreshUserToken(ctx); list = await load(); } else throw e;
  }
  guildCache.set(uid, { t: Date.now(), list }); trim(guildCache, 500);
  return list;
}
async function getBotGuildIds() {
  if (!BOT_TOKEN) return { set: null, error: 'no_token' };
  if (Date.now() - botGuildsCache.t < 60 * 1000) return botGuildsCache;
  try {
    const list = await pagedGuilds((after) => discord(`/users/@me/guilds?limit=200${after ? `&after=${after}` : ''}`, { bot: true }));
    botGuildsCache = { t: Date.now(), set: new Set(list.map((g) => g.id)), error: null };
  } catch (e) {
    botGuildsCache = { t: Date.now(), set: null, error: e.status === 401 ? 'invalid_token' : 'unavailable' };
  }
  return botGuildsCache;
}

// Foto e nome do bot, direto do perfil dele no Discord (cache de 10 min).
let botProfileCache = { t: 0, data: null };
async function getBotProfile() {
  if (!BOT_TOKEN) return null;
  const ttl = botProfileCache.data ? 10 * 60 * 1000 : 60 * 1000; // se falhou, tenta de novo em 1 min
  if (Date.now() - botProfileCache.t < ttl) return botProfileCache.data;
  let data = null;
  try {
    const b = await discord('/users/@me', { bot: true });
    data = { name: b.global_name || b.username || 'Tenchikho', avatarUrl: b.avatar ? `${CDN_BASE}/avatars/${b.id}/${b.avatar}.${String(b.avatar).startsWith('a_') ? 'gif' : 'png'}?size=512` : null };
  } catch (e) { console.error('[bot] perfil indisponível:', e.message); }
  botProfileCache = { t: Date.now(), data };
  return data;
}

// ───────────────────────── Formatação dos dados ─────────────────────────
const PERM_ADMIN = 0x8n;
const PERM_MANAGE_GUILD = 0x20n;
function shapeGuild(g, botSet) {
  let perms = 0n;
  try { perms = BigInt(g.permissions || '0'); } catch { /* mantém 0 */ }
  const isAdmin = Boolean(g.owner) || (perms & PERM_ADMIN) === PERM_ADMIN;
  const canManage = isAdmin || (perms & PERM_MANAGE_GUILD) === PERM_MANAGE_GUILD;
  return {
    id: String(g.id),
    name: String(g.name || ''),
    iconUrl: g.icon ? `${CDN_BASE}/icons/${g.id}/${g.icon}.${String(g.icon).startsWith('a_') ? 'gif' : 'png'}?size=128` : null,
    owner: Boolean(g.owner),
    isAdmin,
    canManage,
    memberCount: Number.isFinite(g.approximate_member_count) ? g.approximate_member_count : null,
    onlineCount: Number.isFinite(g.approximate_presence_count) ? g.approximate_presence_count : null,
    botPresent: botSet ? botSet.has(String(g.id)) : null
  };
}
function shapeUser(u) {
  const hasDisc = u.discriminator && u.discriminator !== '0';
  let avatarUrl;
  if (u.avatar) avatarUrl = `${CDN_BASE}/avatars/${u.id}/${u.avatar}.${String(u.avatar).startsWith('a_') ? 'gif' : 'png'}?size=128`;
  else {
    let idx = 0;
    try { idx = hasDisc ? Number(u.discriminator) % 5 : Number((BigInt(u.id) >> 22n) % 6n); } catch { /* padrão 0 */ }
    avatarUrl = `${CDN_BASE}/embed/avatars/${idx}.png`;
  }
  return {
    id: String(u.id),
    username: String(u.username || ''),
    displayName: String(u.global_name || u.username || 'Usuário'),
    handle: hasDisc ? `${u.username}#${u.discriminator}` : `@${u.username}`,
    avatarUrl
  };
}
async function listGuilds(ctx) {
  const [raw, bot] = await Promise.all([getUserGuilds(ctx), getBotGuildIds()]);
  const list = raw.map((g) => shapeGuild(g, bot.set));
  list.sort((a, b) => Number(b.canManage) - Number(a.canManage) || a.name.localeCompare(b.name, 'pt-BR'));
  return { list, botTokenState: bot.set ? 'ok' : bot.error };
}
function discordErrorMessage(e) {
  if (e.status === 429) return 'O Discord limitou as requisições. Aguarde alguns segundos e tente de novo.';
  if (e.status === 401) return 'Sua autorização do Discord expirou. Conecte novamente.';
  return 'Não foi possível consultar o Discord agora. Tente novamente em instantes.';
}

async function guildDetail(ctx, guildId) {
  const { list } = await listGuilds(ctx);
  const g = list.find((x) => x.id === guildId);
  if (!g) return { status: 404, error: 'Servidor não encontrado na sua conta.' };
  if (!g.canManage) return { status: 403, error: 'Você não tem permissão para administrar este servidor.' };

  const out = { ...g, channelCount: null, roleCount: null, ownerId: null, ownerName: null, description: null, botJoinedAt: null, unavailable: [] };
  if (!BOT_TOKEN) { out.unavailable.push('bot_token'); return { guild: out }; }
  if (g.botPresent === false) { out.unavailable.push('bot_not_in_guild'); return { guild: out }; }

  const cached = detailCache.get(guildId);
  if (cached && Date.now() - cached.t < 60 * 1000) return { guild: { ...out, ...cached.data } };

  const [info, channels, member] = await Promise.allSettled([
    discord(`/guilds/${guildId}?with_counts=true`, { bot: true }),
    discord(`/guilds/${guildId}/channels`, { bot: true }),
    discord(`/guilds/${guildId}/members/${CLIENT_ID}`, { bot: true })
  ]);
  const extra = {};
  if (info.status === 'fulfilled' && info.value) {
    const v = info.value;
    extra.roleCount = Array.isArray(v.roles) ? v.roles.length : null;
    extra.description = v.description || null;
    extra.ownerId = v.owner_id || null;
    if (Number.isFinite(v.approximate_member_count)) extra.memberCount = v.approximate_member_count;
    if (Number.isFinite(v.approximate_presence_count)) extra.onlineCount = v.approximate_presence_count;
  } else out.unavailable.push('guild_info');
  if (channels.status === 'fulfilled' && Array.isArray(channels.value)) {
    extra.channelCount = channels.value.filter((c) => c.type !== 4).length; // não conta categorias
  } else out.unavailable.push('channels');
  if (member.status === 'fulfilled' && member.value && member.value.joined_at) extra.botJoinedAt = member.value.joined_at;
  else out.unavailable.push('bot_joined_at');
  if (extra.ownerId) {
    if (extra.ownerId === ctx.session.u.id) extra.ownerName = ctx.session.u.global_name || ctx.session.u.username;
    else {
      try {
        const o = await discord(`/users/${extra.ownerId}`, { bot: true });
        extra.ownerName = o.global_name || o.username || null;
      } catch { out.unavailable.push('owner'); }
    }
  }
  detailCache.set(guildId, { t: Date.now(), data: { ...extra, unavailable: out.unavailable } }); trim(detailCache, 300);
  return { guild: { ...out, ...extra } };
}

// ───────────────────────── Persistência (por servidor / por usuário) ─────────────────────────
// Escopo de cada coleção: 'guild' = separado por servidor Discord; 'user' = por conta; 'global' = público.
const COLLECTION_SCOPE = {
  'painel-config': 'guild',
  'comandos-config': 'guild',
  'musica-config': 'guild',
  'niveis-xp-config': 'guild',
  'diversao-memes-config': 'guild',
  'tickets-configurados': 'guild',
  'loja-por-servidor': 'guild',
  'plano-servidores': 'user',
  'perfil-personalizacao': 'user',
  'servidor-selecionado': 'user',
  'depoimentos': 'global'
};
let dbCache = null;
function readDb() {
  if (dbCache) return dbCache;
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    dbCache = { records: Array.isArray(parsed.records) ? parsed.records : [] };
  } catch { dbCache = { records: [] }; }
  return dbCache;
}
function writeDb() {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(dbCache, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

async function handleActions(ctx, body) {
  const { action, args = {} } = body || {};
  if (!['records.list', 'records.create', 'records.replace', 'records.delete'].includes(action)) return [400, { error: 'Ação não suportada.' }];
  const collection = String(args.collection || '');
  const scope = COLLECTION_SCOPE[collection];
  if (!scope) return [400, { error: 'Coleção desconhecida.' }];

  // Leitura sem login (ou sem servidor escolhido) devolve lista vazia: não vaza nada e evita ruído no navegador.
  const emptyList = [200, { data: { records: [] }, meta: { authenticated: Boolean(ctx.session) } }];
  let ownerKey; let author = null;
  if (scope !== 'global' || action !== 'records.list') {
    if (!ctx.session) return action === 'records.list' ? emptyList : [401, { error: 'Conecte sua conta Discord para continuar.', code: 'unauthenticated' }];
    author = ctx.session.u.id;
  }
  if (scope === 'guild') {
    const guildId = ctx.session.g;
    if (!guildId) return action === 'records.list' ? emptyList : [400, { error: 'Selecione um servidor antes de configurar.', code: 'no_guild_selected' }];
    // Reconfere no Discord (com cache curto) se a conta ainda administra o servidor.
    let allowed;
    try { const { list } = await listGuilds(ctx); allowed = list.find((g) => g.id === guildId && g.canManage); }
    catch (e) { return [502, { error: discordErrorMessage(e) }]; }
    if (!allowed) return [403, { error: 'Você não tem mais permissão para administrar este servidor.', code: 'forbidden' }];
    ownerKey = `guild:${guildId}`;
  } else if (scope === 'user') ownerKey = `user:${author}`;
  else ownerKey = 'global';

  const db = readDb();
  const mine = (r) => r.collection === collection && r.owner === ownerKey;

  if (action === 'records.list') {
    const limit = Math.min(Math.max(Number(args.limit) || 100, 1), 500);
    // Mais recentes primeiro nos depoimentos; ordem de criação nas demais coleções.
    const records = db.records.filter(mine).map(publicRecord);
    return [200, { data: { records: (scope === 'global' ? records.reverse() : records).slice(0, limit) } }];
  }
  if (action === 'records.create') {
    if (!args.value || typeof args.value !== 'object' || Array.isArray(args.value)) return [400, { error: 'Dados obrigatórios.' }];
    const key = args.idempotency_key ? String(args.idempotency_key).slice(0, 200) : null;
    if (key) { const old = db.records.find((r) => mine(r) && r.idempotency_key === key); if (old) return [200, { data: publicRecord(old) }]; }
    if (db.records.filter((r) => r.owner === ownerKey).length >= MAX_RECORDS_PER_OWNER) return [409, { error: 'Limite de registros atingido.' }];
    const now = new Date().toISOString();
    const rec = { id: crypto.randomUUID(), collection, owner: ownerKey, author, value: args.value, idempotency_key: key, created_at: now };
    db.records.push(rec); writeDb();
    return [200, { data: publicRecord(rec) }];
  }
  const rec = db.records.find((r) => mine(r) && r.id === String(args.id || ''));
  if (!rec) return [404, { error: 'Registro não encontrado.' }];
  if (scope === 'global' && rec.author !== author) return [403, { error: 'Apenas o autor pode alterar este registro.' }];
  if (action === 'records.replace') {
    if (!args.value || typeof args.value !== 'object' || Array.isArray(args.value)) return [400, { error: 'Dados obrigatórios.' }];
    rec.value = args.value; rec.updated_at = new Date().toISOString(); writeDb();
    return [200, { data: publicRecord(rec) }];
  }
  db.records.splice(db.records.indexOf(rec), 1); writeDb();
  return [200, { data: { deleted: true } }];
}
function publicRecord(r) {
  return { id: r.id, collection: r.collection, value: r.value, idempotency_key: r.idempotency_key, created_at: r.created_at, updated_at: r.updated_at };
}

// ───────────────────────── Arquivos estáticos (somente a pasta /public) ─────────────────────────
let indexCache = null;
function indexPage() {
  if (!indexCache) {
    const raw = fs.readFileSync(path.join(__dirname, 'index.html'));
    indexCache = { raw, gzip: zlib.gzipSync(raw, { level: 6 }) };
  }
  return indexCache;
}
function serveIndex(req, res) {
  const page = indexPage();
  const gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  const body = gz ? page.gzip : page.raw;
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' };
  if (gz) headers['Content-Encoding'] = 'gzip';
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}
// ───────────────────────── Convite do bot (independente do login) ─────────────────────────
function handleInvite(url, res) {
  if (!CLIENT_ID) {
    return sendHtml(res, 503, `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Convite TENCHIKHO</title><body style="margin:0;background:#050008;color:#f3e8ff;font:16px system-ui;display:grid;min-height:100vh;place-items:center;padding:24px;box-sizing:border-box"><main style="max-width:520px;border:1px solid #9333ea;border-radius:22px;padding:26px;background:#10071d;box-shadow:0 0 40px #7e22ce44"><h1 style="color:#c084fc">Convite do TENCHIKHO</h1><p>O convite ainda não está configurado: falta a variável <b>DISCORD_CLIENT_ID</b> (Application ID do bot) no servidor.</p><p>Adicione-a nas variáveis de ambiente da hospedagem e publique novamente.</p><a href="/" style="color:#d8b4fe">Voltar ao site</a></main></body></html>`);
  }
  const params = new URLSearchParams({ client_id: CLIENT_ID, scope: BOT_SCOPES, permissions: INVITE_PERMISSIONS });
  const guildId = String(url.searchParams.get('guild_id') || '');
  if (/^\d{15,25}$/.test(guildId)) { params.set('guild_id', guildId); params.set('disable_guild_select', 'true'); }
  redirect(res, `${AUTHORIZE_URL}?${params.toString()}`);
}

// ───────────────────────── Login OAuth2 ─────────────────────────
function startLogin(res) {
  if (!loginReady()) return redirect(res, '/?discord_error=not_configured');
  const state = crypto.randomBytes(24).toString('base64url');
  addCookie(res, OAUTH_COOKIE, seal({ s: state, exp: Date.now() + OAUTH_TTL_MS }, 'oauth'), { maxAgeMs: OAUTH_TTL_MS });
  const params = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: 'code', scope: OAUTH_SCOPES, state, prompt: 'none' });
  redirect(res, `${AUTHORIZE_URL}?${params.toString()}`);
}
async function finishLogin(ctx, url) {
  const { res, req } = ctx;
  const pending = unseal(parseCookies(req)[OAUTH_COOKIE], 'oauth');
  addCookie(res, OAUTH_COOKIE, '', { clear: true }); // o state só vale uma vez
  const fail = (code) => redirect(res, `/?discord_error=${code}`);

  if (!loginReady()) return fail('not_configured');
  if (url.searchParams.get('error')) return fail('authorization_denied');
  const code = url.searchParams.get('code'); const state = url.searchParams.get('state');
  if (!code || !state || !pending || !pending.exp || pending.exp < Date.now() || !safeEqual(state, pending.s)) return fail('invalid_state');

  let token;
  try {
    token = await discord('/oauth2/token', { method: 'POST', headers: FORM_HEADERS, body: form({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI }) });
  } catch (e) { console.error('[oauth] troca do código falhou:', e.message); return fail('token_exchange_failed'); }
  const granted = String(token.scope || '').split(/[ ,]+/);
  if (!granted.includes('identify') || !granted.includes('guilds')) return fail('missing_scope');

  let profile;
  try { profile = await discord('/users/@me', { token: token.access_token }); }
  catch (e) { console.error('[oauth] perfil falhou:', e.message); return fail('profile_failed'); }

  ctx.session = {
    u: { id: String(profile.id), username: profile.username, global_name: profile.global_name || null, avatar: profile.avatar || null, discriminator: profile.discriminator || '0' },
    at: token.access_token, rt: token.refresh_token, ea: Date.now() + (Number(token.expires_in) || 604800) * 1000, g: null
  };
  persistSession(ctx);
  redirect(res, '/?login=ok');
}

// ───────────────────────── Roteamento ─────────────────────────
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;
  const ctx = { req, res, session: loadSession(req), dirty: false };

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Se o token foi renovado durante a requisição, grava a sessão nova antes de enviar a resposta.
  const origWriteHead = res.writeHead.bind(res);
  res.writeHead = (...args) => { if (ctx.dirty && ctx.session) persistSession(ctx); return origWriteHead(...args); };

  // ── API ──
  if (p === '/health') {
    const missing = missingForLogin();
    return sendJson(res, 200, {
      ok: true, service: 'TENCHIKHO', oauthConfigured: missing.length === 0, missing,
      botInviteConfigured: Boolean(CLIENT_ID), botTokenConfigured: Boolean(BOT_TOKEN)
    });
  }
  if (p === '/invite' && req.method === 'GET') return handleInvite(url, res);
  if (p === '/auth/discord' && req.method === 'GET') return startLogin(res);
  if (p === '/auth/discord/callback' && req.method === 'GET') return finishLogin(ctx, url);

  if (p === '/api/me' && req.method === 'GET') {
    const base = { oauthConfigured: loginReady(), missing: missingForLogin(), botConfigured: Boolean(BOT_TOKEN), botInviteConfigured: Boolean(CLIENT_ID), bot: await getBotProfile() };
    if (!ctx.session) return sendJson(res, 200, { ...base, authenticated: false, error: parseCookies(req)[SESSION_COOKIE] ? 'session_expired' : null });
    const out = { ...base, authenticated: true, user: shapeUser(ctx.session.u), selectedGuildId: ctx.session.g || null, guilds: [], guildsError: null, botTokenState: null };
    try {
      const { list, botTokenState } = await listGuilds(ctx);
      out.guilds = list; out.botTokenState = botTokenState;
      if (out.selectedGuildId && !list.some((g) => g.id === out.selectedGuildId && g.canManage)) {
        ctx.session.g = null; ctx.dirty = true; out.selectedGuildId = null;
      }
    } catch (e) {
      if (e.status === 401) { destroySession(ctx); return sendJson(res, 200, { ...base, authenticated: false, error: 'session_expired' }); }
      console.error('[api/me] servidores:', e.message);
      out.guildsError = discordErrorMessage(e);
    }
    return sendJson(res, 200, out);
  }

  const detailMatch = p.match(/^\/api\/guilds\/(\d{15,25})$/);
  if (detailMatch && req.method === 'GET') {
    if (!ctx.session) return sendJson(res, 401, { error: 'Conecte sua conta Discord.', code: 'unauthenticated' });
    try {
      const r = await guildDetail(ctx, detailMatch[1]);
      return r.error ? sendJson(res, r.status, { error: r.error }) : sendJson(res, 200, { guild: r.guild });
    } catch (e) {
      console.error('[api/guilds] erro:', e.message);
      return sendJson(res, e.status === 401 ? 401 : 502, { error: discordErrorMessage(e) });
    }
  }

  if (p === '/api/guilds/select' && req.method === 'POST') {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'Origem não permitida.' });
    if (!ctx.session) return sendJson(res, 401, { error: 'Conecte sua conta Discord.', code: 'unauthenticated' });
    let body;
    try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { error: e.message }); }
    const wanted = body && body.guildId;
    if (wanted === null) { ctx.session.g = null; persistSession(ctx); return sendJson(res, 200, { ok: true, selectedGuildId: null }); }
    if (typeof wanted !== 'string' || !/^\d{15,25}$/.test(wanted)) return sendJson(res, 400, { error: 'Servidor inválido.' });
    try {
      const { list } = await listGuilds(ctx);
      const g = list.find((x) => x.id === wanted);
      if (!g) { return sendJson(res, 404, { error: 'Servidor não encontrado na sua conta.' }); }
      if (!g.canManage) { return sendJson(res, 403, { error: 'Você não tem permissão para administrar este servidor.' }); }
      ctx.session.g = wanted; persistSession(ctx);
      return sendJson(res, 200, { ok: true, selectedGuildId: wanted, guild: g });
    } catch (e) {
      console.error('[api/guilds/select] erro:', e.message);
      return sendJson(res, e.status === 401 ? 401 : 502, { error: discordErrorMessage(e) });
    }
  }

  if (p === '/api/logout' && req.method === 'POST') {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'Origem não permitida.' });
    if (ctx.session && CLIENT_ID && CLIENT_SECRET) {
      // Revoga o token no Discord (melhor esforço, não bloqueia a saída).
      discord('/oauth2/token/revoke', { method: 'POST', headers: FORM_HEADERS, body: form({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, token: ctx.session.at }) }).catch(() => {});
    }
    destroySession(ctx);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/actions' && req.method === 'POST') {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'Origem não permitida.' });
    let body;
    try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { error: e.message }); }
    const [status, payload] = await handleActions(ctx, body);
    return sendJson(res, status, payload);
  }

  // ── Arquivos e página ──
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Método não permitido.' });
  if (p.startsWith('/api/') || p.startsWith('/auth/')) return sendJson(res, 404, { error: 'Rota não encontrada.' });
  if (p === '/' || p === '/index.html') return serveIndex(req, res);
  if (path.extname(p)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado.'); }
  return serveIndex(req, res); // o site troca de página internamente
}

function createServer() {
  return http.createServer((req, res) => {
    route(req, res).catch((e) => {
      console.error('[erro]', e && e.stack ? e.stack : e);
      if (!res.headersSent) sendJson(res, 500, { error: 'Erro interno do servidor.' });
      else res.end();
    });
  });
}

if (require.main === module) {
  const missing = missingForLogin();
  if (missing.length) console.warn(`[aviso] Login Discord desativado. Falta configurar: ${missing.join(', ')}`);
  if (!BOT_TOKEN) console.warn('[aviso] DISCORD_BOT_TOKEN ausente: não dá para saber em quais servidores o bot está nem listar canais/cargos.');
  createServer().listen(PORT, () => console.log(`TENCHIKHO online na porta ${PORT}`));
}

module.exports = { createServer };
