(() => {
'use strict';
const app = document.getElementById('app');
const S = { auth: null, me: null, guilds: [], sel: null, res: null, unread: 0, catalog: null };
let timers = [];

// ───── utilidades ─────
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v; else if (k === 'value') el.value = v; else if (k === 'checked') el.checked = !!v; else if (k === 'disabled') el.disabled = !!v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (x) => { if (x == null || x === false) return; if (Array.isArray(x)) x.forEach(add); else el.append(x instanceof Node ? x : document.createTextNode(String(x))); };
  kids.forEach(add); return el;
}
async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch('/painel/api' + path, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-TK-Panel': '1' }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) { const e = new Error(j.error || 'Algo deu errado. Tente de novo.'); e.status = r.status; e.code = j.code; e.fields = j.fields; throw e; }
  return j;
}
const tz = () => (S.me && S.me.prefs.timezone) || 'America/Sao_Paulo';
const fdt = (t) => t ? new Date(t).toLocaleString('pt-BR', { timeZone: tz(), day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const fd = (t) => t ? new Date(t).toLocaleDateString('pt-BR', { timeZone: tz(), day: '2-digit', month: 'long', year: 'numeric' }) : '—';
const num = (n) => n == null ? null : Number(n).toLocaleString('pt-BR');
function toast(msg, bad) { const t = h('div', { class: 'toast', role: 'status', style: bad ? 'border-color:var(--bad)' : null }, msg); document.body.append(t); setTimeout(() => t.remove(), 3200); }
const spinner = () => h('p', { class: 'muted', role: 'status' }, 'Carregando…');
const empty = (t, s) => h('div', { class: 'card empty' }, h('b', {}, t), s);
const kpi = (label, v, na) => h('div', { class: 'kpi' }, v == null ? h('b', { class: 'na' }, na || 'Indisponível') : h('b', {}, num(v)), h('small', {}, label));
const LV = { info: ['ℹ️', ''], warn: ['⚠️', 'warn'], error: ['⛔', 'bad'] };
const TYPES = { module: 'Módulo', settings: 'Personalização', security: 'Segurança', integration: 'Integração', sync: 'Sincronização', command: 'Comando', moderation: 'Moderação', member: 'Membros', ticket: 'Ticket', music: 'Música', level: 'Níveis', system: 'Sistema', error: 'Erro' };
const MODNAME = { tickets: 'Tickets', moderacao: 'Moderação', automacao: 'Automação', musica: 'Música', diversao: 'Diversão', niveis: 'Níveis e XP', ia: 'IA', loja: 'Loja' };
function syncBadge(s) {
  if (!s) return null;
  if (s.state === 'sem_alteracoes') return h('span', { class: 'badge' }, 'Sem alterações');
  if (s.state === 'sincronizado') return h('span', { class: 'badge live' }, '✓ Sincronizado com o bot');
  return h('span', { class: 'badge warn', title: 'A configuração foi salva e aguarda o bot aplicar.' }, s.botOnline ? '⏳ Aguardando o bot aplicar' : '⏳ Salva • bot sem sinal de vida');
}
const guildById = (id) => S.guilds.find((g) => g.id === id);
const icon = (g, cls) => g.iconUrl ? h('img', { src: g.iconUrl, alt: '', class: cls }) : h('div', { class: 'ph' }, (g.name || '?')[0].toUpperCase());

// ───── navegação ─────
const NAV = [
  ['Geral', [['/painel', '🏠', 'Visão geral'], ['/painel/servidores', '🖥️', 'Meus servidores'], ['/painel/atividade', '⚡', 'Atividade', 1], ['/painel/notificacoes', '🔔', 'Notificações', 1]]],
  ['Servidor', [['/painel/modulos', '🧩', 'Módulos', 1], ['/painel/moderacao', '🛡️', 'Moderação', 1], ['/painel/automacao', '⚙️', 'Automação', 1], ['/painel/seguranca', '🔒', 'Segurança e proteção', 1], ['/painel/personalizacao', '🎨', 'Personalização', 1]]],
  ['Dados', [['/painel/estatisticas', '📊', 'Estatísticas', 1], ['/painel/relatorios', '📄', 'Relatórios', 1], ['/painel/registros', '🗂️', 'Registros', 1]]],
  ['Mais', [['/painel/news', '📰', 'TENCHIKHO News'], ['/painel/planos', '💎', 'Planos e assinaturas'], ['/painel/integracoes', '🔌', 'Integrações', 1], ['/painel/suporte', '🛟', 'Suporte']]],
  ['Conta', [['/painel/perfil', '👤', 'Meu perfil'], ['/painel/conta', '🔑', 'Segurança da conta'], ['/painel/preferencias', '⚙️', 'Preferências']]]
];
function go(path) { history.pushState({}, '', path); document.body.classList.remove('menu'); render(); window.scrollTo(0, 0); }
document.addEventListener('click', (e) => { const a = e.target.closest('a[data-l]'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(a.getAttribute('href')); });
addEventListener('popstate', render);

function frame(path) {
  const side = h('aside', { class: 'side', 'aria-label': 'Menu do painel' },
    h('a', { class: 'brand', href: '/painel', 'data-l': '1' }, h('img', { src: '/assets/resources/news-logo.png', alt: '' }), h('span', {}, 'TENCHIKHO ', h('b', {}, 'PAINEL'))),
    NAV.map(([title, items]) => [h('h4', {}, title), items.map(([href, ic, label, needs]) => h('a', { class: 'nv' + (path === href ? ' on' : '') + (needs && !S.sel ? ' dis' : ''), href, 'data-l': '1' }, h('span', { class: 'ic' }, ic), label))]),
    h('h4', {}, 'Atalhos'), h('a', { class: 'nv', href: '/' }, h('span', { class: 'ic' }, '↩'), 'Voltar ao site'), h('a', { class: 'nv', href: '/news' }, h('span', { class: 'ic' }, '📰'), 'Abrir o News'));
  const manageable = S.guilds.filter((g) => g.canManage);
  const sw = h('select', { 'aria-label': 'Servidor selecionado', onchange: async (e) => { try { await api0('/api/guilds/select', { guildId: e.target.value || null }); S.sel = e.target.value || null; S.res = null; toast('Servidor trocado'); render(); } catch (er) { toast(er.message, true); } } },
    h('option', { value: '' }, manageable.length ? '— escolher servidor —' : 'Nenhum servidor'), manageable.map((g) => h('option', { value: g.id, selected: g.id === S.sel }, (g.botPresent ? '● ' : '○ ') + g.name)));
  const bell = h('a', { class: 'iconbtn', href: '/painel/notificacoes', 'data-l': '1', 'aria-label': 'Notificações' }, '🔔', S.unread ? h('span', { class: 'dot' }, S.unread > 9 ? '9+' : S.unread) : null);
  const bar = h('div', { class: 'bar' }, h('button', { class: 'iconbtn burger', 'aria-label': 'Abrir menu', onclick: () => document.body.classList.toggle('menu') }, '☰'), sw, h('span', { class: 'grow' }), bell,
    S.me ? h('a', { href: '/painel/perfil', 'data-l': '1' }, h('img', { src: S.me.user.avatarUrl, alt: S.me.user.displayName, class: 'avatar', style: 'width:38px;height:38px;border-width:2px' })) : null);
  const page = h('div', { class: 'page' });
  app.replaceChildren(h('div', { class: 'shell' }, side, h('div', { class: 'main' }, bar, page), h('div', { class: 'scrim', onclick: () => document.body.classList.remove('menu') })));
  document.body.classList.toggle('compact', !!(S.me && S.me.prefs.compact));
  return page;
}
async function api0(path, body) { const r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Erro.'); return j; }
const needGuild = (page) => { page.append(h('div', { class: 'card pad' }, h('h2', { style: 'font-size:20px' }, 'Escolha um servidor'), h('p', { class: 'muted' }, 'Esta área mostra e altera os dados de um servidor específico. Selecione um no topo da página ou em Meus servidores.'), h('a', { class: 'btn', href: '/painel/servidores', 'data-l': '1' }, 'Ver meus servidores'))); };
const head = (eyebrow, title, sub) => h('div', { style: 'margin-bottom:18px' }, h('p', { class: 'eyebrow' }, eyebrow), h('h1', { class: 'title', style: 'font-size:clamp(1.6rem,4vw,2.3rem)' }, title), sub ? h('p', { class: 'muted', style: 'margin:6px 0 0' }, sub) : null);

// ───── eventos (atividade / registros) ─────
function eventRow(e) {
  const [ic] = LV[e.level] || LV.info;
  return h('div', { class: 'ev' + (e.unread ? ' unread' : '') }, h('span', {}, ic), h('div', { class: 'tx' }, e.text, h('div', { class: 'muted', style: 'font-size:12px' }, `${TYPES[e.type] || e.type}${e.module ? ' · ' + (MODNAME[e.module] || e.module) : ''} · ${e.source === 'bot' ? 'bot' : 'painel'}`)), h('span', { class: 'when' }, fdt(e.t)));
}
async function eventsView(page, { filters }) {
  const q = { type: '', level: '', source: '', q: '' }; const list = h('div', { class: 'card' }); const more = h('p', { style: 'text-align:center' }); let before = null;
  async function load(reset) {
    if (reset) { before = null; list.replaceChildren(); }
    const p = new URLSearchParams({ limit: '40' }); for (const [k, v] of Object.entries(q)) if (v) p.set(k, v); if (before) p.set('before', before);
    try {
      const d = await api(`/g/${S.sel}/events?${p}`);
      if (reset && !d.events.length) list.replaceChildren(h('div', { class: 'empty' }, h('b', {}, 'Nada por aqui ainda'), 'Alterações feitas no painel e eventos enviados pelo bot aparecem aqui.'));
      else list.append(...d.events.map(eventRow));
      if (d.events.length) before = d.events[d.events.length - 1].t;
      more.replaceChildren(d.more ? h('button', { class: 'btn ghost', onclick: () => load(false) }, 'Carregar mais') : '');
    } catch (e) { list.replaceChildren(h('p', { class: 'err pad' }, e.message)); }
  }
  if (filters) {
    const sel = (key, label, opts) => h('select', { 'aria-label': label, style: 'max-width:170px', onchange: (e) => { q[key] = e.target.value; load(true); } }, h('option', { value: '' }, label), opts.map(([v, l]) => h('option', { value: v }, l)));
    const search = h('input', { type: 'search', placeholder: 'Buscar texto ou autor…', 'aria-label': 'Buscar', style: 'max-width:240px', oninput: (e) => { clearTimeout(search._t); search._t = setTimeout(() => { q.q = e.target.value; load(true); }, 350); } });
    page.append(h('div', { class: 'inline', style: 'margin-bottom:14px' }, search, sel('type', 'Tipo', Object.entries(TYPES)), sel('level', 'Nível', [['info', 'Informação'], ['warn', 'Aviso'], ['error', 'Erro']]), sel('source', 'Origem', [['site', 'Painel'], ['bot', 'Bot']]),
      h('a', { class: 'btn ghost sm', href: `/painel/api/g/${S.sel}/export.csv?kind=events` }, '⬇ Exportar CSV')));
  }
  page.append(list, more); await load(true);
}

// ───── páginas ─────
async function pHome(page) {
  page.append(head('Visão geral', 'Bem-vindo ao Control Panel', 'Dados reais do Discord e do bot. O que ainda não foi informado pelo bot aparece como indisponível.'), spinner());
  const d = await api('/overview'); page.lastChild.remove(); const t = d.totals; const b = d.bot;
  const botBadge = b.online === true ? h('span', { class: 'badge live' }, '● Bot online') : b.online === false ? h('span', { class: 'badge bad' }, '● Bot sem sinal') : h('span', { class: 'badge warn' }, '● Bot ainda não enviou sinal');
  page.append(h('div', { class: 'kpis' }, kpi('Servidores conectados', t.connected), kpi('Servidores que você administra', t.manageable), kpi('Membros nos servidores conectados', t.members), kpi('Módulos ativos', t.modulesActive), kpi('Comandos (7 dias)', t.commands7d, 'Sem dados do bot'), kpi('Mensagens (7 dias)', t.messages7d, 'Sem dados do bot')),
    h('div', { class: 'two', style: 'margin-top:22px' },
      h('section', {}, h('h2', { style: 'font-size:18px;margin-bottom:10px' }, 'Atividade recente'), d.recent.length ? h('div', { class: 'card' }, d.recent.map((e) => eventRow({ ...e, text: `[${e.guildName}] ${e.text}` }))) : empty('Sem atividade ainda', 'Ative um módulo ou aguarde eventos do bot.')),
      h('section', {}, h('h2', { style: 'font-size:18px;margin-bottom:10px' }, 'Bot'), h('div', { class: 'card pad' }, botBadge, h('p', { class: 'muted', style: 'font-size:14px' }, b.heartbeatAt ? `Último sinal: ${fdt(b.heartbeatAt)}${b.pingMs != null ? ` · ${b.pingMs} ms` : ''}${b.version ? ' · v' + b.version : ''}` : 'Para o bot aparecer como online, ele precisa enviar o sinal de vida para a API do painel (veja docs/BOT_API.md).'),
        h('p', { class: 'muted', style: 'font-size:14px' }, b.guildCount != null ? `${num(b.guildCount)} servidores no total (segundo o Discord).` : 'Total de servidores indisponível (token do bot não configurado).')),
        Object.keys(d.usage).length ? h('div', { class: 'card pad', style: 'margin-top:12px' }, h('b', {}, 'Uso dos módulos'), Object.entries(d.usage).sort((a, z) => z[1] - a[1]).map(([k, v]) => h('div', { class: 'inline', style: 'justify-content:space-between' }, h('span', {}, MODNAME[k] || k), h('b', {}, num(v))))) : null)));
}

async function pServers(page) {
  page.append(head('Servidores', 'Meus servidores', 'Servidores em que você pode gerenciar o Tenchikho. Toque para selecionar.'), spinner());
  const load = async () => {
    const d = await api('/guilds'); S.guilds = d.guilds; S.sel = d.selectedGuildId; page.lastChild.remove();
    const mine = d.guilds.filter((g) => g.canManage);
    page.append(h('div', { class: 'inline', style: 'margin-bottom:12px' }, h('button', { class: 'btn ghost sm', onclick: () => { page.replaceChildren(page.firstChild); page.append(spinner()); load(); } }, '↻ Atualizar'), d.botTokenState && d.botTokenState !== 'ok' ? h('span', { class: 'badge warn' }, 'Não consegui consultar o bot no Discord (' + d.botTokenState + ')') : null),
      mine.length ? h('div', { class: 'tc' }, mine.map((g) => h('div', { class: 'srv' + (g.id === S.sel ? ' sel' : '') }, icon(g), h('div', { class: 't' }, h('b', {}, g.name), h('div', { class: 'muted', style: 'font-size:13px' }, `${g.owner ? 'Dono' : g.isAdmin ? 'Administrador' : 'Gerente'} · ID ${g.id}${g.memberCount != null ? ' · ' + num(g.memberCount) + ' membros' : ''}`),
        h('div', { class: 'inline', style: 'margin-top:6px' }, g.botPresent === true ? h('span', { class: 'badge live' }, 'Tenchikho instalado') : g.botPresent === false ? h('span', { class: 'badge warn' }, 'Bot não está aqui') : h('span', { class: 'badge' }, 'Presença desconhecida'), h('span', { class: 'badge' }, `${g.modulesActive} módulos ativos`), syncBadge(g.sync))),
        h('div', { class: 'inline' }, g.id === S.sel ? h('span', { class: 'badge live' }, 'Selecionado') : h('button', { class: 'btn sm', onclick: async () => { try { await api0('/api/guilds/select', { guildId: g.id }); S.sel = g.id; toast('Servidor selecionado'); render(); } catch (e) { toast(e.message, true); } } }, 'Selecionar'),
          g.botPresent === false && d.inviteUrl ? h('a', { class: 'btn ghost sm', href: d.inviteUrl + '?guild_id=' + g.id, target: '_blank', rel: 'noopener' }, 'Adicionar o bot') : null))))
        : empty('Nenhum servidor administrável', 'Você precisa ter a permissão Gerenciar Servidor ou Administrador em algum servidor.'));
  };
  await load();
}

async function pActivity(page) { if (!S.sel) return needGuild(page); page.append(head('Atividade', 'Atividade do servidor', guildById(S.sel) ? guildById(S.sel).name : '')); await eventsView(page, { filters: false }); }
async function pLogs(page) { if (!S.sel) return needGuild(page); page.append(head('Registros', 'Registros', 'Alterações feitas no painel e eventos enviados pelo bot. Dá para filtrar e exportar.')); await eventsView(page, { filters: true }); }
async function pNotifs(page) {
  if (!S.sel) return needGuild(page); page.append(head('Notificações', 'Notificações do servidor', 'Mudanças feitas por outras pessoas e avisos/erros enviados pelo bot.'), spinner());
  const d = await api(`/g/${S.sel}/notifications`); page.lastChild.remove();
  page.append(h('div', { class: 'inline', style: 'margin-bottom:12px' }, h('button', { class: 'btn ghost sm', disabled: !d.unread, onclick: async () => { await api(`/g/${S.sel}/notifications/read`, { method: 'POST' }); S.unread = 0; render(); } }, 'Marcar tudo como lido'), h('span', { class: 'muted' }, d.unread ? `${d.unread} não lida(s)` : 'Tudo lido')),
    d.notifications.length ? h('div', { class: 'card' }, d.notifications.map(eventRow)) : empty('Sem notificações', 'Quando alguém mudar algo ou o bot avisar de um problema, aparece aqui.'));
}

async function pModules(page) {
  if (!S.sel) return needGuild(page); page.append(head('Módulos', 'Módulos do servidor', 'Ative, desative e configure cada recurso. As alterações são enviadas ao bot.'), spinner());
  const d = await api(`/g/${S.sel}/modules`); page.lastChild.remove();
  page.append(h('div', { style: 'margin-bottom:12px' }, syncBadge(d.sync)), h('div', { class: 'tc g3' }, d.modules.map((m) => modCard(m))));
}
function modCard(m, onChange) {
  const tg = h('input', { type: 'checkbox', checked: m.state.enabled, 'aria-label': `Ativar ${m.name}`, onchange: async (e) => {
    const want = e.target.checked; tg.disabled = true;
    try { await api(`/g/${S.sel}/modules/${m.id}`, { method: 'PUT', body: { enabled: want } }); m.state.enabled = want; toast(`${m.name} ${want ? 'ativado' : 'desativado'}`); if (onChange) onChange(); }
    catch (er) { e.target.checked = !want; toast(er.message, true); } tg.disabled = false;
  } });
  return h('div', { class: 'mod' }, h('span', { class: 'em' }, m.emoji), h('div', { class: 't' }, h('a', { href: `/painel/modulo/${m.id}`, 'data-l': '1', style: 'color:#fff;font-weight:700' }, m.name), h('small', {}, m.description)), h('label', { class: 'tog' }, tg, h('i')));
}
async function pModule(page, mid) {
  if (!S.sel) return needGuild(page); page.append(spinner());
  const [d, res] = await Promise.all([api(`/g/${S.sel}/modules`), S.res && S.res.gid === S.sel ? S.res : api(`/g/${S.sel}/resources`).then((r) => (S.res = { ...r, gid: S.sel }))]);
  page.replaceChildren(); const m = d.modules.find((x) => x.id === mid); if (!m) return page.append(empty('Módulo não encontrado', h('a', { href: '/painel/modulos', 'data-l': '1' }, 'Voltar aos módulos')));
  const vals = JSON.parse(JSON.stringify(m.state.config)); const dirty = new Set(); const form = h('div');
  const syncEl = h('span'); const upSync = (s) => syncEl.replaceChildren(syncBadge(s)); upSync(d.sync);
  page.append(h('p', { style: 'margin:0 0 8px' }, h('a', { href: '/painel/modulos', 'data-l': '1' }, '← Módulos')), h('div', { class: 'inline', style: 'justify-content:space-between;align-items:flex-start' }, head(`${m.emoji} Módulo`, m.name, m.description), modCard(m).querySelector('.tog')), h('div', { style: 'margin-bottom:10px' }, syncEl));
  if (!res.ok) page.append(h('div', { class: 'note', style: 'margin-bottom:12px' }, res.reason === 'bot_not_in_guild' ? 'O Tenchikho não está neste servidor, então a lista de canais e cargos não está disponível. Adicione o bot para configurar canais e cargos.' : res.reason === 'bot_token' ? 'O token do bot não está configurado no servidor do site; não dá para listar canais e cargos.' : 'Não consegui carregar canais e cargos agora. Tente atualizar.'));
  const kindT = { text: [0, 5], voice: [2, 13], category: [4] };
  for (const f of m.fields) form.append(field(f, vals, dirty, res, kindT));
  const err = h('div', { class: 'err' });
  const save = h('button', { class: 'btn', onclick: async () => {
    if (!dirty.size) return toast('Nenhuma alteração para salvar.'); save.disabled = true; err.textContent = ''; form.querySelectorAll('.frow.bad').forEach((x) => { x.classList.remove('bad'); x.querySelector('.fe')?.remove(); });
    const config = {}; dirty.forEach((k) => { config[k] = vals[k]; });
    try { const r = await api(`/g/${S.sel}/modules/${mid}`, { method: 'PUT', body: { config } }); dirty.clear(); upSync(r.sync); toast('Configurações salvas e enviadas ao bot'); }
    catch (e) { err.textContent = e.message; for (const [k, msg] of Object.entries(e.fields || {})) { const row = form.querySelector(`[data-key="${k}"]`); if (row) { row.classList.add('bad'); row.append(h('div', { class: 'fe' }, msg)); } } toast(e.message, true); } save.disabled = false;
  } }, 'Salvar configurações');
  page.append(h('div', { class: 'card pad' }, form, err, h('div', { class: 'inline', style: 'margin-top:16px' }, save, h('button', { class: 'btn ghost', onclick: () => render() }, 'Descartar alterações'), res.ok ? h('button', { class: 'btn ghost', onclick: async () => { await api(`/g/${S.sel}/refresh`, { method: 'POST' }); S.res = null; render(); } }, '↻ Atualizar canais e cargos') : null)));
}
function field(f, vals, dirty, res, kindT) {
  const row = h('div', { class: 'frow', 'data-key': f.key }); const set = (v) => { vals[f.key] = v; dirty.add(f.key); };
  const chOpts = () => res.channels.filter((c) => kindT[f.kind || 'text'].includes(c.type));
  const nameOf = (c) => (f.kind === 'category' ? '' : c.type === 2 || c.type === 13 ? '🔊 ' : '# ') + c.name + (c.parent ? ` (${c.parent})` : '');
  let ctl; const label = h('label', {}, f.label);
  switch (f.type) {
    case 'bool': ctl = h('label', { class: 'tog' }, h('input', { type: 'checkbox', checked: vals[f.key], onchange: (e) => set(e.target.checked) }), h('i')); row.append(h('div', { class: 'inline', style: 'justify-content:space-between' }, label, ctl)); return row;
    case 'num': ctl = h('input', { type: 'number', value: vals[f.key], min: f.min, max: f.max, step: f.max <= 10 && f.min < 1 ? '0.1' : '1', oninput: (e) => set(e.target.value === '' ? '' : Number(e.target.value)) }); row.append(label, ctl, h('div', { class: 'hint' }, `Entre ${f.min} e ${f.max}`)); return row;
    case 'text': ctl = f.multi ? h('textarea', { maxlength: f.max, value: vals[f.key], oninput: (e) => set(e.target.value) }) : h('input', { type: 'text', maxlength: f.max, value: vals[f.key], oninput: (e) => set(e.target.value) }); row.append(label, ctl); return row;
    case 'url': ctl = h('input', { type: 'url', placeholder: 'https://…', value: vals[f.key], oninput: (e) => set(e.target.value) }); row.append(label, ctl); return row;
    case 'sel': ctl = h('select', { onchange: (e) => set(e.target.value) }, f.options.map(([v, l]) => h('option', { value: v, selected: v === vals[f.key] }, l))); row.append(label, ctl); return row;
    case 'chan': case 'role': {
      const items = f.type === 'chan' ? chOpts().map((c) => [c.id, nameOf(c)]) : res.roles.map((r) => [r.id, '@' + r.name]); const cur = vals[f.key];
      ctl = h('select', { onchange: (e) => set(e.target.value || null) }, h('option', { value: '' }, '— nenhum —'), cur && !items.some((i) => i[0] === cur) ? h('option', { value: cur, selected: true }, `ID ${cur} (indisponível)`) : null, items.map(([v, l]) => h('option', { value: v, selected: v === cur }, l))); row.append(label, ctl); return row;
    }
    case 'chans': case 'roles': {
      const items = f.type === 'chans' ? chOpts().map((c) => [c.id, nameOf(c)]) : res.roles.map((r) => [r.id, '@' + r.name]);
      ctl = h('div', { class: 'pick', role: 'group', 'aria-label': f.label }, items.length ? items.map(([id, l]) => h('label', {}, h('input', { type: 'checkbox', checked: (vals[f.key] || []).includes(id), onchange: (e) => { const s = new Set(vals[f.key] || []); e.target.checked ? s.add(id) : s.delete(id); set([...s]); } }), l)) : h('div', { class: 'muted', style: 'padding:8px' }, 'Nada disponível para escolher.')); row.append(label, ctl, h('div', { class: 'hint' }, 'Marque quantos quiser.')); return row;
    }
    case 'list': ctl = h('textarea', { placeholder: 'Um item por linha', value: (vals[f.key] || []).join('\n'), oninput: (e) => set(e.target.value.split('\n').map((x) => x.trim()).filter(Boolean)) }); row.append(label, ctl, h('div', { class: 'hint' }, `Até ${f.max} itens, um por linha.`)); return row;
    case 'rewards': {
      const box = h('div'); const draw = () => { box.replaceChildren(...(vals[f.key] || []).map((r, i) => h('div', { class: 'inline', style: 'margin-bottom:8px' },
        h('input', { type: 'number', min: 1, max: 1000, value: r.level, style: 'max-width:90px', 'aria-label': 'Nível', oninput: (e) => { r.level = Number(e.target.value); set(vals[f.key]); } }),
        h('select', { 'aria-label': 'Cargo', style: 'flex:1', onchange: (e) => { r.role = e.target.value; set(vals[f.key]); } }, h('option', { value: '' }, '— cargo —'), res.roles.map((ro) => h('option', { value: ro.id, selected: ro.id === r.role }, '@' + ro.name))),
        h('button', { class: 'btn bad sm', type: 'button', onclick: () => { vals[f.key].splice(i, 1); set(vals[f.key]); draw(); } }, '✕'))), h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { vals[f.key] = [...(vals[f.key] || []), { level: 5, role: '' }]; set(vals[f.key]); draw(); } }, '+ Adicionar recompensa')); };
      draw(); row.append(label, box); return row;
    }
  }
  return row;
}

async function pSecurity(page) {
  if (!S.sel) return needGuild(page); page.append(head('Proteção', 'Segurança e proteção', 'Regras de acesso ao painel e proteções do servidor.'), spinner());
  const [s, ad] = await Promise.all([api(`/g/${S.sel}/security`), api(`/g/${S.sel}/admins`).catch(() => null)]); page.lastChild.remove();
  const v = { ...s.security }; const err = h('div', { class: 'err' });
  const tg = (key, label, hint) => h('div', { class: 'frow' }, h('div', { class: 'inline', style: 'justify-content:space-between' }, h('label', {}, label), h('label', { class: 'tog' }, h('input', { type: 'checkbox', checked: v[key], onchange: (e) => { v[key] = e.target.checked; } }), h('i'))), h('div', { class: 'hint' }, hint));
  const age = h('input', { type: 'number', min: 0, max: 365, value: v.minAccountAgeDays, oninput: (e) => { v.minAccountAgeDays = Number(e.target.value); } });
  const ver = h('select', { onchange: (e) => { v.verification = e.target.value; } }, [['none', 'Nenhum'], ['low', 'Baixo'], ['medium', 'Médio'], ['high', 'Alto']].map(([a, b]) => h('option', { value: a, selected: a === v.verification }, b)));
  const sy = h('div', {}, syncBadge(s.sync));
  const save = h('button', { class: 'btn', onclick: async () => { save.disabled = true; err.textContent = ''; try { const r = await api(`/g/${S.sel}/security`, { method: 'PUT', body: v }); sy.replaceChildren(syncBadge(r.sync)); toast('Segurança atualizada'); } catch (e) { err.textContent = e.message; toast(e.message, true); } save.disabled = false; } }, 'Salvar');
  page.append(sy, h('div', { class: 'card pad', style: 'margin-top:12px' }, tg('ownerOnly', 'Somente o dono pode alterar o painel', 'Quando ligado, administradores comuns ficam só em modo de leitura neste servidor.'), tg('antiRaid', 'Proteção anti-raid', 'O bot limita entradas em massa (aplicado pelo bot).'),
    h('div', { class: 'frow' }, h('label', {}, 'Idade mínima da conta (dias)'), age, h('div', { class: 'hint' }, '0 = sem exigência. Aplicado pelo bot.')), h('div', { class: 'frow' }, h('label', {}, 'Nível de verificação'), ver), err, save),
    h('h2', { style: 'font-size:18px;margin:22px 0 10px' }, 'Quem administra'), h('div', { class: 'card pad' },
      ad ? [ad.ownerId ? h('p', {}, '👑 Dono: ID ', h('code', {}, ad.ownerId)) : null, h('p', { class: 'muted' }, 'Cargos com permissão de administrador:'), ad.adminRoles.length ? h('div', { class: 'inline' }, ad.adminRoles.map((r) => h('span', { class: 'badge' }, '@' + r.name))) : h('span', { class: 'muted' }, 'Nenhum'),
        ad.members ? [h('p', { class: 'muted' }, 'Pessoas com esses cargos:'), h('div', { class: 'inline' }, ad.members.map((m) => h('span', { class: 'badge' }, m.name)))] : h('p', { class: 'note' }, ad.membersNote)] : h('p', { class: 'note' }, 'Não foi possível consultar os administradores agora (o bot precisa estar no servidor).')));
}

async function pPersonal(page) {
  if (!S.sel) return needGuild(page); page.append(head('Aparência', 'Personalização', 'Como o Tenchikho se apresenta neste servidor.'), spinner());
  const s = await api(`/g/${S.sel}/settings`); page.lastChild.remove(); const v = { ...s.settings };
  const pv = h('div', { class: 'pv', style: `border-left-color:${v.botColor}` }); const draw = () => { pv.style.borderLeftColor = v.botColor; pv.replaceChildren(h('b', {}, 'Tenchikho'), h('div', {}, 'Exemplo de mensagem do bot neste servidor.'), v.footer ? h('small', { class: 'muted' }, v.footer) : null); }; draw();
  const err = h('div', { class: 'err' }); const sy = h('div', {}, syncBadge(s.sync));
  const save = h('button', { class: 'btn', onclick: async () => { save.disabled = true; err.textContent = ''; try { const r = await api(`/g/${S.sel}/settings`, { method: 'PUT', body: v }); sy.replaceChildren(syncBadge(r.sync)); toast('Personalização salva'); } catch (e) { err.textContent = e.message; toast(e.message, true); } save.disabled = false; } }, 'Salvar');
  page.append(sy, h('div', { class: 'card pad', style: 'margin-top:12px' }, h('div', { class: 'frow' }, h('label', {}, 'Cor das mensagens do bot'), h('div', { class: 'inline' }, h('input', { type: 'color', value: v.botColor, style: 'width:60px;height:42px;padding:2px', oninput: (e) => { v.botColor = e.target.value.toUpperCase(); draw(); } }))),
    h('div', { class: 'frow' }, h('label', {}, 'Rodapé das mensagens'), h('input', { type: 'text', maxlength: 80, value: v.footer, oninput: (e) => { v.footer = e.target.value; draw(); } })),
    h('div', { class: 'frow' }, h('label', {}, 'Idioma do bot no servidor'), h('select', { onchange: (e) => { v.language = e.target.value; } }, [['pt-BR', 'Português (Brasil)'], ['en', 'English'], ['es', 'Español']].map(([a, b]) => h('option', { value: a, selected: a === v.language }, b)))),
    h('div', { class: 'frow' }, h('label', {}, 'Pré-visualização'), pv), err, save));
}

function chart(series, key) {
  const vals = series.map((s) => s[key]); const mx = Math.max(1, ...vals.map((x) => x || 0));
  return h('div', { class: 'chart', role: 'img', 'aria-label': 'Gráfico diário' }, series.map((s) => h('i', { class: s[key] == null ? 'z' : null, style: s[key] == null ? null : `height:${Math.max(2, (s[key] / mx) * 100)}%`, title: `${s.day}: ${s[key] == null ? 'sem dados' : num(s[key])}` })));
}
async function loadStats(days) { return api(`/g/${S.sel}/stats?days=${days}`); }
async function pStats(page) {
  if (!S.sel) return needGuild(page); page.append(head('Dados', 'Estatísticas', 'Somente números reais: os que o bot informou e o histórico de membros coletado pelo painel.'), spinner());
  const d = await loadStats(30); page.lastChild.remove(); const T = d.totals;
  page.append(!d.reporting ? h('div', { class: 'note', style: 'margin-bottom:14px' }, 'O bot ainda não enviou estatísticas deste servidor. Quando ele começar a reportar (veja docs/BOT_API.md), os números e gráficos aparecem aqui. Nada é estimado ou inventado.') : null,
    h('div', { class: 'kpis' }, kpi('Comandos (30 dias)', T.commands, 'Sem dados'), kpi('Mensagens (30 dias)', T.messages, 'Sem dados'), kpi('Entradas (30 dias)', T.joins, 'Sem dados'), kpi('Saídas (30 dias)', T.leaves, 'Sem dados')),
    h('div', { class: 'two', style: 'margin-top:20px' }, h('div', { class: 'card pad' }, h('b', {}, 'Comandos por dia'), chart(d.series, 'commands')), h('div', { class: 'card pad' }, h('b', {}, 'Mensagens por dia'), chart(d.series, 'messages'))),
    h('div', { class: 'card pad', style: 'margin-top:16px' }, h('b', {}, 'Crescimento de membros'), d.memberHistory.length > 1 ? chart(d.series, 'members') : h('p', { class: 'muted' }, d.memberHistory.length ? `Só um registro até agora (${num(d.memberHistory[0].members)} membros em ${d.memberHistory[0].day}). O gráfico aparece conforme os dias passam.` : 'Ainda sem histórico. O painel registra a contagem de membros uma vez por dia sempre que você abre o servidor.')),
    h('div', { class: 'card pad', style: 'margin-top:16px' }, h('b', {}, 'Utilização dos módulos'), Object.keys(d.moduleUsage).length ? h('table', { class: 't2' }, Object.entries(d.moduleUsage).sort((a, z) => z[1] - a[1]).map(([k, v]) => h('tr', {}, h('td', {}, MODNAME[k] || k), h('td', {}, num(v))))) : h('p', { class: 'muted' }, 'Sem dados de uso dos módulos ainda.')));
}
async function pReports(page) {
  if (!S.sel) return needGuild(page); page.append(head('Dados', 'Relatórios', 'Resumo por período e exportação dos dados reais em CSV.'));
  const box = h('div'); const sel = h('select', { 'aria-label': 'Período', style: 'max-width:200px', onchange: () => draw() }, [[7, 'Últimos 7 dias'], [30, 'Últimos 30 dias'], [90, 'Últimos 90 dias']].map(([v, l]) => h('option', { value: v, selected: v === 30 }, l)));
  async function draw() { box.replaceChildren(spinner()); const d = await loadStats(Number(sel.value)); const T = d.totals; const g = guildById(S.sel);
    box.replaceChildren(h('div', { class: 'card pad' }, h('h2', { style: 'font-size:18px' }, `Relatório — ${g ? g.name : S.sel}`), h('p', { class: 'muted' }, `Período: últimos ${d.days} dias · gerado em ${fdt(Date.now())}`),
      d.reporting ? h('table', { class: 't2' }, [['Comandos usados', T.commands], ['Mensagens', T.messages], ['Entradas de membros', T.joins], ['Saídas de membros', T.leaves]].map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, num(b))))) : h('p', { class: 'note' }, 'O bot ainda não enviou estatísticas, então não há números de uso para este período.'),
      d.memberHistory.length ? h('p', {}, `Membros: ${num(d.memberHistory[0].members)} (${d.memberHistory[0].day}) → ${num(d.memberHistory[d.memberHistory.length - 1].members)} (${d.memberHistory[d.memberHistory.length - 1].day}).`) : h('p', { class: 'muted' }, 'Sem histórico de membros no período.'))); }
  page.append(h('div', { class: 'inline', style: 'margin-bottom:14px' }, sel, h('a', { class: 'btn ghost sm', href: `/painel/api/g/${S.sel}/export.csv?kind=stats` }, '⬇ Estatísticas (CSV)'), h('a', { class: 'btn ghost sm', href: `/painel/api/g/${S.sel}/export.csv?kind=events` }, '⬇ Registros (CSV)'), h('button', { class: 'btn ghost sm', onclick: () => window.print() }, '🖨 Imprimir')), box); await draw();
}

