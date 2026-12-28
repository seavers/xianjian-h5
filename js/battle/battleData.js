import { loadMkf } from '../resources/loader.js';
import { state } from '../engine/state.js';
import { createRleImage, fromCache, withPalette } from '../resources/pal.js';

// 缓存敌人和站位数据，避免重复读取
let cachedEnemies = null;
let cachedEnemyPos = null;

// 步骤 0：将 16 位无符号整数转换为有符号的 16 位 short 整数，以防止数值溢出
function toShort(val) {
  return val > 32767 ? val - 65536 : val;
}

// 步骤 1：解析敌人表（data.mkf #1）
// 每个 ENEMY 记录在 DOS 版本中为 70 字节
export function loadEnemies() {
  if (cachedEnemies) {
    return cachedEnemies;
  }

  const enemyData = loadMkf('data.mkf', 1);
  if (!enemyData) {
    console.error('无法加载 data.mkf #1 敌人数据块');
    return [];
  }

  const list = [];
  const numEnemies = Math.floor(enemyData.length / 70);

  for (let i = 0; i < numEnemies; i++) {
    const offset = i * 70;
    
    const e = {
      wIdleFrames: enemyData.getShort(offset + 0),
      wMagicFrames: enemyData.getShort(offset + 2),
      wAttackFrames: enemyData.getShort(offset + 4),
      wIdleAnimSpeed: enemyData.getShort(offset + 6),
      wActWaitFrames: enemyData.getShort(offset + 8),
      wYPosOffset: toShort(enemyData.getShort(offset + 10)),
      wAttackSound: toShort(enemyData.getShort(offset + 12)),
      wActionSound: toShort(enemyData.getShort(offset + 14)),
      wMagicSound: toShort(enemyData.getShort(offset + 16)),
      wDeathSound: toShort(enemyData.getShort(offset + 18)),
      wCallSound: toShort(enemyData.getShort(offset + 20)),
      wHealth: enemyData.getShort(offset + 22),
      wExp: enemyData.getShort(offset + 24),
      wCash: enemyData.getShort(offset + 26),
      wLevel: enemyData.getShort(offset + 28),
      wMagic: enemyData.getShort(offset + 30),
      wMagicRate: enemyData.getShort(offset + 32),
      wAttackEquivItem: enemyData.getShort(offset + 34),
      wAttackEquivItemRate: enemyData.getShort(offset + 36),
      wStealItem: enemyData.getShort(offset + 38),
      nStealItem: enemyData.getShort(offset + 40),
      wAttackStrength: toShort(enemyData.getShort(offset + 42)),
      wMagicStrength: toShort(enemyData.getShort(offset + 44)),
      wDefense: toShort(enemyData.getShort(offset + 46)),
      wDexterity: toShort(enemyData.getShort(offset + 48)),
      wFleeRate: enemyData.getShort(offset + 50),
      wPoisonResistance: enemyData.getShort(offset + 52),
      wElemResistance: [
        toShort(enemyData.getShort(offset + 54)),
        toShort(enemyData.getShort(offset + 56)),
        toShort(enemyData.getShort(offset + 58)),
        toShort(enemyData.getShort(offset + 60)),
        toShort(enemyData.getShort(offset + 62))
      ],
      wPhysicalResistance: toShort(enemyData.getShort(offset + 64)),
      wDualMove: enemyData.getShort(offset + 66),
      wCollectValue: enemyData.getShort(offset + 68)
    };
    list.push(e);
  }

  cachedEnemies = list;
  console.log(`成功加载并解析 ${list.length} 个敌人配置数据`);

  state.enemies = list;
  return list;
}

