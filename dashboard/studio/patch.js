// 补丁：对原版数据表的修改。保存在界面状态里，每次改动后交给调试接口套用，规则见 js/debug/patcher.js
import { CommandError, formatPatchFile, game, parsePatchFile } from '../../js/debug/index.js';
import { getStudio, setStudio, showToast } from './store.js';

const FILE_NAME = 'xianjian-patch.json';

// 套用成功才保存；返回是否成功
async function setPatch(patch) {
  try {
    await game.run('setPatch', patch);
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    showToast(error.message, true);
    return false;
  }
  setStudio({ patch });
  return true;
}

const setChanges = (changes) => setPatch({ ...getStudio().patch, changes });
const isKey = (key) => (change) => change.key === key;

export const findChange = (key) => getStudio().patch.changes.find(isKey(key));
export const removeChange = (key) => setChanges(getStudio().patch.changes.filter((change) => change.key !== key));

// 改一项；改回原版的值就等于去掉这一项
export function putChange(key, value) {
  const { changes } = getStudio().patch;
  if (value === game.read((_state, live) => live.getOriginal(key))) return removeChange(key);
  const change = { key, value, isOn: true };
  return setChanges(changes.some(isKey(key)) ? changes.map((other) => (other.key === key ? change : other)) : [...changes, change]);
}

export const toggleChange = (key) => setChanges(getStudio().patch.changes.map((change) => (change.key === key ? { ...change, isOn: !change.isOn } : change)));
export const clearChanges = () => setChanges([]);
export const setPatchEnabled = (isEnabled) => setPatch({ ...getStudio().patch, isEnabled });

export function exportPatch() {
  const url = URL.createObjectURL(new Blob([formatPatchFile(getStudio().patch.changes)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: FILE_NAME }).click();
  URL.revokeObjectURL(url);
}

// 并入现有的补丁，同一项以文件里的为准
export async function importPatch(file) {
  let imported;
  try {
    imported = parsePatchFile(await file.text());
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    showToast(error.message, true);
    return;
  }
  const kept = getStudio().patch.changes.filter(({ key }) => !imported.some(isKey(key)));
  if (await setChanges([...kept, ...imported])) showToast(`已导入 ${imported.length} 项修改`);
}

// 打开页面时套用上次的补丁
export async function initPatch() {
  if (!await setPatch(getStudio().patch)) setStudio({ patch: { isEnabled: true, changes: [] } });
}