async function pNews(page) {
  page.append(head('Portal', 'TENCHIKHO News', 'Resumo do portal de notícias e eventos.'), spinner()); const d = await api('/news'); page.lastChild.remove();
  page.append(h('div', { class: 'kpis' }, kpi('Publicações', d.posts), kpi('Visualizações', d.views), kpi('Comentários', d.comments), kpi('Eventos', d.events), kpi('Próximos eventos', d.upcoming)),
    h('div', { class: 'card', style: 'margin-top:18px' }, d.latest.length ? d.latest.map((p) => h('a', { class: 'mini', href: '/news/p/' + p.slug }, h('div', {}, h('div', { class: 't' }, p.title), h('small', {}, fdt(p.publishedAt))))) : h('div', { class: 'empty' }, h('b', {}, 'Nenhuma publicação ainda'), 'Crie a primeira no painel do News.')),
    h('p', { class: 'inline', style: 'margin-top:16px' }, h('a', { class: 'btn', href: '/news' }, 'Abrir o portal'), S.me.staff ? h('a', { class: 'btn ghost', href: '/news/admin' }, 'Painel do News') : null));
}
async function pPlans(page) {
  page.append(head('Assinatura', 'Planos e assinaturas', 'O plano registrado na sua conta.')); const p = S.me.plan;
  page.append(h('div', { class: 'card pad' }, p && p.plan ? [h('p', {}, 'Plano atual: ', h('b', {}, p.plan)), h('p', { class: 'muted' }, `${p.activeGuilds} servidor(es) com o plano ativo.`)] : h('p', { class: 'muted' }, 'Nenhum plano registrado na sua conta (você está no plano gratuito).'), h('a', { class: 'btn', href: '/' }, 'Ver planos e assinar no site'), h('p', { class: 'note', style: 'margin-top:12px' }, 'O pagamento acontece na página de planos do site (Pix ou link de pagamento). Este painel mostra o que está registrado na sua conta.')));
}
async function pIntegrations(page) {
  if (!S.sel) return needGuild(page); page.append(head('Conexões', 'Integrações', 'Estado real das conexões e webhook de alertas do servidor.'), spinner());
  const d = await api(`/g/${S.sel}/integrations`); page.lastChild.remove(); const st = (ok, yes, no) => ok ? h('span', { class: 'badge live' }, yes) : h('span', { class: 'badge warn' }, no);
  const hook = h('input', { type: 'url', placeholder: 'https://discord.com/api/webhooks/…', value: '' }); const err = h('div', { class: 'err' });
  page.append(h('div', { class: 'card pad' }, h('table', { class: 't2' }, [['Login com Discord (OAuth2)', st(true, 'Conectado', '')], ['Token do bot no servidor', st(d.bot.tokenConfigured, 'Configurado', 'Não configurado')], ['Sinal de vida do bot', d.bot.online ? st(true, `Online · ${d.bot.pingMs ?? '?'} ms`, '') : st(false, '', d.bot.heartbeatAt ? 'Sem sinal recente' : 'Nunca recebido')], ['Portal TENCHIKHO News', st(true, `${d.news.posts} publicações`, '')], ['Plano', h('span', { class: 'badge' }, d.plan && d.plan.plan ? d.plan.plan : 'Gratuito')]].map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b))))),
    h('div', { class: 'card pad', style: 'margin-top:16px' }, h('h2', { style: 'font-size:18px' }, 'Webhook de alertas'), h('p', { class: 'muted' }, 'Receba no Discord um aviso sempre que alguém mudar módulos, segurança ou personalização deste servidor.'),
      d.alertWebhookSet ? h('p', {}, h('span', { class: 'badge live' }, 'Conectado'), ' ', h('code', {}, d.alertWebhookHint)) : null, h('div', { class: 'frow' }, h('label', {}, d.alertWebhookSet ? 'Trocar webhook' : 'Link do webhook'), hook), err,
      h('div', { class: 'inline' }, h('button', { class: 'btn', onclick: async () => { err.textContent = ''; try { await api(`/g/${S.sel}/integrations`, { method: 'PUT', body: { alertWebhook: hook.value.trim() } }); toast('Webhook salvo (enviei uma mensagem de teste)'); render(); } catch (e) { err.textContent = e.message; } } }, 'Salvar webhook'), d.alertWebhookSet ? h('button', { class: 'btn bad', onclick: async () => { await api(`/g/${S.sel}/integrations`, { method: 'PUT', body: { alertWebhook: '' } }); toast('Webhook removido'); render(); } }, 'Remover') : null)));
}
async function pSupport(page) {
  page.append(head('Ajuda', 'Suporte', 'Fale com a equipe do Tenchikho.'), spinner()); const d = await api('/support'); page.lastChild.remove();
  const subject = h('input', { type: 'text', maxlength: 100, placeholder: 'Assunto' }); const msg = h('textarea', { maxlength: 2000, placeholder: 'Conte o que está acontecendo…' }); const err = h('div', { class: 'err' });
  const gsel = h('select', {}, h('option', { value: '' }, 'Sem servidor específico'), S.guilds.filter((g) => g.canManage).map((g) => h('option', { value: g.id, selected: g.id === S.sel }, g.name)));
  page.append(d.supportUrl ? h('p', {}, h('a', { class: 'btn ghost', href: d.supportUrl, target: '_blank', rel: 'noopener' }, 'Entrar no servidor de suporte')) : null, h('div', { class: 'card pad' }, h('h2', { style: 'font-size:18px' }, 'Nova solicitação'), h('div', { class: 'frow' }, h('label', {}, 'Servidor'), gsel), h('div', { class: 'frow' }, h('label', {}, 'Assunto'), subject), h('div', { class: 'frow' }, h('label', {}, 'Mensagem'), msg), err,
    h('button', { class: 'btn', onclick: async () => { err.textContent = ''; try { await api('/support', { method: 'POST', body: { subject: subject.value, message: msg.value, guildId: gsel.value || null } }); toast('Solicitação enviada'); render(); } catch (e) { err.textContent = e.message; } } }, 'Enviar')),
    h('h2', { style: 'font-size:18px;margin:22px 0 10px' }, 'Minhas solicitações'), d.requests.length ? h('div', { class: 'tbl' }, d.requests.map((r) => h('div', { class: 'tr' }, h('div', { class: 't' }, h('b', {}, r.subject), h('div', { class: 'muted', style: 'font-size:13px' }, `${fdt(r.createdAt)} · ${r.status === 'open' ? 'aberta' : r.status === 'answered' ? 'respondida' : 'encerrada'}`), r.replies.map((x) => h('div', { class: 'note', style: 'margin-top:8px' }, h('b', {}, x.by + ': '), x.text)))))) : empty('Nenhuma solicitação', 'Quando você enviar uma, ela aparece aqui.'));
  if (S.me.staff) { const a = await api('/support/all'); page.append(h('h2', { style: 'font-size:18px;margin:22px 0 10px' }, 'Equipe: todas as solicitações'), a.requests.length ? h('div', { class: 'tbl' }, a.requests.map((r) => { const t = h('input', { type: 'text', placeholder: 'Responder…' }); return h('div', { class: 'tr' }, h('div', { class: 't' }, h('b', {}, `${r.subject} — ${r.user}`), h('div', { class: 'muted', style: 'font-size:13px' }, `${fdt(r.createdAt)} · ${r.status}${r.guildId ? ' · servidor ' + r.guildId : ''}`), h('div', {}, r.message), r.replies.map((x) => h('div', { class: 'note', style: 'margin-top:6px' }, x.by + ': ' + x.text))), h('div', { class: 'inline' }, t, h('button', { class: 'btn sm', onclick: async () => { await api(`/support/${r.id}/reply`, { method: 'POST', body: { text: t.value } }); render(); } }, 'Responder'), h('button', { class: 'btn ghost sm', onclick: async () => { await api(`/support/${r.id}/reply`, { method: 'POST', body: { status: 'closed' } }); render(); } }, 'Encerrar'))); })) : empty('Sem solicitações', '')); }
}
async function pProfile(page) {
  const u = S.me.user; const mine = S.guilds.filter((g) => g.canManage);
  page.append(head('Conta', 'Meu perfil'), h('div', { class: 'card pad inline', style: 'gap:18px' }, h('img', { src: u.avatarUrl, alt: '', class: 'avatar' }), h('div', {}, h('h2', { style: 'font-size:22px' }, u.displayName), h('div', { class: 'muted' }, u.handle), h('div', { class: 'muted', style: 'font-size:13px' }, 'ID ' + u.id))),
    h('div', { class: 'kpis', style: 'margin-top:16px' }, kpi('Servidores que você administra', mine.length), kpi('Com o Tenchikho instalado', mine.filter((g) => g.botPresent).length), h('div', { class: 'kpi' }, h('b', { style: 'font-size:16px' }, fd(S.me.createdAt)), h('small', {}, 'Conta Discord criada em')), h('div', { class: 'kpi' }, h('b', { style: 'font-size:16px' }, fd(S.me.firstSeen)), h('small', {}, 'Primeiro acesso ao painel'))),
    h('p', { style: 'margin-top:16px' }, h('a', { class: 'btn ghost', href: '/' }, 'Personalizar o perfil (fonte, fundo, tema) no site')));
}
async function pAccount(page) {
  const s = S.me.session; page.append(head('Conta', 'Segurança da conta'), h('div', { class: 'card pad' }, h('table', { class: 't2' }, [['Método de login', 'Discord OAuth2'], ['Permissões concedidas', 'Identificar sua conta e listar seus servidores'], ['Último login', fdt(S.me.lastLogin)], ['Sessão válida até', s.expiresAt ? fdt(s.expiresAt) : 'Renovada automaticamente enquanto você usa'], ['Senha', 'Não existe senha: o acesso é pelo Discord']].map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b)))),
    h('p', { class: 'note' }, 'O painel nunca recebe a sua senha do Discord e nunca grava o token do bot no navegador. Ao sair, o acesso da sessão é revogado no Discord.'), h('button', { class: 'btn bad', onclick: async () => { await api0('/api/logout', {}); location.href = '/painel'; } }, 'Sair e revogar acesso')),
    h('p', { class: 'muted', style: 'margin-top:14px' }, 'Para remover o Tenchikho da sua conta de vez: Discord → Configurações → Aplicativos autorizados.'));
  if (S.sel) { const d = await api(`/g/${S.sel}/events?type=module&limit=200`).catch(() => null); const mine = d ? d.events.filter((e) => e.actor && e.actor.id === S.me.user.id).slice(0, 10) : []; page.append(h('h2', { style: 'font-size:18px;margin:22px 0 10px' }, 'Minhas últimas ações neste servidor'), mine.length ? h('div', { class: 'card' }, mine.map(eventRow)) : empty('Nenhuma ação sua registrada', '')); }
}
async function pPrefs(page) {
  const pr = S.me.prefs; page.append(head('Conta', 'Preferências', 'Salvas na sua conta e aplicadas neste painel.'));
  const zones = [['America/Sao_Paulo', 'Brasília'], ['America/Manaus', 'Manaus'], ['America/Fortaleza', 'Nordeste'], ['America/Noronha', 'Fernando de Noronha'], ['Europe/Lisbon', 'Lisboa'], ['America/New_York', 'Nova York'], ['UTC', 'UTC']];
  const sv = async (patch) => { try { const r = await api('/prefs', { method: 'POST', body: patch }); S.me.prefs = r.prefs; document.body.classList.toggle('compact', !!r.prefs.compact); toast('Preferência salva'); } catch (e) { toast(e.message, true); } };
  const tg = (label, checked, fn) => h('div', { class: 'frow' }, h('div', { class: 'inline', style: 'justify-content:space-between' }, h('label', {}, label), h('label', { class: 'tog' }, h('input', { type: 'checkbox', checked, onchange: (e) => fn(e.target.checked) }), h('i'))));
  page.append(h('div', { class: 'card pad' }, h('div', { class: 'frow' }, h('label', {}, 'Fuso horário das datas'), h('select', { onchange: (e) => sv({ timezone: e.target.value }) }, zones.map(([v, l]) => h('option', { value: v, selected: v === pr.timezone }, l)))),
    h('div', { class: 'frow' }, h('label', {}, 'Atualizar notificações automaticamente'), h('select', { onchange: (e) => { sv({ autoRefresh: Number(e.target.value) }); } }, [[0, 'Nunca'], [30, 'A cada 30 s'], [60, 'A cada 1 min'], [120, 'A cada 2 min'], [300, 'A cada 5 min']].map(([v, l]) => h('option', { value: v, selected: v === pr.autoRefresh }, l)))),
    tg('Modo compacto (menos espaçamento)', pr.compact, (v) => sv({ compact: v })), h('h3', { style: 'margin:18px 0 0;font-size:16px' }, 'Quero ser avisado de'), tg('Mudanças nos módulos e configurações feitas por outras pessoas', pr.notify.module, (v) => sv({ notify: { module: v } })), tg('Avisos e erros enviados pelo bot', pr.notify.bot, (v) => sv({ notify: { bot: v } })), tg('Avisos do sistema', pr.notify.system, (v) => sv({ notify: { system: v } }))));
}

