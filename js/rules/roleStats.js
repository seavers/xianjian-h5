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

// 身上装备带来的每回合效果，返回毒的编号：寿葫芦借用中毒机制（0x29），每回合回复体力与真气
export function getEquipPoisons(role, data) {
  return getEquippedCommands(role, data).filter(({ code }) => code === 0x29).map(({ param2 }) => param2);
}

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
