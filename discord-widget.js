(() => {
  const css = `
  #tk-discord-launch{position:fixed;right:18px;bottom:18px;z-index:9998;border:1px solid #c084fc;background:linear-gradient(135deg,#6d28d9,#3b0764);color:#fff;border-radius:999px;padding:12px 17px;font:800 13px system-ui;box-shadow:0 8px 30px #7e22ce66;cursor:pointer}
  #tk-discord-overlay{position:fixed;inset:0;z-index:9999;background:#05010bd9;display:none;align-items:center;justify-content:center;padding:16px;font-family:system-ui;color:#fff}
  #tk-discord-box{width:min(520px,100%);max-height:min(78vh,720px);overflow:auto;background:#10071d;border:1px solid #9333ea;border-radius:22px;padding:20px;box-shadow:0 0 55px #7e22ce55}
  #tk-discord-box h2{font-size:21px;font-weight:900;margin:0 0 6px;color:#f3e8ff}#tk-discord-box p{font-size:13px;color:#c4b5d5;margin:0 0 15px}
  .tkd-btn{border:0;border-radius:12px;padding:11px 14px;font-weight:800;cursor:pointer;background:#9333ea;color:white}.tkd-btn.secondary{background:#241332;border:1px solid #6b21a8}.tkd-btn:disabled{opacity:.5;cursor:wait}
  #tk-discord-actions{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}.tkd-server{display:flex;align-items:center;gap:10px;padding:11px 0;border-top:1px solid #ffffff18}.tkd-server img,.tkd-avatar{width:38px;height:38px;border-radius:50%;object-fit:cover;background:#6b21a8;display:grid;place-items:center;font-weight:900;flex:none}.tkd-name{min-width:0;flex:1}.tkd-name strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}.tkd-name small{color:#c4b5d5;font-size:11px}.tkd-server .tkd-btn{font-size:11px;padding:9px 10px;white-space:nowrap}
  #tk-discord-close{float:right;background:transparent;border:0;color:#ddd;font-size:25px;cursor:pointer;line-height:1}
  @media(max-width:480px){#tk-discord-launch{right:12px;bottom:12px;padding:11px 13px}#tk-discord-box{padding:16px}.tkd-server{gap:7px}.tkd-server .tkd-btn{padding:8px}}
  `;
  const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);
  const launch = document.createElement('button'); launch.id = 'tk-discord-launch'; launch.type = 'button'; launch.textContent = 'Conectar Discord';
  const overlay = document.createElement('div'); overlay.id = 'tk-discord-overlay'; overlay.innerHTML = `<section id="tk-discord-box" role="dialog" aria-modal="true" aria-label="Conectar Discord"><button id="tk-discord-close" aria-label="Fechar">×</button><h2>Conectar ao Discord</h2><p>Entre com sua conta para carregar os servidores que você pode gerenciar e adicionar o TENCHIKHO.</p><div id="tk-discord-content">Verificando conexão...</div></section>`;
  document.body.append(launch, overlay);
  const content = overlay.querySelector('#tk-discord-content');
  const close = () => { overlay.style.display = 'none'; };
  launch.addEventListener('click', () => { overlay.style.display = 'flex'; load(); });
  overlay.addEventListener('click', e => { if (e.target === overlay || e.target.id === 'tk-discord-close') close(); });
  async function load() {
    content.textContent = 'Carregando sua conexão...';
    try {
      const response = await fetch('/api/me', { credentials: 'same-origin' });
      const data = await response.json();
      content.replaceChildren();
      if (!data.oauthConfigured) {
        const note = document.createElement('p'); note.textContent = 'O login ainda precisa das credenciais OAuth2 no Render: Client ID, Client Secret e Redirect URI.'; content.append(note);
      }
      if (!data.authenticated) {
        const login = document.createElement('button'); login.className = 'tkd-btn'; login.textContent = 'Entrar com Discord'; login.disabled = !data.oauthConfigured; login.onclick = () => { location.href = '/auth/discord'; };
        const invite = document.createElement('button'); invite.className = 'tkd-btn secondary'; invite.textContent = 'Adicionar TENCHIKHO'; invite.onclick = () => { location.href = '/invite'; };
        const actions = document.createElement('div'); actions.id = 'tk-discord-actions'; actions.append(login, invite); content.append(actions);
        return;
      }
      launch.textContent = `Discord: ${data.user.global_name || data.user.username}`;
      const profile = document.createElement('p'); profile.textContent = `Conectado como ${data.user.global_name || data.user.username}. Servidores onde você pode gerenciar:`; content.append(profile);
      const logout = document.createElement('button'); logout.className = 'tkd-btn secondary'; logout.textContent = 'Desconectar'; logout.onclick = async () => { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }); launch.textContent = 'Conectar Discord'; load(); };
      const genericInvite = document.createElement('button'); genericInvite.className = 'tkd-btn'; genericInvite.textContent = 'Adicionar em outro servidor'; genericInvite.onclick = () => { location.href = '/invite'; };
      const actions = document.createElement('div'); actions.id = 'tk-discord-actions'; actions.append(genericInvite, logout); content.append(actions);
      if (!data.guilds?.length) { const empty = document.createElement('p'); empty.textContent = 'Nenhum servidor com permissão Gerenciar servidor ou Administrador foi encontrado nesta conta.'; content.append(empty); return; }
      data.guilds.forEach(guild => {
        const row = document.createElement('div'); row.className = 'tkd-server'; row.dataset.guildId = guild.id;
        if (guild.icon) { const img = document.createElement('img'); img.alt = ''; img.src = `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=64`; row.append(img); }
        else { const initial = document.createElement('span'); initial.className = 'tkd-avatar'; initial.textContent = (guild.name || '?').slice(0,1).toUpperCase(); row.append(initial); }
        const name = document.createElement('div'); name.className = 'tkd-name';
        const strong = document.createElement('strong'); strong.textContent = guild.name;
        const small = document.createElement('small'); small.textContent = guild.botPresent === true ? 'TENCHIKHO já está neste servidor' : guild.botPresent === false ? 'TENCHIKHO ainda não foi adicionado' : 'Status do bot não verificado';
        name.append(strong, small); row.append(name);
        const add = document.createElement('button'); add.className = 'tkd-btn'; add.textContent = guild.botPresent === true ? 'Já adicionado' : 'Adicionar';
        add.disabled = guild.botPresent === true;
        add.onclick = () => { if (guild.botPresent !== true) location.href = '/invite?guild_id=' + encodeURIComponent(guild.id); };
        row.append(add); content.append(row);
      });
    } catch (error) {
      content.textContent = 'Não foi possível consultar o Discord. Confira se o servidor está online e tente novamente.';
    }
  }
  // Os CTAs originais passam a abrir o convite oficial do Discord, sem alterar o layout.
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const label = (button.innerText || '').trim().toLowerCase();
    if (label.includes('convidar o bot discord') || label === 'adicionar ao discord') {
      event.preventDefault(); event.stopImmediatePropagation(); location.href = '/invite';
    }
  }, true);
  const params = new URLSearchParams(location.search);
  if (params.get('discord_error')) {
    launch.textContent = 'Falha ao conectar Discord';
    setTimeout(() => { launch.textContent = 'Conectar Discord'; }, 5000);
  } else if (params.get('discord') === 'connected') {
    launch.textContent = 'Discord conectado';
    history.replaceState({}, '', location.pathname + location.hash);
  }
})();
