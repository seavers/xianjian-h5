// 各种卡片共用的零件：标题、对象链接、带来源的数值
import { ELEMENTS, STATUSES, getStatName } from '../../js/data/labels.js';
import { describeInstruction } from '../../js/data/instructions.js';
import { getObjectName, getRoleName } from '../../js/data/objects.js';
import { getStoreName } from '../../js/data/stores.js';
import { describePurpose } from '../../js/data/xref.js';
import { state } from '../../js/engine/state.js';
import { playSound } from '../../js/resources/sound.js';
import { React, html } from '../ui/react.js';
import { Edit, Ref, Value, useLinks, useStatic } from '../ui/links.js';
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

// 原版数据表里的一项，k 为它的键（见 js/data/tables.js）；脚本与对象本身是链接，后面跟一支修改用的笔
export const DataValue = ({ k, children }) => html`<${Value} k=${`data ${k}`}>${children}</${Value}>`;
export const DataScript = ({ k, id }) => html`<${ScriptRef} id=${id} /> <${Edit} keys=${[`data ${k}`]} />`;

// 物件：原版没有名字，用对白里推测出的称呼
export function NpcRef({ id, children }) {
  const speaker = useStatic(() => describePurpose(id).speaker, [id]);
  return html`<${Ref} kind="npc" id=${id}>${children ?? `${speaker || '物件'} #${id}`}</${Ref}>`;
}

export function SceneRef({ id }) {
  const { formatScene } = useLinks();
  return html`<${Ref} kind="scene" id=${id}>${formatScene(id)}</${Ref}>`;
}

// 指向任意对象的链接，名字按种类取
export function AnyRef({ kind, id }) {
  switch (kind) {
    case 'npc': return html`<${NpcRef} id=${id} />`;
    case 'scene': return html`<${SceneRef} id=${id} />`;
    case 'script': return html`<${ScriptRef} id=${id} />`;
    case 'role': return html`<${Ref} kind="role" id=${id}>${getRoleName(id)}</${Ref}>`;
    case 'team': return html`<${Ref} kind="team" id=${id}>敌队 #${id}</${Ref}>`;
    case 'store': return html`<${Ref} kind="store" id=${id}>${getStoreName(id)}</${Ref}>`;
    default: return html`<${ObjectRef} kind=${kind} id=${id} />`;
  }
}

// 一条指令的说明，其中提到的对象都可以点开
export function InstructionText({ script }) {
  return html`<span>${describeInstruction(script).map((part, i) => {
    if (typeof part === 'string') return part;
    const isNamed = part.kind === 'npc' || part.kind === 'scene';
    return isNamed ? html`<${AnyRef} key=${i} kind=${part.kind} id=${part.id} />` : html`<${Ref} key=${i} kind=${part.kind} id=${part.id}>${part.text}</${Ref}>`;
  })}</span>`;
}

export const InstructionLine = ({ id }) => html`<${InstructionText} script=${state.scripts[id]} />`;

// 试听一个音效
export const SoundButton = ({ id, children }) => html`<${Button} title="试听" onClick=${() => playSound(id)}>♪ ${children} <span class="dim">#${id}</span></${Button}>`;

export const signed = (value) => (value > 0 ? `+${value}` : String(value));

// 五项属性在 js/debug/values.js 里的键；抗性不能盯住
export const STAT_KEYS = { 17: 'attackStrength', 18: 'magicStrength', 19: 'defense', 20: 'dexterity', 21: 'fleeRate' };

// 一项属性：合计与它的来源
export function StatRow({ stat, roleIndex }) {
  const { statId, total, base, bonuses } = stat;
  return html`
    <tr>
      <td class="nowrap">${getStatName(statId)}</td>
      <td class="num"><b>${STAT_KEYS[statId] ? html`<${Value} k=${`role ${roleIndex} ${STAT_KEYS[statId]}`}>${total}</${Value}>` : total}</b></td>
      <td><span class="breakdown">基础 ${base}
        ${bonuses.map(({ value, itemId }, i) => html`<span key=${i}>${value > 0 ? '＋' : '－'} ${Math.abs(value)} ${itemId ? html`<${ObjectRef} kind="item" id=${itemId} />` : '战斗中临时'}</span>`)}
      </span></td>
    </tr>
  `;
}

// 当前值与上限；k、maxK 为它们的键，没有时不能点
export const Meter = ({ label, value, max, tone, k, maxK }) => html`
  <div class="meter"><span class="dim">${label}</span><${Bar} value=${value} max=${max} tone=${tone} />
    <span>${k ? html`<${Value} k=${k}>${value}</${Value}>` : value} / ${maxK ? html`<${Value} k=${maxK}>${max}</${Value}>` : max}</span></div>
`;

// 角色的体力、真气与经验
export const RoleMeters = ({ role, index }) => html`
  <${Meter} label="体力" value=${role.hp} max=${role.maxHp} k=${`role ${index} hp`} maxK=${`role ${index} maxHp`} />
  <${Meter} label="真气" value=${role.mp} max=${role.maxMp} tone="mana" k=${`role ${index} mp`} maxK=${`role ${index} maxMp`} />
  ${role.nextExp > 0 && html`<${Meter} label="经验" value=${role.exp} max=${role.nextExp} tone="exp" k=${`role ${index} exp`} />`}
`;

// 敌人的五灵抗性：伤害乘以 (10 - 抗性) / 5
export const Elements = ({ values, configId }) => html`
  <div class="row">${ELEMENTS.map((name, i) => html`<${Tag} key=${name} tone=${values[i] > 5 ? 'bad' : values[i] < 5 ? 'good' : undefined}><${DataValue} k=${`enemy ${configId} resist${i}`}>${name} ${values[i]}</${DataValue}></${Tag}>`)}</div>
`;

export const Conditions = ({ statuses, poisons }) => html`
  <div class="row">
    ${statuses.map(({ id, rounds }) => html`<${Tag} key=${`s${id}`} tone=${id < 4 ? 'bad' : 'good'}>${STATUSES[id] ?? `状态 ${id}`} ${rounds} 回合</${Tag}>`)}
    ${poisons.map((id) => html`<${Tag} key=${`p${id}`} tone="bad"><${ObjectRef} kind="poison" id=${id} /></${Tag}>`)}
  </div>
`;
