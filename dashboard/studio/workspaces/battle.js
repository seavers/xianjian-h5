// 队伍战斗：战斗中的双方、出手顺序，以及队伍与行囊
import { getStatName } from '../../../js/data/labels.js';
import { ROLE_COUNT, getObjectName, getRoleName } from '../../../js/data/objects.js';
import { describeBag, describeRole } from '../../../js/data/world.js';
import { loadSpriteFrame } from '../../../js/battle/battleData.js';
import { loadBall, loadRgm } from '../../../js/resources/pal.js';
import { getEnemyStats } from '../../../js/rules/battleRules.js';
import { React, html } from '../../ui/react.js';
import { Conditions, Meter } from '../../cards/parts.js';
import { Ref } from '../../ui/links.js';
import { Facts, Section, Sprite, Tag } from '../../ui/widgets.js';
import { isSelected, openObject, useStudio } from '../store.js';
import { useGame } from '../useGame.js';
import { DamageEstimates } from './estimates.js';

const { useMemo } = React;

// ---- 战斗 ----

const MENU_STATES = { main: '选择指令', magic: '选择仙术', more: '更多指令', more_item: '选择物品', target: '选择攻击目标', coop_target: '选择合击目标' };

function describeAction(action, names) {
  if (!action) return null;
  const target = names[action.target];
  const suffix = target ? ` → ${target}` : '';
  switch (action.type) {
    case 'attack': return `攻击${suffix}`;
    case 'magic': return `${getObjectName(action.magicId)}`;
    case 'coop': return '合击';
    case 'useItem': return `使用${getObjectName(action.itemId)}`;
    case 'throwItem': return `投掷${getObjectName(action.itemId)}${suffix}`;
    case 'defend': return '防御';
    case 'flee': return '逃跑';
    default: return '不行动';
  }
}

const toStatuses = (status) => Object.entries(status ?? {}).filter(([, rounds]) => rounds > 0).map(([id, rounds]) => ({ id: Number(id), rounds }));

function readBattle(state, live) {
  if (!live.battle) return null;
  const { field, players, enemies, magicEffect } = live.battle;
  const enemyNames = enemies.map(({ name }) => name);
  return {
    teamId: field.battleId, battlefieldId: state.battlefieldId, turn: field.turn, isBoss: field.isBoss, isSelecting: field.phase === 'select',
    menu: field.showCommandUI ? MENU_STATES[field.menuState] ?? '选择目标' : null, hidingTime: field.hidingTime,
    effect: magicEffect && `${magicEffect.actorName}：${getObjectName(magicEffect.wordId)}（${magicEffect.frameIndex + 1} / ${magicEffect.totalFrames} 帧）`,
    order: field.order.map(({ type, index, speed }, i) => ({
      name: (type === 'enemy' ? enemies[index] : players[index])?.name, isEnemy: type === 'enemy', speed,
      isNow: i === field.orderPosition, isDone: i < field.orderPosition
    })),
    players: players.map((player, i) => ({
      kind: 'role', id: player.index, name: player.name, hp: player.hp, maxHp: player.maxHp, mp: player.mp, maxMp: player.maxMp,
      stats: [['武术', player.attackStrength], ['灵力', player.magicStrength], ['防御', player.defense], ['身法', player.dexterity], ['吉运', player.fleeRate]],
      statuses: toStatuses(state.roles[player.index].status), poisons: [...(state.roles[player.index].poisons ?? [])],
      isActive: field.phase === 'select' && field.showCommandUI && i === field.activePlayerIndex,
      action: describeAction(player.action, enemyNames), frame: player.currentFrame, sprite: `f${player.spriteNum}`
    })),
    enemies: enemies.flatMap((enemy, i) => {
      if (enemy.isEmpty) return [];
      const { attack, magic, defense, speed } = getEnemyStats(enemy);
      return [{
        kind: 'enemy', id: enemy.objId, slot: i, name: enemy.name, level: enemy.level, hp: enemy.hp, maxHp: enemy.maxHp,
        stats: [['攻击', attack], ['灵力', magic], ['防御', defense], ['身法', speed]],
        statuses: toStatuses(enemy.status), poisons: [...(enemy.poisons ?? [])], isActive: false, action: null,
        frame: enemy.currentFrame, sprite: `e${enemy.id}`,
        steal: enemy.nStealItem > 0 ? { itemId: enemy.wStealItem, count: enemy.nStealItem } : null, exp: enemy.exp, cash: enemy.cash
      }];
    })
  };
}

