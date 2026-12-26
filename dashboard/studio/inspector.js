// 检查器：显示选中对象的卡片，以及对它能做什么
import { describeItem, getRoleName } from '../../js/data/objects.js';
import { describeNpc, formatTile } from '../../js/data/world.js';
import { React, html } from '../ui/react.js';
import { ObjectCard } from '../cards/index.js';
import { OBJECT_PAGES, formatRoute } from '../libraryRoute.js';
import { Button, ErrorBoundary } from '../ui/widgets.js';
import { formatScene } from '../places.js';
import { useBreakpoints } from './attention.js';
import { setOpponent } from './lab/experiment.js';
import { getSelection, goBack, openWorkspace, setInspectorSplit, useStudio } from './store.js';
import { runCommand, useGame } from './useGame.js';
import { Value } from './valueMenu.js';

// ---- 对选中对象能做的事 ----

function BreakpointButton({ kind, id, children }) {
  const { has, toggle } = useBreakpoints();
  return html`<${Button} isOn=${has(kind, id)} onClick=${() => toggle(kind, id)}>${children}</${Button}>`;
}

function ItemActions({ id }) {
  const item = describeItem(id);
  const { count, party } = useGame((state) => ({
    count: state.ownItems.filter((itemId) => itemId === id).length,
    party: state.party.map((role) => ({ index: role.index, name: getRoleName(role.index), part: Object.keys(role.equipments ?? {}).find((part) => role.equipments[part] === id) ?? null }))
  }));
  const name = item.name;
  const canUse = item.flags.includes('可使用') && count > 0;
  const isForAll = item.flags.includes('作用于全体');
  return html`
    <span class="dim">行囊里有 <${Value} k=${`item ${id}`}>${count} 个</${Value}></span>
    <${Button} onClick=${() => runCommand('obtainItem', { itemId: id }, (result) => `获得${name}，现有 ${result.count} 个`)}>获得一个</${Button}>
    ${canUse && isForAll && html`<${Button} onClick=${() => runCommand('useItem', { itemId: id }, `使用${name}`)}>使用</${Button}>`}
    ${canUse && !isForAll && party.map((role) => html`
      <${Button} key=${role.index} onClick=${() => runCommand('useItem', { itemId: id, roleIndex: role.index }, `对${role.name}使用${name}`)}>给${role.name}用</${Button}>`)}
    ${item.equip && party.filter((role) => role.part !== null).map((role) => html`
      <${Button} key=${`off${role.index}`} onClick=${() => runCommand('unequipItem', { roleIndex: role.index, part: Number(role.part) }, `${role.name}卸下${name}`)}>从${role.name}身上卸下</${Button}>`)}
    ${item.equip && count > 0 && party.filter((role) => item.equip.roles.includes(role.index)).map((role) => html`
      <${Button} key=${`on${role.index}`} onClick=${() => runCommand('equipItem', { itemId: id, roleIndex: role.index }, `${role.name}装备${name}`)}>${role.name}装备</${Button}>`)}
  `;
}

function NpcActions({ id }) {
  const sceneId = useGame(() => describeNpc(id)?.sceneId ?? 0);
  const followed = useGame((_state, live) => live.journal.getFollowed());
  if (!sceneId) return null;
  const isFollowed = followed.includes(id);
  return html`
    <${Button} onClick=${() => runCommand('visitObject', { id }, ({ position }) => `已到 #${id} 旁边（${formatTile(position)}）`)}>去它那里</${Button}>
    <${Button} isOn=${isFollowed} title="在“剧情”里记录它的自动脚本"
      onClick=${() => runCommand('followObjects', { ids: isFollowed ? followed.filter((other) => other !== id) : [...followed, id] })}>${isFollowed ? '正在记录自动脚本' : '记录自动脚本'}</${Button}>
    <${BreakpointButton} kind="npc" id=${id}>触发时停下</${BreakpointButton}>
  `;
}

const SceneActions = ({ id }) => html`
  <${Button} onClick=${() => runCommand('teleport', { sceneId: id }, ({ position }) => `已到${formatScene(id)}（${formatTile(position)}）`)}>传送到这里</${Button}>
  <${BreakpointButton} kind="scene" id=${id}>进入时停下</${BreakpointButton}>
`;

const TeamActions = ({ id }) => html`
  <${Button} title="到“实验”里和它试打" onClick=${() => { setOpponent(id); openWorkspace('lab'); }}>拿它做实验</${Button}>
  <${BreakpointButton} kind="battle" id=${id}>开战时停下</${BreakpointButton}>
`;

const ACTIONS = { item: ItemActions, npc: NpcActions, scene: SceneActions, team: TeamActions };

export function Inspector() {
  const { history, position, isInspectorSplit } = useStudio();
  const selection = getSelection();
  const route = selection && OBJECT_PAGES[selection.kind];
  const Actions = selection && ACTIONS[selection.kind];
  return html`
    <div class="panel-head">
      ${isInspectorSplit && html`<h2>检查器</h2>`}
      <${Button} title="上一个" disabled=${position <= 0} onClick=${() => goBack(1)}>←</${Button}>
      <${Button} title="下一个" disabled=${position >= history.length - 1} onClick=${() => goBack(-1)}>→</${Button}>
      <span class="grow"></span>
      ${route && html`<a class="btn is-plain" href=${`library.html${formatRoute(...route, selection.id)}`} target="pal-library">在资料库打开</a>`}
      <${Button} title=${isInspectorSplit ? '并入左边的标签，给游戏画面让出位置' : '单独占右边一栏，点列表时两边一起看'}
        onClick=${() => setInspectorSplit(!isInspectorSplit)}>${isInspectorSplit ? '合并' : '分离'}</${Button}>
    </div>
    <div class="inspector-body" key=${selection ? `${selection.kind} ${selection.id}` : ''}>
      ${selection ? html`
        <${ErrorBoundary} resetKey=${`${selection.kind} ${selection.id}`}><${ObjectCard} kind=${selection.kind} id=${selection.id} /></${ErrorBoundary}>
        ${Actions && html`<div class="row" style=${{ marginTop: '16px' }}><${Actions} key=${selection.id} id=${selection.id} /></div>`}
      ` : html`<p class="empty">点画面里的主角和人物、列表里的物件，或任何蓝色的名字，这里会显示它的详细情况</p>`}
    </div>
  `;
}
