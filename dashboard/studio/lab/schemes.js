// 方案：每个人怎么打，开战前改动什么。最多三个，并排比较
import { ROLE_FIELDS, describeKey, formatValue, game, getSetupEditor } from '../../../js/debug/index.js';
import { ROLE_COUNT, describeEnemy, describeItem, describeMagic, getObjectName, getRoleName, listObjects } from '../../../js/data/objects.js';
import { listTableFields } from '../../../js/data/tables.js';
import { loadEnemyTeam } from '../../../js/battle/battleData.js';
import { isAttackMagic } from '../../../js/rules/battleRules.js';
import { React, html } from '../../ui/react.js';
import { Button, Section } from '../../ui/widgets.js';
import { runCommand, useGame } from '../useGame.js';
import { ValueEditor } from '../valueEditor.js';
import { formatKey } from '../valueMenu.js';
import {
  MAX_SCHEMES, SCHEME_COLORS, copyScheme, getCurrentValue, getStrategy, prepareBattle, putSchemeChange, removeScheme, removeSchemeChange, updateScheme, useExperiment
} from './experiment.js';

const { useMemo, useState } = React;
const PARTY_SIZE = 3;

const toIds = (list) => (list ? String(list).split(',').map(Number) : []); // 进入游戏之前还没有值
const findValue = (scheme, key) => scheme.changes.find((change) => change.key === key)?.value ?? getCurrentValue(key);
const getParty = (scheme) => toIds(findValue(scheme, 'party'));

const Select = ({ value, options, onChange, title }) => html`
  <select class="input" title=${title} value=${value} onChange=${(ev) => { onChange(ev.target.value); ev.target.blur(); }}>
    ${options.map(([option, label]) => html`<option key=${option} value=${option}>${label}</option>`)}
  </select>
`;

// ---- 打法 ----

const HEAL_LEVELS = [0, 25, 50, 75];
const isAttack = (id) => {
  const { config } = describeMagic(id);
  return !!config && isAttackMagic(config);
};

function Strategy({ scheme, index }) {
  const strategy = getStrategy(scheme, index);
  const magics = toIds(findValue(scheme, `role ${index} magics`)).filter(isAttack);
  const set = (changes) => updateScheme(scheme.slot, { strategies: { ...scheme.strategies, [index]: { ...strategy, ...changes } } });
  const actions = [['attack', '普通攻击'], ['strongest', '最强的仙术'], ['coop', '合击'], ['defend', '防御'], ...magics.map((id) => [String(id), getObjectName(id)])];
  if (!actions.some(([value]) => value === String(strategy.action))) actions.push([String(strategy.action), `${getObjectName(strategy.action)}（没学会，改为普攻）`]);
  return html`
    <div class="row-tight" style=${{ flexWrap: 'wrap' }}>
      <span class="nowrap" style=${{ width: '42px' }}>${getRoleName(index)}</span>
      <${Select} title="平时做什么；真气不足等做不到时改为普通攻击" value=${String(strategy.action)} options=${actions} onChange=${(value) => set({ action: /^\d+$/.test(value) ? Number(value) : value })} />
      <${Select} title="先打谁" value=${strategy.target} options=${[['first', '按站位'], ['weakest', '先打体力少的']]} onChange=${(target) => set({ target })} />
      <${Select} title="队友体力低于多少时救治：先用仙术，再用行囊里的药；倒下的先救" value=${String(strategy.healBelow)}
        options=${HEAL_LEVELS.map((level) => [String(level), level === 0 ? '不救治' : `低于 ${level}% 救治`])} onChange=${(value) => set({ healBelow: Number(value) })} />
    </div>
  `;
}

function PartyPicker({ scheme }) {
  const party = getParty(scheme);
  const toggle = (index) => putSchemeChange(scheme, 'party', (party.includes(index) ? party.filter((other) => other !== index) : [...party, index]).join(','));
  return html`<div class="row-tight" style=${{ flexWrap: 'wrap' }}>
    ${Array.from({ length: ROLE_COUNT }, (_, index) => {
      const isIn = party.includes(index);
      return html`<${Button} key=${index} isOn=${isIn} disabled=${isIn ? party.length === 1 : party.length >= PARTY_SIZE} title=${isIn ? '点了离队' : '点了入队，最多三人'} onClick=${() => toggle(index)}>${getRoleName(index)}</${Button}>`;
    })}
  </div>`;
}

// ---- 布置 ----

const isCombatItem = (id) => describeItem(id).flags.some((flag) => flag === '可使用' || flag === '可投掷');
const formatBonuses = (id) => (id > 0 ? describeItem(id).desc?.split('\n')[0] ?? '' : '');

// 能改的对象，以及每个对象能改哪些项
function listSubjects(scheme, teamId) {
  const party = getParty(scheme);
  const magics = [...new Set(party.flatMap((index) => toIds(findValue(scheme, `role ${index} magics`))))].filter((id) => describeMagic(id).config);
  return [
    ...party.map((index) => ({ id: `role ${index}`, label: getRoleName(index), listKeys: () => ROLE_FIELDS.map((field) => `role ${index} ${field}`) })),
    { id: 'bag', label: '行囊', listKeys: () => listObjects('item').filter(isCombatItem).map((id) => `item ${id}`) },
    ...[...new Set(loadEnemyTeam(teamId))].map((id) => ({ id: `enemy ${id}`, label: `敌人：${getObjectName(id)}`, listKeys: () => listTableFields('enemy').map((field) => `data enemy ${describeEnemy(id).configId} ${field}`) })),
    ...magics.map((id) => ({ id: `magic ${id}`, label: `仙术：${getObjectName(id)}`, listKeys: () => listTableFields('magic').map((field) => `data magic ${describeMagic(id).configId} ${field}`) }))
  ];
}