function Fighter({ fighter, getSprite }) {
  const { kind, id, name, level, hp, maxHp, mp, maxMp, stats, statuses, poisons, action, steal, isActive } = fighter;
  return html`
    <div class=${`fighter ${isActive ? 'is-on' : ''} ${hp <= 0 ? 'is-down' : ''}`}>
      <div class="fighter-head">
        <${Sprite} width=${56} imageKey=${`${fighter.sprite}-${fighter.frame}`} image=${() => getSprite(fighter)} />
        <div class="grow stack" style=${{ gap: '3px' }}>
          <div class="row-tight"><${Ref} kind=${kind} id=${id}>${name}</${Ref}>${level && html`<span class="dim">${level} 级</span>`}${action && html`<${Tag} tone="gold">${action}</${Tag}>`}</div>
          <${Meter} label="体力" value=${hp} max=${maxHp} />
          ${maxMp !== undefined && html`<${Meter} label="真气" value=${mp} max=${maxMp} tone="mana" />`}
        </div>
      </div>
      <div class="stats" style=${{ marginTop: '6px' }}>${stats.map(([label, value]) => html`<span key=${label} class="row-tight"><span class="dim">${label}</span>${value}</span>`)}</div>
      ${(statuses.length > 0 || poisons.length > 0) && html`<div style=${{ marginTop: '6px' }}><${Conditions} statuses=${statuses} poisons=${poisons} /></div>`}
      ${steal && html`<div class="dim" style=${{ marginTop: '4px' }}>可偷：${steal.itemId ? html`<${Ref} kind="item" id=${steal.itemId}>${getObjectName(steal.itemId)}</${Ref}> × ${steal.count}` : `${steal.count} 文钱`}</div>`}
    </div>
  `;
}

