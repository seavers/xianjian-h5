// 可以追踪、盯住、修改的数值。每个数值有一个键，例如：
//   money　role 0 hp　item 99　enemy 1 399 hp（第 1 个站位的敌人 #399）　npc 83 state　scene 3 enterScriptId
// 列表类的值（仙术、状态、毒、队伍）写成逗号分隔的编号，方便比较
import { EQUIP_PARTS, STATUSES, getObjectStateName, getTriggerModeName } from '../data/labels.js';
import { getObjectName, getRoleName } from '../data/objects.js';
import { describePurpose } from '../data/xref.js';
import { getRoleStats } from '../rules/roleStats.js';

const toList = (ids) => [...ids].join(',');
const toIds = (list) => (list === '' || list === undefined ? [] : String(list).split(',').map(Number));
const listActive = (status) => toList(Object.keys(status ?? {}).filter((id) => status[id] > 0));

// 角色的数值；五项属性为计入装备与临时加成后的实际值
const readRole = (role, state) => {
  const { attackStrength, magicStrength, defense, dexterity, fleeRate } = getRoleStats(role, state);
  return {
    hp: role.hp, maxHp: role.maxHp, mp: role.mp, maxMp: role.maxMp, level: role.level, exp: state.exp?.rgPrimaryExp[role.index]?.wExp ?? 0,
    attackStrength, magicStrength, defense, dexterity, fleeRate,
    ...Object.fromEntries(EQUIP_PARTS.map((_, part) => [`equip${part}`, role.equipments?.[part] || 0])),
    magics: toList(role.magics ?? []), statuses: listActive(role.status), poisons: toList(role.poisons ?? [])
  };
};

/** @returns {Map<string, number | string>} */
export function readValues(state, battle) {
  /** @type {Map<string, number | string>} */
  const values = new Map([['money', state.money], ['collect', state.collectValue], ['party', toList(state.party.map(({ index }) => index))]]);
  for (const role of state.roles) {
    for (const [field, value] of Object.entries(readRole(role, state))) values.set(`role ${role.index} ${field}`, value);
  }
  for (const id of state.ownItems) {
    const key = `item ${id}`;
    values.set(key, Number(values.get(key) ?? 0) + 1);
  }
  battle?.enemies.forEach((enemy, slot) => {
    if (enemy.isEmpty) return;
    const prefix = `enemy ${slot + 1} ${enemy.objId}`;
    values.set(`${prefix} hp`, enemy.hp);
    values.set(`${prefix} statuses`, listActive(enemy.status));
    values.set(`${prefix} poisons`, toList(enemy.poisons ?? []));
  });
  return values;
}

// 剧情进度：全部物件与场景的状态。有五千多个物件，每条指令后都要比较，因此放进定长数组
const NPC_FIELDS = ['state', 'trigScr', 'trigMode', 'mgoId'];
const SCENE_FIELDS = ['mapId', 'enterScriptId', 'exitScriptId'];

export function readProgress(state) {
  const { eventObjects, scenes } = state;
  const progress = new Int32Array(eventObjects.length * NPC_FIELDS.length + scenes.length * SCENE_FIELDS.length);
  let i = NPC_FIELDS.length; // 第 0 个是空的
  for (let id = 1; id < eventObjects.length; id++) {
    const { state: visibility, trigScr, trigMode, mgoId } = eventObjects[id];
    progress[i++] = visibility;
    progress[i++] = trigScr;
    progress[i++] = trigMode;
    progress[i++] = mgoId;
  }
  i += SCENE_FIELDS.length;
  for (let id = 1; id < scenes.length; id++) {
    for (const field of SCENE_FIELDS) progress[i++] = scenes[id][field];
  }
  return progress;
}

// 剧情进度数组里第 index 个数是谁的什么
export function getProgressKey(index, state) {
  const sceneStart = state.eventObjects.length * NPC_FIELDS.length;
  const isNpc = index < sceneStart;
  const fields = isNpc ? NPC_FIELDS : SCENE_FIELDS;
  const offset = isNpc ? index : index - sceneStart;
  return `${isNpc ? 'npc' : 'scene'} ${Math.floor(offset / fields.length)} ${fields[offset % fields.length]}`;
}

// 单独读一个数值，没有时返回 undefined
export function readValue(key, state, battle) {
  const [kind, id, field] = key.split(' ');
  if (kind === 'npc') return state.eventObjects[Number(id)]?.[field];
  if (kind === 'scene') return state.scenes[Number(id)]?.[field];
  const value = readValues(state, battle).get(key);
  return kind === 'item' ? value ?? 0 : value;
}

