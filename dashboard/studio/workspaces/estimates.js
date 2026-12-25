// 伤害预估：现在这一刻，谁打谁大约掉多少体力，几下能打倒
import { describeMagic, getObjectName } from '../../../js/data/objects.js';
import { STATUS, canCooperate, isAttackMagic } from '../../../js/rules/battleRules.js';
import { calcCoopStrength, estimateEnemyAttack, estimateEnemyMagic, estimateMagic, estimatePlayerAttack } from '../../../js/rules/estimate.js';
import { canAttackAll, getCooperativeMagic, getEquipEffects, getRoleStats } from '../../../js/rules/roleStats.js';
import { React, html } from '../../ui/react.js';
import { Section } from '../../ui/widgets.js';
import { useGame } from '../useGame.js';

const { useMemo, useState } = React;
const NO_ACTION = 0xFFFF;

const hasDamage = (magicId) => {
  const { config } = describeMagic(magicId);
  return !!config && isAttackMagic(config) && config.wBaseDamage > 0;
};

const ENEMY_FIELDS = [
  'index', 'name', 'hp', 'maxHp', 'level', 'attackStrength', 'defense', 'dexterity', 'physicalResistance', 'wPoisonResistance', 'wMagicStrength', 'wMagic', 'wMagicRate'
];

// 预估要用到的全部数据，整理成普通对象，这样数值没变时不必重算
function readInputs(state, live) {
  const { players, enemies } = live.battle;
  return {
    battlefield: { rgsMagicEffect: [...(state.battleFields?.[state.battlefieldId]?.rgsMagicEffect ?? [])] },
    players: players.map((player) => {
      const role = state.roles[player.index];
      const status = { ...role.status };
      return {
        index: player.index, name: player.name, hp: player.hp, maxHp: player.maxHp, isDefending: false,
        attackStrength: player.attackStrength, magicStrength: player.magicStrength, defense: player.defense,
        attackAll: canAttackAll(role, state), attackStatus: getEquipEffects(role, state).dualAttack ? { ...status, [STATUS.dualAttack]: 1 } : status,
        guard: { status, coveredBy: role.coveredBy, stats: getRoleStats(role, state) },
        magics: (role.magics ?? []).filter(hasDamage), coopMagic: getCooperativeMagic(role, state)
      };
    }),
    enemies: enemies.map((enemy) => ({
      ...Object.fromEntries(ENEMY_FIELDS.map((key) => [key, enemy[key]])), wElemResistance: [...(enemy.wElemResistance ?? [])], status: { ...enemy.status }
    }))
  };
}

const ATTACK = 'attack';
const COOP = 'coop';

function estimateOurs(player, choice, { players, enemies, battlefield }) {
  if (choice === ATTACK) return estimatePlayerAttack({ player, status: player.attackStatus, attackAll: player.attackAll, enemies });
  const isCoop = choice === COOP;
  const magic = describeMagic(isCoop ? player.coopMagic : Number(choice)).config;
  const strength = isCoop ? calcCoopStrength(players.filter(({ hp, maxHp, guard }) => canCooperate({ hp, maxHp, status: guard.status }))) : player.magicStrength;
  return estimateMagic({ strength, magic, enemies, battlefield });
}

// 敌人的两种招式，各带使出的机会
function estimateTheirs(enemy, { players, battlefield }) {
  const getGuard = (index) => players[index].guard;
  const magicRate = enemy.wMagic > 0 ? Math.min(10, enemy.wMagicRate) / 10 : 0;
  const rows = [];
  if (magicRate < 1) rows.push({ name: '普通攻击', chance: 1 - magicRate, damages: estimateEnemyAttack({ enemy, players, getGuard }) });
  if (magicRate > 0 && enemy.wMagic === NO_ACTION) rows.push({ name: '不行动', chance: magicRate, damages: new Map() });
  else if (magicRate > 0 && hasDamage(enemy.wMagic)) {
    rows.push({ name: getObjectName(enemy.wMagic), chance: magicRate, damages: estimateEnemyMagic({ enemy, players, getGuard, magic: describeMagic(enemy.wMagic).config, battlefield }) });
  } else if (magicRate > 0) rows.push({ name: `${getObjectName(enemy.wMagic)}（无直接伤害）`, chance: magicRate, damages: new Map() });
  return rows;
}

