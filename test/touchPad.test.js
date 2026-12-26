// 触屏方向盘测试：换向、分界线、连续移动，以及场景与菜单之间切换
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

globalThis.window ??= /** @type {any} */ (new EventTarget());
const { initTouchPad, pickDirection } = await import('../js/ui/touchPad.js');

const RADIUS = 100;
const pick = (dx, dy, options = {}) => pickDirection(dx, dy, { radius: RADIUS, ...options });

test('正向时往哪边推就是哪个方向', () => {
  assert.deepEqual([pick(0, -50), pick(50, 0), pick(0, 50), pick(-50, 0)], ['up', 'right', 'down', 'left']);
});

test('斜向时与主角在场景里实际走的方向一致', () => {
  const diagonal = { isDiagonal: true };
  assert.deepEqual(
    [pick(50, -50, diagonal), pick(50, 50, diagonal), pick(-50, 50, diagonal), pick(-50, -50, diagonal)],
    ['up', 'right', 'down', 'left']
  );
});

test('手指在中心附近时不算推动', () => {
  assert.equal(pick(0, 0), null);
  assert.equal(pick(10, 10, { current: 'up' }), null);
});

test('刚越过分界线时保持原方向，越过多一些才换', () => {
  assert.equal(pick(50, -45, { current: 'up' }), 'up');
  assert.equal(pick(50, -45), 'right');
  assert.equal(pick(50, -20, { current: 'up' }), 'right');
});

// ---- 按住与滑动 ----

let pad, log, isDiagonal;

function createPad() {
  const classes = { toggle() {} };
  const arrows = ['up', 'right', 'down', 'left'].map((direction) => ({ classList: classes, getAttribute: () => direction }));
  return Object.assign(new EventTarget(), {
    classList: classes,
    querySelector: () => ({ style: {} }),
    querySelectorAll: () => arrows,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: RADIUS * 2, height: RADIUS * 2 }),
    setPointerCapture() {}
  });
}

// x、y 为相对盘中心的位置
const fire = (type, x = 0, y = 0, pointerId = 1) =>
  pad.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX: RADIUS + x, clientY: RADIUS + y }));

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  pad = createPad();
  log = [];
  isDiagonal = false;
  initTouchPad(pad, {
    isDiagonal: () => isDiagonal,
    onChange: (direction) => log.push(direction),
    onRepeat: (direction) => log.push(`${direction}…`)
  });
});

test('不抬手就能滑到别的方向，滑出盘外仍有效，松手即停', () => {
  fire('pointerdown', 0, -50);
  fire('pointermove', 5, -60);
  fire('pointermove', 300, 0);
  fire('lostpointercapture');
  assert.deepEqual(log, ['up', 'right', null]);
});

test('另一根手指碰到方向盘时不受影响', () => {
  fire('pointerdown', 0, -50);
  fire('pointerdown', 50, 0, 2);
  fire('pointermove', 50, 0, 2);
  fire('lostpointercapture', 0, 0, 2);
  assert.deepEqual(log, ['up']);
});

test('在菜单里按住不放会连续移动，松手后停止', () => {
  fire('pointerdown', 0, 50);
  mock.timers.tick(399);
  assert.deepEqual(log, ['down']);
  mock.timers.tick(1);
  mock.timers.tick(130);
  assert.deepEqual(log, ['down', 'down…', 'down…']);
  fire('lostpointercapture');
  mock.timers.tick(1000);
  assert.deepEqual(log, ['down', 'down…', 'down…', null]);
});

test('行走中打开菜单时，按住的方向作废，要重新按', () => {
  isDiagonal = true;
  fire('pointerdown', 50, -50);
  mock.timers.tick(1000);
  assert.deepEqual(log, ['up'], '行走由主循环推进，不需要连续触发');
  isDiagonal = false;
  mock.timers.tick(100);
  fire('pointermove', 0, 50);
  mock.timers.tick(1000);
  assert.deepEqual(log, ['up', null]);
  fire('pointerdown', 0, 50);
  assert.equal(log.at(-1), 'down');
});