function BattleBoard({ battle }) {
  // 造型数据很大，不放进读取结果，画的时候才去取
  const { sprites } = useMemo(() => ({ sprites: new Map() }), [battle.teamId]);
  const getSprite = ({ sprite, frame }) => loadSpriteFrame(sprites.get(sprite), frame);
  useGame((_state, live) => {
    live.battle?.players.forEach((player) => sprites.set(`f${player.spriteNum}`, player.spriteData));
    live.battle?.enemies.forEach((enemy) => sprites.set(`e${enemy.id}`, enemy.spriteData));
    return sprites.size;
  });
  return html`
    <${Section} title="战斗" actions=${html`<${Tag} tone=${battle.isSelecting ? 'gold' : 'bad'}>${battle.isSelecting ? battle.menu ?? '等待' : '行动中'}</${Tag}>`}>
      <${Facts} items=${[
        ['敌队', html`<${Ref} kind="team" id=${battle.teamId}>#${battle.teamId}</${Ref}>`], ['回合', battle.turn], ['战斗背景', `#${battle.battlefieldId}`],
        ['逃跑', battle.isBoss ? '首领战，不能逃跑' : '可以逃跑'], ['隐身', battle.hidingTime > 0 && `剩余 ${battle.hidingTime} 回合`], ['正在播放', battle.effect, { wide: true }]
      ]} />
      ${battle.order.length > 0 && html`<div class="row" title="身法带 ±10% 波动，每回合重新排定">
        <span class="dim">出手顺序</span>
        ${battle.order.map((entry, i) => html`<span key=${i} class=${`tag ${entry.isNow ? 'is-gold' : entry.isEnemy ? 'is-bad' : 'is-good'}`} style=${{ opacity: entry.isDone ? 0.4 : 1 }}>${entry.name} ${entry.speed}</span>`)}
      </div>`}
    </${Section}>
    <${Section} title="敌方" count=${battle.enemies.filter(({ hp }) => hp > 0).length}>
      <div class="fighters">${battle.enemies.map((fighter) => html`<${Fighter} key=${fighter.slot} fighter=${fighter} getSprite=${getSprite} />`)}</div>
    </${Section}>
    <${Section} title="我方">
      <div class="fighters">${battle.players.map((fighter) => html`<${Fighter} key=${fighter.id} fighter=${fighter} getSprite=${getSprite} />`)}</div>
    </${Section}>
    <${DamageEstimates} />
  `;
}

// ---- 队伍与行囊 ----

const MAIN_STATS = [17, 18, 19, 20, 21];

function RoleSummary({ index }) {
  const role = useGame(() => describeRole(index));
  return html`
    <div class=${`fighter ${isSelected('role', index) ? 'is-on' : ''}`}>
      <div class="fighter-head">
        <${Sprite} width=${56} height=${64} imageKey=${role.avatar} image=${() => loadRgm(role.avatar)} />
        <div class="grow stack" style=${{ gap: '3px' }}>
          <div class="row-tight"><${Ref} kind="role" id=${index}>${role.name}</${Ref}><span class="dim">${role.level} 级</span></div>
          <${Meter} label="体力" value=${role.hp} max=${role.maxHp} />
          <${Meter} label="真气" value=${role.mp} max=${role.maxMp} tone="mana" />
          ${role.nextExp && html`<${Meter} label="经验" value=${role.exp} max=${role.nextExp} tone="exp" />`}
        </div>
      </div>
      <div class="stats" style=${{ marginTop: '6px' }}>
        ${role.stats.filter(({ statId }) => MAIN_STATS.includes(statId)).map(({ statId, total }) => html`<span key=${statId} class="row-tight"><span class="dim">${getStatName(statId)}</span>${total}</span>`)}
      </div>
      <div style=${{ marginTop: '6px' }}><${Conditions} statuses=${role.statuses} poisons=${role.poisons} /></div>
    </div>
  `;
}

function Party() {
  const party = useGame((state) => state.party.map(({ index }) => index));
  const others = Array.from({ length: ROLE_COUNT }, (_, index) => index).filter((index) => !party.includes(index));
  return html`
    <${Section} title="队伍" count=${`${party.length} 人`} actions=${html`<span class="row-tight"><span class="dim">不在队里</span>${others.map((index) => html`<${Ref} key=${index} kind="role" id=${index}>${getRoleName(index)}</${Ref}>`)}</span>`}>
      <div class="fighters">${party.map((index) => html`<${RoleSummary} key=${index} index=${index} />`)}</div>
    </${Section}>
  `;
}

function Bag() {
  const { items, money } = useGame((state) => ({ items: describeBag(), money: state.money }));
  return html`
    <${Section} title="行囊" count=${`${items.length} 种`} actions=${html`<span class="gold">${money} 文钱</span>`}>
      <div class="bag">
        ${items.map(({ id, name, count, imageId }) => html`
          <button key=${id} type="button" class=${`bag-item ${isSelected('item', id) ? 'is-on' : ''}`} onClick=${(ev) => { ev.currentTarget.blur(); openObject('item', id); }}>
            <${Sprite} width=${28} imageKey=${id} image=${() => loadBall(imageId)} /><span title=${name}>${name}</span><span class="bag-count">${count}</span>
          </button>
        `)}
      </div>
      ${items.length === 0 && html`<p class="empty">行囊是空的，可以在“实验”里获得物品</p>`}
    </${Section}>
  `;
}

export function BattleWorkspace() {
  useStudio(); // 选中的对象变化时，高亮跟着变
  const battle = useGame(readBattle);
  return html`<div>${battle ? html`<${BattleBoard} battle=${battle} />` : html`<${Party} />`}<${Bag} /></div>`;
}
