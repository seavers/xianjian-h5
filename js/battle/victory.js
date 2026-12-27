// 胜利结算：一次算完经验、升级、修行与领悟并写入 data，返回要展示的内容。画面见 victoryView.js
import { findLearnableMagics, gainExp, restAfterBattle, trainStat } from '../rules/battleReward.js';
import { getRoleStats } from '../rules/roleStats.js';

// 修行项目：战斗中累计的次数、对应的属性、属性名称的词条编号
const TRAININGS = [
  { key: 'rgHealthExp', stat: 'maxHp', wordId: 49 },
  { key: 'rgMagicExp', stat: 'maxMp', wordId: 50 },
  { key: 'rgAttackExp', stat: 'attackStrength', wordId: 51 },
  { key: 'rgMagicPowerExp', stat: 'magicStrength', wordId: 52 },
  { key: 'rgDefenseExp', stat: 'defense', wordId: 53 },
  { key: 'rgDexterityExp', stat: 'dexterity', wordId: 54 },
  { key: 'rgFleeExp', stat: 'fleeRate', wordId: 55 }
];

// data.exp[key][角色编号]，没有时补上初始记录
function getExpRecord(data, key, role, index) {
  data.exp ||= {};
  data.exp[key] ||= [];
  return data.exp[key][index] ||= { wExp: 0, wReserved: 0, wLevel: role.level || 1, wCount: 0 };
}

function snapshot(role, data, { hp, mp }) {
  return { level: role.level || 1, hp, maxHp: role.maxHp || 100, mp, maxMp: role.maxMp || 100, ...getRoleStats(role, data) };
}

function levelUp(player, role, gainedExp, data, rng) {
  const record = getExpRecord(data, 'rgPrimaryExp', role, player.index);
  const orig = snapshot(role, data, player);
  const { stats, exp, leveledUp } = gainExp(role, (record.wExp || 0) + gainedExp, data.levelUpExp, rng);
  Object.assign(role, stats);
  Object.assign(record, { wExp: exp, wLevel: role.level });
  return leveledUp ? { nameId: role.nameId, orig, curr: snapshot(role, data, role) } : null;
}

// 经验按各项使用次数的占比分给对应的修行
function train(player, role, gainedExp, data, rng) {
  const items = TRAININGS.map((training) => {
    const record = getExpRecord(data, training.key, role, player.index);
    record.wCount = player[training.key] || 0;
    return { ...training, record };
  });
  const totalCount = items.reduce((sum, { record }) => sum + record.wCount, 0);
  if (totalCount === 0) return [];

  const growths = [];
  for (const { record, stat, wordId } of items) {
    const before = role[stat];
    const share = Math.floor((gainedExp * record.wCount / totalCount) * 2);
    const { value, exp, level, leveledUp } = trainStat(before, record, share, data.levelUpExp, rng);
    Object.assign(record, { wExp: exp, wLevel: level });
    role[stat] = value;
    if (leveledUp) growths.push({ nameId: role.nameId, wordId, amount: value - before });
  }
  return growths;
}

function learnMagics(role, index, data) {
  const magicIds = findLearnableMagics(role, index, data.levelUpMagic);
  role.magics.push(...magicIds);
  return magicIds.map((magicId) => ({ nameId: role.nameId, magicId }));
}

// 返回的 members 为活着的每个人各自的收获，倒下的人什么也得不到。data 需要包含 roles、party、money、exp、levelUpExp、levelUpMagic、items、scripts，通常直接传全局 state
export function settleVictory({ players, enemies }, data, rng) {
  const exp = enemies.reduce((sum, enemy) => sum + (enemy.exp || 0), 0);
  const cash = enemies.reduce((sum, enemy) => sum + (enemy.cash || 0), 0);
  data.money = (data.money || 0) + cash;

  const survivors = players.filter((player) => player.hp > 0 && data.roles[player.index]);
  const members = survivors.map((player) => {
    const role = data.roles[player.index];
    const leveled = levelUp(player, role, exp, data, rng);
    const growths = train(player, role, exp, data, rng);
    if (leveled) Object.assign(role, { hp: role.maxHp, mp: role.maxMp }); // 修行可能又提高了上限
    return { levelUp: leveled, growths, learned: learnMagics(role, player.index, data) };
  });
  return { exp, cash, members };
}

// 离开战斗前全队休整，倒下的人也在内
export function restParty(data) {
  for (const { index } of data.party) Object.assign(data.roles[index], restAfterBattle(data.roles[index]));
}