// ---- 叫法 ----

const LABELS = {
  hp: '体力', maxHp: '体力上限', mp: '真气', maxMp: '真气上限', level: '等级', exp: '经验',
  attackStrength: '武术', magicStrength: '灵力', defense: '防御', dexterity: '身法', fleeRate: '吉运',
  magics: '仙术', statuses: '状态', poisons: '中毒',
  state: '状态', trigScr: '触发脚本', trigMode: '触发方式', mgoId: '造型', mapId: '地图', enterScriptId: '进入脚本', exitScriptId: '离开脚本'
};

/**
 * 数值是谁的、叫什么：owner 为所属对象，可以打开它的卡片；name 是对象的名字；label 是这一项的叫法
 * @returns {{ owner: { kind: string, id: number } | null, name: string, label: string }}
 */
export function describeKey(key) {
  const [kind, first, second, third] = key.split(' ');
  const id = Number(first);
  switch (kind) {
    case 'money': return { owner: null, name: '', label: '金钱' };
    case 'collect': return { owner: null, name: '', label: '灵葫点数' };
    case 'party': return { owner: null, name: '', label: '队伍' };
    case 'item': return { owner: { kind, id }, name: getObjectName(id), label: '' };
    case 'role': return { owner: { kind, id }, name: getRoleName(id), label: second.startsWith('equip') ? EQUIP_PARTS[Number(second.slice(5))] : LABELS[second] };
    case 'enemy': return { owner: { kind, id: Number(second) }, name: `${getObjectName(Number(second))} ${id}`, label: LABELS[third] };
    case 'npc': return { owner: { kind, id }, name: `${describePurpose(id).speaker || '物件'} #${id}`, label: LABELS[second] };
    default: return { owner: { kind, id }, name: '', label: LABELS[second] };
  }
}

const getField = (key) => key.split(' ').at(-1);
const LIST_NAMES = { party: getRoleName, magics: getObjectName, poisons: getObjectName, statuses: (id) => STATUSES[id] ?? `状态 ${id}` };
const isList = (key) => Object.hasOwn(LIST_NAMES, getField(key));

export function formatValue(key, value) {
  if (value === undefined) return '—';
  const field = getField(key);
  if (isList(key)) return toIds(value).map((id) => LIST_NAMES[field](id)).join('、') || '无';
  if (field.startsWith('equip')) return value > 0 ? getObjectName(value) : '无';
  if (key.startsWith('npc ') && field === 'state') return getObjectStateName(value);
  if (field === 'trigMode') return getTriggerModeName(value);
  if (field === 'trigScr' || field === 'enterScriptId' || field === 'exitScriptId') return value > 0 ? `#${value}` : '无';
  if (field === 'mgoId' || field === 'mapId') return `#${value}`;
  return String(value);
}

// 变化写成一句话：列表只写增减，物品写数量的增减
export function formatChange({ key, from, to }) {
  if (key.startsWith('item ')) return `${to > from ? '＋' : '－'}${Math.abs(to - from)}，现有 ${to}`;
  if (!isList(key)) return `${formatValue(key, from)} → ${formatValue(key, to)}`;
  const nameOf = LIST_NAMES[getField(key)];
  const [before, after] = [toIds(from), toIds(to)];
  const added = after.filter((id) => !before.includes(id)).map((id) => `＋${nameOf(id)}`);
  const removed = before.filter((id) => !after.includes(id)).map((id) => `－${nameOf(id)}`);
  return [...added, ...removed].join('，') || '次序改变';
}

// 剧情进度（物件与场景的状态），还是角色、行囊、敌人的数值
export const isStoryKey = (key) => key.startsWith('npc ') || key.startsWith('scene ');

// 比较两组数值。敌人只在战斗时存在，它的出现与消失不算变化；物品没有就是 0 个
export function diffValues(before, after) {
  const changes = [];
  for (const [key, to] of after) {
    const from = before.get(key) ?? (key.startsWith('item ') ? 0 : undefined);
    if (from !== undefined && from !== to) changes.push({ key, from, to });
  }
  for (const [key, from] of before) if (key.startsWith('item ') && !after.has(key)) changes.push({ key, from, to: 0 });
  return changes;
}

export function diffProgress(before, after, state) {
  const changes = [];
  for (let i = 0; i < after.length; i++) {
    if (before[i] !== after[i]) changes.push({ key: getProgressKey(i, state), from: before[i], to: after[i] });
  }
  return changes;
}
