import { UI } from './panel.js';
import { screens } from './screenStack.js';

// “否/是”两个按钮的横坐标：框的左边缘与文字
const DEFAULT_LAYOUT = { no: { box: 130, word: 146 }, yes: { box: 205, word: 221 } };

export const Confirm = {
  layout: DEFAULT_LAYOUT,
  isYes: false,

  // 弹出确认框，选“是”得到 true；选“否”或取消得到 false
  open(layout = DEFAULT_LAYOUT) {
    this.layout = layout;
    this.isYes = false; // 默认选中“否”，以防误操作
    return screens.open(this);
  },

  draw() {
    const { no, yes } = this.layout;
    const highlightColor = UI.getBlinkColor();

    UI.drawLabel(no.box, 100, 2);
    UI.drawWord(19, no.word, 109, this.isYes ? 0x000000 : highlightColor);

    UI.drawLabel(yes.box, 100, 2);
    UI.drawWord(20, yes.word, 109, this.isYes ? highlightColor : 0x000000);
  },

  onInput(input) {
    switch (input) {
      case 'left':
      case 'right':
        this.isYes = !this.isYes;
        break;
      case 'blank':
        screens.close(this, this.isYes);
        break;
      case 'ESC':
      case 'e':
        screens.close(this, false);
        break;
    }
  }
};
