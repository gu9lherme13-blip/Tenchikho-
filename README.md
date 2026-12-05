# TENCHIKHO — pacote atualizado

Este pacote mantém o HTML original enviado e acrescenta um servidor Node.js com a rota `/actions` que o painel já chama para listar, criar, atualizar e excluir configurações persistidas em `data/records.json`.

## Executar localmente
1. Instale Node.js 20 ou 22.
2. Na pasta do projeto, execute `npm install`.
3. Execute `npm start`.
4. Abra `http://localhost:3000`.

## Publicar no Render
- Runtime: Node
- Build Command: `npm install`
- Start Command: `npm start`
- Use Node 22 (por exemplo, variável `NODE_VERSION=22.16.0`).
- Atenção: armazenamento em arquivo no disco efêmero pode ser perdido em reinicializações no Render. Para produção, configure um Persistent Disk ou migre os registros para PostgreSQL.

## Importante
O painel original faz chamadas para `POST /actions` usando operações `records.*`; esta API implementa essas operações para que as configurações deixem de depender de uma API externa de protótipo. Isso não conecta automaticamente comandos ao Discord. Login OAuth, seleção real de servidores, permissões e execução de música/tickets/moderação/XP/loja exigem credenciais e integração com o bot Discord.js. Não coloque o token do bot no HTML nem no navegador.
