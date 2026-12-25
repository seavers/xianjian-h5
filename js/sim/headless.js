// 没有页面的环境（后台线程、Node 测试）里，补上战斗代码要用到的最少几样浏览器功能：画布只收不画，没有声音
// 须在引入战斗代码之前引入

/** @type {any} 有的环境没有 document 等，因此当作普通对象 */
const root = globalThis;

// 任何绘图方法都可以调用，创建图像数据的方法返回够大的缓冲区
export function createContext() {
  const createImageData = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
  const members = {
    canvas: { width: 320, height: 200, style: {} }, createImageData,
    getImageData: (_x, _y, width, height) => createImageData(width, height), measureText: () => ({ width: 0 })
  };
  return new Proxy(members, {
    get: (target, key) => (key in target ? target[key] : () => {}),
    set: (target, key, value) => { target[key] = value; return true; }
  });
}

root.window ??= root;
root.document ??= {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: createContext }),
  getElementById: () => null
};
root.localStorage ??= { length: 0, key: () => null, getItem: (key) => (key === 'sound_enabled' ? 'false' : null), setItem() {} };
root.alert ??= (message) => { throw new Error(message); };
