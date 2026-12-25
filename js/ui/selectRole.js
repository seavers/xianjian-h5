import { state } from '../engine/state.js';
import { UI } from './panel.js';
import { update } from './draw.js';
import { screens } from './screenStack.js';

export const SelectRole = {
  selectedIndex: 0,

  // 选择一名队员，得到其在队伍中的序号；取消得到 -1
  open() {
    this.selectedIndex = 0;
    update(true); // 先把场景画到最新，菜单期间场景不再刷新
    return screens.open(this);
  },

  draw() {
    const highlightColor = UI.getBlinkColor();

    // 红木纹卷轴框，高度随队伍人数变化
    UI.drawModalBox(110, 50, 4, state.party.length);
    state.party.forEach(({ index }, i) => {
      const color = i === this.selectedIndex ? highlightColor : 0x000000;
      UI.drawWord(state.roles[index].nameId, 125, 63 + i * 18, color);
    });
  },

  onInput(input) {
    const partyCount = state.party.length;
    switch (input) {
      case 'up':
        this.selectedIndex = (this.selectedIndex - 1 + partyCount) % partyCount;
        break;
      case 'down':
        this.selectedIndex = (this.selectedIndex + 1) % partyCount;
        break;
      case 'blank':
        screens.close(this, this.selectedIndex);
        break;
      case 'ESC':
      case 'e':
        screens.close(this, -1);
        break;
    }
  }
};
