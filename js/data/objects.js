// 物件表（sss.mkf #2）：角色、物品、仙术、敌人、毒共用一套编号，各字段的含义随种类而不同
import { loadEnemies } from '../battle/battleData.js';
import { state } from '../engine/state.js';
import { EQUIP_PART_COUNT, getEquipBonuses, getEquipEffects, getEquipPart } from '../rules/roleStats.js';
import { getDescText, getWordText } from './words.js';

const RANGES = { item: [61, 294], magic: [295, 397], enemy: [398, 550], poison: [551, 564] };

export function getObjectKind(objId) {
  return Object.keys(RANGES).find((kind) => objId >= RANGES[kind][0] && objId <= RANGES[kind][1]) ?? null;
}

export function listObjects(kind) {
  const [first, last] = RANGES[kind];
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

const UNNAMED = { item: '物品', magic: '仙术', enemy: '敌人', poison: '毒' };
export const getObjectName = (objId) => getWordText(objId) || `${UNNAMED[getObjectKind(objId)] ?? '物件'} #${objId}`;

export const ROLE_COUNT = 6;
export const getRoleName = (index) => getWordText(state.roles[index]?.nameId) || `角色 #${index}`;

// ---- 物品 ----

const ITEM_FLAGS = /** @type {[number, string][]} */ ([
  [1, '可使用'], [2, '可装备'], [4, '可投掷'], [8, '用后消耗'], [16, '作用于全体'], [32, '可卖出']
]);
const FIRST_ROLE_FLAG = 64;

export function describeItem(itemId) {
  const { gold, flags, useScr, equScr, dropScr, roleId } = state.items[itemId];
  const part = getEquipPart(itemId, state);
  const isEquipment = (flags & 2) !== 0 && part >= 0 && part < EQUIP_PART_COUNT;
  return {
    id: itemId,
    name: getObjectName(itemId),
    desc: getDescText(itemId),
    imageId: roleId, // ball.mkf 的编号
    price: gold,
    sellPrice: Math.floor(gold / 2),
    flags: ITEM_FLAGS.filter(([bit]) => flags & bit).map(([, label]) => label),
    useScr, equScr, dropScr,
    equip: isEquipment ? {
      part,
      roles: Array.from({ length: ROLE_COUNT }, (_, i) => i).filter((i) => flags & (FIRST_ROLE_FLAG << i)),
      bonuses: getEquipBonuses(itemId, state),
      effects: getEquipEffects({ equipments: { 0: itemId } }, state)
    } : null
  };
}

// ---- 仙术 ----

const MAGIC_FLAGS = /** @type {[number, string][]} */ ([[1, '平时可用'], [2, '战斗可用'], [8, '对敌使用'], [16, '全体']]);

export function describeMagic(objId) {
  const { roleId, flags, useScr, equScr } = state.items[objId];
  return {
    id: objId,
    name: getObjectName(objId),
    desc: getDescText(objId),
    configId: roleId,
    config: state.magics[roleId],
    flags: MAGIC_FLAGS.filter(([bit]) => flags & bit).map(([, label]) => label),
    useScr, equScr
  };
}

// ---- 毒 ----

export function describePoison(objId) {
  const { roleId, useScr, dropScr } = state.items[objId];
  return { id: objId, name: getObjectName(objId), level: roleId, playerScript: useScr, enemyScript: dropScr };
}

// ---- 敌人 ----

export function describeEnemy(objId) {
  const { roleId, useScr, equScr, dropScr } = state.items[objId];
  return { id: objId, name: getObjectName(objId), configId: roleId, config: loadEnemies()[roleId], useScr, equScr, dropScr };
}
