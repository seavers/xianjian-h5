// 在页面这一头管理后台线程：第一次用时才启动，把资源送过去；中止就是停掉它，下次重新启动
import { CommandError } from '../debug/errors.js';

/**
 * @param {() => any} createWorker
 * @param {() => Record<string, Uint8Array>} getFiles 已经下载好的资源，文件名 → 内容
 */
export function createSimulator(createWorker, getFiles) {
  let worker = null;
  let current = null; // 正在进行的任务：{ onProgress, resolve, reject }

  function finish(settle) {
    const task = current;
    current = null;
    if (task) settle(task);
  }
  function discardWorker() {
    worker?.terminate();
    worker = null;
  }
  function fail(message) {
    discardWorker(); // 出错后内部状态不可靠，下次重新启动
    finish(({ reject }) => reject(new CommandError(message)));
  }

  function getWorker() {
    if (worker) return worker;
    const created = createWorker();
    created.onmessage = ({ data }) => {
      if (created !== worker) return; // 已经停掉的线程，它发出的消息可能还在路上
      if (data.type === 'progress') current?.onProgress(data.schemeIndex, data.fights);
      else if (data.type === 'done') finish(({ resolve }) => resolve(true));
      else fail(`模拟出错：${data.message}`);
    };
    created.onerror = (event) => { if (created === worker) fail(`后台线程启动失败：${event.message || '浏览器不支持'}`); };
    created.postMessage({ type: 'init', files: getFiles() });
    worker = created;
    return worker;
  }

  return {
    // 全部打完返回 true，中途停止返回 false；onProgress(方案序号, 新打完的场次)
    run(job, onProgress) {
      if (current) throw new CommandError('正在模拟，请等它结束或先停止');
      return new Promise((resolve, reject) => {
        current = { onProgress, resolve, reject };
        getWorker().postMessage({ type: 'run', job });
      });
    },
    stop() {
      if (!current) return;
      discardWorker();
      finish(({ resolve }) => resolve(false));
    }
  };
}