// 步骤 2：解析指定敌方队伍（data.mkf #2）的站位
// 每个 ENEMYTEAM 包含 5 个 WORD（总共 10 字节）的物体 ID，遇到 0xFFFF 结束；0 是空位，影响其他敌人的站位，也供召唤使用
export function loadEnemySlots(teamId) {
  if (changedTeams.has(teamId)) return [...changedTeams.get(teamId)];
  const teamData = loadMkf('data.mkf', 2);
  if (!teamData) {
    console.error('无法加载 data.mkf #2 敌方队伍数据块');
    return [];
  }

  const slots = [];
  for (let j = 0; j < 5; j++) {
    const enemyObjId = teamData.getShort(teamId * 10 + j * 2);
    if (enemyObjId === 0xFFFF) break;
    slots.push(enemyObjId);
  }
  return slots;
}

// 换掉一队的成员，功能区修改原版数据时用
const changedTeams = new Map();
export function setEnemySlots(teamId, slots) {
  changedTeams.set(teamId, slots);
}

// 队伍中的敌人，不含空位
export function loadEnemyTeam(teamId) {
  return loadEnemySlots(teamId).filter((enemyObjId) => enemyObjId !== 0);
}

// 步骤 3：解析敌人战场原站位坐标（data.mkf #13）
// 格式为 5*5 = 25 个 PALPOS 结构，每个 PALPOS 占 4 字节（X 占 2 字节，Y 占 2 字节）
export function loadEnemyPos() {
  if (cachedEnemyPos) {
    return cachedEnemyPos;
  }

  const posData = loadMkf('data.mkf', 13);
  if (!posData) {
    console.error('无法加载 data.mkf #13 敌人坐标位置数据块');
    return [];
  }

  const enemyPos = [];
  
  for (let i = 0; i < 5; i++) {
    enemyPos[i] = [];
    for (let j = 0; j < 5; j++) {
      const offset = (i * 5 + j) * 4;
      enemyPos[i][j] = {
        x: toShort(posData.getShort(offset + 0)),
        y: toShort(posData.getShort(offset + 2))
      };
    }
  }

  cachedEnemyPos = enemyPos;
  console.log('成功解析敌人战场坐标位置表');

  state.enemyPos = enemyPos;
  return enemyPos;
}

// 给每份贴图数据一个编号，用作缓存的键
const spriteIds = new WeakMap();
let nextSpriteId = 1;
function getSpriteId(spriteData) {
  if (!spriteIds.has(spriteData)) spriteIds.set(spriteData, nextSpriteId++);
  return spriteIds.get(spriteData);
}

// 步骤 4：解包并解码多帧 RLE 精灵图像中的指定帧图像。战斗中每次重画都要取，必须缓存
export function loadSpriteFrame(spriteData, frameIndex) {
  if (!spriteData) {
    return null;
  }

  // 首字为帧数限制，如果帧数超出合理界限则直接返回 null
  const imageCount = spriteData.getShort(0);
  if (frameIndex < 0 || frameIndex >= imageCount) {
    return null;
  }

  return fromCache(withPalette(`sprite_${getSpriteId(spriteData)}_${frameIndex}`), () => {
    // 根据帧索引计算 2 字节的偏移地址，再乘 2 换算为绝对物理偏移量
    const offset = spriteData.getShort(frameIndex * 2) * 2;
    return createRleImage(spriteData.slice(offset, spriteData.length));
  });
}

// 刀光与施法闪光的贴图（data.mkf #10）：先是每种 3 帧的刀光，第 15 帧起是每种 10 帧的施法闪光
// 各战斗造型使用哪一种见 data.mkf #11，每个造型两个编号：施法闪光、刀光。返回贴图与第一帧的帧号
const loadFighterEffect = (battleSprite, column) => ({
  spriteData: loadMkf('data.mkf', 10), index: loadMkf('data.mkf', 11).getShort(battleSprite * 4 + column * 2)
});

export function loadChantAura(battleSprite) {
  const { spriteData, index } = loadFighterEffect(battleSprite, 0);
  return { spriteData, firstFrame: 15 + index * 10 };
}

export function loadWeaponFlash(battleSprite) {
  const { spriteData, index } = loadFighterEffect(battleSprite, 1);
  return { spriteData, firstFrame: index * 3 };
}

