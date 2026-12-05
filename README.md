# TENCHIKHO — convite do bot Discord

Este pacote mantém o HTML original do site e deixa o botão **Convidar o bot Discord** encaminhar diretamente para a autorização oficial de instalação do bot. Não adiciona botão flutuante de Conectar Discord nem exige login da conta do visitante.

## Configuração necessária no Render

No serviço Web → Environment, adicione:

- `BOT_CLIENT_ID` = Application ID do bot TENCHIKHO (Discord Developer Portal → sua aplicação → General Information).
- `BOT_INVITE_PERMISSIONS` = `1100349566038` (revise as permissões conforme os comandos reais do bot).
- `NODE_ENV` = `production`.

Depois salve e faça um novo deploy. **Não é necessário** configurar Client Secret, Redirect URI ou login OAuth2 para o botão de convite funcionar. Nunca publique o Bot Token no HTML ou envie em conversa.

## Discord Developer Portal

Na aplicação TENCHIKHO, confira em Installation que a instalação em servidor (Guild Install) está habilitada e que os escopos `bot` e `applications.commands` estão disponíveis. Se outras pessoas forem convidar o bot, habilite Public Bot.

## Hospedagem

- Build Command: `npm install`
- Start Command: `npm start`
- Use Node 20 ou 22.

## Teste

- `/health` mostra `botInviteConfigured: true` quando `BOT_CLIENT_ID` está definido.
- `/invite` redireciona para `https://discord.com/oauth2/authorize` com os escopos do bot.

O convite adiciona o bot ao servidor, mas não substitui o processo separado de manter o bot online e implementar seus comandos.
