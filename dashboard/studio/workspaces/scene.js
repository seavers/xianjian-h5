// 现场：当前场景的情况，以及场景里的每一个物件
import { DIRECTIONS, getObjectStateName, getTriggerModeName } from '../../../js/data/labels.js';
import { describeNpc, describeScene, formatTile } from '../../../js/data/world.js';
import { loadMgo } from '../../../js/resources/pal.js';
import { React, html } from '../../ui/react.js';
import { Ref, useStatic } from '../../ui/links.js';
import { Check, Facts, Section, Sprite, Tag } from '../../ui/widgets.js';
import { describePurpose } from '../../../js/data/xref.js';
import { getObjectName } from '../../../js/data/objects.js';
import { matchesFilter } from '../overlay.js';
import { formatScene, getSceneName, usePlaces } from '../../places.js';
import { isSelected, openObject, setStudio, useStudio } from '../store.js';
import { runCommand, useGame } from '../useGame.js';

function SceneFacts() {
  usePlaces();
  const info = useGame((state) => ({
    scene: describeScene(state.sceneId), paletteId: state.paletteId, isNight: !!state.fNightPalette, tile: { x: state.mx, y: state.my, half: state.mhalf },
    pixel: `${state.mapX}, ${state.mapY}`, dir: (state.party[0] ?? state.roles[0]).dir ?? 0, music: state.wNumMusic, battleMusic: state.wNumBattleMusic,
    battlefieldId: state.battlefieldId, range: [state.startEventId + 1, state.endEventId], followers: state.followers.length, chaseRange: state.chaseRange, chaseTime: state.chasespeedChangeCycles
  }));
  if (!info.scene) return html`<p class="empty">还没有进入场景</p>`;
  const { scene, tile } = info;
  const chase = { 0: '驱魔香：敌人不追赶', 3: '十里香：敌人追得更远' }[info.chaseRange];
  const name = getSceneName(scene.id);
  return html`<${Facts} items=${[
    ['场景', html`<${Ref} kind="scene" id=${scene.id}>#${scene.id}${name && ` ${name}`}</${Ref}>`],
    ['地图', `#${scene.mapId}`],
    ['主角所在格子', formatTile(tile)],
    ['地图像素坐标', info.pixel],
    ['朝向', DIRECTIONS[info.dir]],
    ['调色板', `#${info.paletteId}${info.isNight ? '（夜晚）' : ''}`],
    ['进入脚本', scene.enterScript > 0 ? html`<${Ref} kind="script" id=${scene.enterScript}>#${scene.enterScript}</${Ref}>` : '无'],
    ['离开脚本', scene.exitScript > 0 ? html`<${Ref} kind="script" id=${scene.exitScript}>#${scene.exitScript}</${Ref}>` : '无'],
    ['物件编号', `${info.range[0]}～${info.range[1]}`],
    ['音乐', `场景 #${info.music}，战斗 #${info.battleMusic}`],
    ['战斗背景', `#${info.battlefieldId}`],
    ['跟随者', info.followers > 0 && `${info.followers} 人`],
    ['遇敌', chase && `${chase}，剩余 ${info.chaseTime} 帧`]
  ]} />`;
}

const FILTERS = [['onlyPeople', '只看人物'], ['onlyVisible', '只看已出现'], ['onlyTriggers', '只看能触发']];

export function OverlayOptions({ keys }) {
  const { overlay } = useStudio();
  return keys.map(([key, label]) => html`
    <${Check} key=${key} checked=${overlay[key]} onChange=${(value) => setStudio({ overlay: { ...overlay, [key]: value } })}>${label}</${Check}>`);
}

// 表格里的一句话：是谁，或者碰它会发生什么
function PurposeText({ id }) {
  const { speaker, items, teams, scenes } = useStatic(() => describePurpose(id), [id]);
  const effects = [
    items.length > 0 && `得到${getObjectName(items[0])}${items.length > 1 ? `等 ${items.length} 种` : ''}`,
    teams.length > 0 && `战斗：敌队 #${teams[0]}`, scenes.length > 0 && `通往${formatScene(scenes[0])}${scenes.length > 1 ? `等 ${scenes.length} 处` : ''}`
  ].filter(Boolean);
  return html`<span>${speaker}${speaker && effects.length > 0 && html`<span class="dim">，</span>`}<span class="dim">${effects.join('，')}</span></span>`;
}

function ObjectTable() {
  const { overlay } = useStudio();
  const objects = useGame((state) => {
    if (state.currentMode === 'startup') return [];
    return (describeScene(state.sceneId)?.objectIds ?? []).map(describeNpc).filter(Boolean).map((npc) => ({
      ...npc, distance: Math.round((Math.abs(npc.x - state.mapX) + Math.abs(npc.y - state.mapY) * 2) / 32)
    }));
  });
  const followed = useGame((_state, live) => live.journal.getFollowed());
  const shown = objects.filter((npc) => matchesFilter(npc, overlay));
  const modes = [...new Set(objects.filter(({ trigScr }) => trigScr > 0).map(({ trigMode }) => trigMode))].sort((a, b) => a - b);
  const toggle = (id) => runCommand('followObjects', { ids: followed.includes(id) ? followed.filter((other) => other !== id) : [...followed, id] });

  return html`
    <${Section} title="物件" count=${`${shown.length} / ${objects.length}`} actions=${html`<${OverlayOptions} keys=${FILTERS} />`}>
      ${modes.length > 0 && html`<div class="row">${modes.map((mode) => html`
        <${Tag} key=${mode}>${getTriggerModeName(mode)} ${objects.filter((npc) => npc.trigScr > 0 && npc.trigMode === mode).length}</${Tag}>`)}</div>`}
      <table class="table">
        <thead><tr><th>物件</th><th>是谁／做什么</th><th>状态</th><th>触发</th><th>格子</th><th class="num">距离</th><th title="NPC 的自动脚本每帧都在执行，默认不记录">自动脚本</th></tr></thead>
        <tbody>
          ${shown.map((npc) => html`
            <tr key=${npc.id} class=${`is-link ${isSelected('npc', npc.id) ? 'is-on' : ''}`} onClick=${() => openObject('npc', npc.id)}>
              <td><span class="row-tight">
                <${Sprite} width=${32} imageKey=${`${npc.mgoId}-${npc.frame}`} image=${() => (npc.mgoId ? loadMgo(npc.mgoId, npc.frame) : null)} />
                <span>#${npc.id}</span></span></td>
              <td><${PurposeText} id=${npc.id} /></td>
              <td class=${npc.isVisible ? 'nowrap' : 'nowrap dim'}>${npc.nouse !== 0 ? `消失中（${Math.abs(npc.nouse)} 帧）` : getObjectStateName(npc.state)}</td>
              <td class="nowrap">${npc.trigScr > 0 ? getTriggerModeName(npc.trigMode) : html`<span class="dim">无脚本</span>`}</td>
              <td class="nowrap">${formatTile(npc.tile)}</td>
              <td class="num">${npc.distance}</td>
              <td onClick=${(ev) => ev.stopPropagation()}>${npc.autoScr > 0 && html`<${Check} checked=${followed.includes(npc.id)} onChange=${() => toggle(npc.id)}>记录</${Check}>`}</td>
            </tr>
          `)}
        </tbody>
      </table>
      ${shown.length === 0 && html`<p class="empty">${objects.length ? '没有符合筛选条件的物件' : '这个场景没有物件'}</p>`}
    </${Section}>
  `;
}

export const SceneWorkspace = () => html`<div><${Section} title="场景"><${SceneFacts} /></${Section}><${ObjectTable} /></div>`;
