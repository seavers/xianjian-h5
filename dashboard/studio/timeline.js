// 时间线：画面下方，按先后列出发生过的重要事情
import { getObjectName } from '../../js/data/objects.js';
import { formatTile } from '../../js/data/world.js';
import { React, html } from '../ui/react.js';
import { Ref } from '../ui/links.js';
import { formatScene } from '../places.js';
import { useJournal } from './useGame.js';

const { useEffect, useRef } = React;

const MAX_LINES = 200;
const BATTLE_RESULTS = { 0: '剧情中止', 1: '战败', 3: '胜利', 0xFFFF: '逃跑' };

// 有记录价值的调试命令；暂停、变速等不改变游戏内容的不列出
const COMMANDS = {
  teleport: ({ result }) => `手动传送到${formatScene(result.sceneId)}`,
  visitObject: ({ args, result }) => `手动走到物件 #${args.id} 旁边（${formatScene(result.sceneId)}）`,
  switchScene: ({ result }) => `手动切换到${formatScene(result.sceneId)}`,
  moveTo: ({ result }) => `手动移动到 ${formatTile(result)}`,
  obtainItem: ({ args }) => `手动获得${getObjectName(args.itemId)} × ${args.count ?? 1}`,
  useItem: ({ args }) => `手动使用${getObjectName(args.itemId)}`,
  equipItem: ({ args }) => `手动装备${getObjectName(args.itemId)}`,
  unequipItem: ({ result }) => `手动卸下${getObjectName(result.itemId)}`,
  setMoney: ({ args }) => `手动把金钱改为 ${args.amount}`,
  saveGame: ({ result }) => `存到存档 #${result.slot}`,
  saveNewGame: ({ result }) => `存到存档 #${result.slot}`,
  loadGame: ({ result }) => `读取存档 #${result.slot}`
};

function describeEvent(entry) {
  switch (entry.kind) {
    case 'scene': return html`进入 <${Ref} kind="scene" id=${entry.sceneId}>${formatScene(entry.sceneId)}</${Ref}>`;
    case 'battleStart': return html`战斗开始：<${Ref} kind="team" id=${entry.teamId}>敌队 #${entry.teamId}</${Ref}>`;
    case 'battleTurn': return `第 ${entry.turn} 回合`;
    case 'battleEnd': return `战斗结束：${BATTLE_RESULTS[entry.result] ?? entry.result}`;
    case 'command': return COMMANDS[entry.name]?.(entry) ?? null;
    default: return null;
  }
}

export function Timeline() {
  const { version, journal } = useJournal();
  const listRef = useRef(null);
  const lines = journal.getEntries()
    .map((entry) => ({ entry, text: describeEvent(entry) }))
    .filter(({ text }) => text !== null)
    .slice(-MAX_LINES);
  useEffect(() => { listRef.current.scrollTop = listRef.current.scrollHeight; }, [version]);
  return html`
    <div class="panel-head">
      <h2>时间线</h2><span class="grow"></span>
      <span class="dim">方向键行走　空格确认　Esc 菜单　E 行囊　S 状态</span>
    </div>
    <div class="log" ref=${listRef}>
      ${lines.map(({ entry, text }) => html`<div key=${entry.seq} class="log-line"><span>${text}</span></div>`)}
      ${lines.length === 0 && html`<p class="empty">切换场景、战斗和手动操作会记在这里</p>`}
    </div>
  `;
}
