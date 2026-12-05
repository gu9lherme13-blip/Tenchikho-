# TENCHIKHO Dashboard

Painel web inicial para hospedagem própria. Inclui login OAuth2 do Discord, seleção dos servidores em que a conta tem `Gerenciar servidor`, armazenamento SQLite e configurações persistentes para os módulos.

## 1. O que já funciona
- Login e logout pelo Discord OAuth2.
- Lista os servidores em que o usuário tem permissão `Gerenciar servidor`.
- Painel responsivo com navegação.
- Formulários para Boas-vindas, Moderação/Automod, Níveis e XP, Tickets, Economia, Música, Loja e Verificação.
- Salva configurações por servidor em SQLite.
- Endpoint para convidar o bot: `/invite`.

**Importante:** este pacote é a base funcional do painel e da persistência. Salvar uma configuração no site não implementa automaticamente o comportamento correspondente no bot. Para cada módulo agir no Discord, o processo do bot TENCHIKHO precisa ler essas configurações e executar os eventos/comandos. Os módulos de música e tickets também precisam de implementações próprias no bot. Não anuncie esses recursos como ativos antes de conectar e testar o runtime do bot.

## 2. Criar aplicação Discord
No Discord Developer Portal:
1. Crie/abra a aplicação do TENCHIKHO.
2. Em OAuth2, adicione Redirect URL exatamente igual a `https://SEU-DOMINIO/auth/discord/callback`.
3. Copie Client ID e Client Secret.
4. Em Bot, crie/regenere o token do bot. Nunca compartilhe esse token.
5. Convide o bot com `applications.commands` e as permissões estritamente necessárias. O link `/invite` deste painel usa permissões administrativas para facilitar o primeiro teste; prefira ajustar as permissões no portal antes de uso público.

## 3. Rodar localmente
Requer Node.js 20+.
```bash
npm install
cp .env.example .env
```
Preencha `.env`:
- `BASE_URL`: URL pública do site.
- `SESSION_SECRET`: texto aleatório longo.
- `DISCORD_CLIENT_ID` e `DISCORD_CLIENT_SECRET`.
- `DISCORD_REDIRECT_URI`: `BASE_URL/auth/discord/callback`.
- `DISCORD_BOT_TOKEN`: token do bot (mantido somente no servidor).

Depois:
```bash
npm start
```
Abra `http://localhost:3000`.

## 4. Hospedar no Render
1. Envie esta pasta para um repositório GitHub.
2. No Render, crie um **Web Service** conectado ao repositório.
3. Build Command: `npm install`
4. Start Command: `npm start`
5. Adicione as variáveis do `.env` em Environment.
6. Atualize no Developer Portal o Redirect URL para `https://SEU-SERVICO.onrender.com/auth/discord/callback`.
7. Configure disco persistente no Render e defina `DB_PATH` para um caminho dentro dele, por exemplo `/var/data/tenchikho.sqlite`, para não perder o banco em reinicializações/deploys. Sem disco persistente, o SQLite local pode ser apagado.

## 5. Próxima integração com o bot
O painel salva por servidor em `guild_settings` no arquivo SQLite. O processo do bot deve usar o mesmo banco persistente/mesmo `DB_PATH` ou consultar uma API autenticada. Não coloque o token do bot no JavaScript do navegador. Nunca publique `.env`.

## Segurança
- Não suba `.env` para GitHub.
- Use um `SESSION_SECRET` aleatório e forte.
- Dê ao bot apenas as permissões necessárias.
- Antes de abrir o painel ao público, configure HTTPS, armazenamento persistente e política de privacidade.
