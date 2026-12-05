# TENCHIKHO — painel com conexão Discord

Este pacote mantém o HTML original enviado e adiciona:

- Servidor Node.js/Express e API de persistência (`/actions`).
- Login OAuth2 do Discord (`/auth/discord`) com validação de `state`.
- Consulta do perfil e dos servidores em que a conta tem permissão para gerenciar (`/api/me`).
- Botão de convite oficial (`/invite`) com seleção opcional do servidor.
- Verificação de presença do bot nos servidores, quando `DISCORD_BOT_TOKEN` está configurado.
- Sessão protegida por cookie `httpOnly`.

## Configuração obrigatória no Discord Developer Portal

1. Abra sua aplicação TENCHIKHO no https://discord.com/developers/applications.
2. Copie o **Application ID** e o **Client Secret**.
3. Em OAuth2 > Redirects, adicione exatamente: `https://SEU-DOMINIO/auth/discord/callback`.
4. Em Bot, copie o token do bot. Nunca coloque esse token no HTML ou envie em conversa.
5. Em Installation, habilite instalação em servidor (Guild Install) e os escopos `bot` e `applications.commands`.
6. Se outras pessoas forem convidar o bot, confirme que a opção Public Bot está habilitada.

## Variáveis de ambiente no Render

Configure no serviço web:

- `NODE_ENV` = `production`
- `SESSION_SECRET` = uma chave aleatória longa e privada
- `DISCORD_CLIENT_ID` = Application ID
- `DISCORD_CLIENT_SECRET` = Client Secret
- `DISCORD_BOT_TOKEN` = token do bot TENCHIKHO
- `DISCORD_REDIRECT_URI` = `https://SEU-DOMINIO/auth/discord/callback`
- `BOT_INVITE_PERMISSIONS` = `1100349566038` (permissões comuns para moderação, tickets, cargos, mensagens e voz; revise e reduza conforme os recursos realmente usados).

Build Command: `npm install`
Start Command: `npm start`
Use Node 20 ou 22.

## Teste

- `https://SEU-DOMINIO/health` mostra se o servidor está online e se OAuth/token foram configurados.
- `https://SEU-DOMINIO/auth/discord` inicia o login.
- `https://SEU-DOMINIO/invite` abre o convite oficial do bot.

## Limites importantes

O login, a listagem de servidores e o fluxo de convite ficam implementados neste pacote, mas só funcionarão após configurar as variáveis de ambiente acima. O convite instala o bot; ele precisa estar online e ter o código dos comandos/recursos implementado separadamente. A lista de servidores mostra somente servidores em que a conta conectada tem `Gerenciar servidor` ou `Administrador`.

A API atual de registros usa arquivo JSON. Em Render, configure Persistent Disk ou migre para PostgreSQL para não perder configurações em reinicializações/deploys.

### Cartões da Entrada (menu móvel)
- O cartão superior agora representa a conta Discord autenticada: avatar, nome e indicação de Administrador.
- O cartão inferior representa o servidor selecionado: ícone, nome e status real de presença do TENCHIKHO consultado pela API.
- Toque em qualquer cartão para abrir a janela de conexão/seleção Discord. A escolha do servidor fica guardada no navegador.
- Para exibir dados reais, configure OAuth2 e `DISCORD_BOT_TOKEN` no Render e publique novamente.
