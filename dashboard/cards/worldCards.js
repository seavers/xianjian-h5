// 场景、物件与脚本的卡片
import { DIRECTIONS, getObjectStateName, getTriggerModeName } from '../../js/data/labels.js';
import { describeNpc, describeScene, formatTile } from '../../js/data/world.js';
import { describePurpose, listEntrances, listExits } from '../../js/data/xref.js';
import { loadMgo, loadMgoCount } from '../../js/resources/pal.js';
import { React, html } from '../ui/react.js';
import { Edit, Ref, Value, useLinks, useStatic } from '../ui/links.js';
import { Facts, Section, Sprite, Tag } from '../ui/widgets.js';
import { AnyRef, CardHead, NpcRef, ObjectRef, SceneRef, ScriptRef } from './parts.js';
import { References, ShortList } from './references.js';

// ---- 物件 ----

function getNpcKind(npc) {
  if (npc.isPerson) return '人物';
  return npc.mgoId ? '人物或物品' : '看不见的触发点';
}

// 能从它得到什么、和谁战斗、通往哪里
function Purpose({ purpose }) {
  const { items, teams, scenes, money = [], stores = [], isBuying = false, magics = [], changes = [] } = purpose;
  return html`<${Facts} items=${[
    ['能得到', items.length > 0 && html`<${ShortList} items=${items} isInline=${true} render=${(itemId) => html`<${ObjectRef} key=${itemId} kind="item" id=${itemId} />`} />`, { wide: true }],
    ['金钱', money.length > 0 && money.map((amount) => `${amount} 文`).join('、')],
    ['买卖', (stores.length > 0 || isBuying) && html`<span class="row">${stores.map((storeId) => html`<${AnyRef} key=${storeId} kind="store" id=${storeId} />`)}${isBuying && '收购物品'}</span>`],
    ['能学会', magics.length > 0 && html`<${ShortList} items=${magics} isInline=${true} render=${(magicId) => html`<${ObjectRef} key=${magicId} kind="magic" id=${magicId} />`} />`, { wide: true }],
    ['会战斗', teams.length > 0 && html`<${ShortList} items=${teams} isInline=${true} render=${(teamId) => html`<${AnyRef} key=${teamId} kind="team" id=${teamId} />`} />`, { wide: true }],
    ['改变谁的状态', changes.length > 0 && html`<${ShortList} items=${changes} isInline=${true} render=${(npcId) => html`<${NpcRef} key=${npcId} id=${npcId} />`} />`, { wide: true }],
    ['通往', scenes.length > 0 && html`<${ShortList} items=${scenes} isInline=${true} render=${(sceneId) => html`<${SceneRef} key=${sceneId} id=${sceneId} />`} />`, { wide: true }]
  ]} />`;
}

const hasPurpose = ({ isBuying = false, items, teams, scenes = [], money = [], stores = [], magics = [], changes = [] }) =>
  isBuying || [items, teams, scenes, money, stores, magics, changes].some((list) => list.length > 0);

