// 各种卡片共用的零件：标题、对象链接、带来源的数值
import { ELEMENTS, STATUSES, getStatName } from '../../js/data/labels.js';
import { getObjectName } from '../../js/data/objects.js';
import { playSound } from '../../js/resources/sound.js';
import { React, html } from '../ui/react.js';
import { Ref } from '../ui/links.js';
import { Bar, Button, Tag } from '../ui/widgets.js';

export const CardHead = ({ kind, id, name, picture, children }) => html`
  <header class="card-head">
    ${picture}
    <div class="grow">
      <div class="card-kind">${kind} #${id}</div>
      <h2>${name}</h2>
      ${children}
    </div>
  </header>
`;

export const ObjectRef = ({ kind, id }) => html`<${Ref} kind=${kind} id=${id}>${getObjectName(id)}</${Ref}>`;
export const ScriptRef = ({ id }) => (id > 0 ? html`<${Ref} kind="script" id=${id}>#${id}</${Ref}>` : null);

// 试听一个音效
export const SoundButton = ({ id, children }) => html`<${Button} title="试听" onClick=${() => playSound(id)}>♪ ${children} <span class="dim">#${id}</span></${Button}>`;

export const signed = (value) => (value > 0 ? `+${value}` : String(value));

// 一项属性：合计与它的来源
export function StatRow({ stat }) {
  const { statId, total, base, bonuses } = stat;
  return html`
    <tr>
      <td class="nowrap">${getStatName(statId)}</td>
      <td class="num"><b>${total}</b></td>
      <td><span class="breakdown">基础 ${base}
        ${bonuses.map(({ value, itemId }, i) => html`<span key=${i}>${value > 0 ? '＋' : '－'} ${Math.abs(value)} ${itemId ? html`<${ObjectRef} kind="item" id=${itemId} />` : '战斗中临时'}</span>`)}
      </span></td>
    </tr>
  `;
}

// 当前值与上限
export const Meter = ({ label, value, max, tone }) => html`
  <div class="meter"><span class="dim">${label}</span><${Bar} value=${value} max=${max} tone=${tone} /><span>${value} / ${max}</span></div>
`;

// 敌人的五灵抗性：伤害乘以 (10 - 抗性) / 5
export const Elements = ({ values }) => html`
  <div class="row">${ELEMENTS.map((name, i) => html`<${Tag} key=${name} tone=${values[i] > 5 ? 'bad' : values[i] < 5 ? 'good' : undefined}>${name} ${values[i]}</${Tag}>`)}</div>
`;

export const Conditions = ({ statuses, poisons }) => html`
  <div class="row">
    ${statuses.map(({ id, rounds }) => html`<${Tag} key=${`s${id}`} tone=${id < 4 ? 'bad' : 'good'}>${STATUSES[id] ?? `状态 ${id}`} ${rounds} 回合</${Tag}>`)}
    ${poisons.map((id) => html`<${Tag} key=${`p${id}`} tone="bad"><${ObjectRef} kind="poison" id=${id} /></${Tag}>`)}
  </div>
`;
