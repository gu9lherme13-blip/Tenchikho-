# API do bot (sincronização site ⇄ TENCHIKHO)

O painel **não consegue mexer sozinho no seu bot**: ele guarda as configurações e o bot as busca. Esta API é o "fio" entre os dois.

* Endereço base: `https://SEU-SITE/api/bot/v1`
* Autenticação: cabeçalho `Authorization: Bearer <BOT_API_KEY>`
* No servidor do site (Render), crie a variável `BOT_API_KEY` com uma chave aleatória de **24+ caracteres**. Coloque **a mesma chave** nas variáveis do processo do bot. Nunca coloque essa chave no navegador ou no GitHub.

| Método e rota | Para quê |
|---|---|
| `POST /heartbeat` | Sinal de vida. Corpo: `{ "version":"2.5.1", "ping":42, "uptimeSeconds":3600, "guilds":12 }`. Sem isso o site mostra "Aguardando o primeiro sinal do bot". Envie a cada 30–60 s |
| `GET /guilds` | Lista `{id, version, updatedAt, ackVersion}` dos servidores que têm configuração. Compare a `version` com a que o bot já aplicou |
| `GET /guilds/:id/config` | Configuração completa: `modules.<id>.enabled` + `config`, `settings` (cor, rodapé, idioma), `security`, e `legacy` (configurações das páginas antigas do site) |
| `POST /guilds/:id/ack` | Depois de aplicar: `{ "version": 7 }`. O painel passa de "Aguardando o bot" para "Sincronizado" |
| `POST /guilds/:id/stats` | Contadores **desde o último envio** (deltas): `{ "counters":{"commands":10,"messages":250,"joins":3,"leaves":1}, "modules":{"musica":4}, "memberCount":121 }` |
| `POST /guilds/:id/events` | Registros/atividade (até 100 por chamada): `{ "events":[{ "type":"moderation","level":"warn","module":"moderacao","user":{"id":"1","name":"Fulano"},"text":"Fulano recebeu um aviso" }] }` |

Tipos de evento: `module settings security integration sync command moderation member ticket music level system error`. Níveis: `info warn error` (`warn`/`error` geram notificação no painel).

## Exemplo (discord.js, Node 18+)

```js
const API = process.env.PANEL_URL + '/api/bot/v1';
const H = { 'Authorization': 'Bearer ' + process.env.BOT_API_KEY, 'Content-Type': 'application/json' };
const call = (p, body) => fetch(API + p, { method: body ? 'POST' : 'GET', headers: H, body: body && JSON.stringify(body) }).then(r => r.json());
const applied = new Map(); // guildId -> versão aplicada
const counters = new Map(); // guildId -> { commands, messages, joins, leaves }

async function syncConfigs(client) {
  const { guilds } = await call('/guilds');
  for (const g of guilds) {
    if (applied.get(g.id) === g.version) continue;
    const cfg = await call(`/guilds/${g.id}/config`);
    // >>> aplique no seu bot: ligue/desligue módulos e use cfg.modules.<id>.config
    //     (canais e cargos vêm como IDs do Discord)
    applied.set(g.id, cfg.version);
    await call(`/guilds/${g.id}/ack`, { version: cfg.version });
  }
}
setInterval(() => call('/heartbeat', { version: '2.5.1', ping: client.ws.ping, uptimeSeconds: Math.floor(process.uptime()), guilds: client.guilds.cache.size }), 45_000);
setInterval(() => syncConfigs(client).catch(console.error), 30_000);
// a cada 60 s: envie os contadores acumulados e zere-os
// client.on('interactionCreate', () => bump(guildId, 'commands')); client.on('messageCreate', ...)
```

**Regra importante:** quando um módulo estiver `enabled: false`, o bot precisa ignorar os comandos/eventos daquele módulo naquele servidor. Essa parte só existe no código do bot (que não faz parte deste repositório).
