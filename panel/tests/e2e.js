// Teste de integração do Control Panel: sobe o servidor real + um "Discord" falso (API compatível) + um "bot" falso que usa a API do bot.
const http = require('http'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path');
const A = '111111111111111111', B = '222222222222222222', C = '333333333333333333', OWNER_USER = '900000000000000001', ADMIN_USER = '900000000000000002', STRANGER = '900000000000000003';
const BOT_TOKEN = 'BOT-TOKEN-SECRETO-QUE-NAO-PODE-VAZAR', BOT_KEY = 'chave-da-api-do-bot-com-mais-de-24-caracteres';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tkp-'));
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : (fail++, console.log('FALHOU:', m)); };

// ── Discord falso ──
const GUILD = (id, name) => ({ id, name, icon: null });
const channels = [{ id: '5001', name: 'geral', type: 0, position: 1 }, { id: '5002', name: 'tickets', type: 4, position: 0 }, { id: '5003', name: 'Música', type: 2, position: 2 }, { id: '5004', name: 'logs', type: 0, position: 3, parent_id: '5002' }];
const roles = [{ id: '6001', name: '@everyone', permissions: '0', position: 0 }, { id: '6002', name: 'Suporte', permissions: '0', position: 2, color: 255 }, { id: '6003', name: 'Admin', permissions: '8', position: 3, color: 0 }, { id: '6004', name: 'Membro', permissions: '0', position: 1 }];
const userGuilds = { u_owner: [{ ...GUILD(A, 'Servidor A'), owner: true, permissions: '8', approximate_member_count: 120, approximate_presence_count: 40 }, { ...GUILD(B, 'Servidor B'), owner: false, permissions: '32', approximate_member_count: 30 }, { ...GUILD(C, 'Servidor C'), owner: false, permissions: '0' }],
  u_admin: [{ ...GUILD(A, 'Servidor A'), owner: false, permissions: '8', approximate_member_count: 120 }], u_stranger: [{ ...GUILD(C, 'Servidor C'), owner: false, permissions: '0' }] };
const discordMock = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const auth = req.headers.authorization || ''; const isBot = auth.startsWith('Bot '); const send = (s, b) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
  const p = u.pathname;
  if (p === '/users/@me/guilds') return send(200, isBot ? [GUILD(A, 'Servidor A'), GUILD(B, 'Servidor B')] : (userGuilds[auth.slice(7)] || []));
  if (p === '/users/@me') return send(200, { id: '777', username: 'tenchikho', global_name: 'Tenchikho', avatar: null });
  let m;
  if ((m = /^\/guilds\/(\d+)$/.exec(p))) return [A, B].includes(m[1]) ? send(200, { id: m[1], owner_id: OWNER_USER, roles, approximate_member_count: m[1] === A ? 120 : 30, approximate_presence_count: 40 }) : send(404, { message: 'Unknown Guild' });
  if ((m = /^\/guilds\/(\d+)\/channels$/.exec(p))) return [A, B].includes(m[1]) ? send(200, channels) : send(403, { message: 'Missing Access' });
  if ((m = /^\/guilds\/(\d+)\/roles$/.exec(p))) return [A, B].includes(m[1]) ? send(200, roles) : send(403, { message: 'Missing Access' });
  if (/^\/guilds\/\d+\/members\/\d+$/.test(p)) return send(200, { joined_at: '2026-01-01T00:00:00Z' });
  if (/^\/guilds\/\d+\/members$/.test(p)) return send(403, { message: 'Missing Access', code: 50001 });
  if ((m = /^\/users\/(\d+)$/.exec(p))) return send(200, { id: m[1], username: 'dono', global_name: 'Dono' });
  send(404, { message: 'nope' });
});

