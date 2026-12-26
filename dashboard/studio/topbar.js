// 顶栏：现在处于什么状态，以及控制游戏运行的按钮
import { SPEEDS, game } from '../../js/debug/index.js';
import { formatTile } from '../../js/data/world.js';
import { React, html } from '../ui/react.js';
import { Button, Facts, NumberForm, Popover } from '../ui/widgets.js';
import { formatScene, usePlaces } from '../places.js';
import { ChangesPanel } from './changesPanel.js';
import { Search } from './search.js';
import { SnapshotPanel } from './snapshotPanel.js';
import { runCommand, useGame } from './useGame.js';

const { useEffect, useState } = React;

function describeMode(state, live) {
  if (live.debug.isPaused) return `停住：${live.debug.stoppedAt.reason}`;
  if (live.debug.waitingFor) return '即将停下…';
  if (state.currentMode === 'startup') return '标题页';
  if (live.battle) return live.battle.field.phase === 'select' ? '战斗：选择指令' : '战斗：行动中';
  if (state.uiMode === 'talk') return '对话';
  if (state.uiMode === 'menu') return '菜单';
  return live.script.active ? '剧情执行中' : '自由行走';
}

function Status() {
  usePlaces(); // 改了地点名字后要重画
  const { mode, isStopped, sceneId, tile } = useGame((state, live) => ({
    mode: describeMode(state, live), isStopped: live.debug.isPaused,
    sceneId: state.currentMode === 'startup' ? 0 : state.sceneId, tile: { x: state.mx, y: state.my, half: state.mhalf }
  }));
  return html`
    <span class=${`tag ${isStopped ? 'is-bad' : 'is-gold'}`}>${mode}</span>
    ${sceneId > 0 && html`<span class="nowrap">${formatScene(sceneId)} <span class="dim">(${formatTile(tile)})</span></span>`}
  `;
}

const STEPS = [['instruction', '指令', '执行一条剧情指令后停下'], ['action', '行动', '战斗中执行一次行动后停下'], ['frame', '帧', '走一帧后停下']];

export function RunControls() {
  const { isPaused, canAbort, canPause } = useGame((state, live) => ({
    isPaused: live.debug.isPaused || live.debug.waitingFor !== null, canPause: state.currentMode !== 'startup',
    canAbort: live.debug.stoppedAt?.kind === 'instruction'
  }));
  return html`
    <div class="row-tight">
      ${isPaused
        ? html`<${Button} tone="primary" onClick=${() => runCommand('resume')}>继续</${Button}>`
        : html`<${Button} disabled=${!canPause} title="停在下一条指令、下一帧或下一次行动之前" onClick=${() => runCommand('pause')}>暂停</${Button}>`}
      <span class="dim nowrap is-optional">单步</span>
      ${STEPS.map(([kind, label, title]) => html`
        <${Button} key=${kind} title=${title} disabled=${!canPause} onClick=${() => runCommand('step', { kind })}>${label}</${Button}>`)}
      ${canAbort && html`<${Button} tone="danger" title="放弃正在执行的脚本，下次触发时从头执行" onClick=${() => runCommand('abortScript', {}, '已中断脚本')}>中断脚本</${Button}>`}
    </div>
  `;
}

function SpeedSelect() {
  const speed = useGame((_state, live) => live.speed);
  return html`
    <label class="row-tight" title="速度"><span class="dim nowrap is-optional">速度</span>
      <select class="input" value=${speed} onChange=${(ev) => { runCommand('setSpeed', { speed: Number(ev.target.value) }); ev.target.blur(); }}>
        ${SPEEDS.map((value) => html`<option key=${value} value=${value}>${value}×</option>`)}
      </select>
    </label>
  `;
}

function SavePanel({ close }) {
  const [slots, setSlots] = useState([]);
  const reason = useGame(() => game.whyNot('loadGame'));
  const refresh = () => { game.listSaves().then(setSlots); };
  useEffect(refresh, []);
  const load = async (slot) => { if (await runCommand('loadGame', { slot }, `已读取存档 #${slot}`)) close(); };
  const save = async (name, args) => { if (await runCommand(name, args, ({ slot }) => `已保存到存档 #${slot}`)) refresh(); };
  return html`
    <div class="stack">
      ${reason && html`<p class="note">${reason}</p>`}
      <div>
        <div class="dim">点编号读取</div>
        <div class="row">
          ${slots.map(({ slot, isLocal }) => html`
            <${Button} key=${slot} disabled=${reason !== null} title=${isLocal ? '保存在本机' : '仓库自带'} onClick=${() => load(slot)}>#${slot}${isLocal ? '' : ' 自带'}</${Button}>`)}
        </div>
      </div>
      <${NumberForm} label="存到编号" submit="保存" min=${1} onSubmit=${(slot) => save('saveGame', { slot })} />
      <${Button} disabled=${reason !== null} onClick=${() => save('saveNewGame')}>存到新编号</${Button}>
    </div>
  `;
}

function PerformancePanel() {
  const { frameTime, draws, files, images } = useGame((_state, live) => live.performance);
  return html`<${Facts} items=${[
    ['一帧计算耗时', frameTime < 0 ? '—' : `${frameTime} 毫秒`], ['画面重画', `${draws.screen} 次`], ['其中场景重画', `${draws.scene} 次`],
    ['已载入资源包', `${files} 个`], ['已解码图片与地图', `${images} 份`]
  ]} />`;
}

export function Topbar({ onClose }) {
  return html`
    <${Status} />
    <${Search} />
    <${RunControls} />
    <${SpeedSelect} />
    <${ChangesPanel} />
    <${Popover} label="快照">${(close) => html`<${SnapshotPanel} close=${close} />`}</${Popover}>
    <${Popover} label="存档">${(close) => html`<${SavePanel} close=${close} />`}</${Popover}>
    <${Popover} label="性能"><${PerformancePanel} /></${Popover}>
    <a class="btn" href="library.html" target="pal-library">资料库</a>
    ${onClose && html`<${Button} title="收起工作台，接着玩。修改与断点仍然有效" onClick=${onClose}>返回游玩</${Button}>`}
  `;
}
