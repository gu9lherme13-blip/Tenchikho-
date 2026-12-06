# TENCHIKHO — site com login Discord e servidores reais

Mesmo visual de antes, agora com:

- **Entrar no Painel de Controle**: login OAuth2 do Discord (escopos `identify guilds`), feito no backend.
- **Conta conectada**: foto, nome, @usuário/ID e se você é administrador (cards do menu, cabeçalho e página Servidores).
- **Servidores**: lista real da sua conta (nome, ícone, membros, online), com os que você administra e onde o bot já está.
- **Servidor selecionado**: canais, cargos, dono e data de entrada do bot vêm da API do Discord.
- **Convidar o bot Discord**: continua separado do login (`/invite`) e funciona sem entrar.
- **Configurações por servidor**: salvas no backend, separadas por servidor.
- **Foto do bot**: o logo e todas as imagens do bot no site vêm do perfil real do bot no Discord (precisa do `DISCORD_BOT_TOKEN`). Para trocar, mude a foto do bot no Discord Developer Portal (Bot → Icon); o site atualiza em até 10 minutos. Sem o token, aparece um "T" roxo no lugar.

## Arquivos

| Arquivo | Para quê |
|---|---|
| `server.js` | Servidor (OAuth2, sessão, API de servidores, convite, salvamento) |
| `index.html` | O site |
| `package.json` | Configuração do Node (sem dependências, `npm install` não baixa nada) |

Os três ficam na mesma pasta. Precisa de Node 20 ou mais novo.

## 1. Discord Developer Portal

Acesse https://discord.com/developers/applications e abra o seu app.

1. **OAuth2 → Redirects → Add Redirect**: `https://SEU-SITE.onrender.com/auth/discord/callback`. Tem que ser igual a `DISCORD_REDIRECT_URI`. Para testar no computador, adicione também `http://localhost:3000/auth/discord/callback`.
2. **OAuth2 → Client Secret → Reset Secret**, e copie.
3. **Bot → Reset Token**, e copie. Não precisa ligar nenhum *Privileged Gateway Intent* para o site.

## 2. Render (Web Service)

- Build Command: `npm install`
- Start Command: `npm start`
- Em **Environment**, cadastre:

| Variável | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `DISCORD_CLIENT_ID` | Application ID do app |
| `DISCORD_CLIENT_SECRET` | Client Secret |
| `DISCORD_BOT_TOKEN` | Token do bot |
| `DISCORD_REDIRECT_URI` | `https://SEU-SITE.onrender.com/auth/discord/callback` |
| `SESSION_SECRET` | texto longo e aleatório (40+ caracteres) |

Para gerar o `SESSION_SECRET`:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Opcionais:

- `BOT_INVITE_PERMISSIONS`: permissões pedidas no convite (padrão `1100349566038`).
- `DATA_DIR`: pasta onde ficam as configurações salvas (padrão `./data`).

### Conferir se está tudo certo

Abra `https://SEU-SITE.onrender.com/health`. Ele mostra `oauthConfigured` e, se faltar algo, a lista exata em `missing`.

### Atenção: disco do Render

O disco do plano grátis é apagado a cada deploy ou reinício, e as configurações salvas se perdem. Para mantê-las, crie um **Render Disk** e coloque a pasta dele em `DATA_DIR` (ex.: `/var/data`).

## 3. Como funciona (segurança)

- O `state` do OAuth2 é aleatório, fica em cookie criptografado de 10 minutos e é validado no retorno.
- A sessão é um cookie `HttpOnly`, `SameSite=Lax` (e `Secure` em produção), criptografado com AES-256-GCM usando o `SESSION_SECRET`. Os tokens do Discord nunca vão para o navegador.
- O token do usuário é renovado sozinho. No logout ele é revogado no Discord.
- Client Secret e Bot Token existem só nas variáveis de ambiente do servidor.
- O salvamento exige login e confere no Discord se você ainda administra o servidor.
- Só o `index.html` é servido pela web. `server.js` e a pasta de dados não ficam acessíveis.
- Só dá para selecionar e configurar servidores em que você é dono, administrador ou tem *Gerenciar Servidor*.

## 4. Rotas

| Rota | O que faz |
|---|---|
| `GET /auth/discord` | Inicia o login no Discord |
| `GET /auth/discord/callback` | Retorno do Discord (valida o state e cria a sessão) |
| `GET /api/me` | Conta conectada e lista de servidores |
| `GET /api/guilds/:id` | Detalhes do servidor (canais, cargos, dono, entrada do bot) |
| `POST /api/guilds/select` | Seleciona o servidor a configurar |
| `POST /api/logout` | Desconecta e revoga o token |
| `GET /invite` | Convite do bot (não exige login). Aceita `?guild_id=` |
| `POST /actions` | Salva e lê configurações, separadas por servidor |
| `GET /health` | Mostra a configuração e o que falta |

## 5. Mensagens de erro do login

Se algo falhar, o site mostra um aviso no topo:

- **Autorização cancelada**: você clicou em cancelar no Discord.
- **Link expirado ou aberto em outra aba**: o state não bateu. Tente entrar de novo.
- **Discord recusou a autorização**: confira `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` e `DISCORD_REDIRECT_URI`.
- **Login não configurado**: aparece junto com a lista de variáveis que faltam.
- **Cookies bloqueados**: ative os cookies no navegador.

## 6. O que ainda é exemplo

Os números do painel de atividade (comandos hoje, ranking, tickets, fila de música) continuam de demonstração, porque só o bot rodando consegue fornecer esses dados reais.

Conta, servidores, ícones, membros, canais, cargos, dono e data de entrada do bot são reais.
