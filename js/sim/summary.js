// 批量模拟的统计：把每一场的结果归纳成胜率、回合数、剩余体力等
export const MAX_TURNS = 100; // 打到这么多回合还没有分出胜负就不再打了

const average = (values) => (values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const sum = (values) => values.reduce((total, value) => total + value, 0);

function getMedian(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// 比例的 95% 置信区间（Wilson），场数少或比例接近 0、1 时也可靠
export function getInterval(hits, total) {
  if (total === 0) return [0, 1];
  const z = 1.96;
  const p = hits / total;
  const scale = 1 + z * z / total;
  const center = (p + z * z / (2 * total)) / scale;
  const spread = z * Math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / scale;
  return [Math.max(0, center - spread), Math.min(1, center + spread)];
}

const HP_BINS = 10; // 剩余体力每一成为一格

// 回合数与剩余体力只统计打赢的场次：打输时体力总是 0，混在一起看不出差别
export function summarize(fights) {
  const total = fights.length;
  const won = fights.filter(({ outcome }) => outcome === 'won');
  const members = fights[0]?.party ?? [];
  const hpRates = won.map(({ party }) => sum(party.map(({ hp }) => hp)) / sum(party.map(({ maxHp }) => maxHp)));
  const turnCounts = new Map();
  for (const { turns } of won) turnCounts.set(turns, (turnCounts.get(turns) ?? 0) + 1);
  const hpCounts = Array(HP_BINS).fill(0);
  for (const rate of hpRates) hpCounts[Math.min(HP_BINS - 1, Math.floor(rate * HP_BINS))]++;
  const itemCounts = new Map();
  for (const { items } of fights) for (const [id, count] of items) itemCounts.set(id, (itemCounts.get(id) ?? 0) + count);
  const countOutcome = (name) => fights.filter(({ outcome }) => outcome === name).length;

  return {
    total, won: won.length, lost: countOutcome('lost'), endless: countOutcome('endless'), other: countOutcome('escaped') + countOutcome('stopped'),
    winRate: total > 0 ? won.length / total : 0, winInterval: getInterval(won.length, total),
    turns: won.length > 0 ? { average: average(won.map(({ turns }) => turns)), median: getMedian(won.map(({ turns }) => turns)) } : null,
    hpRate: won.length > 0 ? { average: average(hpRates), min: Math.min(...hpRates) } : null,
    turnCounts, hpCounts,
    members: members.map(({ index, maxHp }, i) => ({
      index, maxHp, hp: average(won.map(({ party }) => party[i].hp)), mp: average(won.map(({ party }) => party[i].mp)),
      downRate: won.length > 0 ? won.filter(({ party }) => party[i].hp <= 0).length / won.length : 0 // 打赢了，但这个人倒下了
    })),
    items: [...itemCounts].map(([id, count]) => ({ id, average: count / total })).sort((a, b) => b.average - a.average)
  };
}
