// 暂停、单步与断点：在引擎的闸门处把流程拦下，等使用者放行
//
// 只能停在两件事之间（两条指令、两帧、两次战斗行动），所以“暂停”会等正在进行的这件事做完。
// 自动脚本（NPC 走动等）每帧有很多条，只有断点会停在它们上面。

export const STEP_KINDS = ['frame', 'instruction', 'action'];

/**
 * @param {{ onChange: () => void, findBreakpoint?: (kind: string, info: any) => string | null }} options
 */
export function createPauser({ onChange, findBreakpoint = () => null }) {
  let release = null;      // 停住时放行用的函数
  let stoppedAt = null;    // 停在哪里：{ kind, info, reason }
  let waitingFor = null;   // 'any' 表示尽快停下，其余为单步时等待的事件；null 表示正常运行
  let pauseReason = '';

  const isAuto = (kind, info) => kind === 'instruction' && info?.type === 'auto';

  function getReason(kind, info) {
    const breakpoint = findBreakpoint(kind, info);
    if (breakpoint) return breakpoint;
    if (isAuto(kind, info)) return null;
    if (waitingFor === 'any') return pauseReason;
    return waitingFor === kind ? '单步' : null;
  }

  // 作为闸门使用：不需要停时返回 undefined，否则返回放行时才完成的 Promise
  function gate(kind, info) {
    if (release) return undefined; // 已经停在别处，例如暂停时从菜单里使用道具
    const reason = getReason(kind, info);
    if (!reason) return undefined;

    waitingFor = null;
    stoppedAt = { kind, info, reason };
    const released = new Promise((resolve) => { release = resolve; });
    onChange();
    return released;
  }

  function letGo(next, answer) {
    waitingFor = next;
    const resolve = release;
    release = null;
    stoppedAt = null;
    resolve?.(answer);
    onChange();
  }

  return {
    gate,
    // 尽快停下；已经停住或正要停下时，保留原来的原因
    pause(reason = '已暂停') {
      if (release || waitingFor === 'any') return;
      pauseReason = reason;
      waitingFor = 'any';
      onChange();
    },
    resume: () => letGo(null),
    // 走一步，停在下一个同类事件之前
    step: (kind) => letGo(kind),
    // 放弃正在执行的脚本，然后继续运行
    abortScript: () => letGo(null, 'stop'),
    getStatus: () => ({ isPaused: release !== null, stoppedAt, waitingFor })
  };
}
