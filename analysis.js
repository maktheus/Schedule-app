// Lógica pura (sem I/O): dado slots, respostas e tamanhos de grupo, diz o que é viável.
export const GROUPS = ['A', 'B', 'C'];

const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const overlaps = (a, b) =>
  a.date === b.date && toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end);

export function analyze(slots, responses, sizes = {}) {
  const byRole = (r) => responses.filter((x) => x.role === r);
  const profs = byRole('P');

  const perSlot = slots.map((s) => {
    const profAvail = profs.filter((p) => p.slots.includes(s.id));
    const profOk = profs.length > 0 && profAvail.length === profs.length;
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
        missing: members.filter((m) => !m.slots.includes(s.id)).map((m) => m.name),
        ok: complete && avail.length === members.length,
      };
    }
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
    };
  });

  // Plano: cada grupo ganha um slot próprio (sem sobreposição), com professor presente.
  const usable = perSlot.filter((p) => p.prof.ok);
  const solutions = [];
  const pick = (gi, chosen) => {
    if (solutions.length >= 20) return;
    if (gi === GROUPS.length) { solutions.push({ ...chosen }); return; }
    const g = GROUPS[gi];
    for (const p of usable) {
      if (!p.groups[g].ok) continue;
      if (Object.values(chosen).some((c) => overlaps(c, p.slot))) continue;
      chosen[g] = p.slot;
      pick(gi + 1, chosen);
      delete chosen[g];
    }
  };
  pick(0, {});

  return { perSlot, plan: solutions[0] || null, planCount: solutions.length };
}