// ───── login / roteamento ─────
async function loginScreen() {
  let info = {}; try { info = await (await fetch('/api/me', { credentials: 'same-origin' })).json(); } catch { /* ignora */ }
  app.replaceChildren(h('div', { class: 'page', style: 'max-width:520px;padding-top:12vh;text-align:center' }, h('img', { src: '/assets/resources/news-logo.png', alt: '', class: 'avatar' }), h('h1', { class: 'title', style: 'margin-top:16px;font-size:2rem' }, 'TENCHIKHO CONTROL PANEL'), h('p', { class: 'muted' }, 'Entre com o Discord para gerenciar os servidores onde você é administrador.'),
    info.oauthConfigured === false ? h('p', { class: 'err' }, 'O login com Discord ainda não foi configurado neste servidor.') : h('a', { class: 'btn', href: '/auth/discord?next=/painel' }, 'Entrar com o Discord'), h('p', {}, h('a', { href: '/' }, '← Voltar ao site'))));
}
const ROUTES = { '/painel': pHome, '/painel/servidores': pServers, '/painel/atividade': pActivity, '/painel/notificacoes': pNotifs, '/painel/modulos': pModules, '/painel/seguranca': pSecurity, '/painel/personalizacao': pPersonal, '/painel/estatisticas': pStats, '/painel/relatorios': pReports, '/painel/registros': pLogs, '/painel/news': pNews, '/painel/planos': pPlans, '/painel/integracoes': pIntegrations, '/painel/suporte': pSupport, '/painel/perfil': pProfile, '/painel/conta': pAccount, '/painel/preferencias': pPrefs };
async function refreshUnread() { if (!S.sel || !S.me) return; try { const d = await api(`/g/${S.sel}/notifications`); if (d.unread !== S.unread) { S.unread = d.unread; const b = document.querySelector('.bar .iconbtn .dot'); if (!b && d.unread) render(); else if (b) b.textContent = d.unread > 9 ? '9+' : d.unread; } } catch { /* silencioso */ } }
async function render() {
  timers.forEach(clearInterval); timers = [];
  const path = location.pathname.replace(/\/+$/, '') || '/painel';
  if (!S.me) { app.replaceChildren(h('p', { class: 'boot' }, 'Carregando o painel…')); try { S.me = await api('/me'); } catch (e) { if (e.status === 401) return loginScreen(); app.replaceChildren(h('p', { class: 'boot' }, e.message)); return; } }
  if (!S.guilds.length) { try { const d = await api('/guilds'); S.guilds = d.guilds; S.sel = d.selectedGuildId; } catch (e) { if (e.status === 401) { S.me = null; return loginScreen(); } } }
  if (S.sel) { try { S.unread = (await api(`/g/${S.sel}/notifications`)).unread; } catch { S.unread = 0; } }
  const page = frame(NAV.flat().concat([]).length ? path : path); let fn = ROUTES[path]; let arg;
  const mm = /^\/painel\/modulo\/([a-z]+)$/.exec(path); if (mm) { fn = pModule; arg = mm[1]; }
  if (path === '/painel/moderacao') { fn = pModule; arg = 'moderacao'; } if (path === '/painel/automacao') { fn = pModule; arg = 'automacao'; }
  // reativa destaque do menu para páginas de módulo
  document.querySelectorAll('.side a.nv').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === (mm ? '/painel/modulos' : path)));
  if (!fn) return page.append(empty('Página não encontrada', h('a', { href: '/painel', 'data-l': '1' }, 'Voltar à visão geral')));
  try { await fn(page, arg); }
  catch (e) { if (e.status === 401) { S.me = null; return loginScreen(); } page.append(h('div', { class: 'card empty' }, h('b', {}, 'Não foi possível carregar'), e.message, h('p', {}, h('button', { class: 'btn ghost sm', onclick: render }, 'Tentar de novo')))); }
  const ar = S.me.prefs.autoRefresh; if (ar) timers.push(setInterval(refreshUnread, ar * 1000));
}
render();
})();
