/**
 * 页面内悬浮窗：替代浏览器侧栏 / action popup。
 * - 点击工具栏扩展图标切换显隐（SW 发 TOGGLE_FLOAT_PANEL）；
 * - 点击页面不会关闭（非 popup 生命周期语义），仅头部「×」手动关闭；
 * - 开启状态按 tab 存入 session storage：整页刷新 / SPA 跳转后自动恢复悬浮；
 * - 面板本体是 iframe（chrome-extension://popup.html）：登录/同步/一键填表逻辑
 *   与原 popup 完全一致，无需在 content script 复制 UI。
 */

const HOST_ID = "__sa_floatpanel_host";

let panelOpen = false;

function notifyState(open: boolean): void {
  try {
    chrome.runtime.sendMessage({ type: "FLOAT_PANEL_SET_STATE", open }, () => {
      void chrome.runtime.lastError;
    });
  } catch {
    /* SW 未就绪等 */
  }
}

function removePanelDom(): void {
  document.getElementById(HOST_ID)?.remove();
}

function buildPanel(onClose: () => void): HTMLElement {
  const host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("data-sa-ignore-scan", "1");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .sa-panel {
        position: fixed; top: 72px; right: 16px;
        width: 384px; height: min(660px, calc(100vh - 96px));
        min-width: 340px; min-height: 420px;
        display: flex; flex-direction: column;
        background: #0d0d12; color: #e8e6e0;
        border: 1px solid rgba(232, 163, 61, .35);
        border-radius: 14px;
        box-shadow: 0 16px 48px rgba(0, 0, 0, .55);
        z-index: 2147483647; overflow: hidden; resize: both;
        font-family: "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif;
      }
      .sa-head {
        flex: none; display: flex; align-items: center; gap: 8px;
        padding: 8px 10px; cursor: move; user-select: none;
        background: linear-gradient(180deg, #16161b, #131318);
        border-bottom: 1px solid rgba(232, 230, 224, .12);
      }
      .sa-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #e8a33d; }
      .sa-title { flex: 1; font-size: 13px; font-weight: 600; letter-spacing: .02em; }
      .sa-close {
        flex: none; width: 24px; height: 24px; border: 0; border-radius: 7px;
        background: transparent; color: #9a968e; font-size: 15px; line-height: 1;
        cursor: pointer; padding: 0;
      }
      .sa-close:hover { background: rgba(232, 163, 61, .14); color: #f0bc66; }
      iframe { flex: 1; border: 0; width: 100%; background: #08080c; }
    </style>
    <div class="sa-panel">
      <div class="sa-head">
        <span class="sa-dot"></span>
        <span class="sa-title">智能投递助手</span>
        <button type="button" class="sa-close" title="关闭悬浮窗">×</button>
      </div>
      <iframe src="${chrome.runtime.getURL("popup.html")}" title="智能投递助手面板"></iframe>
    </div>
  `;
  const panel = shadow.querySelector(".sa-panel") as HTMLElement;
  const head = shadow.querySelector(".sa-head") as HTMLElement;
  shadow.querySelector(".sa-close")!.addEventListener("click", (e) => {
    e.stopPropagation();
    onClose();
  });

  // 头部拖拽移动（pointer capture；钳制在视口内，防止拖丢）
  let drag: { dx: number; dy: number } | null = null;
  head.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest(".sa-close")) return;
    const r = panel.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    panel.style.left = `${r.left}px`;
    panel.style.top = `${r.top}px`;
    panel.style.right = "auto";
    try {
      head.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
  });
  head.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const x = Math.min(
      Math.max(0, e.clientX - drag.dx),
      window.innerWidth - Math.min(panel.offsetWidth, 160)
    );
    const y = Math.min(
      Math.max(0, e.clientY - drag.dy),
      window.innerHeight - 48
    );
    panel.style.left = `${x}px`;
    panel.style.top = `${y}px`;
  });
  const endDrag = () => {
    drag = null;
  };
  head.addEventListener("pointerup", endDrag);
  head.addEventListener("pointercancel", endDrag);
  return host;
}

export function openFloatPanel(): void {
  if (window.top !== window.self) return;
  if (panelOpen && document.getElementById(HOST_ID)) return;
  removePanelDom();
  document.documentElement.appendChild(buildPanel(() => closeFloatPanel()));
  panelOpen = true;
  notifyState(true);
}

export function closeFloatPanel(): void {
  removePanelDom();
  if (panelOpen) {
    panelOpen = false;
    notifyState(false);
  }
}

/** 切换显隐；返回切换后的开启状态（供 SW 响应/调试） */
export function toggleFloatPanel(): boolean {
  if (panelOpen && document.getElementById(HOST_ID)) {
    closeFloatPanel();
  } else {
    openFloatPanel();
  }
  return panelOpen;
}

/** 页面加载后：本 tab 此前开着悬浮窗（含刷新前）则自动恢复 */
export function restoreFloatPanelIfNeeded(): void {
  if (window.top !== window.self) return;
  try {
    chrome.runtime.sendMessage({ type: "FLOAT_PANEL_GET_STATE" }, (r) => {
      if (chrome.runtime.lastError) return;
      if (r && (r as { open?: boolean }).open) openFloatPanel();
    });
  } catch {
    /* SW 未就绪等 */
  }
}
