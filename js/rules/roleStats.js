// 角色属性规则（纯函数，不修改传入的数据）
//
// 角色对象上的 attackStrength 等字段是基础属性，会写进存档。
// 装备加成和战斗中的临时加成都不写回基础属性，需要实际数值时用 getRoleStats 现算。
//
// data 需要包含 items（物品表）与 scripts（脚本表），通常直接传全局 state。

const MAX_RESISTANCE = 100;

// 脚本中的属性编号；五种元素抗性从 23 起依次排列
const STAT_ID = { attackStrength: 17, magicStrength: 18, defense: 19, dexterity: 20, fleeRate: 21, poisonResistance: 22 };
const FIRST_ELEMENT_STAT = 23;
const ELEMENT_COUNT = 5;
const DUAL_ATTACK_STATUS = 8;

const toSigned16 = (value) => (value > 0x7FFF ? value - 0x10000 : value);

// 装备脚本以 0x18（穿到哪个部位）开头，后面的 0x17 逐条给出属性加成，遇到 0 结束
function getEquipScript(itemId, { items, scripts }) {
  const commands = [];
  const start = items[itemId]?.equScr;
  if (start) {
    for (let i = start; scripts[i]?.code; i++) commands.push(scripts[i]);
  }
  return commands;
}

// 装备所属部位（0-5），不是装备时返回 -1
export function getEquipPart(itemId, data) {
  const command = getEquipScript(itemId, data).find(({ code }) => code === 0x18);
  return command ? command.param1 - 0x0B : -1;
}

const getEquippedCommands = (role, data) =>
  Object.values(role.equipments || {}).flatMap((itemId) => getEquipScript(itemId, data));

// 装备在属性加成之外的特效，没有时各项为空
export function getEquipEffects(role, data) {
  const effects = {
    battleSprite: 0, // 战斗造型编号（f.mkf），拿不同武器时换用
    attackAll: false, // 普通攻击打敌方全体：鞭子
    dualAttack: false, // 普通攻击连打两次：双剑、双刀
    cooperativeMagic: 0, // 合击时使用的法术：灵珠
    poisons: [] // 每回合结算的毒：寿葫芦借用中毒机制回复体力与真气
  };
  for (const { code, param1, param2 } of getEquippedCommands(role, data)) {
    if (code === 0x1A && param1 === 1) effects.battleSprite = param2;
    else if (code === 0x1A && param1 === 4) effects.attackAll = param2 !== 0;
    else if (code === 0x1A && param1 === 65) effects.cooperativeMagic = param2;
    else if (code === 0x2D && param1 === DUAL_ATTACK_STATUS) effects.dualAttack = true;
    else if (code === 0x29) effects.poisons.push(param2);
  }
  return effects;
}

export const canAttackAll = (role, data) => !!role.attackAll || getEquipEffects(role, data).attackAll;
export const getCooperativeMagic = (role, data) => getEquipEffects(role, data).cooperativeMagic || role.cooperativeMagic;

// 角色的实际属性 = 基础属性 + 身上装备的加成 + 战斗中的临时加成
export function getRoleStats(role, data) {
  const bonuses = { ...role.tempEffects?.stats }; // { 属性编号: 加成 }
  for (const { code, param2: statId, param3: value } of getEquippedCommands(role, data)) {
    if (code === 0x17) bonuses[statId] = (bonuses[statId] || 0) + toSigned16(value);
  }

  const total = (base, statId) => Math.max(0, (base || 0) + (bonuses[statId] || 0));
  const resistance = (base, statId) => Math.min(MAX_RESISTANCE, total(base, statId));
  return {
    attackStrength: total(role.attackStrength, STAT_ID.attackStrength),
    magicStrength: total(role.magicStrength, STAT_ID.magicStrength),
    defense: total(role.defense, STAT_ID.defense),
    dexterity: total(role.dexterity, STAT_ID.dexterity),
    fleeRate: total(role.fleeRate, STAT_ID.fleeRate),
    poisonResistance: resistance(role.poisonResistance, STAT_ID.poisonResistance),
    elementalResistance: Array.from({ length: ELEMENT_COUNT }, (_, i) =>
      resistance(role.elementalResistance?.[i], FIRST_ELEMENT_STAT + i))
  };
}
