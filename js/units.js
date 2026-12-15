// 単元（data/units.json）の集計。画面に依らない計算だけを置く（tests/units.test.mjs で確かめる）。
//   人が割り当てた問題（h）だけで単元の問題数・充足を数える。AI判定の候補（ai。人の確認前）は別に数え、混ぜない。
//   どの単元にも人の割り当ての無い問題は「単元未割り当て」として分野ごとに数える（AI の候補がある問題もここに入る）。
export const FILE_VERSION = '0.34.0';

// data/units.json → { units: Map(uid → {id, name, imp, field}), byField: Map(field → [uid]), human: Map(uid → [pid]), ai: Map(uid → [{pid, c}]), assigned: Set(pid) }
export function indexUnits(d) {
  const units = new Map(), byField = new Map(), human = new Map(), ai = new Map();
  for (const [field, list] of Object.entries(d.fields || {})) {
    byField.set(field, list.map(([id]) => id));
    for (const [id, name, imp] of list) { units.set(id, { id, name, imp, field }); human.set(id, []); ai.set(id, []); }
  }
  const assigned = new Set();
  for (const [pid, us] of Object.entries(d.h || {})) {
    for (const u of us) if (human.has(u)) { human.get(u).push(pid); assigned.add(pid); }
  }
  for (const [pid, cs] of Object.entries(d.ai || {})) {
    if (assigned.has(pid)) continue;   // 人の割り当てがあれば AI の候補は使わない
    for (const [u, c] of cs) if (ai.has(u)) ai.get(u).push({ pid, c: c === 1 ? '高' : '中' });
  }
  return { units, byField, human, ai, assigned };
}

// 各問題の最新の結果（log は時刻順）
export function latestResults(log) {
  const last = new Map();
  for (const l of log || []) last.set(l.p, l);
  return last;
}

// 問題の集まりの集計。entryById：一覧の項目（lv＝難易度）、linked：解法カードに結びつく問題 ID の Set（未読みなら null）
export function statsOf(ids, { state, entryById, last, linked = null }) {
  const es = ids.map(id => entryById.get(id)).filter(Boolean);   // 一覧に無い（非公開・削除）問題は数えない
  const byLevel = {};
  for (const e of es) byLevel[e.lv] = (byLevel[e.lv] || 0) + 1;
  let tried = 0, full = 0, sw = 0, ss = 0;
  for (const e of es) {
    const l = last.get(e.id);
    if (!l) continue;
    tried++; if (l.g >= 3) full++;
    const w = 1 + 0.25 * e.lv;
    sw += w; ss += w * (l.g >= 3 ? 1 : l.g === 2 ? 0.5 : 0);
  }
  const solved = es.filter(e => state.problems && state.problems[e.id]).length;
  return {
    total: es.length,
    byLevel,
    solved,                                      // 演習済み（一度でも解いた）
    fresh: es.length - solved,                   // 未演習
    tried, full,
    accuracy: tried ? full / tried : null,       // 正答率（各問題の最新の結果で完答の割合）
    mastery: tried >= 5 ? (ss + 1) / (sw + 2) : null,   // 習得度（分野の得意度と同じ式。5問未満はデータ不足）
    cardCoverage: linked && es.length ? es.filter(e => linked.has(e.id)).length / es.length : null,
  };
}

// 分野の単元一覧の集計。単元未割り当て（人の割り当ての無い公開問題）と、そのうち AI の候補がある問題の数も返す
export function fieldUnitStats(field, U, ctx) {
  const fieldIds = [...ctx.entryById.values()].filter(e => e.f === field && e.kind !== 'builtin').map(e => e.id);
  const rows = (U.byField.get(field) || []).map(uid => {
    const u = U.units.get(uid);
    return { ...u, stats: statsOf(U.human.get(uid), ctx), ai: (U.ai.get(uid) || []).filter(x => ctx.entryById.has(x.pid)) };
  });
  const unassigned = fieldIds.filter(id => !U.assigned.has(id));
  const aiIds = new Set(rows.flatMap(r => r.ai.map(x => x.pid)));
  return {
    rows,
    unassigned: statsOf(unassigned, ctx),
    unassignedIds: unassigned,
    unassignedWithAi: unassigned.filter(id => aiIds.has(id)).length,
    // 充足：人の割り当てのある単元の数（未割り当ての問題・AI の候補は入れない）
    covered: rows.filter(r => r.stats.total > 0).length,
  };
}
