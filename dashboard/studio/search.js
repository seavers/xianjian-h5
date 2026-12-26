// 全局搜索：按名字、编号、台词找对象并在检查器里打开，或直接执行命令
import { SPEEDS, game } from '../../js/debug/index.js';
import { searchObjects } from '../../js/data/search.js';
import { formatTile } from '../../js/data/world.js';
import { html } from '../ui/react.js';
import { SearchBox, searchEntries } from '../ui/searchBox.js';
import { formatScene, getPlaces, getSceneName } from '../places.js';
import { openObject, openWorkspace, setInspectorSplit, showToast } from './store.js';
import { runCommand } from './useGame.js';

const PLENTY_OF_MONEY = 9999;

// ---- 命令 ----

const command = (title, run, detail = '') => ({ tag: '命令', title, detail, run });

async function restoreLatest() {
  const [latest] = await game.listSnapshots();
  if (latest) runCommand('restoreSnapshot', { id: latest.id }, `已回到快照 #${latest.id}`);
  else showToast('还没有快照', true);
}

const COMMANDS = [
  command('暂停', () => runCommand('pause')),
  command('继续', () => runCommand('resume')),
  command('单步：指令', () => runCommand('step', { kind: 'instruction' })),
  command('单步：战斗行动', () => runCommand('step', { kind: 'action' })),
  command('单步：帧', () => runCommand('step', { kind: 'frame' })),
  ...SPEEDS.map((speed) => command(`速度 ${speed}×`, () => runCommand('setSpeed', { speed }))),
  ...[['scene', '现场'], ['battle', '队伍战斗'], ['story', '剧情'], ['map', '地图'], ['lab', '实验']]
    .map(([workspace, label]) => command(`打开工作区：${label}`, () => openWorkspace(workspace))),
  command('分离检查器（单独一栏）', () => setInspectorSplit(true)),
  command('合并检查器（并入标签）', () => setInspectorSplit(false)),
  command('存快照', () => runCommand('takeSnapshot', {}, ({ id }) => `已存快照 #${id}`)),
  command('倒回最近的快照', restoreLatest),
  command('存到新存档', () => runCommand('saveNewGame', {}, ({ slot }) => `已保存到存档 #${slot}`)),
  command(`给 ${PLENTY_OF_MONEY} 文钱`, () => runCommand('setMoney', { amount: PLENTY_OF_MONEY }, `金钱改为 ${PLENTY_OF_MONEY}`))
];

const goToPlace = (place) => command(`传送到${place.name}`, () => runCommand('teleport', { sceneId: place.sceneId, position: place }, `已到${place.name}`), `场景 #${place.sceneId}`);
const goToScene = ({ id }) => command(`传送到${formatScene(id)}`, () => runCommand('teleport', { sceneId: id }, ({ position }) => `已到${formatScene(id)}（${formatTile(position)}）`));
const goToNpc = ({ id, name }) => command(`去${name || '物件'} #${id} 那里`, () => runCommand('visitObject', { id }, `已到 #${id} 旁边`));
const obtain = ({ id, name }) => command(`获得${name}`, () => runCommand('obtainItem', { itemId: id }, `获得${name}`), `#${id}`);

const MAX_VERB_RESULTS = 12;
const find = (query, kind) => searchObjects(query, { getSceneName, kinds: [kind], limit: MAX_VERB_RESULTS }).flatMap(({ results }) => results);

// 动词开头的输入：“传送 客栈”“获得 木剑”。只写动词时，传送列出全部地点
const VERBS = [
  { pattern: /^(?:传送到?|去)\s*(.*)$/, run: (query) => {
    const places = getPlaces().filter(({ name }) => name.includes(query)).map(goToPlace);
    if (query === '') return places;
    const scenes = find(query, 'scene').filter(({ name }) => name === ''); // 有名字的场景已经在地点里
    return [...places, ...scenes.map(goToScene), ...find(query, 'npc').map(goToNpc)];
  } },
  { pattern: /^(?:获得|给我|拿)\s*(.+)$/, run: (query) => find(query, 'item').map(obtain) }
];

function searchCommands(query) {
  const verb = VERBS.map(({ pattern, run }) => ({ run, match: query.match(pattern) })).find(({ match }) => match);
  return [...(verb ? verb.run(verb.match[1]) : []), ...COMMANDS.filter(({ title }) => title.includes(query))].slice(0, MAX_VERB_RESULTS);
}

export function search(text) {
  const query = text.trim();
  return query ? [...searchCommands(query), ...searchEntries(query, openObject)] : [];
}

export const Search = () => html`<${SearchBox} search=${search} placeholder="搜索名字、编号、台词、命令" />`;
