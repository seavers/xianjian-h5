// 场景、物件（NPC、机关、宝箱）与角色的资料，整理成可以直接显示的样子。只读取，不修改
import { loadLevelUpMagics } from '../battle/battleData.js';
import { state } from '../engine/state.js';
import { explainStat, getEquipEffects } from '../rules/roleStats.js';
import { getObjectName, getRoleName } from './objects.js';

const NO_SCRIPT = 0xFFFF; // 个别物件用它表示没有自动脚本
const toScript = (scriptId) => (scriptId && scriptId < NO_SCRIPT ? scriptId : 0);

// ---- 坐标：格子（mx, my, half）与地图像素互换 ----

export const toPixel = ({ x, y, half = 0 }) => ({ x: x * 32 + half * 16, y: y * 16 + half * 8 });

// 离像素位置最近的格子。格子交错排列，整格与半格各找一个再比较
export function toTile(px, py) {
  const candidates = [0, 1].map((half) => ({
    x: Math.round((px - half * 16) / 32), y: Math.round((py - half * 8) / 16), half
  }));
  const distance = (tile) => {
    const { x, y } = toPixel(tile);
    return Math.abs(x - px) + Math.abs(y - py) * 2;
  };
  const [whole, halfway] = candidates;
  return distance(halfway) < distance(whole) ? halfway : whole;
}

export const formatTile = ({ x, y, half }) => `${x}, ${y}${half ? ' 半' : ''}`;

// ---- 场景与物件 ----

export const getSceneObjectIds = (scene) =>
  Array.from({ length: Math.max(0, scene.endEventId - scene.startEventId) }, (_, i) => scene.startEventId + 1 + i);

// 物件属于哪个场景。编号按场景连续分段，因此用二分查找
export function findSceneOfObject(objectId) {
  let [low, high] = [1, state.scenes.length - 1];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (state.scenes[middle].endEventId < objectId) low = middle + 1;
    else high = middle;
  }
  const scene = state.scenes[low];
  return scene && objectId > scene.startEventId && objectId <= scene.endEventId ? low : 0;
}

export function describeScene(sceneId) {
  const scene = state.scenes[sceneId];
  if (!scene) return null;
  return {
    id: sceneId, mapId: scene.mapId, objectIds: getSceneObjectIds(scene),
    enterScript: toScript(scene.enterScriptId), exitScript: toScript(scene.exitScriptId)
  };
}

export function describeNpc(id) {
  const obj = state.eventObjects[id];
  if (!obj) return null;
  return {
    id, sceneId: findSceneOfObject(id), x: obj.x, y: obj.y, tile: toTile(obj.x, obj.y), layer: obj.layer,
    trigScr: toScript(obj.trigScr), autoScr: toScript(obj.autoScr), trigMode: obj.trigMode,
    state: obj.state, nouse: obj.nouse, mgoId: obj.mgoId, dir: obj.dir, frame: obj.frame, frameWalkCount: obj.frameWalkCount,
    isPerson: obj.mgoId !== 0 && obj.frameWalkCount > 0,
    isVisible: obj.mgoId !== 0 && obj.state > 0 && obj.nouse === 0
  };
}

// ---- 角色 ----

const SHOWN_STATS = [17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27];

export function describeRole(index) {
  const role = state.roles[index];
  const { attackAll, dualAttack, cooperativeMagic } = getEquipEffects(role, state);
  const coopMagic = cooperativeMagic || role.cooperativeMagic;
  return {
    index, name: getRoleName(index), level: role.level,
    exp: state.exp?.rgPrimaryExp[index]?.wExp ?? 0, nextExp: state.levelUpExp?.[role.level] ?? null,
    hp: role.hp, maxHp: role.maxHp, mp: role.mp, maxMp: role.maxMp,
    avatar: role.avatar, tileId: role.tileId, spriteNumInBattle: role.spriteNumInBattle,
    isInParty: state.party.some((member) => member.index === index),
    stats: SHOWN_STATS.map((statId) => ({ statId, ...explainStat(role, statId, state) })),
    equipments: Array.from({ length: 6 }, (_, part) => role.equipments?.[part] || 0),
    magics: [...(role.magics ?? [])],
    statuses: Object.entries(role.status ?? {}).filter(([, rounds]) => rounds > 0).map(([id, rounds]) => ({ id: Number(id), rounds })),
    poisons: [...(role.poisons ?? [])],
    attacksAll: !!role.attackAll || attackAll, attacksTwice: dualAttack, coopMagic,
    coveredBy: role.coveredBy,
    friendDownScript: state.items[role.nameId]?.useScr ?? 0, dyingScript: state.items[role.nameId]?.equScr ?? 0,
    sounds: SOUNDS.map(([key, label]) => ({ label, id: role[key] ?? 0 })).filter(({ id }) => id > 0)
  };
}

const SOUNDS = [
  ['attackSound', '出招'], ['weaponSound', '武器'], ['criticalSound', '暴击'], ['magicSound', '施法'], ['coverSound', '掩护'], ['dyingSound', '濒死'], ['deathSound', '倒下']
];

// 角色升到几级学会什么仙术，按等级排列
export const listLevelUpMagics = (roleIndex) => loadLevelUpMagics()
  .map((row) => row[roleIndex]).filter((entry) => entry?.wMagic > 0)
  .map(({ wLevel, wMagic }) => ({ level: wLevel, magicId: wMagic }))
  .sort((a, b) => a.level - b.level);

// 行囊：同样的物品合并计数，按得到的先后排列
export function describeBag() {
  const counts = new Map();
  for (const id of state.ownItems) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].map(([id, count]) => ({ id, count, name: getObjectName(id), imageId: state.items[id].roleId }));
}
