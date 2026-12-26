import { UI } from './panel.js';
import { screens } from './screenStack.js';

// “否/是”两个按钮的横坐标：框的左边缘与文字
// 词条编号
export const YES_NO = { no: 19, yes: 20 };
export const ON_OFF = { no: 17, yes: 18 };

const DEFAULT_LAYOUT = { no: { box: 130, word: 146 }, yes: { box: 205, word: 221 } };

export const Confirm = {
  layout: DEFAULT_LAYOUT,
  words: YES_NO,
  initial: false,
  isYes: false,

  // 弹出确认框，选“是”得到 true，选“否”得到 false，取消得到 initial。默认选中“否”，以防误操作
  open(layout = DEFAULT_LAYOUT, { words = YES_NO, initial = false } = {}) {
    Object.assign(this, { layout, words, initial, isYes: initial });
    return screens.open(this);
  },

  draw() {
    const { no, yes } = this.layout;
    const highlightColor = UI.getBlinkColor();

    UI.drawLabel(no.box, 100, 2);
    UI.drawWord(this.words.no, no.word, 109, this.isYes ? 0x000000 : highlightColor);

    UI.drawLabel(yes.box, 100, 2);
    UI.drawWord(this.words.yes, yes.word, 109, this.isYes ? highlightColor : 0x000000);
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
        screens.close(this, this.initial);
        break;
    }
  }
};