export function NpcCard({ id }) {
  const purpose = useStatic(() => describePurpose(id), [id]);
  const npc = useLinks().useData(() => describeNpc(id), [id]);
  if (!npc) return html`<p class="empty">没有编号为 #${id} 的物件</p>`;
  return html`
    <${CardHead} kind="物件" id=${id} name=${purpose.speaker || getNpcKind(npc)}
      picture=${npc.mgoId > 0 && html`<${Sprite} width=${88} height=${88} imageKey=${`${npc.mgoId}-${npc.frame}`} image=${() => loadMgo(npc.mgoId, npc.frame)} />`}>
      <div class="row">
        <${Tag} tone=${npc.isVisible ? 'good' : undefined}>${npc.nouse !== 0 ? `消失中，还剩 ${Math.abs(npc.nouse)} 帧` : html`<${Value} k=${`npc ${id} state`}>${getObjectStateName(npc.state)}</${Value}>`}</${Tag}>
        ${npc.trigScr > 0 && html`<${Tag}><${Value} k=${`npc ${id} trigMode`}>${getTriggerModeName(npc.trigMode)}</${Value}></${Tag}>`}
      </div>
      ${purpose.speaker && html`<p class="dim">${getNpcKind(npc)}，称呼取自它的对白</p>`}
    </${CardHead}>
    <${Section} title="资料">
      <${Facts} items=${[
        ['所在场景', npc.sceneId > 0 && html`<${SceneRef} id=${npc.sceneId} />`],
        ['格子', formatTile(npc.tile)], ['地图像素坐标', `${npc.x}, ${npc.y}`], ['图层', npc.layer > 0x7FFF ? npc.layer - 0x10000 : npc.layer],
        ['触发脚本', html`${npc.trigScr > 0 ? html`<${ScriptRef} id=${npc.trigScr} />` : '无'} <${Edit} keys=${[`npc ${id} trigScr`]} />`],
        ['自动脚本', npc.autoScr > 0 ? html`<${ScriptRef} id=${npc.autoScr} />` : '无'],
        ['朝向', npc.frameWalkCount > 0 && DIRECTIONS[npc.dir]],
        ['造型', npc.mgoId > 0 && `mgo.mkf #${npc.mgoId}，第 ${npc.frame} / ${loadMgoCount(npc.mgoId)} 帧`]
      ]} />
    </${Section}>
    ${hasPurpose(purpose) && html`<${Section} title="它的触发脚本"><${Purpose} purpose=${purpose} /></${Section}>`}
    <${References} kind="npc" id=${id} />
  `;
}

// ---- 场景 ----

const SCENE_CODES = [0x59]; // 换场景的指令已经列在出入口里

function Passages({ title, passages }) {
  return passages.length > 0 && html`<${Section} title=${title} count=${passages.length}>
    <${ShortList} items=${passages} count=${10} render=${({ sceneId, scriptId, owner, landing }) => html`
      <div key=${`${sceneId} ${scriptId} ${owner.kind}${owner.id}`} class="row"><${SceneRef} id=${sceneId} /><span class="dim">经 <${AnyRef} kind=${owner.kind} id=${owner.id} />，脚本 <${ScriptRef} id=${scriptId} />${landing && `，落在 ${formatTile(landing)}`}</span></div>`} />
  </${Section}>`;
}

// 这个场景里的物件合起来：能得到的物品、会遇到的敌队
const collect = (objectIds, key) => [...new Set(objectIds.flatMap((objectId) => describePurpose(objectId)[key]))];

export function SceneCard({ id }) {
  return describeScene(id) ? html`<${SceneDetails} id=${id} />` : html`<p class="empty">没有编号为 #${id} 的场景</p>`;
}

function SceneDetails({ id }) {
  const { useData, formatScene } = useLinks();
  const scene = useData(() => {
    const info = describeScene(id);
    return { ...info, objects: info.objectIds.map(describeNpc).filter(Boolean).map(({ id: objectId, isPerson, isVisible, mgoId, frame, trigScr }) => ({ id: objectId, isPerson, isVisible, mgoId, frame, trigScr })) };
  }, [id]);
  const { objectIds } = scene;
  const { exits, entrances, goods } = useStatic(() => ({
    exits: listExits(id), entrances: listEntrances(id), goods: { items: collect(objectIds, 'items'), stores: collect(objectIds, 'stores'), magics: collect(objectIds, 'magics'), teams: collect(objectIds, 'teams'), scenes: [] }
  }), [id, objectIds.length]);
  const people = scene.objects.filter(({ isPerson }) => isPerson);
  const others = scene.objects.filter(({ isPerson }) => !isPerson);
  const list = (objects) => html`<div class="row">${objects.map((object) => html`<${Ref} key=${object.id} kind="npc" id=${object.id} title=${object.isVisible ? '' : '现在看不见'}>#${object.id}</${Ref}>`)}</div>`;
  return html`
    <${CardHead} kind="场景" id=${id} name=${formatScene(id)} />
    <${Section} title="资料">
      <${Facts} items=${[
        ['地图', `#${scene.mapId}`],
        ['进入时执行', html`${scene.enterScript > 0 ? html`<${ScriptRef} id=${scene.enterScript} />` : '无'} <${Edit} keys=${[`scene ${id} enterScriptId`]} />`],
        ['传送离开时执行', html`${scene.exitScript > 0 ? html`<${ScriptRef} id=${scene.exitScript} />` : '无'} <${Edit} keys=${[`scene ${id} exitScriptId`]} />`]
      ]} />
    </${Section}>
    <${Section} title="人物" count=${people.length}>
      <div class="row">${people.map((npc) => html`
        <span key=${npc.id} class="row-tight" style=${{ opacity: npc.isVisible ? 1 : 0.5 }}>
          <${Sprite} width=${36} imageKey=${`${npc.mgoId}-${npc.frame}`} image=${() => loadMgo(npc.mgoId, npc.frame)} /><${NpcRef} id=${npc.id} />
        </span>`)}</div>
    </${Section}>
    <${Section} title="物品、机关与触发点" count=${others.length}>${list(others)}</${Section}>
    <${Passages} title="出口" passages=${exits} />
    <${Passages} title="从哪里来" passages=${entrances} />
    ${hasPurpose(goods) && html`<${Section} title="这里有什么"><${Purpose} purpose=${goods} /></${Section}>`}
    <${References} kind="scene" id=${id} except=${SCENE_CODES} />
  `;
}
