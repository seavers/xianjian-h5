// 自动出招：按事先定好的打法，替全队决定这一回合各做什么。用于批量模拟与自动战斗
//
// 打法 strategy：
//   action     'attack' 普通攻击 | 'strongest' 威力最大且真气够用的仙术 | 'coop' 合击 | 'defend' 防御 | 仙术的编号
//              做不到时（真气不足、被封、合击人数不够）改为普通攻击
//   target     'first' 按站位从头打起 | 'weakest' 先打体力最少的
//   healBelow  有队友体力低于这个百分比时先救治，0 为从不；先用仙术，没有再用行囊里的药
import { intToShort } from '../utils/number.js';
import { STATUS, canControl, canCooperate, canTargetFallen, hasStatus, isAttackMagic, needsNoTarget } from './battleRules.js';
import { getCooperativeMagic } from './roleStats.js';

export const DEFAULT_STRATEGY = { action: 'attack', target: 'first', healBelow: 0 };

const CODE = { changeHp: 0x1B, changeBoth: 0x1D, revive: 0x22 };
const MAX_SCRIPT_LENGTH = 50;
const FLAG_USABLE = 1;
const STORY_RANDOM_POWER = 10000;
const SPECIAL_COST = 1; // 真气消耗为 1 的是“酒神”“乾坤一掷”等另有代价的仙术，不自动选用

/** 使用脚本能恢复多少体力 @returns {{ amount: number, toAll: boolean } | null} */
export function getHealing(objectId, { items, scripts }) {
  const start = items[objectId]?.useScr;
  if (!(start > 0)) return null;
  for (let id = start; id < start + MAX_SCRIPT_LENGTH && scripts[id]?.code; id++) {
    const { code, param1, param2 } = scripts[id];
    if ((code === CODE.changeHp || code === CODE.changeBoth) && intToShort(param2) > 0) return { amount: intToShort(param2), toAll: param1 > 0 };
  }
  return null;
}

// 系统替一名队员出招，与原版一致：攻击仙术的威力加上随机数，取最大的一种；没有可用的就普通攻击
// 剧情自动战斗（0x8A）加的随机数很大，几乎等于随便用一种；强攻加得少，大多用威力最大的
export function pickAutoAction(player, enemies, data, rng, randomPower = STORY_RANDOM_POWER) {
  const target = Math.max(0, enemies.findIndex(({ hp }) => hp > 0));
  if (hasStatus(data.roles[player.index].status, STATUS.silence)) return { type: 'attack', target };
  const [best] = (player.magics ?? []).map((magicId) => ({ magicId, magic: data.magics[data.items[magicId]?.roleId] }))
    .filter(({ magic }) => magic && magic.wCostMP !== SPECIAL_COST && magic.wCostMP <= player.mp && intToShort(magic.wBaseDamage) > 0)
    .map(({ magicId, magic }) => ({ magicId, power: intToShort(magic.wBaseDamage) + Math.floor(rng() * randomPower) }))
    .sort((a, b) => b.power - a.power);
  return best ? { type: 'magic', magicId: best.magicId, target } : { type: 'attack', target };
}

/**
 * @param {{ players: any[], enemies: any[], data: any }} battle players 与 enemies 为战场上的双方，data 为 state（角色、物品、仙术、脚本、行囊）
 * @param {(roleIndex: number) => any} getStrategy
 * @returns {any[]} 与 players 对应的指令；不能操作的为 null，由系统决定
 */
