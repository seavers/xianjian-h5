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

export const EQUIP_PART_COUNT = 6;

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

// 一件装备带来的属性加成，[{ statId, value, scriptId }]，scriptId 为给出这项加成的指令
export function getEquipBonuses(itemId, data) {
  return getEquipScript(itemId, data)
    .filter(({ code }) => code === 0x17)
    .map(({ id, param2, param3 }) => ({ statId: param2, value: toSigned16(param3), scriptId: id }));
}

const total = (base, bonuses, statId) =>
  Math.max(0, (base || 0) + bonuses.filter((bonus) => bonus.statId === statId).reduce((sum, { value }) => sum + value, 0));

// 角色身上影响属性的全部加成：装备的带 itemId，战斗中临时的不带
/** @returns {{ statId: number, value: number, itemId?: number, scriptId?: number }[]} */
function getBonuses(role, data) {
  const equipped = Object.values(role.equipments || {}).flatMap((itemId) =>
    getEquipBonuses(itemId, data).map((bonus) => ({ ...bonus, itemId })));
  const temporary = Object.entries(role.tempEffects?.stats || {}).map(([statId, value]) => ({ statId: Number(statId), value }));
  return [...equipped, ...temporary];
}

// 角色的实际属性 = 基础属性 + 身上装备的加成 + 战斗中的临时加成
export function getRoleStats(role, data) {
  const bonuses = getBonuses(role, data);
  const resistance = (base, statId) => Math.min(MAX_RESISTANCE, total(base, bonuses, statId));
  return {
    attackStrength: total(role.attackStrength, bonuses, STAT_ID.attackStrength),
    magicStrength: total(role.magicStrength, bonuses, STAT_ID.magicStrength),
    defense: total(role.defense, bonuses, STAT_ID.defense),
    dexterity: total(role.dexterity, bonuses, STAT_ID.dexterity),
    fleeRate: total(role.fleeRate, bonuses, STAT_ID.fleeRate),
    poisonResistance: resistance(role.poisonResistance, STAT_ID.poisonResistance),
    elementalResistance: Array.from({ length: ELEMENT_COUNT }, (_, i) =>
      resistance(role.elementalResistance?.[i], FIRST_ELEMENT_STAT + i))
  };
}

// 某项属性是怎么来的：{ total, base, bonuses: [{ value, itemId? }] }。抗性封顶、属性不低于 0，所以 total 可能不等于各项之和
export function explainStat(role, statId, data) {
  const element = statId - FIRST_ELEMENT_STAT;
  const stats = getRoleStats(role, data);
  const key = Object.keys(STAT_ID).find((name) => STAT_ID[name] === statId);
  return {
    total: key ? stats[key] : stats.elementalResistance[element],
    base: (key ? role[key] : role.elementalResistance?.[element]) || 0,
    bonuses: getBonuses(role, data).filter((bonus) => bonus.statId === statId && bonus.value !== 0)
      .map(({ value, itemId }) => (itemId ? { value, itemId } : { value }))
  };
}
