/**
 * 页面内悬浮窗外壳：承载 popup.html iframe。
 * - 点击工具栏扩展图标切换显隐（SW 发 TOGGLE_FLOAT_PANEL）；
 * - 点击页面不会关闭（非 popup 生命周期语义）：× / ESC / 再点扩展图标关闭；
 * - 开启状态按 tab 存入 session storage：整页刷新 / SPA 跳转后自动恢复悬浮；
 * - 标题栏由 iframe 内 popup 渲染（含账号/退出/×）：拖拽、关闭、ESC、面板高度
 *   都通过 postMessage 从 popup 转发到本外壳执行；
 * - 面板高 fit-content：popup 用 ResizeObserver 上报内容高度，外壳跟随（上限视口高）。
 */

const HOST_ID = "__sa_floatpanel_host";
const PANEL_W = 380;
const PANEL_BORDER = 1;
const VIEWPORT_MARGIN = 16;
const HINT_SEEN_KEY = "saPanelHintSeen";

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

function buildPanel(): { host: HTMLElement; iframe: HTMLIFrameElement } {
  const host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("data-sa-ignore-scan", "1");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .sa-panel {
        --sa-panel-top: min(72px, max(0px, calc(100vh - 48px)));
        box-sizing: border-box;
        position: fixed; top: var(--sa-panel-top); right: ${VIEWPORT_MARGIN}px;
        width: min(${PANEL_W + PANEL_BORDER * 2}px, calc(100vw - ${VIEWPORT_MARGIN * 2}px));
        height: ${320 + PANEL_BORDER * 2}px;
        max-height: max(0px, calc(100vh - var(--sa-panel-top) - ${VIEWPORT_MARGIN}px));
        display: flex; flex-direction: column;
        background: #0A0A0D; color: #E8E6E0;
        border: ${PANEL_BORDER}px solid rgba(232, 230, 224, .12);
        border-radius: 12px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, .5);
        z-index: 2147483647; overflow: hidden;
        font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif;
      }
      iframe { flex: 1; border: 0; width: 100%; min-height: 0; background: #0A0A0D; }
      .sa-toast {
        position: absolute; top: 52px; left: 50%;
        transform: translateX(-50%);
        padding: 7px 12px;
        font-size: 12px; line-height: 1.4; white-space: nowrap;
        color: #E8E6E0; background: #16161B;
        border: 1px solid rgba(232, 163, 61, .35);
        border-radius: 10px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, .45);
        opacity: 0; pointer-events: none;
        transition: opacity .2s ease;
      }
      .sa-toast.show { opacity: 1; }
      @media (prefers-reduced-motion: reduce) {
        .sa-toast { transition: none; }
      }
    </style>
    <div class="sa-panel">
      <iframe src="${chrome.runtime.getURL("popup.html")}" title="星途·智能求职助手面板"></iframe>
      <div class="sa-toast" id="sa-toast" role="status"></div>
    </div>
  `;
  const iframe = shadow.querySelector("iframe") as HTMLIFrameElement;
  return { host, iframe };
}

/** 首次使用一次性 toast：说明拖动与 ESC（之后不再打扰） */
async function maybeShowDragHint(shadow: ShadowRoot): Promise<void> {
  try {
    const v = await chrome.storage.local.get(HINT_SEEN_KEY);
    if (v[HINT_SEEN_KEY]) return;
    const toast = shadow.getElementById("sa-toast");
    if (!toast) return;
    toast.textContent = "拖动标题栏移动面板 · 按 ESC 关闭";
    requestAnimationFrame(() => toast.classList.add("show"));
    setTimeout(() => toast.classList.remove("show"), 4500);
    await chrome.storage.local.set({ [HINT_SEEN_KEY]: true });
  } catch {
    /* storage 不可用则跳过提示 */
  }
}

export function openFloatPanel(): void {
  if (window.top !== window.self) return;
  if (panelOpen && document.getElementById(HOST_ID)) return;
  closeFloatPanel();

  const { host, iframe } = buildPanel();
  const panel = host.shadowRoot!.querySelector(".sa-panel") as HTMLElement;
  document.documentElement.appendChild(host);
  panelOpen = true;
  notifyState(true);
  void maybeShowDragHint(host.shadowRoot!);

  /* —— popup iframe 转发来的指令 —— */
  const clampIntoViewport = (left: number, top: number) => ({
    left: Math.min(
      Math.max(0, left),
      window.innerWidth - Math.min(panel.offsetWidth, 160)
    ),
    top: Math.min(Math.max(0, top), Math.max(0, window.innerHeight - 48)),
  });

  const onMessage = (e: MessageEvent) => {
    if (e.source !== iframe.contentWindow) return;
    const d = e.data as { sa?: string; h?: number; x?: number; y?: number };
    if (!d || typeof d !== "object") return;
    switch (d.sa) {
      case "close":
        closeFloatPanel();
        break;
      case "resize": {
        if (typeof d.h !== "number" || !Number.isFinite(d.h) || d.h <= 0) break;
        const height = `${Math.ceil(d.h) + PANEL_BORDER * 2}px`;
        if (panel.style.height !== height) panel.style.height = height;
        break;
      }
      case "drag-start": {
        if (typeof d.x !== "number" || typeof d.y !== "number") break;
        const r = panel.getBoundingClientRect();
        panel.style.left = `${r.left}px`;
        panel.style.setProperty("--sa-panel-top", `${r.top}px`);
        panel.style.right = "auto";
        // iframe 铺满面板，抓取点偏移即 iframe 内坐标；拖动期间禁掉 iframe 命中，
        // 让 pointermove 全部落到页面侧，用页面坐标直接定位（无坐标系反馈 → 不抖）
        const grabX = d.x + PANEL_BORDER;
        const grabY = d.y + PANEL_BORDER;
        iframe.style.pointerEvents = "none";
        const onDragMove = (ev: PointerEvent) => {
          const { left, top } = clampIntoViewport(
            ev.clientX - grabX,
            ev.clientY - grabY
          );
          panel.style.left = `${left}px`;
          panel.style.setProperty("--sa-panel-top", `${top}px`);
        };
        const onDragEnd = () => {
          iframe.style.pointerEvents = "";
          window.removeEventListener("pointermove", onDragMove, true);
          window.removeEventListener("pointerup", onDragEnd, true);
          window.removeEventListener("pointercancel", onDragEnd, true);
        };
        window.addEventListener("pointermove", onDragMove, true);
        window.addEventListener("pointerup", onDragEnd, true);
        window.addEventListener("pointercancel", onDragEnd, true);
        break;
      }
    }
  };
  window.addEventListener("message", onMessage);

  /* 页面侧 ESC（焦点不在 iframe 内时）也可关闭。
     仅响应真实用户按键（isTrusted）：填充引擎会向页面控件派发合成 Escape
     来关闭下拉弹层（applyAssignments/formScan），不拦截会把面板误关 */
  const onKeydown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && e.isTrusted) closeFloatPanel();
  };
  window.addEventListener("keydown", onKeydown, true);

  // 关闭时清理本面板注册的监听（host 上挂一份，closeFloatPanel 统一取）
  (host as unknown as { __saCleanup?: () => void }).__saCleanup = () => {
    window.removeEventListener("message", onMessage);
    window.removeEventListener("keydown", onKeydown, true);
  };
}

export function closeFloatPanel(): void {
  const host = document.getElementById(HOST_ID);
  if (host) {
    (host as unknown as { __saCleanup?: () => void }).__saCleanup?.();
    host.remove();
  }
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
