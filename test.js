import assert from 'node:assert/strict';
import { analyze } from './analysis.js';

const slots = [
  { id: 1, date: '2026-12-07', start: '13:00', end: '15:00' },
  { id: 2, date: '2026-12-07', start: '14:00', end: '16:00' }, // sobrepõe o 1
  { id: 3, date: '2026-12-08', start: '09:00', end: '11:00' },
];
const R = (name, role, s) => ({ name, role, slots: s });

// Cenário: B não consegue o slot 3; professor só consegue 1 e 3
const responses = [
  R('Ana', 'A', [1, 2, 3]), R('Bia', 'B', [1, 2]), R('Caio', 'B', [1]),
  R('Duda', 'C', [1, 3]), R('Prof', 'P', [1, 3]),
];
let a = analyze(slots, responses);
assert.equal(a.perSlot[2].groups.B.ok, false);           // B não vai no 3
assert.deepEqual(a.perSlot[2].groups.B.missing.sort(), ['Bia', 'Caio']);
assert.equal(a.perSlot[1].prof.ok, false);               // prof não vai no 2
assert.equal(a.plan, null);                              // só slots 1 e 3 usáveis: A,B,C precisam de 3 distintos
// com mais um slot livre para o professor, deve fechar
const slots2 = [...slots, { id: 4, date: '2026-12-09', start: '09:00', end: '11:00' }];
a = analyze(slots2, responses.map((r) => ({ ...r, slots: [...r.slots, 4] })));
assert.ok(a.plan);
assert.equal(new Set(Object.values(a.plan).map((s) => s.id)).size, 3);

// tamanho esperado: só 1 de 3 do grupo A respondeu -> não pode ficar "ok"
a = analyze(slots, [R('Ana', 'A', [1]), R('P', 'P', [1])], { A: 3 });
assert.equal(a.perSlot[0].groups.A.ok, false);
assert.equal(a.perSlot[0].groups.A.expected, 3);
// sem professor respondendo: não exige professor, mas avisa
a = analyze(slots, [R('Ana', 'A', [1])]);
assert.equal(a.profRequired, false);
assert.equal(a.perSlot[0].viable, true);
// professor respondeu e não pode: não é viável
a = analyze(slots, [R('Ana', 'A', [1]), R('P', 'P', [3])]);
assert.equal(a.perSlot[0].viable, false);

// partições de {A,B,C}: 5 formas
import { partitions } from './analysis.js';
assert.equal(partitions(['A', 'B', 'C']).length, 5);

// combinações e planos com equipes juntas
const wk = [1, 2, 3, 4, 5].map((i) => ({ id: i, date: `2026-12-0${6 + i}`, start: '08:00', end: '10:00' }));
const M = (name, role, s, modality = 'ambos') => ({ name, role, slots: s, modality });
const rs = [
  M('Ana', 'A', [1, 3]), M('Bruno', 'A', [1, 3, 5], 'remoto'),
  M('Carla', 'B', [2, 3]), M('Davi', 'B', [2, 3, 4]),
  M('Eva', 'C', [3, 4]), M('Fabio', 'C', [4]),
  M('Prof', 'P', [1, 2, 3, 4]),
];
a = analyze(wk, rs);
const combo = (gs) => a.combos.find((c) => c.groups.join() === gs).slots.map((s) => s.id);
assert.deepEqual(combo('A,B'), [3]);          // A e B juntos só na quarta
assert.deepEqual(combo('A,B,C'), []);         // ninguém fecha os 3 juntos
assert.deepEqual(combo('C'), [4]);
assert.equal(a.combos.find((c) => c.groups.join() === 'A,B').slots[0].presencial, false); // Bruno só remoto
assert.equal(a.plans[0].sessions.length, 2);  // melhor: A+B quarta, C quinta
assert.deepEqual(a.plans[0].sessions.map((s) => [s.groups.join(), s.slot.id]), [['A,B', 3], ['C', 4]]);
assert.ok(a.plan);                            // plano separado ainda existe
assert.equal(a.ranking[0].slot.id, 3);        // quarta é o melhor horário
assert.equal(a.perSlot[2].groups.A.presencial, 1);
console.log('analysis ok');

// ---- smoke da API ----
process.env.ADMIN_PASSWORD = 'pw'; process.env.DB_FILE = ':memory:';
const { server } = await import('./server.js');
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
const H = { 'Content-Type': 'application/json', 'x-admin-password': 'pw' };
const post = (p, b, h = H) => fetch(base + p, { method: 'POST', headers: h, body: JSON.stringify(b) });

assert.equal((await fetch(base + '/api/admin/summary')).status, 401);
assert.equal((await post('/api/admin/slots', { date: '2026-12-07', start: '15:00', end: '14:00' })).status, 400);
assert.equal((await post('/api/admin/slots', { date: '2026-12-07', start: '13:00', end: '15:00' })).status, 200);
const ok = { email: 'ana@x.com', modality: 'presencial' };
assert.equal((await post('/api/respond', { name: 'Ana', role: 'A', slots: [1, 999], ...ok }, {})).status, 200);
assert.equal((await post('/api/respond', { name: 'ana', role: 'A', slots: [], ...ok }, {})).status, 200); // upsert, case-insensitive
assert.equal((await post('/api/respond', { name: 'X', role: 'Z', slots: [], ...ok }, {})).status, 400);
assert.equal((await post('/api/respond', { name: 'Ana', role: 'A', slots: [], modality: 'ambos' }, {})).status, 400); // sem email
assert.equal((await post('/api/respond', { name: 'Ana', role: 'A', slots: [], email: 'nao-e-email', modality: 'ambos' }, {})).status, 400);
assert.equal((await post('/api/respond', { name: 'Ana', role: 'A', slots: [], email: 'ana@x.com' }, {})).status, 400); // sem modalidade
let sum = await (await fetch(base + '/api/admin/summary', { headers: H })).json();
assert.equal(sum.responses.length, 1);
assert.deepEqual(sum.responses[0].slots, []);
assert.equal(sum.responses[0].email, 'ana@x.com');
assert.equal(sum.responses[0].modality, 'presencial');
// mesmo email com outro nome/grupo substitui
assert.equal((await post('/api/respond', { name: 'Ana Maria', role: 'B', slots: [1], email: 'ANA@x.com', modality: 'remoto' }, {})).status, 200);
sum = await (await fetch(base + '/api/admin/summary', { headers: H })).json();
assert.equal(sum.responses.length, 1);
assert.equal(sum.responses[0].role, 'B');
assert.ok(Array.isArray(sum.plans) && Array.isArray(sum.combos));
assert.equal((await fetch(base + '/../server.js')).status, 404);
assert.equal((await fetch(base + '/%2e%2e/server.js')).status, 404);
assert.equal((await fetch(base + '/')).status, 200);
console.log('api ok');
server.close(); process.exit(0);
