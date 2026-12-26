// 可以修改的原版数据：物品、仙术、敌人、敌队、商店与剧情指令的参数。每一项有一个键，例如：
//   data object 99 gold       物件表第 99 项（物品、仙术、敌人、毒共用）的价格或脚本
//   data enemy 5 wHealth      敌人配置 #5 的体力；data magic 3 wCostMP 同理
//   data team 3 members       敌队的成员；data store 0 items 商店的货物，都是逗号分隔的编号
//   data script 2034 param1   第 2034 条指令的参数
// 每一项怎样编辑由 getTableEditor 说明，形式见 checkValue
import { loadEnemies, loadEnemySlots, setEnemySlots } from '../battle/battleData.js';
import { state } from '../engine/state.js';
import { loadSss } from '../resources/pal.js';
import { formatParam, getInstructionName, getInstructionParams } from './instructions.js';
import { ELEMENTS, getElementName } from './labels.js';
import { getObjectKind, getObjectName, listObjects } from './objects.js';
import { getStoreName, loadStores } from './stores.js';
import { getTeamCount } from './xref.js';

const MAX_WORD = 0xFFFF;
const toSigned = (value) => (value > 0x7FFF ? value - 0x10000 : value);

const number = (max = MAX_WORD, min = 0) => ({ type: 'number', min, max });
const signed = number(0x7FFF, -0x8000);
const tenths = number(10);
const script = { type: 'script' };
const object = (kind) => ({ type: 'object', kind });
const select = (options) => ({ type: 'select', options });

const MAGIC_FIELDS = {
  wCostMP: ['消耗真气', number()], wBaseDamage: ['基础伤害', number()],
  wElemental: ['属性', select(Array.from({ length: 8 }, (_, id) => [id, getElementName(id)]))]
};
const ENEMY_FIELDS = {
  wHealth: ['体力', number(MAX_WORD, 1)], wLevel: ['等级', number(99)], wExp: ['经验', number()], wCash: ['金钱', number()],
  wAttackStrength: ['攻击', signed], wMagicStrength: ['灵力', signed], wDefense: ['防御', signed], wDexterity: ['身法', signed],
  wMagic: ['仙术', object('magic')], wMagicRate: ['施法机会（十分之几）', tenths],
  wAttackEquivItem: ['普攻附带', object('item')], wAttackEquivItemRate: ['附带机会（十分之几）', tenths],
  wStealItem: ['可偷的物品（0 为金钱）', object('item')], nStealItem: ['可偷的数量', number()],
  wPhysicalResistance: ['物理抗性（伤害除以它）', number(0x7FFF, 1)], wPoisonResistance: ['毒抗性', tenths], wCollectValue: ['灵葫点数', number()],
  wDualMove: ['每回合行动', select([[0, '一次'], [1, '两次']])]
};
const ELEMENT_FIELDS = Object.fromEntries(ELEMENTS.map((name, i) => [`resist${i}`, [`${name}抗`, number(10, -10)]]));

const SCRIPT_LABELS = {
  item: { useScr: '使用脚本', equScr: '装备脚本', dropScr: '投掷脚本' }, magic: { equScr: '施法时', useScr: '命中后' },
  enemy: { useScr: '回合开始时', equScr: '战斗胜利时', dropScr: '轮到行动时' }, poison: { useScr: '每回合对我方', dropScr: '每回合对敌方' }
};

const toList = (ids) => ids.join(',');
const toIds = (text) => (text === '' ? [] : text.split(',').map(Number));
const range = (count) => ({ has: (id) => id >= 0 && id < count });
const findByConfig = (kind, configId) => listObjects(kind).find((id) => state.items[id].roleId === configId);
const named = (kind) => (configId) => {
  const id = findByConfig(kind, configId);
  return { owner: id === undefined ? null : { kind, id }, name: id === undefined ? `配置 #${configId}` : getObjectName(id) };
};
const plain = (getRecords) => ({
  read: (id, field) => getRecords()[id][field],
  write: (id, field, value) => { getRecords()[id][field] = value; }
});

// 每张表：有哪些行，一项叫什么、怎样编辑，属于谁，怎样读写
const TABLES = {
  object: {
    ids: () => range(state.items.length),
    getField: (id, field) => {
      const kind = getObjectKind(id);
      if (field === 'gold') return kind === 'item' ? ['买入价', number()] : null;
      const label = SCRIPT_LABELS[kind]?.[field];
      return label ? [label, script] : null;
    },
    getOwner: (id) => ({ owner: { kind: getObjectKind(id), id }, name: getObjectName(id) }),
    ...plain(() => state.items)
  },
  magic: { ids: () => range(state.magics.length), getField: (_id, field) => MAGIC_FIELDS[field], getOwner: named('magic'), ...plain(() => state.magics) },
  enemy: {
    ids: () => range(loadEnemies().length), getField: (_id, field) => ENEMY_FIELDS[field] ?? ELEMENT_FIELDS[field], getOwner: named('enemy'),
    read: (id, field) => (ELEMENT_FIELDS[field] ? loadEnemies()[id].wElemResistance[Number(field.slice(-1))] : loadEnemies()[id][field]),
    write: (id, field, value) => {
      if (ELEMENT_FIELDS[field]) loadEnemies()[id].wElemResistance[Number(field.slice(-1))] = value;
      else loadEnemies()[id][field] = value;
    }
  },
  team: {
    ids: () => range(getTeamCount()), getField: (_id, field) => (field === 'members' ? ['成员', { type: 'list', kind: 'enemy', max: 5, canBeEmpty: true }] : null),
    getOwner: (id) => ({ owner: { kind: 'team', id }, name: `敌队 #${id}` }),
    read: (id) => toList(loadEnemySlots(id)), write: (id, _field, value) => setEnemySlots(id, toIds(value))
  },
  store: {
    ids: () => range(loadStores().length), getField: (_id, field) => (field === 'items' ? ['货物', { type: 'list', kind: 'item', max: 9 }] : null),
    getOwner: (id) => ({ owner: { kind: 'store', id }, name: getStoreName(id) }),
    read: (id) => toList(loadStores()[id]), write: (id, _field, value) => { loadStores()[id] = toIds(value); }
  },
  script: {
    ids: () => range(state.scripts.length),
    getField: (id, field) => {
      const param = getScriptParam(id, field);
      return param ? [param.label, PARAM_EDITORS[param.type] ?? number()] : null;
    },
    getOwner: (id) => ({ owner: { kind: 'script', id }, name: `#${id} ${getInstructionName(state.scripts[id].code)}` }),
    read: (id, field) => (isSignedParam(id, field) ? toSigned(state.scripts[id][field]) : state.scripts[id][field]),
    write: (id, field, value) => { state.scripts[id][field] = value & MAX_WORD; }
  }
};

