// 盯住的数值与断点：保存在界面状态里，改动后同步给调试接口。条件的含义见 js/debug/watches.js
import { CommandError, game } from '../../js/debug/index.js';
import { getStudio, setStudio, showToast, useStudio } from './store.js';

// 先让调试接口检查一遍，通过了才保存
function change(command, field, next) {
  game.run(command, { [field]: next }).then(() => setStudio({ [field]: next }), (error) => showToast(error.message, true));
}

const setWatches = (watches) => change('setWatches', 'watches', watches);
export const setBreakpoints = (breakpoints) => change('setBreakpoints', 'breakpoints', breakpoints);

export const findWatch = (key) => getStudio().watches.find((watch) => watch.key === key);
export function putWatch(watch) {
  const { watches } = getStudio();
  setWatches(watches.some(({ key }) => key === watch.key) ? watches.map((other) => (other.key === watch.key ? watch : other)) : [...watches, watch]);
}
export const removeWatch = (key) => setWatches(getStudio().watches.filter((watch) => watch.key !== key));

const isSame = (a, b) => a.kind === b.kind && a.id === b.id;
export function toggleBreakpoint(kind, id) {
  const { breakpoints } = getStudio();
  const point = { kind, id };
  setBreakpoints(breakpoints.some((other) => isSame(other, point)) ? breakpoints.filter((other) => !isSame(other, point)) : [...breakpoints, point]);
}

// 组件里读取断点；开关见 toggleBreakpoint
export function useBreakpoints() {
  const { breakpoints } = useStudio();
  return { has: (kind, id) => breakpoints.some((point) => isSame(point, { kind, id })), toggle: toggleBreakpoint };
}

// 上次保存的内容可能已经不合规则，这时丢掉
async function restore(command, field) {
  try {
    await game.run(command, { [field]: getStudio()[field] });
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    setStudio({ [field]: [] });
  }
}

export function initAttention() {
  restore('setWatches', 'watches');
  restore('setBreakpoints', 'breakpoints');
  game.on('watch', (text) => showToast(`盯住：${text}`));
}
