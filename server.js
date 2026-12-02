import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { analyze, GROUPS, MODALITIES } from './analysis.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
let ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  ADMIN_PASSWORD = crypto.randomBytes(4).toString('hex');
  console.log(`ADMIN_PASSWORD não definida. Senha do monitor nesta execução: ${ADMIN_PASSWORD}`);
}

fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
export const db = new DatabaseSync(process.env.DB_FILE || path.join(__dirname, 'data', 'app.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS slots (id INTEGER PRIMARY KEY, date TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS responses (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, slots TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(name COLLATE NOCASE, role));
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);
// migração: bancos criados antes de email/modalidade
const cols = db.prepare('PRAGMA table_info(responses)').all().map((c) => c.name);
if (!cols.includes('email')) db.exec("ALTER TABLE responses ADD COLUMN email TEXT NOT NULL DEFAULT ''");
if (!cols.includes('modality')) db.exec("ALTER TABLE responses ADD COLUMN modality TEXT NOT NULL DEFAULT 'ambos'");

const q = {
  slots: () => db.prepare('SELECT * FROM slots ORDER BY date, start').all(),
  responses: () => db.prepare('SELECT * FROM responses ORDER BY role, name').all()
    .map((r) => ({ ...r, slots: JSON.parse(r.slots) })),
  sizes: () => { const r = db.prepare("SELECT value FROM settings WHERE key='sizes'").get(); return r ? JSON.parse(r.value) : {}; },
};

const send = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};
const readBody = (req) => new Promise((ok, fail) => {
  let b = '';
  req.on('data', (c) => { b += c; if (b.length > 1e5) { req.destroy(); fail(new Error('grande demais')); } });
  req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { fail(new Error('JSON inválido')); } });
});
const isAdmin = (req) => {
  const a = Buffer.from(req.headers['x-admin-password'] || '');
  const b = Buffer.from(ADMIN_PASSWORD);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const validTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;

    if (p === '/api/slots' && req.method === 'GET') return send(res, 200, { slots: q.slots() });

    if (p === '/api/respond' && req.method === 'POST') {
      const { name, email, role, modality, slots } = await readBody(req);
      const n = String(name || '').trim().replace(/\s+/g, ' ');
      const em = String(email || '').trim().toLowerCase();
      if (n.length < 2 || n.length > 60) return send(res, 400, { error: 'Informe seu nome (2 a 60 caracteres).' });
      if (em.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return send(res, 400, { error: 'Informe um email válido.' });
      if (![...GROUPS, 'P'].includes(role)) return send(res, 400, { error: 'Grupo inválido.' });
      if (!MODALITIES.includes(modality)) return send(res, 400, { error: 'Diga se consegue presencial, remoto ou ambos.' });
      if (!Array.isArray(slots)) return send(res, 400, { error: 'Horários inválidos.' });
      const valid = new Set(q.slots().map((s) => s.id));
      const ids = [...new Set(slots.map(Number))].filter((i) => valid.has(i));
      // Mesma pessoa (mesmo email, ou mesmo nome no mesmo grupo) substitui a resposta anterior.
      db.exec('BEGIN');
      try {
        db.prepare("DELETE FROM responses WHERE (email<>'' AND email=?) OR (name=? COLLATE NOCASE AND role=?)").run(em, n, role);
        db.prepare('INSERT INTO responses (name, email, role, modality, slots) VALUES (?,?,?,?,?)')
          .run(n, em, role, modality, JSON.stringify(ids));
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return send(res, 200, { ok: true, count: ids.length });
    }

    if (p.startsWith('/api/admin/')) {
      if (!isAdmin(req)) return send(res, 401, { error: 'Senha incorreta.' });

      if (p === '/api/admin/summary' && req.method === 'GET') {
        const slots = q.slots(), responses = q.responses(), sizes = q.sizes();
        return send(res, 200, { slots, responses, sizes, ...analyze(slots, responses, sizes) });
      }
      if (p === '/api/admin/slots' && req.method === 'POST') {
        const { date, start, end } = await readBody(req);
        if (!validDate(date) || !validTime(start) || !validTime(end) || start >= end)
          return send(res, 400, { error: 'Data/horário inválidos (fim deve ser após início).' });
        db.prepare('INSERT INTO slots (date,start,end) VALUES (?,?,?)').run(date, start, end);
        return send(res, 200, { ok: true });
      }
      let m;
      if ((m = p.match(/^\/api\/admin\/slots\/(\d+)$/)) && req.method === 'DELETE') {
        db.prepare('DELETE FROM slots WHERE id=?').run(Number(m[1]));
        return send(res, 200, { ok: true });
      }
      if ((m = p.match(/^\/api\/admin\/responses\/(\d+)$/)) && req.method === 'DELETE') {
        db.prepare('DELETE FROM responses WHERE id=?').run(Number(m[1]));
        return send(res, 200, { ok: true });
      }
      if (p === '/api/admin/settings' && req.method === 'POST') {
        const { sizes } = await readBody(req);
        const clean = {};
        for (const g of GROUPS) clean[g] = Math.max(0, Math.min(99, parseInt(sizes?.[g]) || 0));
        db.prepare("INSERT INTO settings (key,value) VALUES ('sizes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
          .run(JSON.stringify(clean));
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'não encontrado' });
    }

    // estáticos
    const file = p === '/' ? 'index.html' : p === '/admin' ? 'admin.html' : p.slice(1);
    const full = path.join(__dirname, 'public', file);
    if (!full.startsWith(path.join(__dirname, 'public') + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404); return res.end('não encontrado');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  } catch (e) {
    send(res, 500, { error: e.message });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`Rodando em http://localhost:${PORT}  (monitor: /admin)`));
}
export { server };