function Damage({ damage, hp }) {
  if (!damage) return html`<td class="num dim">—</td>`;
  const { min, max, average, hitRate } = damage;
  const strikes = average > 0 ? Math.ceil(hp / average) : 0;
  return html`
    <td class="num">
      <div><b>${min === max ? min : `${min}～${max}`}</b></div>
      <div class="dim estimate-note">${average > 0 ? `约 ${strikes} 下倒` : '没有伤害'}${hitRate < 1 && `，命中 ${Math.round(hitRate * 100)}%`}</div>
    </td>
  `;
}

const isUp = ({ hp }) => hp > 0;
const toColumns = (fighters) => fighters.map((fighter, slot) => ({ ...fighter, slot })).filter(isUp);

function OurRow({ player, inputs, columns }) {
  const [choice, setChoice] = useState(ATTACK);
  const options = [[ATTACK, '普通攻击'], ...player.magics.map((id) => [String(id), getObjectName(id)]), ...(player.coopMagic > 0 && hasDamage(player.coopMagic) && inputs.players.length > 1 ? [[COOP, `合击：${getObjectName(player.coopMagic)}`]] : [])];
  const known = options.some(([value]) => value === choice) ? choice : ATTACK;
  const damages = useMemo(() => estimateOurs(player, known, inputs), [inputs, known]);
  return html`
    <tr>
      <td class="nowrap">${player.name}</td>
      <td><select class="input" value=${known} onChange=${(ev) => { setChoice(ev.target.value); ev.target.blur(); }}>
        ${options.map(([value, label]) => html`<option key=${value} value=${value}>${label}</option>`)}
      </select></td>
      ${columns.map(({ slot, hp }) => html`<${Damage} key=${slot} damage=${damages.get(slot)} hp=${hp} />`)}
    </tr>
  `;
}

function Board({ inputs }) {
  const [ours, theirs] = [toColumns(inputs.players), toColumns(inputs.enemies)];
  const enemyRows = useMemo(() => theirs.map((enemy) => ({ enemy, rows: estimateTheirs(enemy, inputs) })), [inputs]);
  return html`
    <${Section} title="伤害预估" actions=${html`<span class="dim">按真实规则各试 400 次，不含脚本附加的效果</span>`}>
      <table class="table"><thead><tr><th>我方</th><th>招式</th>${theirs.map(({ slot, name }) => html`<th key=${slot} class="num">${name}</th>`)}</tr></thead>
        <tbody>${ours.map((player) => html`<${OurRow} key=${player.index} player=${player} inputs=${inputs} columns=${theirs} />`)}</tbody></table>
      <table class="table"><thead><tr><th>敌方</th><th>招式</th>${ours.map(({ slot, name }) => html`<th key=${slot} class="num">${name}</th>`)}</tr></thead>
        <tbody>${enemyRows.flatMap(({ enemy, rows }) => rows.map(({ name, chance, damages }) => html`
          <tr key=${`${enemy.slot}${name}`}>
            <td class="nowrap">${enemy.name}</td><td>${name} <span class="dim">${Math.round(chance * 100)}%</span></td>
            ${ours.map(({ slot, hp }) => html`<${Damage} key=${slot} damage=${damages.get(slot)} hp=${hp} />`)}
          </tr>`))}</tbody></table>
    </${Section}>
  `;
}

export function DamageEstimates() {
  const inputs = useGame((state, live) => (live.battle && live.battle.players.length > 0 ? readInputs(state, live) : null));
  if (!inputs || !inputs.enemies.some(isUp) || !inputs.players.some(isUp)) return null;
  return html`<${Board} inputs=${inputs} />`;
}
