'use strict';
/*
 * TENCHIKHO CONTROL PANEL — backend real do painel (módulo do servidor principal)
 * - Dados do Discord: sempre via OAuth do usuário + token do bot (nunca vai ao navegador).
 * - Configurações por servidor: gravadas em DATA_DIR/panel.json (atômico) com versão incremental.
 * - Sincronização com o bot: API autenticada por BOT_API_KEY (/api/bot/v1/*), o bot busca a config e confirma (ack).
 * - Estatísticas/registros: somente o que o bot (ou o próprio painel) realmente informou. Sem números inventados.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ───────────── Módulos e esquemas de configuração (validados no servidor) ─────────────
const F = {
  bool: (label, def = false) => ({ t: 'bool', label, def }),
  num: (label, def, min, max) => ({ t: 'num', label, def, min, max }),
  text: (label, def = '', max = 200, multi = false) => ({ t: 'text', label, def, max, multi }),
  chan: (label, kind = 'text') => ({ t: 'chan', label, kind, def: null }),
  chans: (label, kind = 'text') => ({ t: 'chans', label, kind, def: [] }),
  role: (label) => ({ t: 'role', label, def: null }),
  roles: (label) => ({ t: 'roles', label, def: [] }),
  sel: (label, options, def) => ({ t: 'sel', label, options, def: def || options[0][0] }),
  list: (label, max = 30, item = 40) => ({ t: 'list', label, max, item, def: [] }),
  rewards: (label) => ({ t: 'rewards', label, def: [] }),
  url: (label) => ({ t: 'url', label, def: '' })
};
const MODULES = {
  tickets: { name: 'Tickets', emoji: '🎫', desc: 'Canais privados de atendimento, transcrição automática e avaliação ao final de cada conversa.', fields: {
    panelChannel: F.chan('Canal do painel de tickets'), category: F.chan('Categoria onde os tickets são criados', 'category'), logChannel: F.chan('Canal de registros'),
    supportRoles: F.roles('Cargos da equipe de suporte'), maxOpenPerUser: F.num('Tickets abertos por pessoa', 1, 1, 10), transcript: F.bool('Gerar transcrição ao fechar', true), rating: F.bool('Pedir avaliação ao final', true),
    welcomeMessage: F.text('Mensagem de abertura', 'Olá! Explique o que você precisa e a equipe responde em breve.', 500, true) } },
  moderacao: { name: 'Moderação', emoji: '🛡️', desc: 'Proteja o servidor automaticamente contra spam, raids, convites e palavras proibidas.', fields: {
    logChannel: F.chan('Canal de registros de moderação'), exemptRoles: F.roles('Cargos isentos'), blockSpam: F.bool('Bloquear spam', true), blockInvites: F.bool('Bloquear convites de outros servidores'),
    blockLinks: F.bool('Bloquear links'), bannedWords: F.list('Palavras proibidas', 50, 30), warnLimit: F.num('Avisos até punir', 3, 1, 20), punishment: F.sel('Punição ao atingir o limite', [['mute', 'Silenciar'], ['kick', 'Expulsar'], ['ban', 'Banir']], 'mute'),
    muteMinutes: F.num('Duração do silenciamento (min)', 60, 1, 40320), raidProtection: F.bool('Proteção contra raid') } },
  automacao: { name: 'Automação', emoji: '⚙️', desc: 'Boas-vindas, cargo automático, despedida e verificação de novos membros.', fields: {
    welcomeChannel: F.chan('Canal de boas-vindas'), welcomeMessage: F.text('Mensagem de boas-vindas', 'Bem-vindo(a), {user}!', 500, true), autoRole: F.role('Cargo automático para novos membros'),
    goodbyeChannel: F.chan('Canal de despedida'), goodbyeMessage: F.text('Mensagem de despedida', '{user} saiu do servidor.', 300, true), verification: F.bool('Exigir verificação'), verifyRole: F.role('Cargo após a verificação') } },
  musica: { name: 'Música e Rádio', emoji: '🎵', desc: 'Música no servidor com fila compartilhada, playlists pessoais e rádio 24 horas.', fields: {
    commandChannels: F.chans('Canais onde os comandos funcionam'), djRole: F.role('Cargo de DJ'), defaultVolume: F.num('Volume padrão (%)', 50, 1, 100), maxQueue: F.num('Tamanho máximo da fila', 100, 1, 500),
    radio24h: F.bool('Rádio 24 horas'), radioUrl: F.url('Link da rádio (https)'), leaveWhenEmpty: F.bool('Sair do canal de voz quando ficar vazio', true) } },
  diversao: { name: 'Diversão e Memes', emoji: '🎉', desc: 'Memes aleatórios, jogos, quizzes e ranking de jogadores.', fields: {
    memeChannel: F.chan('Canal de memes'), gameChannels: F.chans('Canais de jogos'), memes: F.bool('Comandos de meme', true), games: F.bool('Jogos e quizzes', true),
    cooldownSeconds: F.num('Intervalo entre comandos (s)', 5, 0, 600), leaderboard: F.bool('Ranking de jogadores', true) } },
  niveis: { name: 'Níveis e XP', emoji: '📈', desc: 'XP, níveis, ranking e recompensas automáticas para quem mais participa.', fields: {
    announceChannel: F.chan('Canal de avisos de nível'), xpMin: F.num('XP mínimo por mensagem', 10, 1, 500), xpMax: F.num('XP máximo por mensagem', 20, 1, 1000), cooldownSeconds: F.num('Intervalo entre ganhos (s)', 60, 0, 3600),
    multiplier: F.num('Multiplicador de XP', 1, 0.1, 10), levelUpMessage: F.text('Mensagem de novo nível', 'Parabéns {user}, você chegou ao nível {level}!', 300), ignoredChannels: F.chans('Canais sem XP'), ignoredRoles: F.roles('Cargos sem XP'), rewards: F.rewards('Recompensas por nível') } },
  ia: { name: 'TENCHIKHO IA', emoji: '🤖', desc: 'Assistente inteligente para ajudar a comunidade, responder dúvidas e interagir nos canais.', fields: {
    channels: F.chans('Canais onde a IA responde'), allowedRoles: F.roles('Cargos que podem usar (vazio = todos)'), replyOnMention: F.bool('Responder quando for mencionada', true),
    cooldownSeconds: F.num('Intervalo por pessoa (s)', 10, 0, 600), personality: F.text('Personalidade / instruções', '', 800, true), language: F.sel('Idioma das respostas', [['pt-BR', 'Português'], ['en', 'English'], ['es', 'Español']], 'pt-BR') } },
  loja: { name: 'Loja', emoji: '🛒', desc: 'Loja independente para cada servidor, com produtos, carrinho, pedidos e vendas.', fields: {
    ordersChannel: F.chan('Canal de pedidos'), staffRoles: F.roles('Cargos que gerenciam pedidos'), currencyName: F.text('Nome da moeda', 'Moedas', 20), currencySymbol: F.text('Símbolo da moeda', '🪙', 4),
    dailyAmount: F.num('Recompensa diária', 100, 0, 1000000), taxPercent: F.num('Taxa sobre vendas (%)', 0, 0, 50) } }
};
const MODULE_IDS = Object.keys(MODULES);
const CH_KIND = { text: [0, 5], voice: [2, 13], category: [4] };
const EVENT_TYPES = ['module', 'settings', 'security', 'integration', 'sync', 'command', 'moderation', 'member', 'ticket', 'music', 'level', 'system', 'error'];
const LEVELS = ['info', 'warn', 'error'];
const DAY = 86400000;
const hex = /^#[0-9a-fA-F]{6}$/;

function createPanel(deps) {
  const { DATA_DIR, BOT_TOKEN, CLIENT_ID, BOT_API_KEY, STAFF_IDS, SITE_URL, discord, listGuilds, guildDetail, getBotGuildIds, getBotProfile, shapeUser, getPlan, newsSummary, sendJson, env } = deps;
  const FILE = path.join(DATA_DIR, 'panel.json');

  // ───────────── Armazenamento ─────────────
  let db;
  const emptyDb = () => ({ guilds: {}, users: {}, bot: { lastSeen: 0, version: '', ping: null, uptimeSeconds: null, guilds: null }, support: [], seq: 0 });
  try { db = Object.assign(emptyDb(), JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch { db = emptyDb(); }
  let timer = null;
  function flush() { if (timer) { clearTimeout(timer); timer = null; } try { fs.mkdirSync(DATA_DIR, { recursive: true }); const tmp = `${FILE}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, FILE); } catch (e) { console.error('[painel] falha ao gravar:', e.message); } }
  const save = (now) => { if (now) return flush(); if (!timer) timer = setTimeout(flush, 400); };
  const rid = () => crypto.randomBytes(8).toString('hex');
  const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

  function G(id) {
    let g = db.guilds[id];
    if (!g) {
      g = db.guilds[id] = { version: 0, updatedAt: 0, modules: {}, settings: { botColor: '#A855F7', footer: '', language: 'pt-BR' }, security: { ownerOnly: false, antiRaid: false, minAccountAgeDays: 0, verification: 'none' },
        integrations: { alertWebhook: '' }, sync: { ackVersion: 0, ackAt: 0 }, stats: { total: { commands: 0, messages: 0, joins: 0, leaves: 0 }, daily: {}, moduleUsage: {}, members: {} }, events: [], notifReadAt: {} };
    }
    return g;
  }
  const U = (id) => db.users[id] || (db.users[id] = { prefs: { language: 'pt-BR', timezone: 'America/Sao_Paulo', autoRefresh: 60, compact: false, notify: { module: true, bot: true, system: true } }, firstSeen: Date.now(), lastSeen: Date.now(), lastLogin: Date.now() });
  function addEvent(gid, e) {
    const g = G(gid);
    g.events.unshift({ id: rid(), t: Date.now(), level: 'info', source: 'site', notify: false, ...e });
    if (g.events.length > 1500) g.events.length = 1500;
    save();
  }
  const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/\r\n?/g, '\n').trim().slice(0, max);
  const oneLine = (s, max) => clean(s, max).replace(/\s*\n+\s*/g, ' ');

  // ───────────── Limites ─────────────
  const buckets = new Map();
  function limited(key, max, ms) {
    const now = Date.now(); const a = (buckets.get(key) || []).filter((t) => now - t < ms);
    if (a.length >= max) { buckets.set(key, a); return true; }
    a.push(now); buckets.set(key, a); if (buckets.size > 20000) buckets.delete(buckets.keys().next().value); return false;
  }

  // ───────────── Recursos do Discord (canais, cargos) ─────────────
  const resCache = new Map();
  async function resources(gid, force) {
    const c = resCache.get(gid);
    if (!force && c && Date.now() - c.t < 60000) return c.data;
    if (!BOT_TOKEN) return { ok: false, reason: 'bot_token', channels: [], roles: [] };
    const [ch, ro] = await Promise.allSettled([discord(`/guilds/${gid}/channels`, { bot: true }), discord(`/guilds/${gid}/roles`, { bot: true })]);
    if (ch.status !== 'fulfilled' || ro.status !== 'fulfilled') {
      const st = (ch.reason && ch.reason.status) || (ro.reason && ro.reason.status);
      return { ok: false, reason: st === 403 || st === 404 ? 'bot_not_in_guild' : 'unavailable', channels: [], roles: [] };
    }
    const cats = new Map(ch.value.filter((x) => x.type === 4).map((x) => [x.id, x.name]));
    const data = { ok: true,
      channels: ch.value.map((x) => ({ id: x.id, name: x.name, type: x.type, parent: x.parent_id ? cats.get(x.parent_id) || null : null, position: x.position || 0 })).sort((a, b) => a.position - b.position),
      roles: ro.value.filter((r) => r.name !== '@everyone').map((r) => ({ id: r.id, name: r.name, color: r.color ? '#' + r.color.toString(16).padStart(6, '0') : null, position: r.position, managed: !!r.managed, admin: (BigInt(r.permissions || '0') & 8n) === 8n })).sort((a, b) => b.position - a.position) };
    resCache.set(gid, { t: Date.now(), data }); if (resCache.size > 200) resCache.delete(resCache.keys().next().value);
    return data;
  }

  // ───────────── Validação de campos ─────────────
  function validateValue(def, v, res, errs, key) {
    const bad = (m) => { errs[key] = m; return undefined; };
    const needRes = () => !res.ok && (errs[key] = 'Não foi possível validar canais e cargos agora. Confirme que o bot está no servidor e tente de novo.');
    switch (def.t) {
      case 'bool': return typeof v === 'boolean' ? v : bad('Valor inválido.');
      case 'num': { const n = Number(v); if (!Number.isFinite(n) || n < def.min || n > def.max) return bad(`Use um número entre ${def.min} e ${def.max}.`); return def.min < 1 && def.max <= 10 ? Math.round(n * 100) / 100 : Math.round(n); }
      case 'text': { const s = def.multi ? clean(v, def.max) : oneLine(v, def.max); if (/<\s*script|javascript\s*:/i.test(s)) return bad('Conteúdo não permitido.'); return s; }
      case 'url': { const s = oneLine(v, 300); if (s && !/^https:\/\/[^\s"'<>]+$/i.test(s)) return bad('O link precisa começar com https://'); return s; }
      case 'sel': return def.options.some((o) => o[0] === v) ? v : bad('Opção inválida.');
      case 'chan': { if (v === null || v === '') return null; if (needRes()) return undefined; const c = res.channels.find((x) => x.id === String(v)); if (!c || !CH_KIND[def.kind].includes(c.type)) return bad('Canal inválido para este servidor.'); return c.id; }
      case 'chans': { if (!Array.isArray(v) || v.length > 25) return bad('Escolha até 25 canais.'); if (v.length && needRes()) return undefined; const out = []; for (const x of v) { const c = res.channels.find((q) => q.id === String(x)); if (!c || !CH_KIND[def.kind].includes(c.type)) return bad('Um dos canais é inválido.'); if (!out.includes(c.id)) out.push(c.id); } return out; }
      case 'role': { if (v === null || v === '') return null; if (needRes()) return undefined; const r = res.roles.find((x) => x.id === String(v)); return r ? r.id : bad('Cargo inválido para este servidor.'); }
      case 'roles': { if (!Array.isArray(v) || v.length > 25) return bad('Escolha até 25 cargos.'); if (v.length && needRes()) return undefined; const out = []; for (const x of v) { const r = res.roles.find((q) => q.id === String(x)); if (!r) return bad('Um dos cargos é inválido.'); if (!out.includes(r.id)) out.push(r.id); } return out; }
      case 'list': { if (!Array.isArray(v) || v.length > def.max) return bad(`Máximo de ${def.max} itens.`); return [...new Set(v.map((x) => oneLine(x, def.item)).filter(Boolean))]; }
      case 'rewards': { if (!Array.isArray(v) || v.length > 20) return bad('Máximo de 20 recompensas.'); if (v.length && needRes()) return undefined; const out = []; for (const x of v) { const lv = Number(x && x.level); const r = res.roles.find((q) => q.id === String(x && x.role)); if (!Number.isInteger(lv) || lv < 1 || lv > 1000 || !r) return bad('Recompensa inválida (nível 1–1000 e um cargo do servidor).'); out.push({ level: lv, role: r.id }); } return out; }
    }
    return bad('Campo desconhecido.');
  }
  async function validateConfig(mid, input, gid) {
    const def = MODULES[mid]; const keys = Object.keys(input || {}).filter((k) => def.fields[k]);
    const needsDiscord = keys.some((k) => ['chan', 'chans', 'role', 'roles', 'rewards'].includes(def.fields[k].t));
    const res = needsDiscord ? await resources(gid) : { ok: true, channels: [], roles: [] };
    const errs = {}; const out = {};
    for (const k of keys) { const v = validateValue(def.fields[k], input[k], res, errs, k); if (v !== undefined && !errs[k]) out[k] = v; }
    return { out, errs };
  }
  const defaults = (mid) => Object.fromEntries(Object.entries(MODULES[mid].fields).map(([k, d]) => [k, d.def]));
  function moduleState(g, mid) { const m = g.modules[mid]; return { enabled: !!(m && m.enabled), config: { ...defaults(mid), ...((m && m.config) || {}) }, updatedAt: m ? m.updatedAt || null : null, updatedBy: m ? m.updatedBy || null : null }; }
  const schemaOf = (mid) => ({ id: mid, name: MODULES[mid].name, emoji: MODULES[mid].emoji, description: MODULES[mid].desc, fields: Object.entries(MODULES[mid].fields).map(([key, d]) => ({ key, type: d.t, label: d.label, kind: d.kind, min: d.min, max: d.max, options: d.options, multi: d.multi })) });

  // ───────────── Sincronização ─────────────
  const botOnline = () => db.bot.lastSeen && Date.now() - db.bot.lastSeen < 150000;
  function syncState(g) {
    if (!g.version) return { state: 'sem_alteracoes', version: 0, ackVersion: 0 };
    return { state: g.sync.ackVersion >= g.version ? 'sincronizado' : 'pendente', version: g.version, ackVersion: g.sync.ackVersion, ackAt: g.sync.ackAt || null, botOnline: !!botOnline() };
  }
  function bump(gid, userName) { const g = G(gid); g.version++; g.updatedAt = Date.now(); g.lastChangeBy = userName || null; save(); return g; }
  async function webhook(gid, title, text) {
    const url = G(gid).integrations.alertWebhook; if (!url) return;
    try { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Tenchikho Painel', embeds: [{ title: String(title).slice(0, 200), description: String(text).slice(0, 500), color: 0xA855F7, timestamp: new Date().toISOString() }], allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(5000) });
      if (!r.ok) addEvent(gid, { type: 'integration', level: 'warn', text: `O webhook de alertas respondeu ${r.status}.`, notify: true });
    } catch (e) { addEvent(gid, { type: 'integration', level: 'warn', text: 'Não foi possível enviar o alerta pelo webhook.', notify: true }); }
  }

  // ───────────── Helpers HTTP ─────────────
  const fail = (res, s, error, extra) => sendJson(res, s, { error, ...extra });
  function readBody(req, limit = 96 * 1024) {
    return new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('Corpo da requisição grande demais.'), { status: 413 })); req.destroy(); return; } chunks.push(c); });
      req.on('end', () => { if (!chunks.length) return resolve({}); try { const j = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(j && typeof j === 'object' ? j : {}); } catch { reject(Object.assign(new Error('JSON inválido.'), { status: 400 })); } });
      req.on('error', reject);
    });
  }
  const originOk = (req) => { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };
  const dErr = (e) => e && e.status === 429 ? 'O Discord limitou as requisições. Aguarde alguns segundos.' : e && e.status === 401 ? 'Sua autorização do Discord expirou. Conecte novamente.' : 'Não foi possível consultar o Discord agora.';
  const sf2date = (id) => { try { return Number((BigInt(id) >> 22n) + 1420070400000n); } catch { return null; } };
  const csv = (rows) => '\ufeff' + rows.map((r) => r.map((c) => { let s = String(c == null ? '' : c); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');

  // ───────────── Página (shell) ─────────────
  const PUB = path.join(__dirname, 'public');
  const MIME = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  function sendFile(req, res, file, cache) {
    let data; try { data = fs.readFileSync(file); } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado.'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Content-Length': data.length, 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : data);
  }
  function shell(req, res) {
    let html; try { html = fs.readFileSync(path.join(PUB, 'shell.html')); } catch { res.writeHead(500); return res.end('Painel indisponível.'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length, 'Cache-Control': 'no-cache',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https://cdn.discordapp.com https://*.discordapp.com; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
    res.end(req.method === 'HEAD' ? undefined : html);
  }

  // ───────────── Status público (real) ─────────────
  async function publicStatus() {
    const bot = await getBotGuildIds().catch(() => ({ set: null }));
    const profile = await getBotProfile().catch(() => null);
    const hb = db.bot;
    return {
      online: botOnline() ? true : (hb.lastSeen ? false : null),
      heartbeatAt: hb.lastSeen || null, pingMs: botOnline() ? hb.ping : null, uptimeSeconds: botOnline() ? hb.uptimeSeconds : null, version: hb.version || null,
      guildCount: bot.set ? bot.set.size : null, tokenConfigured: Boolean(BOT_TOKEN), botName: profile && profile.name || null,
      memberTotal: Object.values(db.guilds).reduce((n, g) => { const ms = Object.entries(g.stats.members); return n + (ms.length ? ms.sort()[ms.length - 1][1] : 0); }, 0) || null
    };
  }

  // ───────────── Rotas autenticadas (usuário) ─────────────
  async function guard(ctx, gid, { write } = {}) {
    if (!ctx.session) return { status: 401, error: 'Conecte sua conta Discord.', code: 'unauthenticated' };
    let list; try { ({ list } = await listGuilds(ctx)); } catch (e) { return { status: e.status === 401 ? 401 : 502, error: dErr(e) }; }
    const g = list.find((x) => x.id === gid);
    if (!g) return { status: 404, error: 'Servidor não encontrado na sua conta.' };
    if (!g.canManage) return { status: 403, error: 'Você não tem permissão para administrar este servidor.' };
    if (write && G(gid).security.ownerOnly && !g.owner) return { status: 403, error: 'Este servidor permite alterações somente ao dono (Segurança e proteção).', code: 'owner_only' };
    return { g };
  }

  async function userApi(ctx, url) {
    const { req, res } = ctx; const m = req.method; const p = url.pathname.slice('/painel/api'.length) || '/';
    const mutating = m !== 'GET' && m !== 'HEAD';
    if (mutating && (!originOk(req) || req.headers['x-tk-panel'] !== '1')) return fail(res, 403, 'Requisição não permitida.');
    if (p === '/status' && m === 'GET') return sendJson(res, 200, await publicStatus());
    if (!ctx.session) return fail(res, 401, 'Conecte sua conta Discord.', { code: 'unauthenticated' });
    const uid = ctx.session.u.id; const me = shapeUser(ctx.session.u); const user = U(uid); user.lastSeen = Date.now();
    if (limited('u:' + uid, mutating ? 60 : 400, 60000)) return fail(res, 429, 'Muitas requisições. Aguarde um instante.');
    let body = {}; if (mutating) { try { body = await readBody(req); } catch (e) { return fail(res, e.status || 400, e.message); } }
    let g;

    // — conta —
    if (p === '/me' && m === 'GET') {
      const created = sf2date(uid);
      return sendJson(res, 200, { user: me, createdAt: created, firstSeen: user.firstSeen, lastLogin: user.lastLogin, selectedGuildId: ctx.session.g || null, session: { expiresAt: ctx.session.exp || null, scopes: ['identify', 'guilds'] }, prefs: user.prefs, staff: STAFF_IDS.has(uid), plan: getPlan(uid) });
    }
    if (p === '/prefs' && m === 'POST') {
      const pr = user.prefs; const b = body;
      if (b.language !== undefined) { if (!['pt-BR', 'en', 'es'].includes(b.language)) return fail(res, 400, 'Idioma inválido.'); pr.language = b.language; }
      if (b.timezone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: b.timezone }); } catch { return fail(res, 400, 'Fuso horário inválido.'); } pr.timezone = b.timezone; }
      if (b.autoRefresh !== undefined) { if (![0, 30, 60, 120, 300].includes(Number(b.autoRefresh))) return fail(res, 400, 'Intervalo inválido.'); pr.autoRefresh = Number(b.autoRefresh); }
      if (b.compact !== undefined) pr.compact = !!b.compact;
      if (b.notify && typeof b.notify === 'object') for (const k of ['module', 'bot', 'system']) if (typeof b.notify[k] === 'boolean') pr.notify[k] = b.notify[k];
      save(); return sendJson(res, 200, { ok: true, prefs: pr });
    }
    if (p === '/news' && m === 'GET') return sendJson(res, 200, newsSummary());
    if (p === '/modules-catalog' && m === 'GET') return sendJson(res, 200, { modules: MODULE_IDS.map(schemaOf) });

    // — servidores / visão geral —
    if (p === '/guilds' && m === 'GET') {
      let r; try { r = await listGuilds(ctx); } catch (e) { return fail(res, e.status === 401 ? 401 : 502, dErr(e)); }
      const list = r.list.map((x) => { const st = db.guilds[x.id]; return { ...x, modulesActive: st ? MODULE_IDS.filter((k) => st.modules[k] && st.modules[k].enabled).length : 0, sync: st ? syncState(st) : syncState(G(x.id)) }; });
      return sendJson(res, 200, { guilds: list, botTokenState: r.botTokenState, selectedGuildId: ctx.session.g || null, inviteUrl: CLIENT_ID ? '/invite' : null });
    }
    if (p === '/overview' && m === 'GET') {
      let r; try { r = await listGuilds(ctx); } catch (e) { return fail(res, e.status === 401 ? 401 : 502, dErr(e)); }
      const mine = r.list.filter((x) => x.canManage); const withBot = mine.filter((x) => x.botPresent);
      const today = day(); const weekAgo = Date.now() - 7 * DAY; let commands = null, messages = null; let have = false; let members = 0; let membersKnown = false; let modulesActive = 0;
      const usage = {}; const recent = [];
      for (const x of withBot) {
        const st = db.guilds[x.id]; if (Number.isFinite(x.memberCount)) { members += x.memberCount; membersKnown = true; }
        if (!st) continue;
        modulesActive += MODULE_IDS.filter((k) => st.modules[k] && st.modules[k].enabled).length;
        for (const [d, v] of Object.entries(st.stats.daily)) if (d >= day(weekAgo)) { have = true; commands = (commands || 0) + (v.commands || 0); messages = (messages || 0) + (v.messages || 0); }
        for (const [k, v] of Object.entries(st.stats.moduleUsage)) usage[k] = (usage[k] || 0) + v;
        for (const e of st.events.slice(0, 8)) recent.push({ ...e, guildId: x.id, guildName: x.name });
      }
      recent.sort((a, b) => b.t - a.t);
      return sendJson(res, 200, { totals: { manageable: mine.length, connected: withBot.length, members: membersKnown ? members : null, modulesActive, commands7d: have ? commands : null, messages7d: have ? messages : null }, usage, recent: recent.slice(0, 10), bot: await publicStatus(), today });
    }

    // — por servidor —
    const gm = /^\/g\/(\d{15,25})(\/.*)?$/.exec(p);
    if (gm) {
      const gid = gm[1]; const sub = gm[2] || '/';
      const gd = await guard(ctx, gid, { write: mutating }); if (gd.error) return fail(res, gd.status, gd.error, { code: gd.code });
      const st = G(gid); const guild = gd.g;
      const actor = { id: uid, name: me.displayName };
      if (sub === '/' && m === 'GET') {
        let d; try { d = await guildDetail(ctx, gid); } catch (e) { return fail(res, 502, dErr(e)); }
        if (d.error) return fail(res, d.status, d.error);
        if (Number.isFinite(d.guild.memberCount)) { st.stats.members[day()] = d.guild.memberCount; save(); }
        return sendJson(res, 200, { guild: d.guild, modules: MODULE_IDS.map((k) => ({ id: k, name: MODULES[k].name, emoji: MODULES[k].emoji, enabled: !!(st.modules[k] && st.modules[k].enabled) })), sync: syncState(st), botOnline: !!botOnline(), settings: st.settings, security: st.security });
      }
      if (sub === '/resources' && m === 'GET') { const r = await resources(gid, url.searchParams.get('refresh') === '1'); return sendJson(res, 200, r); }
      if (sub === '/admins' && m === 'GET') {
        const r = await resources(gid); let d = null; try { d = await discord(`/guilds/${gid}`, { bot: true }); } catch { /* indisponível */ }
        let members = null; try { const list = await discord(`/guilds/${gid}/members?limit=1000`, { bot: true }); const adminRoles = new Set(r.roles.filter((x) => x.admin).map((x) => x.id)); members = list.filter((x) => !x.user.bot && (x.roles || []).some((q) => adminRoles.has(q))).map((x) => ({ id: x.user.id, name: x.nick || x.user.global_name || x.user.username })); } catch { /* precisa da intent privilegiada de membros */ }
        return sendJson(res, 200, { ownerId: d ? d.owner_id : null, adminRoles: r.roles.filter((x) => x.admin), members, membersNote: members ? null : 'Lista de pessoas indisponível: ative a intent privilegiada "Server Members" do bot no Discord Developer Portal.' });
      }
      if (sub === '/modules' && m === 'GET') return sendJson(res, 200, { modules: MODULE_IDS.map((k) => ({ ...schemaOf(k), state: moduleState(st, k) })), sync: syncState(st) });
      let mm = /^\/modules\/([a-z]+)$/.exec(sub);
      if (mm && m === 'PUT') {
        const mid = mm[1]; if (!MODULES[mid]) return fail(res, 404, 'Módulo não encontrado.');
        if (limited('mod:' + gid, 40, 60000)) return fail(res, 429, 'Muitas alterações seguidas. Aguarde um pouco.');
        const cur = st.modules[mid] || { enabled: false, config: {} };
        let cfg = cur.config; let changed = [];
        if (body.config && typeof body.config === 'object') {
          const { out, errs } = await validateConfig(mid, body.config, gid);
          if (Object.keys(errs).length) return fail(res, 400, 'Corrija os campos destacados.', { fields: errs });
          if (out.xpMin !== undefined || out.xpMax !== undefined) { const lo = out.xpMin ?? moduleState(st, mid).config.xpMin; const hi = out.xpMax ?? moduleState(st, mid).config.xpMax; if (mid === 'niveis' && lo > hi) return fail(res, 400, 'O XP mínimo não pode passar do máximo.', { fields: { xpMin: 'Maior que o máximo.' } }); }
          cfg = { ...cur.config, ...out }; changed = Object.keys(out);
        }
        let enabled = cur.enabled; if (typeof body.enabled === 'boolean') enabled = body.enabled;
        if (enabled === cur.enabled && !changed.length) return sendJson(res, 200, { ok: true, unchanged: true, state: moduleState(st, mid), sync: syncState(st) });
        st.modules[mid] = { enabled, config: cfg, updatedAt: Date.now(), updatedBy: actor.name };
        bump(gid, actor.name);
        const what = enabled !== cur.enabled ? `${enabled ? 'ativou' : 'desativou'} o módulo ${MODULES[mid].name}` : `alterou as configurações de ${MODULES[mid].name} (${changed.length})`;
        addEvent(gid, { type: 'module', module: mid, actor, text: `${actor.name} ${what}.`, notify: true, notifyBy: uid });
        webhook(gid, `Módulo ${MODULES[mid].name}`, `${actor.name} ${what} em ${guild.name}.`);
        return sendJson(res, 200, { ok: true, state: moduleState(st, mid), sync: syncState(st) });
      }
      for (const [route, key, label] of [['/settings', 'settings', 'Personalização'], ['/security', 'security', 'Segurança e proteção']]) {
        if (sub === route && m === 'GET') return sendJson(res, 200, { [key]: st[key], sync: syncState(st) });
        if (sub === route && m === 'PUT') {
          const b = body; const next = { ...st[key] };
          if (key === 'settings') {
            if (b.botColor !== undefined) { if (!hex.test(b.botColor)) return fail(res, 400, 'Use uma cor no formato #RRGGBB.', { fields: { botColor: 'Cor inválida.' } }); next.botColor = b.botColor.toUpperCase(); }
            if (b.footer !== undefined) next.footer = oneLine(b.footer, 80);
            if (b.language !== undefined) { if (!['pt-BR', 'en', 'es'].includes(b.language)) return fail(res, 400, 'Idioma inválido.'); next.language = b.language; }
          } else {
            for (const k of ['ownerOnly', 'antiRaid']) if (b[k] !== undefined) { if (typeof b[k] !== 'boolean') return fail(res, 400, 'Valor inválido.'); next[k] = b[k]; }
            if (b.minAccountAgeDays !== undefined) { const n = Number(b.minAccountAgeDays); if (!Number.isInteger(n) || n < 0 || n > 365) return fail(res, 400, 'Idade mínima: 0 a 365 dias.', { fields: { minAccountAgeDays: 'Valor inválido.' } }); next.minAccountAgeDays = n; }
            if (b.verification !== undefined) { if (!['none', 'low', 'medium', 'high'].includes(b.verification)) return fail(res, 400, 'Nível inválido.'); next.verification = b.verification; }
            if (next.ownerOnly !== st.security.ownerOnly && !guild.owner) return fail(res, 403, 'Só o dono do servidor pode mudar essa opção.');
          }
          if (JSON.stringify(next) === JSON.stringify(st[key])) return sendJson(res, 200, { ok: true, unchanged: true, [key]: st[key], sync: syncState(st) });
          st[key] = next; bump(gid, actor.name);
          addEvent(gid, { type: key === 'security' ? 'security' : 'settings', actor, text: `${actor.name} atualizou ${label}.`, notify: true, notifyBy: uid });
          webhook(gid, label, `${actor.name} atualizou as configurações em ${guild.name}.`);
          return sendJson(res, 200, { ok: true, [key]: st[key], sync: syncState(st) });
        }
      }
      if (sub === '/integrations' && m === 'GET') return sendJson(res, 200, { alertWebhookSet: !!st.integrations.alertWebhook, alertWebhookHint: st.integrations.alertWebhook ? st.integrations.alertWebhook.replace(/(webhooks\/\d+\/).+/, '$1••••') : '', botOnline: !!botOnline(), bot: await publicStatus(), plan: getPlan(uid), news: newsSummary() });
      if (sub === '/integrations' && m === 'PUT') {
        const w = body.alertWebhook === null || body.alertWebhook === '' ? '' : String(body.alertWebhook || '');
        if (w && !/^https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/\d{15,25}\/[\w-]{20,120}$/.test(w)) return fail(res, 400, 'Use o link de um webhook do Discord (https://discord.com/api/webhooks/...).');
        st.integrations.alertWebhook = w; save();
        addEvent(gid, { type: 'integration', actor, text: `${actor.name} ${w ? 'configurou' : 'removeu'} o webhook de alertas.`, notify: true, notifyBy: uid });
        if (w) webhook(gid, 'Webhook conectado', 'Os alertas do Painel Tenchikho chegarão aqui.');
        return sendJson(res, 200, { ok: true, alertWebhookSet: !!w });
      }
      if (sub === '/stats' && m === 'GET') {
        const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 30, 7), 90); const series = [];
        for (let i = days - 1; i >= 0; i--) { const d = day(Date.now() - i * DAY); const v = st.stats.daily[d]; series.push({ day: d, commands: v ? v.commands || 0 : null, messages: v ? v.messages || 0 : null, joins: v ? v.joins || 0 : null, leaves: v ? v.leaves || 0 : null, members: st.stats.members[d] ?? null }); }
        const have = series.some((s) => s.commands !== null);
        const sum = (k) => have ? series.reduce((n, s) => n + (s[k] || 0), 0) : null;
        const ms = Object.entries(st.stats.members).sort();
        return sendJson(res, 200, { days, series, totals: { commands: sum('commands'), messages: sum('messages'), joins: sum('joins'), leaves: sum('leaves') }, allTime: have ? st.stats.total : null, moduleUsage: st.stats.moduleUsage, memberHistory: ms.slice(-days).map(([d, n]) => ({ day: d, members: n })), reporting: have, botOnline: !!botOnline() });
      }
      if (sub === '/events' && m === 'GET') {
        const q = url.searchParams; const type = q.get('type'); const level = q.get('level'); const source = q.get('source'); const text = (q.get('q') || '').toLowerCase().slice(0, 60); const mod = q.get('module');
        const before = Number(q.get('before')) || Infinity; const limit = Math.min(Math.max(Number(q.get('limit')) || 50, 1), 200);
        const list = st.events.filter((e) => e.t < before && (!type || e.type === type) && (!level || e.level === level) && (!source || e.source === source) && (!mod || e.module === mod) && (!text || (e.text + ' ' + ((e.actor && e.actor.name) || '')).toLowerCase().includes(text)));
        return sendJson(res, 200, { events: list.slice(0, limit), more: list.length > limit, types: EVENT_TYPES });
      }
      if (sub === '/notifications' && m === 'GET') {
        const readAt = st.notifReadAt[uid] || 0; const pr = user.prefs.notify;
        const list = st.events.filter((e) => e.notify && e.notifyBy !== uid && (e.source === 'bot' ? pr.bot : e.type === 'system' ? pr.system : pr.module)).slice(0, 60).map((e) => ({ ...e, unread: e.t > readAt }));
        return sendJson(res, 200, { notifications: list, unread: list.filter((x) => x.unread).length });
      }
      if (sub === '/notifications/read' && m === 'POST') { st.notifReadAt[uid] = Date.now(); save(); return sendJson(res, 200, { ok: true }); }
      if (sub === '/export.csv' && m === 'GET') {
        const kind = url.searchParams.get('kind') === 'stats' ? 'stats' : 'events'; let rows;
        if (kind === 'stats') { rows = [['dia', 'comandos', 'mensagens', 'entradas', 'saidas', 'membros']]; for (const d of Object.keys({ ...st.stats.daily, ...st.stats.members }).sort()) { const v = st.stats.daily[d] || {}; rows.push([d, v.commands ?? '', v.messages ?? '', v.joins ?? '', v.leaves ?? '', st.stats.members[d] ?? '']); } }
        else { rows = [['data_hora_utc', 'origem', 'tipo', 'nivel', 'modulo', 'autor', 'texto']]; for (const e of st.events) rows.push([new Date(e.t).toISOString(), e.source, e.type, e.level, e.module || '', e.actor ? e.actor.name : '', e.text]); }
        const out = Buffer.from(csv(rows)); res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="tenchikho-${kind}-${gid}.csv"`, 'Content-Length': out.length, 'Cache-Control': 'no-store' }); return res.end(out);
      }
      if (sub === '/refresh' && m === 'POST') { resCache.delete(gid); return sendJson(res, 200, { ok: true }); }
      return fail(res, 404, 'Rota não encontrada.');
    }

    // — suporte —
    if (p === '/support' && m === 'GET') return sendJson(res, 200, { requests: db.support.filter((x) => x.userId === uid).slice(-30).reverse().map(({ userId, ...r }) => r), supportUrl: env('SUPPORT_URL') || null });
    if (p === '/support' && m === 'POST') {
      if (limited('sup:' + uid, 3, 3600000)) return fail(res, 429, 'Você já enviou várias solicitações. Aguarde um pouco.');
      const subject = oneLine(body.subject, 100); const message = clean(body.message, 2000);
      if (subject.length < 4 || message.length < 10) return fail(res, 400, 'Escreva um assunto e uma mensagem com mais detalhes.');
      const guildId = /^\d{15,25}$/.test(String(body.guildId || '')) ? String(body.guildId) : null;
      const r = { id: rid(), userId: uid, user: me.displayName, guildId, subject, message, status: 'open', createdAt: Date.now(), replies: [] };
      db.support.push(r); if (db.support.length > 2000) db.support.shift(); save();
      const hook = env('SUPPORT_WEBHOOK_URL');
      if (/^https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\//.test(hook)) fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Tenchikho Suporte', embeds: [{ title: subject, description: message.slice(0, 1500), color: 0xA855F7, footer: { text: `${me.displayName} (${uid})${guildId ? ' • servidor ' + guildId : ''}` } }], allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(5000) }).catch(() => {});
      return sendJson(res, 201, { ok: true, id: r.id });
    }
    if (p === '/support/all' && m === 'GET') { if (!STAFF_IDS.has(uid)) return fail(res, 403, 'Acesso restrito à equipe.'); return sendJson(res, 200, { requests: db.support.slice(-200).reverse() }); }
    let sm = /^\/support\/([a-f0-9]{16})\/reply$/.exec(p);
    if (sm && m === 'POST') {
      if (!STAFF_IDS.has(uid)) return fail(res, 403, 'Acesso restrito à equipe.');
      const r = db.support.find((x) => x.id === sm[1]); if (!r) return fail(res, 404, 'Solicitação não encontrada.');
      const text = clean(body.text, 2000); if (text) r.replies.push({ by: me.displayName, text, at: Date.now() });
      if (['open', 'answered', 'closed'].includes(body.status)) r.status = body.status; else if (text) r.status = 'answered';
      save(); return sendJson(res, 200, { ok: true });
    }
    return fail(res, 404, 'Rota não encontrada.');
  }

  // ───────────── API do bot (autenticada por BOT_API_KEY) ─────────────
  function botAuth(req) {
    if (!BOT_API_KEY || BOT_API_KEY.length < 24) return 503;
    const h = String(req.headers.authorization || ''); const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
    const a = crypto.createHash('sha256').update(tok).digest(); const b = crypto.createHash('sha256').update(BOT_API_KEY).digest();
    return crypto.timingSafeEqual(a, b) ? 200 : 401;
  }
  const nn = (v, max = 1e9) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), max) : 0; };
  async function botApi(ctx, url) {
    const { req, res } = ctx; const m = req.method; const p = url.pathname.slice('/api/bot/v1'.length) || '/';
    const a = botAuth(req); if (a === 503) return fail(res, 503, 'BOT_API_KEY não configurada no servidor.'); if (a !== 200) return fail(res, 401, 'Chave inválida.');
    if (limited('bot', 600, 60000)) return fail(res, 429, 'Muitas requisições.');
    let body = {}; if (m !== 'GET') { try { body = await readBody(req, 256 * 1024); } catch (e) { return fail(res, e.status || 400, e.message); } }
    if (p === '/heartbeat' && m === 'POST') {
      db.bot = { lastSeen: Date.now(), version: oneLine(body.version, 40), ping: Number.isFinite(Number(body.ping)) ? Math.round(Number(body.ping)) : null, uptimeSeconds: Number.isFinite(Number(body.uptimeSeconds)) ? Math.floor(Number(body.uptimeSeconds)) : null, guilds: Number.isFinite(Number(body.guilds)) ? Math.floor(Number(body.guilds)) : null };
      save(); return sendJson(res, 200, { ok: true, serverTime: Date.now() });
    }
    if (p === '/guilds' && m === 'GET') return sendJson(res, 200, { guilds: Object.entries(db.guilds).filter(([, g]) => g.version > 0).map(([id, g]) => ({ id, version: g.version, updatedAt: g.updatedAt, ackVersion: g.sync.ackVersion })) });
    const gm = /^\/guilds\/(\d{15,25})(\/[a-z]+)?$/.exec(p); if (!gm) return fail(res, 404, 'Rota não encontrada.');
    const gid = gm[1]; const sub = gm[2] || ''; const st = G(gid);
    if (sub === '/config' && m === 'GET') {
      return sendJson(res, 200, { guildId: gid, version: st.version, updatedAt: st.updatedAt, modules: Object.fromEntries(MODULE_IDS.map((k) => [k, { enabled: moduleState(st, k).enabled, config: moduleState(st, k).config }])), settings: st.settings, security: st.security,
        legacy: legacyConfig(gid) });
    }
    if (sub === '/ack' && m === 'POST') {
      const v = nn(body.version); if (v > st.version) return fail(res, 400, 'Versão maior que a atual.'); if (v >= st.sync.ackVersion) { st.sync.ackVersion = v; st.sync.ackAt = Date.now(); addEvent(gid, { type: 'sync', source: 'bot', text: `O bot aplicou a configuração (versão ${v}).` }); }
      save(); return sendJson(res, 200, { ok: true });
    }
    if (sub === '/stats' && m === 'POST') {
      const d = day(); const cur = st.stats.daily[d] || (st.stats.daily[d] = { commands: 0, messages: 0, joins: 0, leaves: 0 }); const c = body.counters || {};
      for (const k of ['commands', 'messages', 'joins', 'leaves']) { const v = nn(c[k], 1e7); cur[k] += v; st.stats.total[k] += v; }
      if (body.modules && typeof body.modules === 'object') for (const [k, v] of Object.entries(body.modules)) if (MODULES[k]) st.stats.moduleUsage[k] = (st.stats.moduleUsage[k] || 0) + nn(v, 1e7);
      if (Number.isFinite(Number(body.memberCount))) st.stats.members[d] = nn(body.memberCount);
      const keys = Object.keys(st.stats.daily).sort(); while (keys.length > 400) delete st.stats.daily[keys.shift()];
      const mk = Object.keys(st.stats.members).sort(); while (mk.length > 400) delete st.stats.members[mk.shift()];
      save(); return sendJson(res, 200, { ok: true });
    }
    if (sub === '/events' && m === 'POST') {
      const list = Array.isArray(body.events) ? body.events.slice(0, 100) : []; let n = 0;
      for (const e of list) {
        const type = EVENT_TYPES.includes(e.type) ? e.type : 'system'; const level = LEVELS.includes(e.level) ? e.level : 'info'; const text = oneLine(e.text, 300); if (!text) continue;
        addEvent(gid, { source: 'bot', type, level, module: MODULES[e.module] ? e.module : undefined, actor: e.user && e.user.id ? { id: String(e.user.id).slice(0, 25), name: oneLine(e.user.name, 40) } : undefined, text, notify: level !== 'info' }); n++;
      }
      return sendJson(res, 200, { ok: true, accepted: n });
    }
    return fail(res, 404, 'Rota não encontrada.');
  }
  // Configurações legadas (páginas antigas do site) expostas ao bot sem perder nada.
  function legacyConfig(gid) {
    try { const recs = deps.readRecords().filter((r) => r.owner === `guild:${gid}`); const out = {}; for (const r of recs) (out[r.collection] = out[r.collection] || []).push(r.value); return out; } catch { return {}; }
  }

  // ───────────── Entrada ─────────────
  async function handle(ctx, url) {
    const { req, res } = ctx; const p = url.pathname;
    if (p.startsWith('/painel/api/')) { try { return await userApi(ctx, url); } catch (e) { console.error('[painel] erro:', e.message); return fail(res, 500, 'Erro interno. Tente de novo.'); } }
    if (p === '/painel/app.js' || p === '/painel/style.css') return sendFile(req, res, path.join(PUB, p.slice(8)), 'no-cache');
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return shell(req, res);
  }
  async function handleBot(ctx, url) { try { return await botApi(ctx, url); } catch (e) { console.error('[painel/bot] erro:', e.message); return fail(ctx.res, 500, 'Erro interno.'); } }
  function touchLogin(uid) { const u = U(uid); u.lastLogin = Date.now(); u.lastSeen = Date.now(); save(); }
  function start() { process.once('SIGTERM', () => { flush(); }); process.once('SIGINT', () => { flush(); }); }
  return { handle, handleBot, publicStatus, touchLogin, flush, start, _db: () => db, MODULES };
}
module.exports = { createPanel };
