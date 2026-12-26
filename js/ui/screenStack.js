// 界面栈：菜单、商店、确认框、标题页等都以"界面"的形式入栈，由这里统一负责
// 显示画布、切换输入模式、定时重绘，以及关闭后的还原
//
// 界面是一个普通对象：
//   draw()            绘制自身；画布由栈清空，从栈底到栈顶依次绘制
//   onInput(input)    处理按键，只有栈顶界面会收到；返回 Promise 时，完成前不再接收按键
//   tapInput          可选，触屏点击时改为发送这个按键（默认按点击位置换算成方向键）
//   permanent         可选，为 true 时 closeAll 不会关闭它（标题页）
import { state } from '../engine/state.js';

const REDRAW_INTERVAL = 80; // 毫秒，选中项的闪烁靠定时重绘实现

export function createScreenStack({ state, clearCanvas, setVisible }) {
  const entries = []; // { screen, resolve, uiModeBelow, busy }
  let timer = null;

  const top = () => entries[entries.length - 1];

  function redraw() {
    clearCanvas();
    entries.forEach(({ screen }) => screen.draw());
  }

  // 打开界面，返回的 Promise 在界面关闭时得到 close 传入的结果
  function open(screen) {
    return new Promise((resolve) => {
      entries.push({ screen, resolve, uiModeBelow: state.uiMode, busy: false });
      state.uiMode = 'menu';
      if (timer === null) {
        setVisible(true);
        timer = setInterval(redraw, REDRAW_INTERVAL);
      }
      redraw();
    });
  }

  // 关闭界面；叠在它上面的界面一并关闭，结果为 undefined。已经关闭的界面会被忽略
  function close(screen, result) {
    const index = entries.findIndex((entry) => entry.screen === screen);
    if (index === -1) return;

    const closed = entries.splice(index);
    state.uiMode = closed[0].uiModeBelow;
    if (entries.length === 0) {
      clearInterval(timer);
      timer = null;
      setVisible(false);
    } else {
      redraw();
    }
    closed.reverse().forEach((entry) => entry.resolve(entry.screen === screen ? result : undefined));
  }

  // 关闭全部界面，只留下栈底的常驻界面
  function closeAll() {
    const lowest = entries.find(({ screen }) => !screen.permanent);
    if (lowest) close(lowest.screen);
  }

  async function onInput(input) {
    const entry = top();
    if (!entry || entry.busy) return;

    entry.busy = true;
    try {
      const pending = entry.screen.onInput(input);
      if (entries.length > 0) redraw();
      await pending;
    } finally {
      entry.busy = false;
    }
    if (entries.length > 0) redraw();
  }

  // direction 为 null 表示点按没有对应的方向，只有指定了 tapInput 的界面会响应
  function onTap(direction) {
    const input = top()?.screen.tapInput ?? direction;
    return input ? onInput(input) : undefined;
  }

  return { open, close, closeAll, onInput, onTap };
}

export const screens = createScreenStack({
  state,
  clearCanvas() {
    const ctx = state.contexts.startup;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  },
  setVisible(visible) {
    document.getElementById('startup').style.display = visible ? 'block' : 'none';
  }
});
