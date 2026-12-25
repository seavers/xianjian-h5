// 原版文字：词条（word.dat）、说明（desc.dat）、对白（m.msg），统一转成简体
import { state } from '../engine/state.js';
import { loadMkf } from '../resources/loader.js';
import { loadMsg } from '../resources/pal.js';
import { toSimplified } from '../utils/t2s.js';

const decoder = new TextDecoder('big5');
// “乾坤”里的乾不能简化成干
const decode = (bytes) => toSimplified(decoder.decode(new Uint8Array(bytes)).trim()).replaceAll('干坤', '乾坤');

const cache = new Map();
function remember(key, create) {
  if (!cache.has(key)) cache.set(key, create());
  return cache.get(key);
}

// 词条：角色、物品、仙术、敌人、毒与界面用语共用一张表；没有内容时返回空字符串
export function getWordText(wordId) {
  const word = state.words[wordId];
  if (!word) return '';
  return remember(`word ${wordId}`, () => decode(Array.from({ length: word.length }, (_, i) => word.getByte(i))));
}

// 物品与仙术的说明，“*” 表示换行；没有说明时返回空字符串
export function getDescText(objId) {
  const text = state.desc?.[objId];
  if (!text) return '';
  return remember(`desc ${objId}`, () =>
    decode(Array.from({ length: text.length }, (_, i) => (text.getByte(i) === 0x2A ? 0x0A : text.getByte(i)))));
}

export const getMessageCount = () => remember('message count', () => loadMkf('sss.mkf', 3).length / 4 - 1);

// 对白原文里的控制符：引号、短横、单引号表示颜色，“$”“~” 后面跟两位数字表示打字速度与停顿
const COLOR_MARKS = new Set([0x22, 0x27, 0x2D]);
const TIMING_MARKS = new Set([0x24, 0x7E]);

export function getMessageText(messageId) {
  if (!(messageId >= 0 && messageId < getMessageCount())) return '';
  return remember(`message ${messageId}`, () => {
    const text = loadMsg(messageId);
    const bytes = [];
    for (let i = 0; i < (text?.length ?? 0); i++) {
      const byte = text.getByte(i);
      if (byte > 0x80) bytes.push(byte, text.getByte(++i));
      else if (TIMING_MARKS.has(byte)) i += 2;
      else if (!COLOR_MARKS.has(byte)) bytes.push(byte);
    }
    return decode(bytes);
  });
}
