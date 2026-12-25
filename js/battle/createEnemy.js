// 造出战斗中的敌人：开战、召唤、分身、变身共用同一套属性
import { getWordText } from '../data/words.js';
import { state } from '../engine/state.js';
import { loadMkf } from '../resources/loader.js';
import { deyj } from '../utils/deyj.js';
import { loadEnemies, loadEnemyPos } from './battleData.js';

const getConfigId = (objId) => state.items[objId]?.roleId || 0;

// 第 index 个站位的坐标；一队共 slotCount 个站位，人数不同站位也不同
export function getEnemyPosition(objId, index, slotCount) {
  const pos = loadEnemyPos()[index]?.[slotCount - 1] || { x: 50, y: 100 };
  const y = pos.y + (loadEnemies()[getConfigId(objId)]?.wYPosOffset || 0);
  return { x: pos.x, y, origX: pos.x, origY: y };
}

// 某种敌人的能力与造型。变身时整套替换，因此不包含当前体力、状态与脚本
export function getEnemyTraits(objId) {
  const id = getConfigId(objId);
  const cfg = loadEnemies()[id];
  return {
    id,
    objId,
    name: getWordText(objId) || `敌人 #${id}`,
    maxHp: cfg.wHealth,
    level: cfg.wLevel,
    attackStrength: cfg.wAttackStrength,
    defense: cfg.wDefense,
    dexterity: cfg.wDexterity,
    physicalResistance: cfg.wPhysicalResistance,
    wPoisonResistance: cfg.wPoisonResistance,
    wElemResistance: cfg.wElemResistance,
    wDualMove: cfg.wDualMove, // 每回合行动两次

    wMagic: cfg.wMagic,
    wMagicRate: cfg.wMagicRate,
    wMagicStrength: cfg.wMagicStrength,
    wAttackEquivItem: cfg.wAttackEquivItem, // 普通攻击附带该道具的效果，如中毒
    wAttackEquivItemRate: cfg.wAttackEquivItemRate,

    exp: cfg.wExp,
    cash: cfg.wCash,
    wStealItem: cfg.wStealItem,
    nStealItem: cfg.nStealItem,
    wCollectValue: cfg.wCollectValue, // 收入灵葫后的炼丹点数

    spriteData: deyj(loadMkf('abc.mkf', id)),
    currentFrame: 0,
    animTick: 0,
    animSpeed: cfg.wIdleAnimSpeed,
    maxIdleFrames: cfg.wIdleFrames,
    wMagicFrames: cfg.wMagicFrames,
    wAttackFrames: cfg.wAttackFrames,
    wActWaitFrames: cfg.wActWaitFrames,

    attackSound: cfg.wAttackSound,
    deathSound: cfg.wDeathSound,
    wActionSound: cfg.wActionSound,
    wMagicSound: cfg.wMagicSound,
    wCallSound: cfg.wCallSound
  };
}

export function createEnemy(objId, index, slotCount) {
  const traits = getEnemyTraits(objId);
  const item = state.items[objId];
  return {
    ...traits,
    ...getEnemyPosition(objId, index, slotCount),
    index,
    hp: traits.maxHp,
    status: {},
    poisons: [],
    wScriptOnTurnStart: item.useScr,
    wScriptOnBattleEnd: item.equScr,
    wScriptOnReady: item.dropScr
  };
}

// 没有敌人的站位，等同于已经倒下的敌人，召唤或分身时可以占用
export const createEmptySlot = (index) => ({ index, name: '空位', isEmpty: true, hp: 0, maxHp: 0, exp: 0, cash: 0, x: 0, y: 0 });
