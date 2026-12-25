// 快照：存下此刻，随时回来，或看看两个时刻之间变了什么
import { describeKey, formatChange, game } from '../../js/debug/index.js';
import { AnyRef } from '../cards/parts.js';
import { React, html } from '../ui/react.js';
import { Button, Check, blurInput } from '../ui/widgets.js';
import { formatScene } from '../places.js';
import { getStudio, setStudio, useStudio } from './store.js';
import { runCommand, useGame } from './useGame.js';

const { useEffect, useState } = React;

const MAX_LISTED = 200;
const formatTime = (time) => new Date(time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const formatName = ({ id, name, isAuto }) => name || `${isAuto ? '自动' : '快照'} #${id}`;

// 列表变化后各处一起刷新：面板可能正开着，自动快照也会改动它
const useSnapshots = () => {
  const [snapshots, setSnapshots] = useState([]);
  useEffect(() => {
    const refresh = () => { game.listSnapshots().then(setSnapshots); };
    refresh();
    return game.on('command', ({ name }) => { if (name.endsWith('Snapshot')) refresh(); });
  }, []);
  return snapshots;
};

const NOW = 'now';

// 从 from 到另一份快照或现在，变了什么
function Comparison({ from, snapshots, onClose }) {
  const [to, setTo] = useState(NOW);
  const [changes, setChanges] = useState([]);
  useEffect(() => {
    let isStale = false;
    game.compareSnapshots(from.id, to === NOW ? null : Number(to)).then((found) => { if (!isStale) setChanges(found); });
    return () => { isStale = true; };
  }, [from, to]);
  return html`
    <div class="note row">从“${formatName(from)}”到
      <select class="input" value=${to} onChange=${(ev) => setTo(ev.target.value)}>
        <option value=${NOW}>现在</option>
        ${snapshots.filter(({ id }) => id !== from.id).map((snapshot) => html`<option key=${snapshot.id} value=${snapshot.id}>${formatName(snapshot)}</option>`)}
      </select>${changes.length > 0 ? `${changes.length} 处不同` : '没有不同'}<span class="grow"></span><${Button} onClick=${onClose}>收起</${Button}></div>
    <div class="comparison">
      ${changes.slice(0, MAX_LISTED).map((change) => {
        const { owner, label } = describeKey(change.key);
        return html`<div key=${change.key} class="log-line">${owner && html`<${AnyRef} ...${owner} />`}<span><span class="dim">${label}</span> ${formatChange(change)}</span></div>`;
      })}
      ${changes.length > MAX_LISTED && html`<p class="dim">还有 ${changes.length - MAX_LISTED} 处没有列出</p>`}
    </div>
  `;
}

// 点名字可以改名；改过名的不再当作自动快照清理
function SnapshotName({ snapshot }) {
  const [text, setText] = useState(null);
  if (text === null) {
    return html`<button type="button" class="value search-title" title="点击改名" onClick=${() => setText(snapshot.name || formatScene(snapshot.sceneId))}>${formatName(snapshot)}</button>`;
  }
  const submit = async (ev) => {
    ev.preventDefault();
    blurInput();
    if (await runCommand('renameSnapshot', { id: snapshot.id, name: text.trim() }, '已改名')) setText(null);
  };
  return html`<form class="row-tight" onSubmit=${submit}>
    <input class="input grow" autoFocus value=${text} onChange=${(ev) => setText(ev.target.value)} /><button class="btn" type="submit">改名</button></form>`;
}

export function SnapshotPanel({ close }) {
  const { autoSnapshot } = useStudio();
  const snapshots = useSnapshots();
  const [name, setName] = useState('');
  const [compared, setCompared] = useState(null); // 正在拿哪一份比较
  const reason = useGame(() => game.whyNot('takeSnapshot'));

  const take = async (ev) => {
    ev.preventDefault();
    blurInput();
    if (await runCommand('takeSnapshot', { name: name.trim() }, '已存快照')) setName('');
  };
  const restore = async (snapshot) => {
    if (await runCommand('restoreSnapshot', { id: snapshot.id }, `已回到“${formatName(snapshot)}”`)) close();
  };

  return html`
    <div class="stack snapshot-panel">
      ${reason && html`<p class="note">${reason}。快照只能在空闲时存取</p>`}
      <form class="row-tight" onSubmit=${take}>
        <input class="input grow" placeholder="给这一刻起个名字（可不填）" value=${name} onChange=${(ev) => setName(ev.target.value)} />
        <button class="btn is-primary" type="submit" disabled=${reason !== null}>存快照</button>
        <${Button} disabled=${reason !== null || snapshots.length === 0} title="回到最新的一份" onClick=${() => restore(snapshots[0])}>倒回</${Button}>
      </form>
      <${Check} checked=${autoSnapshot} onChange=${(value) => setStudio({ autoSnapshot: value })}>进入新场景时自动存一份，只留最近 5 份</${Check}>
      ${compared && html`<${Comparison} key=${compared.id} from=${compared} snapshots=${snapshots} onClose=${() => setCompared(null)} />`}
      <div class="snapshot-list">
        ${snapshots.map((snapshot) => html`
          <div key=${snapshot.id} class="row-tight">
            <div class="grow"><${SnapshotName} snapshot=${snapshot} /><div class="dim">${formatTime(snapshot.time)}，${formatScene(snapshot.sceneId)}</div></div>
            <${Button} disabled=${reason !== null} onClick=${() => restore(snapshot)}>回到</${Button}>
            <${Button} title="与现在或另一份比较" isOn=${compared?.id === snapshot.id} onClick=${() => setCompared(snapshot)}>对比</${Button}>
            <${Button} tone="danger" onClick=${() => { if (compared?.id === snapshot.id) setCompared(null); runCommand('removeSnapshot', { id: snapshot.id }, `已删除“${formatName(snapshot)}”`); }}>删除</${Button}>
          </div>`)}
        ${snapshots.length === 0 && html`<p class="empty">还没有快照</p>`}
      </div>
    </div>
  `;
}

// 进入新场景后，等剧情停下来的第一刻存一份
export function initAutoSnapshot() {
  let isDue = false;
  game.on('scene', () => { isDue = true; });
  game.on('update', () => {
    if (!isDue || !getStudio().autoSnapshot || game.whyNot('takeSnapshot') !== null) return;
    isDue = false;
    runCommand('takeSnapshot', { isAuto: true });
  });
}