function AddChange({ scheme, teamId }) {
  const subjects = listSubjects(scheme, teamId);
  const [subjectId, setSubjectId] = useState('');
  const [chosenKey, setKey] = useState('');
  const subject = subjects.find(({ id }) => id === subjectId);
  const keys = useMemo(() => subject?.listKeys() ?? [], [subjectId]);
  const key = keys.includes(chosenKey) ? chosenKey : '';
  const editor = key && game.read((state) => getSetupEditor(key, scheme.changes, state));
  const value = key && findValue(scheme, key);
  const nameOf = (candidate) => { const { name, label } = describeKey(candidate); return label || name; };
  return html`
    <div class="row-tight" style=${{ flexWrap: 'wrap' }}>
      <${Select} value=${subject ? subjectId : ''} options=${[['', '改动什么…'], ...subjects.map(({ id, label }) => [id, label])]} onChange=${(id) => { setSubjectId(id); setKey(''); }} />
      ${subject && html`<${Select} value=${key} options=${[['', '哪一项…'], ...keys.map((candidate) => [candidate, nameOf(candidate)])]} onChange=${setKey} />`}
    </div>
    ${editor && html`<${ValueEditor} key=${`${key} ${value}`} editor=${editor} value=${value} onSubmit=${(next) => putSchemeChange(scheme, key, next)} />`}
    ${/ equip\d$/.test(key) && formatBonuses(value) && html`<p class="dim">${formatBonuses(value)}</p>`}
  `;
}

const Changes = ({ scheme }) => scheme.changes.filter(({ key }) => key !== 'party').map(({ key, value }) => html`
  <div key=${key} class="row-tight">
    <span class="grow"><span class="dim">${formatKey(key)}</span> ${formatValue(key, getCurrentValue(key))} → <b>${formatValue(key, value)}</b></span>
    <${Button} tone="plain" title="去掉这项改动" onClick=${() => removeSchemeChange(scheme, key)}>×</${Button}>
  </div>`);

// ---- 方案 ----

function Scheme({ scheme, teamId, isOnly, canCopy, reason }) {
  const play = (isAuto) => runCommand('startBattle', prepareBattle(scheme, isAuto));
  return html`
    <div class="scheme">
      <div class="row-tight">
        <span class="swatch" style=${{ background: SCHEME_COLORS[scheme.slot] }}></span>
        <input class="input grow" placeholder=${`方案 ${'ABC'[scheme.slot]}（可起名）`} value=${scheme.name} onChange=${(ev) => updateScheme(scheme.slot, { name: ev.target.value })} />
        <${Button} disabled=${!canCopy} title=${canCopy ? '照着它再来一个，然后改想比较的地方' : `最多 ${MAX_SCHEMES} 个`} onClick=${() => copyScheme(scheme)}>复制</${Button}>
        ${!isOnly && html`<${Button} tone="danger" onClick=${() => removeScheme(scheme.slot)}>删除</${Button}>`}
      </div>
      <div class="scheme-part"><span class="dim">队伍</span><${PartyPicker} scheme=${scheme} /></div>
      <div class="scheme-part"><span class="dim">打法</span>${getParty(scheme).map((index) => html`<${Strategy} key=${index} scheme=${scheme} index=${index} />`)}</div>
      <div class="scheme-part"><span class="dim">开战前的改动${scheme.changes.length === 0 && '：没有，与现在一样'}</span><${Changes} scheme=${scheme} /><${AddChange} scheme=${scheme} teamId=${teamId} /></div>
      <div class="scheme-part"><div class="row-tight" title=${reason ?? ''}>
        <span class="dim">在游戏里打一场</span>
        <${Button} disabled=${reason !== null} onClick=${() => play(false)}>自己打</${Button}>
        <${Button} disabled=${reason !== null} onClick=${() => play(true)}>看它打</${Button}>
      </div></div>
    </div>
  `;
}

export function Schemes({ reason }) {
  const { teamId, schemes } = useExperiment();
  const isInGame = useGame((state) => state.currentMode !== 'startup');
  useGame((_state, live) => live.getValue('party') + live.getEdits().map(({ key, to }) => key + to).join()); // 现值变了，方案里显示的也要变
  if (!isInGame) return html`<${Section} title="方案"><p class="dim">进入游戏后，在当时的队伍上定方案</p></${Section}>`;
  return html`
    <${Section} title="方案" count=${schemes.length}>
      <div class="schemes">${schemes.map((scheme) => html`
        <${Scheme} key=${scheme.slot} scheme=${scheme} teamId=${teamId} isOnly=${schemes.length === 1} canCopy=${schemes.length < MAX_SCHEMES} reason=${reason} />`)}
      </div>
    </${Section}>
  `;
}
