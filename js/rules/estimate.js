// 伤害预估：把战斗里真正使用的规则反复掷很多次，统计一次行动对每个目标造成多少伤害。
// 只统计规则算出的部分；仙术脚本的附加效果（中毒、定身等）与寿葫芦、毒发不在内
import { createRng } from '../utils/random.js';
import { calcCoopStrength, getAliveIndexes, hitsEveryone, rollEnemyAttack, rollEnemyMagicHits, rollMagicGuards, rollMagicHits, rollPlayerAttack } from './battleRules.js';

const SAMPLES = 400;
const SEED = 20240101; // 固定种子，同样的情况预估不会跳动

/**
 * rollOnce(rng) 返回一次行动的全部命中 [{ index, damage }]
 * @returns {Map<number, { min: number, max: number, average: number, hitRate: number }>} 目标序号 → 统计，min 与 max 只看打中的时候
 */
function sample(rollOnce, targetIndexes) {
  const rng = createRng(SEED);
  const totals = new Map(targetIndexes.map((index) => [index, []]));
  for (let i = 0; i < SAMPLES; i++) {
    const damages = new Map();
    for (const { index, damage } of rollOnce(rng)) damages.set(index, (damages.get(index) ?? 0) + damage);
    for (const [index, damage] of damages) totals.get(index)?.push(damage);
  }
  return new Map([...totals].map(([index, damages]) => [index, {
    min: damages.length ? Math.min(...damages) : 0, max: damages.length ? Math.max(...damages) : 0,
    average: damages.reduce((sum, damage) => sum + damage, 0) / SAMPLES, hitRate: damages.length / SAMPLES
  }]));
}

const merge = (maps) => new Map(maps.flatMap((map) => [...map]));

// 我方普通攻击。能打全体的一次算完，否则逐个目标分别预估；status 含装备带来的连击
export function estimatePlayerAttack({ player, status, attackAll, enemies }) {
  const targets = getAliveIndexes(enemies);
  const roll = (targetIndex) => (rng) => rollPlayerAttack({ player, status, attackAll, enemies, targetIndex }, rng).flatMap(({ hits }) => hits);
  return attackAll ? sample(roll(targets[0]), targets) : merge(targets.map((index) => sample(roll(index), [index])));
}

// 我方仙术或合击；strength 为施法者的灵力，合击见 calcCoopStrength
export function estimateMagic({ strength, magic, enemies, battlefield }) {
  const targets = getAliveIndexes(enemies);
  if (hitsEveryone(magic)) return sample((rng) => rollMagicHits({ strength, enemies, targetIndexes: targets, magic, battlefield }, rng), targets);
  return merge(targets.map((index) => sample((rng) => rollMagicHits({ strength, enemies, targetIndexes: [index], magic, battlefield }, rng), [index])));
}

export { calcCoopStrength };

// 敌人的普通攻击，计入格挡
export function estimateEnemyAttack({ enemy, players, getGuard }) {
  return merge(getAliveIndexes(players).map((targetIndex) => sample((rng) => {
    const { hit } = rollEnemyAttack({ enemy, players, targetIndex, getGuard }, rng);
    return hit ? [hit] : [];
  }, [targetIndex])));
}

// 敌人的仙术，计入自动防御
export function estimateEnemyMagic({ enemy, players, getGuard, magic, battlefield }) {
  const alive = getAliveIndexes(players);
  return merge(alive.map((targetIndex) => sample((rng) => {
    const targetIndexes = [targetIndex];
    const guardIndexes = rollMagicGuards(targetIndexes, getGuard, rng);
    return rollEnemyMagicHits({ enemy, players, targetIndexes, guardIndexes, getGuard, magic, battlefield }, rng);
  }, [targetIndex])));
}
