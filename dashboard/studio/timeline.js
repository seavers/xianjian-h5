// 时间线：画面下方，按先后列出发生过的重要事情，以及数值的变化和它的来由
import { describeKey, formatChange, isStoryKey } from '../../js/debug/index.js';
import { getObjectName } from '../../js/data/objects.js';
import { formatTile } from '../../js/data/world.js';
import { AnyRef } from '../cards/parts.js';
import { React, html } from '../ui/react.js';
import { Ref } from '../ui/links.js';
import { Button, Popover } from '../ui/widgets.js';
import { formatScene } from '../places.js';
import { describeAction } from './describeAction.js';
import { setStudio, useStudio } from './store.js';
import { useJournal } from './useGame.js';
import { Value, WatchList } from './valueMenu.js';

const { useEffect, useRef } = React;

const MAX_LINES = 200;
const NEAR_BOTTOM = 40; // 像素，离底部这么近就算在看最新的
const BATTLE_RESULTS = { 0: '剧情中止', 1: '战败', 3: '胜利', 0xFFFF: '逃跑' };

// 传送时换过战斗背景的，说明是照哪个场景换的
const describeBattlefield = ({ battlefield }) => (battlefield ? `，战斗背景换成 #${battlefield.id}（沿用${formatScene(battlefield.sceneId)}的）` : '');

// 有记录价值的调试命令；暂停、变速等不改变游戏内容的不列出
const COMMANDS = {
  teleport: ({ result }) => `手动传送到${formatScene(result.sceneId)}${describeBattlefield(result)}`,
  visitObject: ({ args, result }) => `手动走到物件 #${args.id} 旁边（${formatScene(result.sceneId)}）${describeBattlefield(result)}`,
  switchScene: ({ result }) => `手动切换到${formatScene(result.sceneId)}${describeBattlefield(result)}`,
  moveTo: ({ result }) => `手动移动到 ${formatTile(result)}`,
  obtainItem: ({ args }) => `手动获得${getObjectName(args.itemId)} × ${args.count ?? 1}`,
  useItem: ({ args }) => `手动使用${getObjectName(args.itemId)}`,
  equipItem: ({ args }) => `手动装备${getObjectName(args.itemId)}`,
  unequipItem: ({ result }) => `手动卸下${getObjectName(result.itemId)}`,
  setMoney: ({ args }) => `手动把金钱改为 ${args.amount}`,
  saveGame: ({ result }) => `存到存档 #${result.slot}`,
  saveNewGame: ({ result }) => `存到存档 #${result.slot}`,
  loadGame: ({ result }) => `读取存档 #${result.slot}`,
  takeSnapshot: ({ args, result }) => (args.isAuto ? `自动存快照 #${result.id}` : `存快照 #${result.id} ${args.name ?? ''}`),
  restoreSnapshot: ({ result }) => `回到快照 #${result.id} ${result.name}`
};

const GROUPS = [['stats', '数值'], ['story', '剧情'], ['battle', '战斗']];

function getGroup({ kind, changes }) {
  if (kind.startsWith('battle')) return 'battle';
  if (kind === 'change') return changes.length > 0 && changes.every(({ key }) => isStoryKey(key)) ? 'story' : 'stats';
  return null; // 场景切换与手动操作总是显示
}

const isListed = (entry) => entry.kind !== 'instruction' && (entry.kind !== 'command' || Object.hasOwn(COMMANDS, entry.name));

function describeEvent(entry) {
  switch (entry.kind) {
    case 'scene': return html`进入 <${Ref} kind="scene" id=${entry.sceneId}>${formatScene(entry.sceneId)}</${Ref}>`;
    case 'battleStart': return html`战斗开始：<${Ref} kind="team" id=${entry.teamId}>敌队 #${entry.teamId}</${Ref}>`;
    case 'battleTurn': return `第 ${entry.turn} 回合`;
    case 'battleEnd': return `战斗结束：${BATTLE_RESULTS[entry.result] ?? entry.result}`;
    default: return COMMANDS[entry.name](entry);
  }
}

// 变化是什么造成的
function Cause({ cause }) {
  switch (cause.kind) {
    case 'instruction': {
      const { action, actor, scriptId } = cause;
      const who = action?.actor ?? actor;
      return html`${who && html`<${AnyRef} ...${who} /> `}${action && `${describeAction(action.action) ?? '行动'} `}<${Ref} kind="script" id=${scriptId} title="造成变化的指令">#${scriptId}</${Ref}>`;
    }
    case 'action': return cause.actor ? html`<${AnyRef} ...${cause.actor} /> ${describeAction(cause.action) ?? '行动'}` : '回合开头';
    case 'battle': return cause.isDecided ? '战斗结算' : '战斗';
    case 'restore': return '沙盒战斗结束，回到开战之前';
    case 'command': return '手动';
    case 'menu': return '菜单';
    default: return '';
  }
}

function Change({ change }) {
  const { owner, name, label } = describeKey(change.key);
  const link = owner && (name ? html`<${Ref} ...${owner}>${name}</${Ref}>` : html`<${AnyRef} ...${owner} />`);
  return html`<span class="change">${link} <${Value} k=${change.key}>${label && html`<span class="dim">${label} </span>`}${formatChange(change)}</${Value}></span>`;
}

function Line({ entry }) {
  if (entry.kind !== 'change') return html`<div class="log-line is-event"><span>${describeEvent(entry)}</span></div>`;
  return html`
    <div class="log-line">
      <span class="grow changes">${entry.changes.length > 0
        ? entry.changes.map((change) => html`<${Change} key=${change.key} change=${change} />`)
        : html`<span class="dim">${entry.total} 处数值变了（读档或新的开始）</span>`}</span>
      <span class="cause"><${Cause} cause=${entry.cause} /></span>
    </div>
  `;
}

export function Timeline() {
  const { version, journal } = useJournal();
  const { timeline } = useStudio();
  const listRef = useRef(null);
  const isFollowing = useRef(true);
  const lines = journal.getEntries().filter((entry) => isListed(entry) && timeline[getGroup(entry)] !== false).slice(-MAX_LINES);
  useEffect(() => { if (isFollowing.current) listRef.current.scrollTop = listRef.current.scrollHeight; }, [version, timeline]);
  const onScroll = (ev) => {
    const { scrollHeight, scrollTop, clientHeight } = ev.currentTarget;
    isFollowing.current = scrollHeight - scrollTop - clientHeight < NEAR_BOTTOM;
  };
  return html`
    <div class="panel-head">
      <h2>时间线</h2>
      ${GROUPS.map(([id, label]) => html`<${Button} key=${id} isOn=${timeline[id]} onClick=${() => setStudio({ timeline: { ...timeline, [id]: !timeline[id] } })}>${label}</${Button}>`)}
      <span class="grow"></span>
      <${Popover} label="按键">
        <p>方向键行走，空格或回车确认</p>
        <p>Esc 菜单，E 行囊，W 装备，F 仙术，S 状态</p>
        <p>战斗中：A 围攻，R 重复，D 防御，E 使用物品，W 投掷</p>
        <p>⌘K 或 Ctrl+K 搜索</p>
      </${Popover}>
    </div>
    <${WatchList} />
    <div class="log" ref=${listRef} onScroll=${onScroll}>
      ${lines.map((entry) => html`<${Line} key=${entry.seq} entry=${entry} />`)}
      ${lines.length === 0 && html`<p class="empty">切换场景、战斗、手动操作和数值的变化会记在这里。点任何数值可以盯住它</p>`}
    </div>
  `;
}
