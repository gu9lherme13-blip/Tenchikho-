(() => {
  const API = '/api/me';
  const KEY = 'tenchikho:selectedGuild';
  const avatarUrl = (user) => user?.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
    : `https://cdn.discordapp.com/embed/avatars/${Number(user?.id || 0) % 6}.png`;
  const iconUrl = (guild) => guild?.icon
    ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128`
    : '';
  const setImage = (card, url, alt) => {
    const img = card?.querySelector('img');
    if (!img) return;
    if (url) img.src = url;
    img.alt = alt || '';
  };
  const setText = (card, name, detail) => {
    if (!card) return;
    const spans = card.querySelectorAll(':scope > span span');
    if (spans[0]) spans[0].textContent = name;
    if (spans[1]) spans[1].textContent = detail;
  };
  async function refresh() {
    const account = document.getElementById('tk-account-card');
    const server = document.getElementById('tk-selected-server-card');
    if (!account || !server) return;
    try {
      const response = await fetch(API, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('Discord API indisponível');
      const data = await response.json();
      if (!data.authenticated || !data.user) {
        setText(account, 'Minha conta', 'Conecte sua conta Discord');
        setImage(account, '', 'Minha conta');
        setText(server, 'Servidor', 'Selecione um servidor');
        setImage(server, '', 'Servidor');
        account.dataset.connected = 'false';
        server.dataset.connected = 'false';
        return;
      }
      const user = data.user;
      setText(account, user.global_name || user.username || 'Minha conta', 'Administrador');
      setImage(account, avatarUrl(user), 'Foto da sua conta Discord');
      account.dataset.connected = 'true';
      const guilds = Array.isArray(data.guilds) ? data.guilds : [];
      const stored = localStorage.getItem(KEY);
      const selected = guilds.find(g => g.id === stored) || guilds[0];
      if (!selected) {
        setText(server, 'Servidor', 'Nenhum servidor disponível');
        setImage(server, '', 'Servidor');
        server.dataset.guildId = '';
        return;
      }
      localStorage.setItem(KEY, selected.id);
      setText(server, selected.name, selected.botPresent === true ? 'TENCHIKHO conectado' : selected.botPresent === false ? 'TENCHIKHO não adicionado' : 'Status não verificado');
      setImage(server, iconUrl(selected), `Ícone do servidor ${selected.name}`);
      server.dataset.guildId = selected.id;
      server.dataset.botPresent = String(selected.botPresent);
    } catch (error) {
      setText(account, 'Minha conta', 'Não foi possível conectar');
      setText(server, 'Servidor', 'Conexão indisponível');
    }
  }
  document.addEventListener('click', (event) => {
    const card = event.target.closest('#tk-account-card, #tk-selected-server-card');
    if (!card) return;
    const launcher = document.getElementById('tk-discord-launch');
    if (launcher) launcher.click();
  });
  document.addEventListener('click', (event) => {
    const row = event.target.closest('.tkd-server');
    if (!row) return;
    const guildId = row.dataset.guildId;
    if (guildId) { localStorage.setItem(KEY, guildId); refresh(); }
  });
  refresh();
  window.setInterval(() => {
    if (document.getElementById('tk-account-card') && document.getElementById('tk-selected-server-card')) refresh();
  }, 5000);
  window.addEventListener('focus', refresh);
})();
