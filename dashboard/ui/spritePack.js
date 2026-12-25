// 战斗贴图包：一个包里有若干帧，敌人、角色造型与仙术特效都是这种格式
import { loadSpriteFrame } from '../../js/battle/battleData.js';
import { load, loadMkf } from '../../js/resources/loader.js';
import { deyj } from '../../js/utils/deyj.js';

const MAX_CACHED = 24;
const cached = new Map();

// 刀光与施法闪光单独存放在 data.mkf #10，而且没有压缩
export const FLASH_FILE = 'data10';

export function openSpritePack(file, packId) {
  const key = `${file} ${packId}`;
  let pack = cached.get(key);
  if (!pack) {
    const data = file === FLASH_FILE ? loadMkf('data.mkf', 10) : deyj(loadMkf(file, packId));
    const getFrame = (index) => loadSpriteFrame(data, index) ?? null;
    let count = data ? data.getShort(0) : 0;
    while (count > 0 && !getFrame(count - 1)) count--; // 末尾常有空的占位
    pack = { count, getFrame };
  }
  cached.delete(key);
  cached.set(key, pack);
  if (cached.size > MAX_CACHED) cached.delete(cached.keys().next().value);
  return pack;
}

// 文件里有多少个包：开头是各包的偏移，比包数多一个
export const countPacks = (file) => (file === FLASH_FILE ? 1 : load(file).getInt(0) / 4 - 1);
