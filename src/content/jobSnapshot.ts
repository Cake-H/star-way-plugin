/**
 * 投递记录识别的页面正文快照采集（对接说明 §5.1.1 参考实现）。
 * 仅采顶层 frame：判重键 pageUrl 以用户所见地址为准，iframe 内容不参与。
 */

/** 扩展侧粗截断上限（服务端仍会按配置兜底截断） */
const MAX_TEXT_CHARS = 10_000;

export type JobPageSnapshot = {
  pageUrl: string;
  pageTitle: string;
  textContent: string;
};

export function captureJobPageSnapshot(maxChars = MAX_TEXT_CHARS): JobPageSnapshot {
  const clone = document.body.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll(
      // data-sa-ignore-scan：扩展自身悬浮窗等注入节点，避免混入快照
      'script, style, noscript, nav, footer, header, aside, [hidden], [aria-hidden="true"], [data-sa-ignore-scan]'
    )
    .forEach((el) => el.remove());
  const textContent = (clone.innerText || "")
    .replace(/\s+/g, " ") // 压缩连续空白，减少 token 浪费
    .trim()
    .slice(0, maxChars);
  return {
    pageUrl: location.href,
    pageTitle: document.title || "",
    textContent,
  };
}
