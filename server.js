const express = require('express');
const fs = require('fs');
const path = require('path');
const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'data', 'records.json');
app.use(express.json({ limit: '2mb' }));
app.use(express.static(__dirname));
function readDb(){ try { return JSON.parse(fs.readFileSync(DB_FILE,'utf8')); } catch { return { records: [] }; } }
function writeDb(db){ fs.mkdirSync(path.dirname(DB_FILE),{recursive:true}); fs.writeFileSync(DB_FILE,JSON.stringify(db,null,2)); }
app.post('/actions', (req,res) => {
  const { action, args = {} } = req.body || {};
  const db = readDb();
  if (!['records.list','records.create','records.replace','records.delete'].includes(action)) return res.status(400).json({error:'Ação não suportada.'});
  if (action === 'records.list') {
    const collection = String(args.collection || '');
    const records = db.records.filter(r => r.collection === collection).slice(0, Math.min(Number(args.limit)||100,500));
    return res.json({data:{records}});
  }
  if (action === 'records.create') {
    const collection = String(args.collection || '');
    if (!collection || !args.value || typeof args.value !== 'object') return res.status(400).json({error:'Coleção e dados são obrigatórios.'});
    if (args.idempotency_key) {
      const old = db.records.find(r => r.collection === collection && r.idempotency_key === args.idempotency_key);
      if (old) return res.json({data:old});
    }
    const record = {id:require('crypto').randomUUID(), collection, value:args.value, idempotency_key:args.idempotency_key || null, created_at:new Date().toISOString()};
    db.records.push(record); writeDb(db); return res.json({data:record});
  }
  const index = db.records.findIndex(r => r.collection === args.collection && r.id === args.id);
  if (index < 0) return res.status(404).json({error:'Registro não encontrado.'});
  if (action === 'records.replace') { db.records[index].value = args.value; db.records[index].updated_at = new Date().toISOString(); writeDb(db); return res.json({data:db.records[index]}); }
  db.records.splice(index,1); writeDb(db); return res.json({data:{deleted:true}});
});
app.get('/health', (_req,res) => res.json({ok:true, service:'TENCHIKHO API'}));
app.get('*', (req,res) => res.sendFile(path.join(__dirname,'index.html')));
app.listen(PORT, () => console.log(`TENCHIKHO online na porta ${PORT}`));
