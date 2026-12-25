// 盯住数值与断点：满足条件时提示，或让游戏停下
//
// 盯住：{ key, when, value, isPausing }，key 见 values.js；when 为
//   change 有变化　　atMost 降到 value 或以下　　atLeast 升到 value 或以上
// 断点：{ kind, id }，kind 为
//   script  执行到编号为 id 的指令之前　　code   剧情执行到这种指令之前，id 为指令编号
//   npc     物件 id 的触发脚本开始时　　　scene  进入场景 id，0 表示任何场景
//   battle  与敌队 id 开战，-1 表示任何敌队
import { describeKey, formatChange } from './values.js';

const IS_MET = {
  change: () => true,
  // 只在越过界线的那一刻算数，免得在界线以下每次变化都提示
  atMost: ({ from, to }, value) => to <= value && from > value,
  atLeast: ({ from, to }, value) => to >= value && from < value
};
export const WATCH_CONDITIONS = Object.keys(IS_MET);

// 这批变化触发了哪些“盯住”：[{ watch, change }]
export const findMetWatches = (watches, changes) => changes.flatMap((change) => watches
  .filter(({ key, when, value }) => key === change.key && IS_MET[when](change, value))
  .map((watch) => ({ watch, change })));

// “灯笼 1 体力 30 → 18”
export function describeChange(change) {
  const { name, label } = describeKey(change.key);
  return `${[name, label].filter(Boolean).join(' ')} ${formatChange(change)}`;
}

export const BREAKPOINT_KINDS = ['script', 'code', 'npc', 'scene', 'battle'];
export const ANY_ID = { scene: 0, battle: -1 };

// 执行这条指令之前要不要停，返回原因
export function findInstructionBreakpoint(breakpoints, { scriptId, script, type, obj }) {
  for (const { kind, id } of breakpoints) {
    if (kind === 'script' && id === scriptId) return `断点 #${id}`;
    if (type === 'auto') continue; // 自动脚本一直在执行，只有指明编号时才停
    if (kind === 'code' && id === script.code) return '断点：这种指令';
    if (kind === 'npc' && type === 'trig' && obj?.type === 'npc' && obj.id === id && obj.trigScr === scriptId) return `断点：物件 #${id}`;
  }
  return null;
}

const EVENT_REASONS = { scene: '断点：进入场景', battle: '断点：战斗开始' };
export const findEventBreakpoint = (breakpoints, kind, id) =>
  (breakpoints.some((point) => point.kind === kind && (point.id === id || point.id === ANY_ID[kind])) ? EVENT_REASONS[kind] : null);