(async () => {
  await new Promise((r) => discordMock.listen(4210, r));
  Object.assign(process.env, { DATA_DIR: tmp, SESSION_SECRET: 'segredo-de-teste-123456789012345678901234', DISCORD_API_BASE: 'http://localhost:4210', DISCORD_CLIENT_ID: '777', DISCORD_CLIENT_SECRET: 'cs', DISCORD_REDIRECT_URI: 'http://localhost:4211/auth/discord/callback', DISCORD_BOT_TOKEN: BOT_TOKEN, BOT_API_KEY: BOT_KEY, NEWS_ADMIN_IDS: OWNER_USER, PORT: '4211' });
  const srv = require(path.join(__dirname, '..', '..', 'server.js'));
  const server = srv.createServer(); await new Promise((r) => server.listen(4211, r));
  const key = crypto.createHash('sha256').update('tenchikho|session|' + process.env.SESSION_SECRET).digest();
  const seal = (o) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); const e = Buffer.concat([c.update(JSON.stringify(o), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), e]).toString('base64url'); };
  const sess = (id, at) => 'tk_session=' + seal({ u: { id, username: 'user' + id.slice(-1), global_name: 'Usuário ' + id.slice(-1), avatar: null, discriminator: '0' }, at, rt: 'r', ea: Date.now() + 1e9, g: null, exp: Date.now() + 1e9 });
  const BASE = 'http://localhost:4211'; const seen = [];
  const req = async (cookie, p, { method = 'GET', body, hdr = {}, key: k } = {}) => {
    const r = await fetch(BASE + p, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...(k ? { Authorization: 'Bearer ' + k } : {}), ...(method !== 'GET' && !k ? { 'X-TK-Panel': '1' } : {}), ...hdr }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); seen.push(t); let j = null; try { j = JSON.parse(t); } catch { /* texto */ } return { s: r.status, j, t, h: r.headers };
  };
  const owner = sess(OWNER_USER, 'u_owner'), admin = sess(ADMIN_USER, 'u_admin'), stranger = sess(STRANGER, 'u_stranger');

  // páginas e autenticação
  let r = await req(null, '/painel'); ok(r.s === 200 && /CONTROL PANEL/.test(r.t), 'shell /painel');
  r = await req(null, '/painel/app.js'); ok(r.s === 200, 'app.js'); r = await req(null, '/painel/style.css'); ok(r.s === 200, 'css');
  r = await req(null, '/painel/api/me'); ok(r.s === 401, 'sem login 401');
  r = await req(null, '/painel/api/g/' + A + '/modules'); ok(r.s === 401, 'módulos sem login 401');
  r = await req(owner, '/painel/api/me'); ok(r.s === 200 && r.j.user.id === OWNER_USER && r.j.staff === true, 'me do dono');
  r = await req(admin, '/painel/api/me'); ok(r.j.staff === false, 'admin comum não é staff');
  r = await req(null, '/painel/api/g/' + A + '/modules', { method: 'PUT', body: {} }); ok(r.s === 403 || r.s === 401, 'PUT sem login recusado');
  // servidores e permissões
  r = await req(owner, '/painel/api/guilds'); ok(r.s === 200 && r.j.guilds.length === 3, 'lista de servidores'); const ga = r.j.guilds.find((g) => g.id === A), gc = r.j.guilds.find((g) => g.id === C);
  ok(ga.botPresent === true && ga.canManage && ga.owner, 'servidor A: bot presente e dono'); ok(gc.canManage === false, 'servidor C sem permissão'); ok(r.j.guilds.find((g) => g.id === B).canManage, 'B gerente');
  r = await req(owner, '/painel/api/g/' + C + '/modules'); ok(r.s === 403, 'sem permissão em C → 403');
  r = await req(owner, '/painel/api/g/999999999999999999/modules'); ok(r.s === 404, 'servidor inexistente → 404');
  r = await req(stranger, '/painel/api/g/' + A + '/modules'); ok(r.s === 404, 'estranho não vê A');
  r = await req(owner, '/painel/api/g/' + A); ok(r.s === 200 && r.j.guild.memberCount === 120 && r.j.guild.onlineCount === 40, 'dados reais do servidor (membros/online)');
  r = await req(owner, '/painel/api/g/' + A + '/resources'); ok(r.j.ok && r.j.channels.length === 4 && r.j.roles.length === 3, 'canais e cargos reais (sem @everyone)');
  r = await req(owner, '/painel/api/g/' + A + '/admins'); ok(r.s === 200 && r.j.adminRoles.length === 1 && r.j.members === null && /intent/.test(r.j.membersNote), 'administradores + aviso da intent');
  // módulos
  r = await req(owner, '/painel/api/g/' + A + '/modules'); ok(r.j.modules.length === 8 && !r.j.modules.some((m) => /anime|cartas/i.test(m.id + m.name)), '8 módulos, sem Anime/Cartas'); ok(r.j.sync.state === 'sem_alteracoes', 'sem alterações no início');
  r = await req(owner, '/painel/api/g/' + A + '/modules/tickets', { method: 'PUT', body: { enabled: true, config: { panelChannel: '5001', category: '5002', supportRoles: ['6002'], maxOpenPerUser: 3 } } });
  ok(r.s === 200 && r.j.state.enabled && r.j.state.config.maxOpenPerUser === 3 && r.j.sync.state === 'pendente', 'ativar tickets + config válida'); const v1 = r.j.sync.version;
  r = await req(owner, '/painel/api/g/' + A + '/modules/tickets', { method: 'PUT', body: { config: { panelChannel: '9999' } } }); ok(r.s === 400 && r.j.fields.panelChannel, 'canal inexistente recusado');
  r = await req(owner, '/painel/api/g/' + A + '/modules/tickets', { method: 'PUT', body: { config: { category: '5001' } } }); ok(r.s === 400 && r.j.fields.category, 'canal do tipo errado recusado');
  r = await req(owner, '/painel/api/g/' + A + '/modules/tickets', { method: 'PUT', body: { config: { supportRoles: ['6002', '1234'] } } }); ok(r.s === 400 && r.j.fields.supportRoles, 'cargo inexistente recusado');
  r = await req(owner, '/painel/api/g/' + A + '/modules/tickets', { method: 'PUT', body: { config: { maxOpenPerUser: 99 } } }); ok(r.s === 400 && r.j.fields.maxOpenPerUser, 'número fora do limite recusado');
  r = await req(owner, '/painel/api/g/' + A + '/modules/tickets', { method: 'PUT', body: { config: { welcomeMessage: '<script>alert(1)</script>' } } }); ok(r.s === 400, 'script recusado em texto');
  r = await req(owner, '/painel/api/g/' + A + '/modules/tickets', { method: 'PUT', body: { config: { inventado: 1 } } }); ok(r.s === 200 && r.j.unchanged, 'campos desconhecidos ignorados');
  r = await req(owner, '/painel/api/g/' + A + '/modules/naoexiste', { method: 'PUT', body: { enabled: true } }); ok(r.s === 404, 'módulo inexistente');
  r = await req(owner, '/painel/api/g/' + A + '/modules/niveis', { method: 'PUT', body: { config: { xpMin: 50, xpMax: 20 } } }); ok(r.s === 400, 'XP mínimo > máximo recusado');
  r = await req(owner, '/painel/api/g/' + A + '/modules/niveis', { method: 'PUT', body: { enabled: true, config: { rewards: [{ level: 5, role: '6002' }], ignoredChannels: ['5001'] } } }); ok(r.s === 200 && r.j.state.config.rewards[0].role === '6002', 'recompensas de nível');
  r = await req(owner, '/painel/api/g/' + A + '/modules/moderacao', { method: 'PUT', body: { enabled: true, config: { bannedWords: ['spam', 'spam', ' golpe '], blockLinks: true } } }); ok(r.j.state.config.bannedWords.length === 2, 'lista sem duplicados');
  r = await req(owner, '/painel/api/g/' + A + '/modules'); ok(r.j.modules.find((m) => m.id === 'tickets').state.enabled === true && r.j.modules.find((m) => m.id === 'tickets').state.config.panelChannel === '5001', 'recuperação das configurações salvas');
  r = await req(owner, '/painel/api/g/' + B + '/modules'); ok(r.j.modules.every((m) => !m.state.enabled), 'servidor B isolado do A');
  r = await req(owner, '/painel/api/g/' + A + '/modules/tickets', { method: 'PUT', body: { enabled: true }, hdr: { 'X-TK-Panel': '0' } }); ok(r.s === 403, 'CSRF: sem cabeçalho');
  r = await req(owner, '/painel/api/g/' + A + '/modules/tickets', { method: 'PUT', body: { enabled: false }, hdr: { Origin: 'https://evil.com' } }); ok(r.s === 403, 'CSRF: origem externa');
  // API do bot
  r = await req(null, '/api/bot/v1/guilds'); ok(r.s === 401, 'bot sem chave 401'); r = await req(null, '/api/bot/v1/guilds', { key: 'errada-errada-errada-errada-errada' }); ok(r.s === 401, 'bot chave errada 401');
  r = await req(null, '/api/bot/v1/guilds', { key: BOT_KEY }); ok(r.s === 200 && r.j.guilds.find((g) => g.id === A).version === 3, 'bot lista servidores com versão');
  r = await req(null, '/api/bot/v1/guilds/' + A + '/config', { key: BOT_KEY }); ok(r.s === 200 && r.j.modules.tickets.enabled === true && r.j.modules.tickets.config.panelChannel === '5001' && r.j.modules.niveis.config.rewards.length === 1, 'bot recebe a config real'); const ver = r.j.version;
  r = await req(owner, '/painel/api/g/' + A + '/modules'); ok(r.j.sync.state === 'pendente', 'antes do ack: pendente');
  r = await req(null, '/api/bot/v1/guilds/' + A + '/ack', { method: 'POST', key: BOT_KEY, body: { version: ver } }); ok(r.s === 200, 'bot confirma'); r = await req(owner, '/painel/api/g/' + A + '/modules'); ok(r.j.sync.state === 'sincronizado', 'após ack: sincronizado');
  r = await req(owner, '/painel/api/g/' + A + '/modules/tickets', { method: 'PUT', body: { enabled: false } }); ok(r.j.sync.state === 'pendente' && r.j.state.enabled === false, 'desativar volta a pendente');
  r = await req(null, '/api/bot/v1/guilds/' + A + '/config', { key: BOT_KEY }); ok(r.j.modules.tickets.enabled === false, 'bot vê o módulo desativado');
  r = await req(owner, '/painel/api/status'); ok(r.j.online === null && r.j.guildCount === 2, 'status: bot nunca enviou sinal, 2 servidores (Discord)');
  r = await req(null, '/api/bot/v1/heartbeat', { method: 'POST', key: BOT_KEY, body: { version: '1.2.3', ping: 42, uptimeSeconds: 3600, guilds: 2 } }); ok(r.s === 200, 'heartbeat'); r = await req(null, '/api/status'); ok(r.j.online === true && r.j.pingMs === 42 && r.j.uptimeSeconds === 3600, '/api/status público real');
  r = await req(owner, '/painel/api/g/' + A + '/stats'); ok(r.j.reporting === false && r.j.totals.commands === null && r.j.allTime === null, 'estatísticas sem dados = indisponível (não inventa)');
  r = await req(null, '/api/bot/v1/guilds/' + A + '/stats', { method: 'POST', key: BOT_KEY, body: { counters: { commands: 10, messages: 250, joins: 3, leaves: 1 }, modules: { musica: 4, niveis: 6 }, memberCount: 121 } }); ok(r.s === 200, 'bot envia estatísticas');
  r = await req(null, '/api/bot/v1/guilds/' + A + '/stats', { method: 'POST', key: BOT_KEY, body: { counters: { commands: 5, messages: -9, joins: 'x' } } });
  r = await req(owner, '/painel/api/g/' + A + '/stats'); ok(r.j.reporting && r.j.totals.commands === 15 && r.j.totals.messages === 250 && r.j.totals.joins === 3 && r.j.moduleUsage.musica === 4 && r.j.memberHistory.at(-1).members === 121, 'estatísticas somadas e validadas');
  r = await req(null, '/api/bot/v1/guilds/' + A + '/events', { method: 'POST', key: BOT_KEY, body: { events: [{ type: 'moderation', level: 'warn', module: 'moderacao', user: { id: '55', name: 'Troll' }, text: '=HYPERLINK("http://x")' }, { type: 'command', text: 'comando /ping usado' }, { type: 'tipo-invalido', level: 'x', text: 'qualquer' }, { text: '' }] } }); ok(r.j.accepted === 3, 'eventos do bot aceitos e validados');
  r = await req(owner, '/painel/api/g/' + A + '/events?source=bot'); ok(r.j.events.length === 4 && r.j.events.every((e) => e.source === 'bot'), 'registros do bot'); r = await req(owner, '/painel/api/g/' + A + '/events?level=warn&q=troll'); ok(r.j.events.length === 1, 'filtro por nível e busca');
  r = await req(owner, '/painel/api/g/' + A + '/notifications'); ok(r.j.notifications.some((n) => n.source === 'bot' && n.level === 'warn') && r.j.unread > 0, 'notificação de aviso do bot');
  r = await req(admin, '/painel/api/g/' + A + '/notifications'); ok(r.j.notifications.some((n) => n.type === 'module'), 'admin é avisado das mudanças do dono');
  r = await req(owner, '/painel/api/g/' + A + '/notifications'); ok(!r.j.notifications.some((n) => n.type === 'module' && n.notifyBy), 'não notifica a própria pessoa');
  r = await req(owner, '/painel/api/g/' + A + '/notifications/read', { method: 'POST' }); r = await req(owner, '/painel/api/g/' + A + '/notifications'); ok(r.j.unread === 0, 'marcar como lido');
  r = await req(owner, '/painel/api/g/' + A + '/export.csv?kind=events'); ok(r.s === 200 && /text\/csv/.test(r.h.get('content-type')) && r.t.includes("'=HYPERLINK"), 'CSV exporta e neutraliza fórmulas');
  r = await req(owner, '/painel/api/g/' + A + '/export.csv?kind=stats'); ok(/dia,comandos/.test(r.t), 'CSV de estatísticas');
  // segurança / personalização / integrações
  r = await req(owner, '/painel/api/g/' + A + '/settings', { method: 'PUT', body: { botColor: 'vermelho' } }); ok(r.s === 400, 'cor inválida'); r = await req(owner, '/painel/api/g/' + A + '/settings', { method: 'PUT', body: { botColor: '#ff00aa', footer: 'Feito com 💜' } }); ok(r.s === 200 && r.j.settings.botColor === '#FF00AA', 'personalização salva');
  r = await req(null, '/api/bot/v1/guilds/' + A + '/config', { key: BOT_KEY }); ok(r.j.settings.botColor === '#FF00AA', 'bot recebe a personalização');
  r = await req(owner, '/painel/api/g/' + A + '/integrations', { method: 'PUT', body: { alertWebhook: 'http://evil.com/x' } }); ok(r.s === 400, 'webhook inválido recusado (SSRF)'); r = await req(owner, '/painel/api/g/' + A + '/integrations', { method: 'PUT', body: { alertWebhook: 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz123456' } }); ok(r.s === 200 && r.j.alertWebhookSet, 'webhook válido aceito');
  r = await req(owner, '/painel/api/g/' + A + '/integrations'); ok(!JSON.stringify(r.j).includes('abcdefghijklmnopqrstuvwxyz'), 'segredo do webhook não é devolvido');
  r = await req(admin, '/painel/api/g/' + A + '/modules/musica', { method: 'PUT', body: { enabled: true } }); ok(r.s === 200, 'admin altera antes do modo "só dono"');
  r = await req(admin, '/painel/api/g/' + A + '/security', { method: 'PUT', body: { ownerOnly: true } }); ok(r.s === 403, 'admin comum não liga "só dono"'); r = await req(owner, '/painel/api/g/' + A + '/security', { method: 'PUT', body: { ownerOnly: true, minAccountAgeDays: 7 } }); ok(r.s === 200 && r.j.security.ownerOnly, 'dono liga "só dono"');
  r = await req(admin, '/painel/api/g/' + A + '/modules/musica', { method: 'PUT', body: { enabled: false } }); ok(r.s === 403 && r.j.code === 'owner_only', 'modo "só dono" bloqueia o administrador');
  r = await req(admin, '/painel/api/g/' + A + '/modules'); ok(r.s === 200, 'administrador ainda pode ler');
  // conta, suporte, outros
  r = await req(owner, '/painel/api/prefs', { method: 'POST', body: { timezone: 'Marte/Olimpo' } }); ok(r.s === 400, 'fuso inválido'); r = await req(owner, '/painel/api/prefs', { method: 'POST', body: { timezone: 'Europe/Lisbon', compact: true, notify: { bot: false } } }); ok(r.j.prefs.timezone === 'Europe/Lisbon' && r.j.prefs.notify.bot === false, 'preferências salvas');
  r = await req(owner, '/painel/api/g/' + A + '/notifications'); ok(!r.j.notifications.some((n) => n.source === 'bot'), 'preferência de notificação respeitada');
  r = await req(admin, '/painel/api/support', { method: 'POST', body: { subject: 'Ajuda', message: 'curto' } }); ok(r.s === 400, 'suporte valida texto'); r = await req(admin, '/painel/api/support', { method: 'POST', body: { subject: 'Problema nos tickets', message: 'Os tickets não abrem no meu servidor.', guildId: A } }); ok(r.s === 201, 'suporte envia'); const sid = (await req(admin, '/painel/api/support')).j.requests[0].id;
  r = await req(admin, '/painel/api/support/all'); ok(r.s === 403, 'só equipe vê todas'); r = await req(owner, '/painel/api/support/all'); ok(r.s === 200 && r.j.requests.length === 1, 'equipe vê todas'); r = await req(owner, `/painel/api/support/${sid}/reply`, { method: 'POST', body: { text: 'Vamos olhar!' } }); ok(r.s === 200, 'equipe responde'); ok((await req(admin, '/painel/api/support')).j.requests[0].replies.length === 1, 'usuário vê a resposta');
  r = await req(owner, '/painel/api/news'); ok(r.s === 200 && r.j.posts === 0, 'resumo do News'); r = await req(owner, '/painel/api/overview'); ok(r.s === 200 && r.j.totals.connected === 2 && r.j.totals.members === 150 && r.j.totals.commands7d === 15, 'visão geral real');
  // vazamento de segredos e persistência
  ok(!seen.join('\n').includes(BOT_TOKEN), 'token do bot nunca aparece nas respostas'); ok(!seen.join('\n').includes('u_owner') && !seen.join('\n').includes(process.env.DISCORD_CLIENT_SECRET + '"'), 'tokens do usuário não vazam');
  srv.panel.flush(); const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'panel.json'), 'utf8')); ok(saved.guilds[A].modules.tickets && saved.guilds[A].version === 7, 'persistido em disco');
  const { createPanel } = require(path.join(__dirname, '..', 'panel.js')); const p2 = createPanel({ DATA_DIR: tmp, STAFF_IDS: new Set(), discord() {}, sendJson() {}, env: () => '', BOT_API_KEY: '' }); ok(p2._db().guilds[A].settings.botColor === '#FF00AA', 'recarregado após reinício');
  r = await req(null, '/health'); ok(r.s === 200 && r.j.botApiKeyConfigured === true, '/health informa a chave do bot');
  r = await req(null, '/api/me'); ok(r.s === 200, 'rota antiga /api/me intacta'); r = await req(null, '/'); ok(r.s === 200, 'site principal intacto');
  console.log(`\n${pass} ok, ${fail} falhas`); server.close(); discordMock.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
