import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import Database from 'better-sqlite3';
import { REST, Routes, PermissionFlagsBits } from 'discord.js';

const app = express();
const db = new Database(process.env.DB_PATH || 'tenchikho.sqlite');
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS guild_settings (
 guild_id TEXT PRIMARY KEY, settings TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
const getSettings = db.prepare('SELECT settings FROM guild_settings WHERE guild_id=?');
const saveSettings = db.prepare(`INSERT INTO guild_settings(guild_id,settings,updated_at) VALUES(?,?,CURRENT_TIMESTAMP)
ON CONFLICT(guild_id) DO UPDATE SET settings=excluded.settings,updated_at=CURRENT_TIMESTAMP`);

app.use(express.json({limit:'200kb'}));
app.use(session({
  name:'tenchikho.sid',
  secret:process.env.SESSION_SECRET || 'dev-only-change-me',
  resave:false, saveUninitialized:false,
  cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:7*86400000}
}));
app.use(express.static('public'));

const oauthReady = () => process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET && process.env.DISCORD_REDIRECT_URI;
const discordApi = async (path, token) => {
  const r = await fetch(`https://discord.com/api/v10${path}`, {headers:{Authorization:`Bearer ${token}`}});
  if (!r.ok) throw new Error(`Discord API ${r.status}`);
  return r.json();
};
app.get('/auth/discord', (req,res) => {
  if (!oauthReady()) return res.status(503).send('Configure as variáveis OAuth do Discord no .env.');
  const url = new URL('https://discord.com/oauth2/authorize');
  url.search = new URLSearchParams({
    client_id:process.env.DISCORD_CLIENT_ID, redirect_uri:process.env.DISCORD_REDIRECT_URI,
    response_type:'code', scope:'identify guilds'
  });
  res.redirect(url.toString());
});
app.get('/auth/discord/callback', async (req,res) => {
  try {
    const body = new URLSearchParams({
      client_id:process.env.DISCORD_CLIENT_ID, client_secret:process.env.DISCORD_CLIENT_SECRET,
      grant_type:'authorization_code', code:String(req.query.code || ''),
      redirect_uri:process.env.DISCORD_REDIRECT_URI
    });
    const tokenRes = await fetch('https://discord.com/api/v10/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});
    if (!tokenRes.ok) throw new Error('Não foi possível autenticar no Discord.');
    const token = await tokenRes.json();
    const [user,guilds] = await Promise.all([discordApi('/users/@me',token.access_token),discordApi('/users/@me/guilds',token.access_token)]);
    req.session.user = {id:user.id,username:user.username,global_name:user.global_name,avatar:user.avatar};
    req.session.guilds = guilds.filter(g => (BigInt(g.permissions) & BigInt(PermissionFlagsBits.ManageGuild)) === BigInt(PermissionFlagsBits.ManageGuild));
    req.session.accessToken = token.access_token;
    res.redirect('/');
  } catch(e) { console.error(e); res.status(400).send('Falha no login Discord. Confira Client ID, Secret e Redirect URI.'); }
});
app.post('/auth/logout',(req,res)=>req.session.destroy(()=>res.json({ok:true})));
const requireAuth=(req,res,next)=>req.session.user?next():res.status(401).json({error:'Faça login com Discord.'});
app.get('/api/me', (req,res)=>res.json({user:req.session.user||null}));
app.get('/api/guilds',requireAuth,(req,res)=>{
  const botToken=process.env.DISCORD_BOT_TOKEN;
  const guilds=(req.session.guilds||[]).map(g=>({...g,botPresent:!!botToken}));
  res.json(guilds);
});
app.get('/api/guilds/:id/settings',requireAuth,(req,res)=>{
  const g=(req.session.guilds||[]).find(x=>x.id===req.params.id);
  if(!g) return res.status(403).json({error:'Você não tem permissão para gerenciar este servidor.'});
  const row=getSettings.get(req.params.id);
  res.json(row?JSON.parse(row.settings):{});
});
app.put('/api/guilds/:id/settings',requireAuth,(req,res)=>{
  const g=(req.session.guilds||[]).find(x=>x.id===req.params.id);
  if(!g) return res.status(403).json({error:'Servidor não autorizado.'});
  const allowed=['welcome','automod','levels','tickets','economy','music','store','verification'];
  const input=req.body||{};
  const clean={};
  for(const key of allowed) if(input[key]!==undefined) clean[key]=input[key];
  saveSettings.run(req.params.id,JSON.stringify(clean));
  res.json({ok:true,settings:clean});
});
app.get('/api/status',(req,res)=>res.json({site:'online',discordOAuth:!!oauthReady(),botConfigured:!!process.env.DISCORD_BOT_TOKEN}));
app.get('/invite',(req,res)=>{
  if(!process.env.DISCORD_CLIENT_ID) return res.status(503).send('Configure DISCORD_CLIENT_ID.');
  const u=new URL('https://discord.com/oauth2/authorize');
  u.search=new URLSearchParams({client_id:process.env.DISCORD_CLIENT_ID,permissions:'8',scope:'bot applications.commands'});
  res.redirect(u.toString());
});
const port=process.env.PORT||3000;
app.listen(port,()=>console.log(`TENCHIKHO dashboard running on ${port}`));
