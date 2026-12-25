// 脚本的走向：一条指令之后可能执行哪些指令，以及从某处出发会执行到的全部指令
import { state } from '../engine/state.js';
import { getInstructionParams } from './instructions.js';

const CODE = { end: 0x00, endAndAdvance: 0x01, endAndEnter: 0x02, goto: 0x03, loadSave: 0x4E, quit: 0xA0, jumpRandomly: 0xA2 };

/**
 * next   接着执行的指令，没有时为 null
 * jumps  满足条件时跳去的指令
 * later  这次到此结束，下次触发时开始的指令，没有时为 null
 * @returns {{ next: number | null, jumps: number[], later: number | null }}
 */
export function getFlow(scriptId) {
  const { code, param1, param2, param3 } = state.scripts[scriptId];
  const following = scriptId + 1;
  switch (code) {
    case CODE.end: case CODE.loadSave: case CODE.quit: return { next: null, jumps: [], later: null };
    case CODE.endAndAdvance: return { next: null, jumps: [], later: following };
    // 带次数的，次数用完后往下走
    case CODE.endAndEnter: return { next: param2 > 0 ? following : null, jumps: [], later: param1 };
    case CODE.goto: return { next: param2 > 0 ? following : null, jumps: [param1], later: null };
    case CODE.jumpRandomly: return { next: null, jumps: Array.from({ length: Math.max(1, param1) }, (_, i) => following + i), later: null };
    default: {
      const values = [param1, param2, param3];
      const jumps = getInstructionParams(code).flatMap((param, i) => (['jump', 'call'].includes(param?.type) && values[i] > 0 ? [values[i]] : []));
      return { next: following, jumps, later: null };
    }
  }
}

// 从 startId 出发可能执行到的指令，先顺着往下走，再走各个分支
export function walkScript(startId) {
  const visited = new Set();
  const stack = [startId];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!(id > 0) || visited.has(id) || !state.scripts[id]) continue;
    visited.add(id);
    const { next, jumps, later } = getFlow(id);
    stack.push(...[later, ...[...jumps].reverse(), next].filter((target) => target !== null));
  }
  return [...visited];
}

// 依次列出一段脚本，直到这一段走完（之后的指令不会接着执行）。isTruncated 表示太长，没有列完
export function listScript(startId, maxLines) {
  const ids = [];
  let id = startId;
  while (state.scripts[id] && ids.length < maxLines) {
    ids.push(id);
    const { next, later } = getFlow(id);
    if (next === null && later !== id + 1) return { ids, isTruncated: false };
    id++;
  }
  return { ids, isTruncated: !!state.scripts[id] };
}
