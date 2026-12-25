// 实验：定好对手与方案，在游戏里试打或在后台打很多次；也可以快速准备物品与金钱
import { game } from '../../../js/debug/index.js';
import { getObjectName, listObjects } from '../../../js/data/objects.js';
import { React, html } from '../../ui/react.js';
import { Button, NumberForm, Section, blurInput } from '../../ui/widgets.js';
import { Opponent } from '../lab/opponent.js';
import { Simulation } from '../lab/results.js';
import { SandboxBar } from '../lab/sandbox.js';
import { Schemes } from '../lab/schemes.js';
import { runCommand, useGame } from '../useGame.js';

const { useMemo, useState } = React;

// 输入编号或名字选一个对象
export function ObjectForm({ kind, submit, placeholder, onSubmit, children }) {
  const [text, setText] = useState('');
  const options = useMemo(() => listObjects(kind).map((id) => ({ id, name: getObjectName(id) })), [kind]);
  const query = text.trim();
  const found = options.find(({ id, name }) => query === `${id} ${name}` || query === String(id) || query === name);
  const onFormSubmit = (ev) => {
    ev.preventDefault();
    blurInput();
    if (found) onSubmit(found.id);
  };
  return html`
    <form class="row-tight" onSubmit=${onFormSubmit}>
      <input class="input" style=${{ width: '170px' }} list=${`objects-${kind}`} placeholder=${placeholder} value=${text} onChange=${(ev) => setText(ev.target.value)} />
      <datalist id=${`objects-${kind}`}>${options.map(({ id, name }) => html`<option key=${id} value=${`${id} ${name}`} />`)}</datalist>
      ${children}
      <button class="btn" type="submit" disabled=${!found}>${submit}</button>
    </form>
  `;
}

const MEDICINES = [99, 100, 101];
const MEDICINE_COUNT = 10;
const PLENTY_OF_MONEY = 9999;

function Supplies() {
  const [count, setCount] = useState('1');
  const money = useGame((state) => state.money);
  const obtain = (itemId) =>
    runCommand('obtainItem', { itemId, count: Number(count) || 1 }, (result) => `获得${getObjectName(itemId)}，现有 ${result.count} 个`);
  const obtainMedicines = async () => {
    for (const itemId of MEDICINES) {
      if (!await runCommand('obtainItem', { itemId, count: MEDICINE_COUNT }, `获得${getObjectName(itemId)} × ${MEDICINE_COUNT}`)) return;
    }
  };
  return html`
    <${Section} title="物品与金钱">
      <${ObjectForm} kind="item" submit="获得" placeholder="物品编号或名字" onSubmit=${obtain}>
        <input class="input" type="number" min="1" max="99" title="数量" value=${count} onChange=${(ev) => setCount(ev.target.value)} />
      </${ObjectForm}>
      <div class="row">
        <${NumberForm} label="金钱" submit="改为" placeholder=${String(money)} max=${9999999} onSubmit=${(amount) => runCommand('setMoney', { amount }, `金钱改为 ${amount}`)} />
        <${Button} onClick=${() => runCommand('setMoney', { amount: PLENTY_OF_MONEY }, `金钱改为 ${PLENTY_OF_MONEY}`)}>给 ${PLENTY_OF_MONEY} 文</${Button}>
        <${Button} onClick=${obtainMedicines}>给一批伤药</${Button}>
      </div>
    </${Section}>
  `;
}

export function LabWorkspace() {
  const reason = useGame(() => game.whyNot('startBattle'));
  return html`
    <div>
      <${SandboxBar} />
      <${Opponent} />
      <${Schemes} reason=${reason} />
      <${Simulation} reason=${reason} />
      <${Supplies} />
    </div>
  `;
}
