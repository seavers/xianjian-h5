// 记录玩家正按住的方向。键盘和触屏只负责登记，每帧走不走、走几步由主循环决定，速度因此不受键盘重复频率影响
const held = [];
let tapped = null;

export const heldDirection = {
  // isTap：同时记一次轻点，按下后不到一帧就松开也能走一步
  press(direction, isTap) {
    if (!held.includes(direction)) held.push(direction);
    if (isTap) tapped = direction;
  },

  release(direction) {
    const index = held.indexOf(direction);
    if (index >= 0) held.splice(index, 1);
  },

  releaseAll() {
    held.length = 0;
    tapped = null;
  },

  // 本帧要走的方向：同时按住几个时以最后按下的为准，没有则返回 null
  take() {
    const direction = held.at(-1) ?? tapped;
    tapped = null;
    return direction;
  }
};