const PARAM_EDITORS = {
  signed, signedPercent: signed, item: object('item'), magic: object('magic'), poison: object('poison'), enemy: object('enemy'), jump: script, entry: script, call: script, script
};
const getScriptParam = (id, field) => (/^param[123]$/.test(field) ? getInstructionParams(state.scripts[id].code)?.[Number(field.slice(-1)) - 1] : null);
const isSignedParam = (id, field) => ['signed', 'signedPercent'].includes(getScriptParam(id, field)?.type);

// 仙术、敌人配置有哪些可以改的项
export const listTableFields = (table) => (table === 'enemy' ? [...Object.keys(ENEMY_FIELDS), ...Object.keys(ELEMENT_FIELDS)] : Object.keys(MAGIC_FIELDS));

export const isTableKey = (key) => key.startsWith('data ');

function resolve(key) {
  const [, table, id, field] = key.split(' ');
  const source = Object.hasOwn(TABLES, table) ? TABLES[table] : null;
  const row = Number(id);
  const spec = source && Number.isInteger(row) && source.ids().has(row) ? source.getField(row, field) : null;
  return spec ? { source, table, id: row, field, label: spec[0], editor: spec[1] } : null;
}

// 怎样编辑这一项；没有这一项时返回 null
export const getTableEditor = (key) => resolve(key)?.editor ?? null;
export function readTable(key) {
  const item = resolve(key);
  return item ? item.source.read(item.id, item.field) : undefined;
}
export function writeTable(key, value) {
  const { source, id, field } = resolve(key);
  source.write(id, field, value);
}

// 原版的值。物件表会写进存档、随剧情改变，因此读原始文件；其余的表不会变，返回 undefined
const OBJECT_COLUMNS = { gold: 2, useScr: 4, equScr: 6, dropScr: 8 };
const OBJECT_SIZE = 12;
export function readFactory(key) {
  const { table, id, field } = resolve(key);
  return table === 'object' ? loadSss(2).getShort(id * OBJECT_SIZE + OBJECT_COLUMNS[field]) : undefined;
}
// 会写进存档的表：打着补丁存档时要先还原
export const isSavedTable = (key) => key.startsWith('data object ');

export function describeTableKey(key) {
  const { source, id, label } = resolve(key);
  return { ...source.getOwner(id), label };
}

// 一个值写成文字，例如参数 91 写成“十里香”
export function formatTableValue(key, value) {
  const { table, id, field, editor } = resolve(key);
  if (editor.type === 'list') return toIds(value).map((objectId) => (objectId > 0 ? getObjectName(objectId) : '空位')).join('、') || '无';
  if (editor.type === 'select') return editor.options.find(([option]) => option === value)?.[1] ?? String(value);
  if (editor.type === 'script') return value > 0 ? `#${value}` : '无';
  if (editor.type === 'object') return value > 0 ? getObjectName(value) || `#${value}` : '无';
  if (table !== 'script') return String(value);
  const text = formatParam(getScriptParam(id, field).type, value & MAX_WORD);
  return typeof text === 'string' ? text : text.text;
}

/**
 * 检查一个值是否合乎编辑方式，返回原因，没有问题时返回 null。编辑方式有：
 *   { type: 'number', min, max }　{ type: 'select', options: [[值, 叫法]] }　{ type: 'script' } 指令编号
 *   { type: 'object', kind } 某种对象的编号，0 为没有　{ type: 'list', kind, max, canBeEmpty? } 逗号分隔的编号
 */
export function checkValue(editor, value) {
  if (editor.type === 'list') {
    if (typeof value !== 'string') return '应为一组编号';
    const ids = toIds(value);
    if (ids.length > editor.max) return `最多 ${editor.max} 项`;
    const isValid = (id) => (id === 0 ? !!editor.canBeEmpty : getObjectKind(id) === editor.kind);
    return ids.every(isValid) ? null : '有不存在的编号';
  }
  if (!Number.isInteger(value)) return '应为整数';
  switch (editor.type) {
    case 'number': return value < editor.min || value > editor.max ? `应为 ${editor.min}～${editor.max} 的整数` : null;
    case 'select': return editor.options.some(([option]) => option === value) ? null : '没有这个选项';
    case 'script': return value === MAX_WORD || state.scripts[value] ? null : `没有编号为 #${value} 的指令`;
    default: return value === 0 || value === MAX_WORD || getObjectKind(value) === editor.kind ? null : '编号不是这一类对象';
  }
}
