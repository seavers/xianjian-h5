// 战后成长规则（纯函数）：返回新的数值，由 js/battle/victory.js 写回角色
const MAX_LEVEL = 99;
const MAX_STAT = 999;
const capped = (value) => (value > MAX_STAT ? MAX_STAT : value);
const roll = (rng, count) => Math.floor(rng() * count);

// 升级时各项属性的增量：[固定值, 随机值的个数]
const LEVEL_UP_GAINS = {
  maxHp: [10, 8], maxMp: [8, 6], attackStrength: [4, 2], magicStrength: [4, 2], defense: [2, 2], dexterity: [2, 2]
};

// 获得经验后的 { stats: 需要写回角色的属性, exp: 剩余经验, leveledUp }；升级会回满体力与真气
export function gainExp(role, exp, levelUpExp, rng) {
  const stats = { level: role.level, fleeRate: role.fleeRate };
  for (const key of Object.keys(LEVEL_UP_GAINS)) stats[key] = role[key];

  while (levelUpExp && exp >= (levelUpExp[stats.level] || 0) && stats.level < MAX_LEVEL) {
    exp -= levelUpExp[stats.level] || 0;
    stats.level += 1;
    for (const [key, [base, range]] of Object.entries(LEVEL_UP_GAINS)) stats[key] += base + roll(rng, range);
    stats.fleeRate += 2;
  }

  const leveledUp = stats.level !== role.level;
  for (const key of [...Object.keys(LEVEL_UP_GAINS), 'fleeRate']) stats[key] = capped(stats[key]);
  if (leveledUp) Object.assign(stats, { hp: stats.maxHp, mp: stats.maxMp });
  return { stats, exp, leveledUp };
}

// 单项修行：战斗中用得多的能力单独成长。返回新的 { value: 属性值, exp, level, leveledUp }
export function trainStat(value, record, gainedExp, levelUpExp, rng) {
  let exp = gainedExp + (record.wExp || 0);
  let level = Math.min(MAX_LEVEL, record.wLevel);
  let trained = value;
  while (levelUpExp && exp >= (levelUpExp[level] || 0) && level < MAX_LEVEL) {
    exp -= levelUpExp[level] || 0;
    trained = (trained || 0) + roll(rng, 2) + 1;
    level++;
  }
  const leveledUp = trained !== value;
  return { value: leveledUp ? capped(trained) : value, exp, level, leveledUp };
}

// 达到等级门槛但还没学会的法术；table[行][角色编号] 为 { wLevel, wMagic }
export function findLearnableMagics(role, roleIndex, table) {
  const learned = [];
  for (const row of table) {
    const { wLevel, wMagic } = row[roleIndex] || {};
    if (wMagic && wLevel <= (role.level || 1) && !role.magics.includes(wMagic) && !learned.includes(wMagic)) learned.push(wMagic);
  }
  return learned;
}

// 战后休整：回复损失的一半体力与真气，解除临时状态与 3 级及以下的毒；装备赋予的永久状态（大于 999）保留
export function restAfterBattle(role, items) {
  const rested = {
    hp: role.hp + Math.floor((role.maxHp - role.hp) / 2),
    mp: role.mp + Math.floor((role.maxMp - role.mp) / 2)
  };
  if (role.status) rested.status = Object.fromEntries(Object.entries(role.status).filter(([, rounds]) => rounds > 999));
  if (role.poisons) rested.poisons = role.poisons.filter((poisonId) => (items[poisonId]?.roleId || 0) > 3);
  return rested;
}