export function planTurn({ players, enemies, data }, getStrategy) {
  const bag = [...data.ownItems];
  const treated = new Set(); // 本回合已有人救治的
  const getStatus = (player) => data.roles[player.index].status;
  const getMagic = (magicId) => data.magics[data.items[magicId]?.roleId];
  const actions = players.map(() => null);

  const canCast = (player, magic) => !!magic && player.mp >= magic.wCostMP && !hasStatus(getStatus(player), STATUS.silence);

  function pickTarget(preference) {
    const alive = enemies.map(({ hp }, index) => ({ hp, index })).filter(({ hp }) => hp > 0);
    if (alive.length === 0) return 0;
    return preference === 'weakest' ? alive.reduce((best, enemy) => (enemy.hp < best.hp ? enemy : best)).index : alive[0].index;
  }

  // 挑一种救治的办法，getAmount 给出每种仙术、物品的分量：取够用里最小的，都不够时取最大的
  function pickRemedy(player, need, getAmount) {
    const pick = (ids) => {
      const found = [...new Set(ids)].map((id) => ({ id, amount: getAmount(id) })).filter(({ amount }) => amount > 0).sort((a, b) => a.amount - b.amount);
      return (found.find(({ amount }) => amount >= need) ?? found.at(-1))?.id;
    };
    const magicId = pick((player.magics ?? []).filter((id) => canCast(player, getMagic(id)) && !isAttackMagic(getMagic(id)) && getMagic(id).wCostMP !== SPECIAL_COST));
    if (magicId !== undefined) return { type: 'magic', magicId };
    const itemId = pick(bag.filter((id) => data.items[id].flags & FLAG_USABLE));
    return itemId === undefined ? null : { type: 'useItem', itemId };
  }

  // 先救倒下的，救不起再治受伤最重的；没有办法时返回 null
  function treat(player, healBelow) {
    const patients = players.map(({ hp, maxHp }, index) => ({ hp, maxHp, index, ratio: hp / maxHp })).filter(({ index }) => !treated.has(index));
    const cases = [
      ...patients.filter(({ hp }) => hp <= 0).map((patient) => ({ patient, need: 1, getAmount: (id) => (canTargetFallen(id, data) ? 1 : 0) })),
      ...patients.filter(({ hp, ratio }) => hp > 0 && ratio * 100 < healBelow).sort((a, b) => a.ratio - b.ratio)
        .map((patient) => ({ patient, need: patient.maxHp - patient.hp, getAmount: (id) => getHealing(id, data)?.amount ?? 0 }))
    ];
    for (const { patient, need, getAmount } of cases) {
      const remedy = pickRemedy(player, need, getAmount);
      if (!remedy) continue;
      if (remedy.itemId !== undefined) bag.splice(bag.indexOf(remedy.itemId), 1);
      if (getHealing(remedy.magicId ?? remedy.itemId, data)?.toAll) players.forEach((_, index) => treated.add(index));
      else treated.add(patient.index);
      return { ...remedy, target: patient.index };
    }
    return null;
  }

  const isSpare = (player) => canControl(player.hp, getStatus(player));
  for (const [index, player] of players.entries()) {
    if (!isSpare(player)) continue;
    const { action, target, healBelow } = { ...DEFAULT_STRATEGY, ...getStrategy(player.index) };
    const attack = { type: 'attack', target: pickTarget(target) };
    actions[index] = (healBelow > 0 && treat(player, healBelow)) || chooseMain(player, action, attack);
    if (actions[index].type === 'coop') { // 合击由全队合力放出，后面的队员本回合不再行动
      players.forEach((other, i) => { if (i > index && isSpare(other)) actions[i] = { type: 'pass' }; });
      break;
    }
  }
  return actions;

  function chooseMain(player, action, attack) {
    if (action === 'defend') return { type: 'defend' };
    if (action === 'coop') {
      const isReady = (friend) => canCooperate({ hp: friend.hp, maxHp: friend.maxHp, status: getStatus(friend) });
      const canCoop = getCooperativeMagic(data.roles[player.index], data) > 0 && isReady(player) && players.filter(isReady).length > 1;
      return canCoop ? { type: 'coop', target: attack.target } : attack;
    }
    const magicId = action === 'strongest' ? pickStrongest(player) : typeof action === 'number' ? action : undefined;
    const magic = magicId === undefined ? null : getMagic(magicId);
    if (!player.magics?.includes(magicId) || !canCast(player, magic)) return attack;
    if (isAttackMagic(magic)) return { type: 'magic', magicId, target: needsNoTarget(magicId, data) ? 0 : attack.target };
    return { type: 'magic', magicId, target: players.indexOf(player) };
  }

  function pickStrongest(player) {
    return (player.magics ?? []).map((id) => ({ id, magic: getMagic(id) }))
      .filter(({ magic }) => canCast(player, magic) && isAttackMagic(magic) && magic.wCostMP !== SPECIAL_COST && intToShort(magic.wBaseDamage) > 0)
      .reduce((best, entry) => (best && best.magic.wBaseDamage >= entry.magic.wBaseDamage ? best : entry), null)?.id;
  }
}
