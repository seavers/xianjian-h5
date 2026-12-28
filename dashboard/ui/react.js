// React 与 htm 由页面用 <script> 引入，挂在 window 上
const globals = /** @type {any} */ (window);
export const React = globals.React;
export const ReactDOM = globals.ReactDOM;
export const html = globals.htm.bind(React.createElement);

// 像素化等比缩放自适应绘制 Canvas 辅助函数
export function drawPixelatedToCanvas(srcCanvas, destCanvas) {
  if (!destCanvas) {
    return;
  }

  const ctx = destCanvas.getContext('2d');
  ctx.clearRect(0, 0, destCanvas.width, destCanvas.height);

  if (!srcCanvas) {
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.lineWidth = 1;
    ctx.strokeRect(4, 4, destCanvas.width - 8, destCanvas.height - 8);
    return;
  }

  // 放大时取整数倍，避免像素大小不一；放不下时按比例平滑缩小，否则会丢掉细节
  const scale = Math.min(destCanvas.width / srcCanvas.width, destCanvas.height / srcCanvas.height);
  const cleanScale = scale >= 1 ? Math.floor(scale) : scale;
  ctx.imageSmoothingEnabled = scale < 1;
  ctx.imageSmoothingQuality = 'high';
  const dx = (destCanvas.width - srcCanvas.width * cleanScale) / 2;
  const dy = (destCanvas.height - srcCanvas.height * cleanScale) / 2;

  ctx.drawImage(srcCanvas, dx, dy, srcCanvas.width * cleanScale, srcCanvas.height * cleanScale);
}

// 立即画一次，画布被浏览器清空又恢复后再画一次。返回取消监听的函数，供 useEffect 使用
export function drawAndRestore(canvas, draw) {
  draw();
  canvas.addEventListener('contextrestored', draw);
  return () => canvas.removeEventListener('contextrestored', draw);
}

// 统一控制精灵贴图/动画播放周期的自定义 Hook
export function useSpritePlayer({ playSpeed, isPlaying, maxFrames, onFrameChange }) {
  const [frame, setFrame] = React.useState(0);

  React.useEffect(() => {
    if (!isPlaying || maxFrames <= 0) return;
    const interval = setInterval(() => {
      setFrame(prev => {
        const next = (prev + 1) % maxFrames;
        if (onFrameChange) onFrameChange(next);
        return next;
      });
    }, playSpeed);
    return () => clearInterval(interval);
  }, [isPlaying, maxFrames, playSpeed, onFrameChange]);

  return [frame, setFrame];
}

