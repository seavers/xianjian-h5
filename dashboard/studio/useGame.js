// 在组件里读取游戏：数据变化时重画，没有变化时不重画
import { CommandError, game } from '../../js/debug/index.js';
import { React } from '../ui/react.js';
import { showToast } from './store.js';

const { useRef, useSyncExternalStore } = React;

function isEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && isEqual(a[key], b[key]));
}

const subscribe = (listener) => game.on('update', listener);

// selector(state, live) 只能返回新建的普通数据，不能直接返回 state 里的对象：
// 游戏会就地修改它们，前后拿到的是同一个，无从得知变没变
export function useGame(selector) {
  const previous = useRef(undefined);
  return useSyncExternalStore(subscribe, () => {
    const next = game.read(selector);
    if (!isEqual(previous.current, next)) previous.current = next;
    return previous.current;
  });
}

// 执行命令并提示结果。message 为成功时的说明，也可以是由结果生成说明的函数；返回结果，被拒绝时返回 null
export async function runCommand(name, args, message) {
  try {
    const result = await game.run(name, args);
    if (message) showToast(typeof message === 'function' ? message(result) : message);
    return result ?? true;
  } catch (error) {
    if (!(error instanceof CommandError)) console.error(error);
    showToast(error instanceof CommandError ? error.message : `执行失败：${error.message}`, true);
    return null;
  }
}

// 日志：内容多且只增不改，因此只比较版本号，变化后直接读取原件
let journal = null;
export function useJournal() {
  const version = useGame((_state, live) => { journal = live.journal; return live.journal.getVersion(); });
  return { version, journal };
}
