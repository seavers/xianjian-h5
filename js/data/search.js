// 全局搜索：按名字、编号、台词找对象
import { loadEnemyTeam } from '../battle/battleData.js';
import { state } from '../engine/state.js';
import { ROLE_COUNT, describeMagic, getObjectKind, getObjectName, getRoleName, listObjects } from './objects.js';
import { loadStores } from './stores.js';
import { getMessageText } from './words.js';
import { describePurpose, getSceneOfOwner, getOwners, getTeamCount } from './xref.js';

const TALK = 0xFFFF;
export const KIND_LABELS = {
  role: '角色', item: '物品', magic: '仙术', enemy: '敌人', poison: '毒', team: '敌队', store: '商店', npc: '物件', scene: '场景', script: '脚本', message: '台词'
};
const range = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
const joinNames = (ids) => [...new Set(ids)].map(getObjectName).join('、');

// 每种对象有哪些编号、叫什么。场景的名字由外部提供
const createSources = (getSceneName) => ({
  role: { ids: () => range(0, ROLE_COUNT - 1), name: getRoleName },
  item: { ids: () => listObjects('item'), name: getObjectName },
  magic: { ids: () => listObjects('magic').filter((id) => describeMagic(id).config), name: getObjectName },
  enemy: { ids: () => listObjects('enemy'), name: getObjectName },
  poison: { ids: () => listObjects('poison'), name: getObjectName },
  scene: { ids: () => range(1, state.scenes.length - 1), name: getSceneName },
  npc: { ids: () => range(1, state.eventObjects.length - 1), name: (id) => describePurpose(id).speaker },
  team: { ids: () => range(0, getTeamCount() - 1), name: (id) => joinNames(loadEnemyTeam(id)) },
  store: { ids: () => range(0, loadStores().length - 1), name: (id) => joinNames(loadStores()[id]) }
});

// 名字越接近越靠前：完全相同、开头相同、包含
function rank(name, query) {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  return name.includes(query) ? 2 : -1;
}

function searchById(id, sources) {
  const results = Object.entries(sources).filter(([, { ids }]) => ids().includes(id)).map(([kind, { name }]) => ({ kind, id, name: name(id) }));
  return id > 0 && id < state.scripts.length ? [{ kind: 'script', id, name: '' }, ...results] : results;
}

// 台词：返回说这句话的那条指令
function searchMessages(query, limit) {
  const found = [];
  for (const { id, code, param1 } of state.scripts) {
    if (code !== TALK || !getMessageText(param1).includes(query)) continue;
    const owner = getOwners(id)[0];
    found.push({ kind: 'script', id, name: getMessageText(param1), isMessage: true, sceneId: owner ? getSceneOfOwner(owner) : 0 });
    if (found.length >= limit) break;
  }
  return found;
}

const MIN_MESSAGE_QUERY = 2; // 单个字的台词太多，没有意义

/**
 * @returns {{ kind: string, results: { kind: string, id: number, name: string, isMessage?: boolean, sceneId?: number }[] }[]} 按种类分组，没有结果的种类不返回
 */
export function searchObjects(text, { getSceneName = (_id) => '', limit = 8, kinds = null } = {}) {
  const query = text.trim();
  if (!query) return [];
  const sources = createSources(getSceneName);
  const isWanted = (kind) => !kinds || kinds.includes(kind);
  const number = query.match(/^#?(\d+)$/);
  if (number) {
    const results = searchById(Number(number[1]), sources).filter(({ kind }) => isWanted(kind));
    return results.map((result) => ({ kind: result.kind, results: [result] }));
  }
  const groups = Object.entries(sources).filter(([kind]) => isWanted(kind)).map(([kind, { ids, name }]) => ({
    kind,
    results: ids().map((id) => ({ kind, id, name: name(id) })).map((result) => ({ ...result, order: rank(result.name, query) }))
      .filter(({ order }) => order >= 0).sort((a, b) => a.order - b.order || a.id - b.id).slice(0, limit)
      .map(({ order: _order, ...result }) => result)
  }));
  if (isWanted('message') && query.length >= MIN_MESSAGE_QUERY) groups.push({ kind: 'message', results: searchMessages(query, limit) });
  return groups.filter(({ results }) => results.length > 0);
}
