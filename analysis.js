// Lógica pura (sem I/O): dado slots, respostas e tamanhos de grupo, diz o que é viável.
export const GROUPS = ['A', 'B', 'C'];
export const MODALITIES = ['presencial', 'remoto', 'ambos'];

const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const overlaps = (a, b) =>
  a.date === b.date && toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end);
const canPresencial = (r) => (r.modality || 'ambos') !== 'remoto';

// Todas as formas de dividir as equipes em sessões: [[A],[B],[C]], [[A,B],[C]], ..., [[A,B,C]].
export function partitions(items) {
  if (!items.length) return [[]];
  const [first, ...rest] = items;
  const out = [];
  for (const p of partitions(rest)) {
    out.push([[first], ...p]);
    p.forEach((_, i) => out.push(p.map((b, j) => (j === i ? [first, ...b] : b))));
  }
  return out;
}

export function analyze(slots, responses, sizes = {}) {
  const byRole = (r) => responses.filter((x) => x.role === r);
  const profs = byRole('P');
  // Sem nenhum professor respondendo, não dá para exigir a presença dele: o painel avisa.
  const profRequired = profs.length > 0;

  const perSlot = slots.map((s) => {
    const profAvail = profs.filter((p) => p.slots.includes(s.id));
    const profOk = !profRequired || profAvail.length === profs.length;
    const groups = {};
    for (const g of GROUPS) {
      const members = byRole(g);
      const avail = members.filter((m) => m.slots.includes(s.id));
      const size = Number(sizes[g]) || 0;
      const complete = members.length > 0 && members.length >= size;
      groups[g] = {
        responded: members.length,
        expected: Math.max(size, members.length),
        available: avail.length,
        presencial: avail.filter(canPresencial).length,
        missing: members.filter((m) => !m.slots.includes(s.id)).map((m) => m.name),
        remoteOnly: avail.filter((m) => !canPresencial(m)).map((m) => m.name),
        ok: complete && avail.length === members.length,
      };
    }
    const people = responses.filter((r) => r.slots.includes(s.id));
    return {
      slot: s,
      prof: {
        responded: profs.length,
        available: profAvail.length,
        missing: profs.filter((p) => !p.slots.includes(s.id)).map((p) => p.name),
        ok: profOk,
      },
      groups,
      okGroups: GROUPS.filter((g) => groups[g].ok),
      viable: profOk && GROUPS.some((g) => groups[g].ok),
      total: { available: people.length, responded: responses.length, presencial: people.filter(canPresencial).length },
    };
  });

  const usable = perSlot.filter((p) => p.prof.ok);
  const allPresencial = (p, block) => block.every((g) => p.groups[g].presencial === p.groups[g].available);

  // Para cada combinação de equipes juntas: em quais horários todas conseguem.
  const combos = [];
  for (let mask = 1; mask < 1 << GROUPS.length; mask++) {
    const block = GROUPS.filter((_, i) => mask & (1 << i));
    const ok = usable.filter((p) => block.every((g) => p.groups[g].ok));
    combos.push({ groups: block, slots: ok.map((p) => ({ ...p.slot, presencial: allPresencial(p, block) })) });
  }
  combos.sort((a, b) => b.groups.length - a.groups.length || a.groups.join().localeCompare(b.groups.join()));

  // Planos: cada divisão das equipes em sessões, com um horário sem sobreposição por sessão.
  const plans = [];
  for (const part of partitions(GROUPS)) {
    const options = part.map((block) => usable.filter((p) => block.every((g) => p.groups[g].ok)));
    let first = null, count = 0;
    const pick = (i, chosen) => {
      if (count >= 50) return;
      if (i === part.length) { count++; if (!first) first = [...chosen]; return; }
      for (const p of options[i]) {
        if (chosen.some((c) => overlaps(c.slot, p.slot))) continue;
        chosen.push(p); pick(i + 1, chosen); chosen.pop();
      }
    };
    pick(0, []);
    if (first) {
      plans.push({
        sessions: part.map((block, i) => ({ groups: block, slot: first[i].slot, presencial: allPresencial(first[i], block) })),
        count,
      });
    }
  }
  plans.sort((a, b) => a.sessions.length - b.sessions.length);

  // Compatibilidade com o formato antigo: uma sessão por grupo.
  const sep = plans.find((p) => p.sessions.length === GROUPS.length);
  const plan = sep ? Object.fromEntries(sep.sessions.map((s) => [s.groups[0], s.slot])) : null;

  const ranking = [...perSlot]
    .filter((p) => p.prof.ok)
    .sort((a, b) => b.okGroups.length - a.okGroups.length || b.total.available - a.total.available)
    .map((p) => ({ slot: p.slot, okGroups: p.okGroups, ...p.total }));

  return { perSlot, plan, planCount: sep ? sep.count : 0, plans, combos, ranking, profRequired };
}
