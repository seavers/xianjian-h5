// 资料库里“一种对象”的页面：左边列表可筛选，右边是与检查器共用的卡片
import { loadEnemyTeam } from '../../js/battle/battleData.js';
import { describeEnemy, describeItem, describeMagic, getObjectName, getRoleName, listObjects, ROLE_COUNT } from '../../js/data/objects.js';
import { loadStores } from '../../js/data/stores.js';
import { describeInstruction, toPlainText } from '../../js/data/instructions.js';
import { getElementName } from '../../js/data/labels.js';
import { describeNpc } from '../../js/data/world.js';
import { describePurpose, getTeamCount } from '../../js/data/xref.js';
import { state } from '../../js/engine/state.js';
import { loadBall, loadMgo, loadRgm } from '../../js/resources/pal.js';
import { ObjectCard } from '../cards/index.js';
import { loadEnemyImage } from '../cards/objectCards.js';
import { formatScene, getSceneName } from '../places.js';
import { React, html } from '../ui/react.js';
import { Button, Sprite } from '../ui/widgets.js';
import { VirtualList } from '../ui/virtualList.js';

const { useDeferredValue, useMemo, useState } = React;

const ROW_HEIGHT = 36;
const range = (first, last) => Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
const MAGIC_ELEMENTS = range(0, 7);

// 有名字的写名字，其余的写它做什么用
function describeNpcName(id) {
  const { speaker, items, teams, scenes } = describePurpose(id);
  if (speaker) return speaker;
  if (items.length > 0) return `得到${getObjectName(items[0])}`;
  if (teams.length > 0) return `战斗：敌队 #${teams[0]}`;
  if (scenes.length > 0) return `通往${formatScene(scenes[0])}`;
  const { isPerson, mgoId } = describeNpc(id);
  return isPerson ? '人物' : mgoId ? '人物或物品' : '触发点';
}

// 每种对象怎样列出来：list 全部编号，name 名字，meta 右侧小字，image 小图，filters 可选的分类
const LISTS = {
  role: { list: () => range(0, ROLE_COUNT - 1), name: getRoleName, meta: (id) => `${state.roles[id].level} 级`, image: (id) => loadRgm(state.roles[id].avatar) },
  npc: {
    list: () => range(1, state.eventObjects.length - 1),
    name: describeNpcName,
    meta: (id) => formatScene(describeNpc(id).sceneId),
    image: (id) => { const { mgoId, frame } = describeNpc(id); return mgoId ? loadMgo(mgoId, frame) : null; }
  },
  item: {
    list: () => listObjects('item'), name: getObjectName, meta: (id) => `${state.items[id].gold} 文`, image: (id) => loadBall(state.items[id].roleId),
    filters: [['可使用', (id) => hasFlag(id, '可使用')], ['可装备', (id) => hasFlag(id, '可装备')], ['可投掷', (id) => hasFlag(id, '可投掷')]]
  },
  magic: {
    list: () => listObjects('magic').filter((id) => describeMagic(id).config), name: getObjectName, meta: (id) => `真气 ${describeMagic(id).config.wCostMP}`,
    filters: MAGIC_ELEMENTS.map((element) => [getElementName(element), (id) => describeMagic(id).config.wElemental === element])
  },
  enemy: {
    list: () => listObjects('enemy'), name: getObjectName, meta: (id) => `${describeEnemy(id).config.wLevel} 级`, image: (id) => loadEnemyImage(describeEnemy(id).configId)
  },
  team: {
    list: () => range(0, getTeamCount() - 1),
    name: (id) => loadEnemyTeam(id).map(getObjectName).join('、') || '（空）'
  },
  poison: { list: () => listObjects('poison'), name: getObjectName },
  store: { list: () => range(0, loadStores().length - 1), name: (id) => loadStores()[id].map(getObjectName).join('、') || '（空）' },
  scene: { list: () => range(1, state.scenes.length - 1), name: (id) => getSceneName(id) || `场景 ${id}`, meta: (id) => `地图 ${state.scenes[id].mapId}` },
  script: { list: () => range(1, state.scripts.length - 1), name: (id) => toPlainText(describeInstruction(state.scripts[id])) }
};

const hasFlag = (id, flag) => describeItem(id).flags.includes(flag);

export function ObjectPage({ kind, id, onOpen }) {
  const { list, name, meta, image, filters } = LISTS[kind];
  const [text, setText] = useState('');
  const [filter, setFilter] = useState(null);
  const query = useDeferredValue(text.trim());
  const all = useMemo(list, [kind]);
  const ids = useMemo(() => {
    const isWanted = filters?.find(([label]) => label === filter)?.[1];
    return all.filter((other) => (!query || String(other).startsWith(query) || name(other).includes(query)) && (!isWanted || isWanted(other)));
  }, [all, query, filter]);
  const selected = all.includes(id) ? id : all[0];

  return html`
    <div class="library-page">
      <aside class="library-list">
        <div class="library-search">
          <input class="input grow" placeholder="编号或名字" value=${text} onChange=${(ev) => setText(ev.target.value)} />
          <span class="dim nowrap">${ids.length === all.length ? all.length : `${ids.length} / ${all.length}`}</span>
        </div>
        ${filters && html`<div class="library-filters">${filters.map(([label]) => html`
          <${Button} key=${label} isOn=${filter === label} onClick=${() => setFilter(filter === label ? null : label)}>${label}</${Button}>`)}</div>`}
        <${VirtualList} count=${ids.length} rowHeight=${ROW_HEIGHT} focusIndex=${ids.indexOf(selected)} renderRow=${(index) => {
          const rowId = ids[index];
          return html`
            <button key=${rowId} type="button" class=${`library-row ${rowId === selected ? 'is-on' : ''}`} style=${{ height: `${ROW_HEIGHT}px` }} onClick=${() => onOpen(rowId)}>
              ${image && html`<${Sprite} width=${30} imageKey=${`${kind}${rowId}`} image=${() => image(rowId)} />`}
              <span class="dim library-id">${rowId}</span><span class="library-name">${name(rowId)}</span>
              ${meta && html`<span class="dim nowrap">${meta(rowId)}</span>`}
            </button>`;
        }} />
        ${ids.length === 0 && html`<p class="empty">没有符合的</p>`}
      </aside>
      <article class="library-card"><div><${ObjectCard} kind=${kind} id=${selected} /></div></article>
    </div>
  `;
}
