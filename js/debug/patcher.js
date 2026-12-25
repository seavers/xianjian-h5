// 补丁：对原版数据表的一组修改，可以随时启用、停用
//
// 物件表（价格、物品与敌人的脚本）会写进存档，因此：
//   存档时先换回原来的值，存完再换上，存档里不会留下补丁的内容；
//   读档后重新套用，但剧情已经改过的项目保持剧情改成的样子
import { checkValue, describeTableKey, formatTableValue, getTableEditor, isSavedTable, isTableKey, readFactory, readTable, writeTable } from '../data/tables.js';
import { resetXref } from '../data/xref.js';
import { CommandError } from './errors.js';

// 逐项检查补丁的内容，有问题时说明是哪一项
export function checkPatch(changes) {
  const seen = new Set();
  for (const { key, value } of changes) {
    const editor = typeof key === 'string' && isTableKey(key) ? getTableEditor(key) : null;
    if (!editor) throw new CommandError(`补丁里有不认识的项目：${key}`);
    if (seen.has(key)) throw new CommandError(`补丁里有重复的项目：${key}`);
    seen.add(key);
    const reason = checkValue(editor, value);
    if (reason) {
      const { name, label } = describeTableKey(key);
      throw new CommandError(`${name}的“${label}”${reason}`);
    }
  }
}

// ---- 补丁文件 ----

const FORMAT = 'pal-patch';
const VERSION = 1;

// note 是写给人看的，读取时忽略
export const formatPatchFile = (changes) => `${JSON.stringify({
  format: FORMAT, version: VERSION, changes: changes.map(({ key, value, isOn }) => {
    const { name, label } = describeTableKey(key);
    return { key, value, ...(isOn ? {} : { isOn }), note: `${name} ${label}：${formatTableValue(key, value)}` };
  })
}, null, 2)}\n`;

// 读取补丁文件的内容，不合格时抛出 CommandError
export function parsePatchFile(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new CommandError('这不是补丁文件');
  }
  if (file?.format !== FORMAT || !Array.isArray(file.changes)) throw new CommandError('这不是补丁文件');
  if (file.version > VERSION) throw new CommandError('这份补丁来自更新的版本，无法读取');
  const changes = file.changes.map(({ key, value, isOn = true }) => ({ key, value, isOn: isOn === true }));
  checkPatch(changes);
  return changes;
}

export function createPatcher(onProbe) {
  let patch = { isEnabled: true, changes: [] }; // changes：[{ key, value, isOn }]
  const originals = new Map(); // 键 → 原版的值，第一次改动前记下
  const applied = new Map();   // 正在生效的：键 → { value, before }，before 是换上之前的值

  function getOriginal(key) {
    if (!originals.has(key)) originals.set(key, readFactory(key) ?? readTable(key));
    return originals.get(key);
  }

  function apply({ key, value }) {
    getOriginal(key);
    applied.set(key, { value, before: readTable(key) });
    writeTable(key, value);
  }
  // 换回之前的值；期间被剧情改成别的，就不动它
  function revert(key) {
    const { value, before } = applied.get(key);
    if (readTable(key) === value) writeTable(key, before);
    applied.delete(key);
  }
  let extra = []; // 临时加上的修改，与补丁冲突时以它为准
  const listActive = () => [
    ...(patch.isEnabled ? patch.changes.filter(({ key, isOn }) => isOn && !extra.some((change) => change.key === key)) : []), ...extra
  ];
  function reapply(change) {
    [...applied.keys()].forEach(revert);
    change();
    listActive().forEach(apply);
    resetXref();
  }

  let paused = []; // 存档期间暂时换回的
  onProbe('saving', () => {
    paused = [...applied].filter(([key, { value }]) => isSavedTable(key) && readTable(key) === value);
    paused.forEach(([key, { before }]) => writeTable(key, before));
  });
  onProbe('saved', () => {
    paused.forEach(([key, { value }]) => writeTable(key, value));
    paused = [];
  });
  onProbe('loaded', () => {
    for (const change of listActive().filter(({ key }) => isSavedTable(key))) {
      applied.delete(change.key);
      if (readTable(change.key) === getOriginal(change.key)) apply(change);
    }
  });

  return {
    set(next) {
      checkPatch(next.changes);
      reapply(() => { patch = { isEnabled: next.isEnabled, changes: next.changes }; });
    },
    // 只在一场沙盒战斗或一组模拟里生效的修改 [{ key, value }]，不进入补丁；传空数组撤掉
    setExtra(changes) {
      checkPatch(changes);
      reapply(() => { extra = changes; });
    },
    // 现在应当生效的全部修改
    listActive,
    // 供界面显示：每一项的原值，以及现在是否生效（读档后可能因剧情改过而没有生效）
    describe: () => ({
      isEnabled: patch.isEnabled,
      changes: patch.changes.map((change) => ({ ...change, original: getOriginal(change.key), isActive: applied.has(change.key) && readTable(change.key) === change.value }))
    }),
    getOriginal
  };
}