// 步骤 5：解析法术属性表（data.mkf #4）
// 每个 MAGIC 记录在 DOS 版本中为 32 字节 (16 个 WORD/SHORT)
let cachedMagics = null;

export function loadMagics() {
  if (cachedMagics) {
    return cachedMagics;
  }

  const magicData = loadMkf('data.mkf', 4);
  if (!magicData) {
    console.error('无法加载 data.mkf #4 法术数据块');
    return [];
  }

  const list = [];
  const numMagics = Math.floor(magicData.length / 32);

  for (let i = 0; i < numMagics; i++) {
    const offset = i * 32;
    const m = {
      wEffect: magicData.getShort(offset + 0),
      wType: magicData.getShort(offset + 2),
      wXOffset: toShort(magicData.getShort(offset + 4)),
      wYOffset: toShort(magicData.getShort(offset + 6)),
      sLayerOffset: toShort(magicData.getShort(offset + 8)), // union: wSummonEffect / sLayerOffset
      wSpeed: toShort(magicData.getShort(offset + 10)),
      wKeepEffect: magicData.getShort(offset + 12),
      wFireDelay: magicData.getShort(offset + 14),
      wEffectTimes: magicData.getShort(offset + 16),
      wShake: magicData.getShort(offset + 18),
      wWave: magicData.getShort(offset + 20),
      wUnknown: magicData.getShort(offset + 22),
      wCostMP: magicData.getShort(offset + 24),
      wBaseDamage: magicData.getShort(offset + 26),
      wElemental: magicData.getShort(offset + 28),
      wSound: toShort(magicData.getShort(offset + 30))
    };
    list.push(m);
  }

  cachedMagics = list;
  console.log(`成功加载并解析 ${list.length} 个法术配置数据`);

  state.magics = list;
  return list;
}

// 步骤 6：解析各级学会法术配置（data.mkf #6）
// 每次记录大小为 24 字节，包含 6 个可用主角的 LEVELUPMAGIC 结构（各 4 字节：wLevel 2B, wMagic 2B）
let cachedLevelUpMagics = null;

export function loadLevelUpMagics() {
  if (cachedLevelUpMagics) {
    return cachedLevelUpMagics;
  }

  const data = loadMkf('data.mkf', 6);
  if (!data) {
    console.error('无法加载 data.mkf #6 升级法术数据块');
    return [];
  }

  const list = [];
  const numRecords = Math.floor(data.length / 24);

  for (let i = 0; i < numRecords; i++) {
    const offset = i * 24;
    const record = [];
    for (let p = 0; p < 6; p++) {
      record.push({
        wLevel: data.getShort(offset + p * 4 + 0),
        wMagic: data.getShort(offset + p * 4 + 2)
      });
    }
    list.push(record);
  }

  cachedLevelUpMagics = list;
  console.log(`成功加载并解析 ${list.length} 条升级法术配置数据`);

  state.levelUpMagic = list;
  return list;
}

// 解析战场参数配置（data.mkf #5）
// 每个 BATTLEFIELD 结构大小为 12 字节：wScreenWave 2B, rgsMagicEffect 5*2B = 10B
let cachedBattleFields = null;

export function loadBattleFields() {
  if (cachedBattleFields) {
    return cachedBattleFields;
  }

  const data = loadMkf('data.mkf', 5);
  if (!data) {
    console.error('无法加载 data.mkf #5 战场配置数据块');
    return [];
  }

  const list = [];
  const numRecords = Math.floor(data.length / 12);

  for (let i = 0; i < numRecords; i++) {
    const offset = i * 12;
    const rgsMagicEffect = [];
    for (let e = 0; e < 5; e++) {
      rgsMagicEffect.push(toShort(data.getShort(offset + 2 + e * 2)));
    }
    list.push({
      wScreenWave: data.getShort(offset + 0),
      rgsMagicEffect: rgsMagicEffect
    });
  }

  cachedBattleFields = list;
  console.log(`成功加载并解析 ${list.length} 个战场属性配置数据`);

  state.battleFields = list;
  return list;
}


