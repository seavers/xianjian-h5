// 选对手：按编号或敌人的名字找敌队，再定战场与能否逃跑
import { ELEMENTS } from '../../../js/data/labels.js';
import { describeEnemy, getObjectName } from '../../../js/data/objects.js';
import { getTeamCount } from '../../../js/data/xref.js';
import { loadBattleFields, loadEnemyTeam } from '../../../js/battle/battleData.js';
import { React, html } from '../../ui/react.js';
import { Ref, useStatic } from '../../ui/links.js';
import { Button, Check, Section } from '../../ui/widgets.js';
import { useGame } from '../useGame.js';
import { setExperiment, setOpponent, useExperiment } from './experiment.js';

const { useState } = React;
const MAX_FOUND = 12;

const toCounts = (ids) => [...ids.reduce((counts, id) => counts.set(id, (counts.get(id) ?? 0) + 1), new Map())];
const formatMembers = (ids) => toCounts(ids).map(([id, count]) => `${getObjectName(id)}${count > 1 ? `×${count}` : ''}`).join('、');

const listTeams = () => Array.from({ length: getTeamCount() }, (_, id) => ({ id, members: loadEnemyTeam(id) }))
  .filter(({ members }) => members.length > 0).map(({ id, members }) => ({ id, text: formatMembers(members) }));

function TeamSearch({ onPick }) {
  const teams = useStatic(listTeams, []);
  const [text, setText] = useState('');
  const query = text.trim().replace(/^#/, '');
  const found = query === '' ? [] : teams.filter(({ id, text: members }) => String(id) === query || members.includes(query));
  return html`
    <input class="input" style=${{ width: '180px' }} placeholder="换对手：敌队编号或敌人名字" value=${text} onChange=${(ev) => setText(ev.target.value)} />
    ${query !== '' && html`<div class="row" style=${{ flexBasis: '100%' }}>
      ${found.slice(0, MAX_FOUND).map(({ id, text: members }) => html`<${Button} key=${id} onClick=${() => { onPick(id); setText(''); }}>#${id} ${members}</${Button}>`)}
      ${found.length === 0 && html`<span class="dim">没有这样的敌队</span>`}
      ${found.length > MAX_FOUND && html`<span class="dim">还有 ${found.length - MAX_FOUND} 队，可以写得更具体</span>`}
    </div>`}
  `;
}

// 战场对五灵法术的加减，没有加减的不写
const formatField = ({ rgsMagicEffect }) => rgsMagicEffect.flatMap((effect, i) => (effect === 0 ? [] : [`${ELEMENTS[i]}${effect > 0 ? '＋' : '－'}${Math.abs(effect) * 10}%`])).join(' ');

export function Opponent() {
  const { teamId, battlefieldId, isBoss, isReturning } = useExperiment();
  const current = useGame((state) => state.battlefieldId);
  const members = useStatic(() => loadEnemyTeam(teamId), [teamId]);
  const health = useStatic(() => members.reduce((sum, id) => sum + describeEnemy(id).config.wHealth, 0), [members]);
  const fields = loadBattleFields();
  return html`
    <${Section} title="对手">
      <div class="row">
        <${Ref} kind="team" id=${teamId}>敌队 #${teamId}</${Ref}>
        <span>${toCounts(members).map(([id, count], i) => html`<span key=${id}>${i > 0 && '、'}<${Ref} kind="enemy" id=${id}>${getObjectName(id)}</${Ref}>${count > 1 && ` × ${count}`}</span>`)}</span>
        <span class="dim">体力合计 ${health}</span>
        <${TeamSearch} onPick=${setOpponent} />
      </div>
      <div class="row">
        <label class="row-tight battlefield"><span class="dim nowrap">战场</span>
          <select class="input" value=${battlefieldId ?? ''} onChange=${(ev) => { setExperiment({ battlefieldId: ev.target.value === '' ? null : Number(ev.target.value) }); ev.target.blur(); }}>
            <option value="">现在这里（#${current}）</option>
            ${fields.map((field, id) => html`<option key=${id} value=${id}>#${id} ${formatField(field)}</option>`)}
          </select>
        </label>
        <${Check} checked=${isBoss} onChange=${(value) => setExperiment({ isBoss: value })}>首领战，不能逃跑</${Check}>
        <${Check} checked=${isReturning} title="只管在游戏里打的那一场；打输了，或方案里有改动时，总会回到开战之前" onChange=${(value) => setExperiment({ isReturning: value })}>在游戏里打完后回到开战之前</${Check}>
      </div>
    </${Section}>
  `;
}
