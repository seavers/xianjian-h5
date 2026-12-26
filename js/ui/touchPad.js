// 触屏方向盘：按住后手指滑到哪边就换到哪个方向，不必抬手；滑出盘外也继续有效
//
// 场景是斜 45 度的，行走时四个方向为斜向（上 = 右上），方向盘跟着转过来；菜单和战斗里是正向

const ANGLES = { right: 0, down: 90, left: 180, up: 270 };
const DEAD_ZONE = 0.2;     // 离中心多近不算推动，为半径的倍数
const STICKY_ANGLE = 12;   // 越过分界线这么多度才换方向，避免手指停在分界线上时来回跳
const REPEAT_DELAY = 400;  // 毫秒，在菜单里按住多久开始连续移动
const REPEAT_INTERVAL = 130;
const CHECK_INTERVAL = 100;

// 手指相对中心的偏移对应哪个方向，在中心附近时为 null；current 为正按住的方向
export function pickDirection(dx, dy, { radius, isDiagonal = false, current = null }) {
  if (Math.hypot(dx, dy) < radius * DEAD_ZONE) return null;

  const angle = Math.atan2(dy, dx) * 180 / Math.PI - (isDiagonal ? 45 : 0);
  const distanceTo = (direction) => Math.abs((angle - ANGLES[direction] + 900) % 360 - 180);
  if (current && distanceTo(current) < 45 + STICKY_ANGLE) return current;
  return Object.keys(ANGLES).reduce((best, direction) => distanceTo(direction) < distanceTo(best) ? direction : best);
}

// isDiagonal()：此刻方向是否为斜向；onChange(direction, ev)：换了方向，松开时为 null；
// onRepeat(direction, ev)：在正向时按住不放，定时触发
export function initTouchPad(pad, { isDiagonal, onChange, onRepeat }) {
  const knob = /** @type {HTMLElement} */ (pad.querySelector('.pad-knob'));
  const arrows = pad.querySelectorAll('[data-direction]');
  let pointerId = null;
  let current = null;
  let wasDiagonal = false;
  let repeatTimer;

  function setDirection(direction, ev) {
    if (direction === current) return;
    current = direction;
    arrows.forEach((arrow) => arrow.classList.toggle('is-active', arrow.getAttribute('data-direction') === direction));
    clearTimeout(repeatTimer);
    if (direction && !wasDiagonal) repeatTimer = setTimeout(repeat, REPEAT_DELAY, ev);
    onChange(direction, ev);
  }

  function repeat(ev) {
    repeatTimer = setTimeout(repeat, REPEAT_INTERVAL, ev);
    onRepeat(current, ev);
  }

  function follow(ev) {
    const { left, top, width, height } = pad.getBoundingClientRect();
    const [dx, dy] = [ev.clientX - left - width / 2, ev.clientY - top - height / 2];
    const radius = width / 2;
    const pull = Math.min(1, radius * 0.6 / Math.hypot(dx, dy)); // 圆钮跟着手指，但不出盘
    knob.style.transform = `translate(${dx * pull}px, ${dy * pull}px)`;
    setDirection(pickDirection(dx, dy, { radius, isDiagonal: wasDiagonal, current }), ev);
  }

  function release() {
    pointerId = null;
    knob.style.transform = '';
    setDirection(null);
  }

  // 走着走着打开了菜单或进入战斗时，按住的方向作废，要重新按，以免误动光标
  function checkMode() {
    if (isDiagonal() === wasDiagonal) return;
    if (pointerId !== null) release();
    wasDiagonal = !wasDiagonal;
    pad.classList.toggle('is-diagonal', wasDiagonal);
  }

  pad.addEventListener('pointerdown', (ev) => {
    if (pointerId !== null) return;
    checkMode();
    pointerId = ev.pointerId;
    pad.setPointerCapture(pointerId);
    follow(ev);
  });
  pad.addEventListener('pointermove', (ev) => {
    checkMode();
    if (ev.pointerId === pointerId) follow(ev);
  });
  pad.addEventListener('lostpointercapture', (ev) => {
    if (ev.pointerId === pointerId) release();
  });
  window.addEventListener('blur', release);
  setInterval(checkMode, CHECK_INTERVAL);
}
