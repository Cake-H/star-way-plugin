import "./popup.css";
import { reviewPlan } from "../shared/sourceReview";
import type { PluginPageFormFieldDto } from "../shared/pluginTypes";
import {
  fetchAutofillFeedbackStats,
  fetchResumeDetail,
  getAutofillPlanTask,
  logoutRemote,
  sendSmsCode,
  smsLogin,
} from "../shared/api";
import { SITE_URL } from "../shared/config";
import type {
  PluginAutofillPlanTaskSnapshotVO,
  PluginBlockedFieldDto,
  PluginFieldAssignmentDto,
  PluginJobApplicationParseResultVO,
} from "../shared/pluginTypes";
import { clearAuth, clearResumeSession, setAuth } from "../shared/storage";

const CN_PHONE = /^1[3-9]\d{9}$/;

const POLL_FIRST_MS = 480;
const POLL_BASE_MS = 880;
const POLL_SLOW_MS = 1600;
const POLL_SLOW_AFTER_MS = 30_000;
/** 本地等待上限（对接说明 §9：建议 3~5 分钟，超时停止轮询提示重试） */
const AUTOFILL_MAX_WAIT_MS = 5 * 60_000;
/** 本地看门狗：RUNNING 超过该时长仍未终态时，给用户明确提示（不是干等） */
const AUTOFILL_WATCHDOG_NOTICE_MS = 120_000;
/** 填入完成态停留时长，随后恢复可用态 */
const CTA_DONE_MS = 2000;

function needsBirthDateReview(assignment: PluginFieldAssignmentDto): boolean {
  const name = `${assignment.labelText ?? ""} ${assignment.i18nLabel ?? ""} ${assignment.clientFieldKey ?? ""}`;
  if (!/出生|生日|birth/i.test(name)) return false;
  const match = (assignment.value ?? "").trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
  if (!match) return false;
  const [, y, m, d] = match;
  const year = Number(y), month = Number(m), day = Number(d);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return true;
  const now = new Date();
  const birthdayPending = now.getMonth() < month - 1 || (now.getMonth() === month - 1 && now.getDate() < day);
  const age = now.getFullYear() - year - Number(birthdayPending);
  return age < 16 || age > 75;
}

const CTA_DESC_DEFAULT = "采集当前页表单并逐格写入";

function mapAutofillPhase(phase: string): string {
  const m: Record<string, string> = {
    RECEIVED: "已接收",
    LOADING_RESUME: "加载简历",
    TEMPLATE_MATCHING: "模板匹配中",
    DETERMINISTIC_MATCHING: "快速匹配中",
    LLM_MATCHING: "AI 匹配中",
    BUILDING_PROMPT: "构建提示词",
    CALLING_MODEL: "调用模型",
    PARSING_MODEL_JSON: "解析模型输出",
    SANITIZING_PLAN: "校验填表方案",
    COMPLETED: "已完成",
    FAILED: "失败",
  };
  return m[phase] ?? phase;
}

/** 投递进度 code → 中文（对接说明 §5.6：插件端无选项接口，内置一份与 APP 端对齐的映射） */
function mapJobProgress(progress: string): string {
  const m: Record<string, string> = {
    APPLIED: "已投递",
    ASSESSMENT: "测评",
    SCREENING: "简历筛选",
    RESCREEN: "简历复筛",
    WRITTEN_TEST: "笔试",
    INTERVIEW_1: "一面",
    INTERVIEW_2: "二面",
    FINAL_INTERVIEW: "终面",
    OFFER: "Offer",
    TERMINATED: "流程终止",
  };
  return m[progress] ?? progress;
}

function formatAutofillSnapshotLine(snap: PluginAutofillPlanTaskSnapshotVO): string {
  const phaseCn = mapAutofillPhase(snap.phase);
  const msg = (snap.message || "").trim();
  return msg ? `${phaseCn} · ${msg}` : phaseCn;
}

/**
 * 常见业务错误码 → 面向用户的指引（对接说明 §4.0）。
 * 30007 未登录 / 30200 AI 额度不足 / 10001 系统繁忙（如线程池队列满）。
 */
function autofillSubmitErrorText(msg: string, code?: number | null): string {
  if (code === 30007) return "登录已失效，请重新登录后再发起一键填表。";
  if (code === 30200) return "AI 额度不足，请到星途·智能求职助手充值或兑换额度后重试。";
  if (code === 10001) return "系统繁忙，请稍候片刻再重试一键填表。";
  return msg || "提交填表任务失败";
}

/** 轮询失败的文案：30100 多为任务不存在/已过期/无权访问（30 分钟无进度被清除、换账号等） */
function autofillPollErrorText(msg: string, code?: number | null): string {
  if (code === 30007) return "登录已失效，请重新登录后再发起一键填表。";
  if (code === 30200) return "AI 额度不足，请到星途·智能求职助手充值或兑换额度后重试。";
  if (code === 30100) return `${msg || "任务不存在、已过期或无权访问"}，请重新发起一键填表。`;
  return msg || "轮询失败";
}

function fillResultNotes(hint: string): string[] {
  return hint.split(/(?<=[。！？；])\s*|\n+/).map((part) => part.trim()).filter((part) => {
    const sentence = part.replace(/[。；]+$/, "");
    // 兼容后端现有的成功说明，其他提示继续透传，避免隐藏用户需要处理的信息。
    return Boolean(sentence) &&
      sentence !== "页面可自动填写" &&
      !/^工作经历共\s*\d+\s*段[，,]\s*页面已存在\s*\d+\s*个工作块[，,]\s*可直接填写$/.test(sentence) &&
      !/^教育[、，,]\s*项目各\s*\d+\s*段已存在对应块$/.test(sentence);
  }).map((part) => (
    /^所在城市下拉当前仅有「请先选择省份」选项[，,]\s*需先选择省份后再试该字段[。；]?$/.test(part)
      ? "请先选择省份，再重新填表。"
      : part
  ));
}

const app = document.querySelector<HTMLDivElement>("#app")!;

const ICONS = {
  star: `<img src="/logo.png" alt="" style="width:100%;height:100%;object-fit:contain;display:block" />`,
  chev: `<svg class="chev" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`,
  sparkles: `<svg class="panel-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4l1.8 5.2L17 11l-5.2 1.8L10 18l-1.8-5.2L3 11l5.2-1.8L10 4zm9 0v4m-2-2h4m-2 10v4m-2-2h4"/></svg>`,
  bookmark: `<svg class="panel-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v15l-6-4-6 4V5zm6 2v5m-2.5-2.5h5"/></svg>`,
  locate: `<svg class="panel-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="6"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/></svg>`,
} as const;

function elFragment(html: string): DocumentFragment {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content;
}

function maskPhone(phone: string): string {
  if (phone.length !== 11) return phone;
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendBg<T>(msg: object): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (r) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve(r as T);
    });
  });
}

/** 面板运行在页面 iframe（悬浮窗）内：拖拽/关闭/尺寸都转发给 content script 外壳 */
const inFloatPanel = window.parent !== window;
if (inFloatPanel) document.documentElement.classList.add("in-float-panel");
function postToPanel(msg: object): void {
  if (!inFloatPanel) return;
  try {
    window.parent.postMessage(msg, "*");
  } catch {
    /* ignore */
  }
}

function render() {
  app.innerHTML = "";
  app.appendChild(
    elFragment(`
    <div class="panel">
      <header class="titlebar" id="titlebar">
        <span class="tb-star" aria-hidden="true">${ICONS.star}</span>
        <h1 class="tb-title">星途·智能求职助手</h1>
        <div class="tb-account hidden" id="tb-account">
          <span class="tb-dot" title="已登录"></span>
          <span class="tb-phone" id="disp-phone">—</span>
          <button type="button" class="tb-link" id="btn-logout">退出</button>
        </div>
        <button type="button" class="tb-close" id="btn-close" title="关闭（ESC）" aria-label="关闭面板">×</button>
      </header>

      <main class="body">
        <p class="loading-line" id="state">加载中…</p>

        <section class="card hidden" id="panel-guest">
          <label class="field-label" for="phone">手机号</label>
          <input class="input" type="tel" id="phone" inputmode="numeric" maxlength="11" autocomplete="tel" placeholder="11 位中国大陆手机号" />
          <label class="field-label field-label-code" for="code">验证码</label>
          <div class="row-send">
            <input class="input" type="text" id="code" inputmode="numeric" maxlength="8" autocomplete="one-time-code" placeholder="请输入短信验证码" />
            <button type="button" class="btn-send" id="btn-send-code">获取验证码</button>
          </div>
          <button type="button" class="btn-primary-block" id="btn-login">验证并登录</button>
        </section>

        <section class="card hidden" id="mod-resume">
          <label class="resume-label" for="resume-pick">本次使用的简历</label>
          <select id="resume-pick" class="select"></select>
          <div class="sync-row">
            <span class="sync-status warn" id="sync-status">
              <span class="dot dot-amber"></span><span id="sync-status-text">简历未同步，需先同步才能智能填入</span>
            </span>
            <button type="button" class="btn-ghost-sm" id="btn-sync">同步简历</button>
          </div>
          <p class="resume-empty-hint hidden" id="resume-empty-hint">
            暂无简历，请先在 <a class="text-link" href="${SITE_URL}" target="_blank" rel="noopener">星途·智能求职助手</a> 创建简历。
          </p>
          <button type="button" class="badge-new hidden" id="badge-new">首次注册，请先到星途·智能求职助手完善简历 →</button>
        </section>

        <section class="hidden" id="mod-cta">
          <button type="button" class="cta" id="btn-smart-fill" disabled>
            <span class="cta-spinner hidden" id="cta-spinner" aria-hidden="true"></span>
            ${ICONS.sparkles}<span id="cta-label">请先同步简历</span>
          </button>
          <div class="cta-subrow">
            <p class="cta-desc" id="cta-desc">${CTA_DESC_DEFAULT}</p>
            <button type="button" class="text-link" id="btn-fill">手动映射填充</button>
            <button type="button" class="text-link hidden" id="btn-cancel-fill">取消填入</button>
          </div>
          <div class="cta-note hidden" id="cta-note"></div>
        </section>

        <section class="hidden" id="mod-record">
          <button type="button" class="btn-record" id="btn-record">
            <span class="cta-spinner hidden" id="record-spinner" aria-hidden="true"></span>
            ${ICONS.bookmark}<span id="record-label">记录本页投递</span>
          </button>
          <p class="record-desc">识别当前页的公司与岗位，存入投递记录</p>
          <div class="record-result hidden" id="record-result" role="status"></div>
        </section>

        <p class="msg" id="msg" hidden></p>

        <div class="data-strip hidden" id="data-strip">
          <span class="ds-label" id="ds-label">近 30 天命中率</span>
          <span class="ds-value" id="ds-value"></span>
        </div>

        <footer class="toolrow">
          <button type="button" class="tool-toggle" id="btn-drawer" aria-expanded="false" aria-controls="drawer">
            <span>扩展选项</span>${ICONS.chev}
          </button>
          <a class="text-link" href="${SITE_URL}" target="_blank" rel="noopener">在网站打开星途 →</a>
        </footer>
        <div class="drawer" id="drawer">
          <div class="drawer-inner">
            <div class="drawer-links">
              <a class="text-link" href="${SITE_URL}" target="_blank" rel="noopener">使用指引</a>
              <button type="button" class="text-link" id="btn-options-tab">在新标签页打开</button>
            </div>
            <iframe class="drawer-frame" id="options-frame" data-src="options.html?embed=1" title="扩展选项"></iframe>
          </div>
        </div>
      </main>
    </div>
  `)
  );

  const msgEl = app.querySelector<HTMLParagraphElement>("#msg")!;
  const stateEl = app.querySelector<HTMLParagraphElement>("#state")!;
  const tbAccount = app.querySelector("#tb-account")!;
  const panelGuest = app.querySelector("#panel-guest")!;
  const modResume = app.querySelector("#mod-resume")!;
  const modCta = app.querySelector("#mod-cta")!;
  const syncStatus = app.querySelector<HTMLSpanElement>("#sync-status")!;
  const btnSync = app.querySelector<HTMLButtonElement>("#btn-sync")!;
  const badgeNew = app.querySelector<HTMLButtonElement>("#badge-new")!;
  const btnSmartFill = app.querySelector<HTMLButtonElement>("#btn-smart-fill")!;
  const ctaSpinner = app.querySelector("#cta-spinner")!;
  const ctaLabel = app.querySelector<HTMLSpanElement>("#cta-label")!;
  const ctaDesc = app.querySelector<HTMLParagraphElement>("#cta-desc")!;
  const ctaNote = app.querySelector<HTMLDivElement>("#cta-note")!;
  const btnCancelFill = app.querySelector<HTMLButtonElement>("#btn-cancel-fill")!;
  const btnFill = app.querySelector<HTMLButtonElement>("#btn-fill")!;
  const dataStrip = app.querySelector("#data-strip")!;
  const dsLabel = app.querySelector<HTMLSpanElement>("#ds-label")!;
  const dsValue = app.querySelector<HTMLSpanElement>("#ds-value")!;
  const modRecord = app.querySelector("#mod-record")!;
  const btnRecord = app.querySelector<HTMLButtonElement>("#btn-record")!;
  const recordSpinner = app.querySelector("#record-spinner")!;
  const recordLabel = app.querySelector<HTMLSpanElement>("#record-label")!;
  const recordResult = app.querySelector<HTMLDivElement>("#record-result")!;

  /* —— CTA 状态机：need-sync / ready / running / done —— */
  type CtaState = "need-sync" | "ready" | "running" | "done";
  let ctaState: CtaState = "need-sync";
  let lastHasResume = false;
  let ctaDoneTimer: ReturnType<typeof setTimeout> | null = null;

  const idleCtaState = (): CtaState => (lastHasResume ? "ready" : "need-sync");

  /** running 态按钮文案：提交/分析阶段与写入阶段分开提示 */
  let ctaRunningLabel = "正在分析表单…";

  const setCtaRunningLabel = (text: string) => {
    ctaRunningLabel = text;
    if (ctaState === "running") ctaLabel.textContent = text;
  };

  function setCta(s: CtaState) {
    ctaState = s;
    if (ctaDoneTimer && s !== "done") {
      clearTimeout(ctaDoneTimer);
      ctaDoneTimer = null;
    }
    app.querySelector<HTMLSelectElement>("#resume-pick")!.disabled = s === "running";
    btnSmartFill.disabled = s !== "ready";
    btnSmartFill.classList.toggle("is-done", s === "done");
    ctaSpinner.classList.toggle("hidden", s !== "running");
    ctaLabel.textContent =
      s === "need-sync"
        ? "请先同步简历"
        : s === "running"
          ? ctaRunningLabel
          : s === "done"
            ? "✓ 填入完成"
            : "智能一键填入";
    btnSmartFill.title = s === "need-sync" ? "需先在上方同步简历，才能使用智能填入" : "";
    btnCancelFill.classList.toggle("hidden", s !== "running");
    btnFill.classList.toggle("hidden", s === "running");
    btnFill.disabled = !lastHasResume || s === "running";
  }

  function markCtaDone() {
    setCta("done");
    if (ctaDoneTimer) clearTimeout(ctaDoneTimer);
    ctaDoneTimer = setTimeout(() => {
      ctaDoneTimer = null;
      if (ctaState === "done") setCta(idleCtaState());
    }, CTA_DONE_MS);
  }

  const setDesc = (text: string) => {
    ctaDesc.textContent = text || CTA_DESC_DEFAULT;
  };

  /** CTA 下方的补充说明行：err=红（仅错误）/ warn=琥珀 / info=暖灰；withRetry 附「重试」文字按钮 */
  const showNote = (
    text: string,
    kind: "err" | "warn" | "info" = "info",
    withRetry = false
  ) => {
    ctaNote.classList.remove("hidden", "err", "warn", "info", "fill-review");
    ctaNote.classList.add(kind);
    ctaNote.textContent = text;
    if (withRetry) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "btn-ghost-sm fill-retry";
      retry.textContent = "重新填表";
      retry.addEventListener("click", () => {
        if (ctaState === "running") return;
        ctaNote.classList.add("hidden");
        btnSmartFill.click();
      });
      ctaNote.appendChild(retry);
    }
  };
  const hideNote = () => ctaNote.classList.add("hidden");

  const showMsg = (text: string, kind: "err" | "ok" | "info" = "info") => {
    msgEl.textContent = text;
    msgEl.hidden = !text;
    msgEl.classList.remove("msg-err", "msg-ok", "msg-info");
    msgEl.classList.add(
      kind === "err" ? "msg-err" : kind === "ok" ? "msg-ok" : "msg-info"
    );
  };

  /* —— 面板外壳通信：关闭 / 拖拽 / 尺寸 —— */
  app.querySelector("#btn-close")!.addEventListener("click", () => {
    postToPanel({ sa: "close" });
  });
  document.addEventListener("keydown", (e) => {
    // isTrusted 防御：页面填充引擎会派发合成 Escape，不能误关面板
    if (e.key === "Escape" && e.isTrusted) postToPanel({ sa: "close" });
  });

  const titlebar = app.querySelector<HTMLElement>("#titlebar")!;
  titlebar.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("button")) return;
    if (!inFloatPanel) return;
    // 只上报抓取点（iframe 内坐标 = 面板内坐标），拖动跟踪由外壳在页面坐标系完成：
    // iframe 随面板移动，若用 iframe 坐标转发位移会形成反馈回路导致抖动
    postToPanel({ sa: "drag-start", x: e.clientX, y: e.clientY });
    e.preventDefault();
  });

  if (inFloatPanel) {
    let scheduled = false;
    let lastHeight = 0;
    const scheduleHeight = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        // 测量内容本身，避免把 iframe 视口高度重新上报给外壳。
        const height = Math.ceil(app.getBoundingClientRect().height);
        if (height <= 0 || height === lastHeight) return;
        lastHeight = height;
        postToPanel({ sa: "resize", h: height });
      });
    };
    new ResizeObserver(scheduleHeight).observe(app);
    scheduleHeight();
  }

  /* —— 扩展选项抽屉 —— */
  const btnDrawer = app.querySelector<HTMLButtonElement>("#btn-drawer")!;
  const drawer = app.querySelector("#drawer")!;
  const optionsFrame = app.querySelector<HTMLIFrameElement>("#options-frame")!;
  btnDrawer.addEventListener("click", () => {
    const open = !drawer.classList.contains("open");
    drawer.classList.toggle("open", open);
    btnDrawer.setAttribute("aria-expanded", String(open));
    if (open && !optionsFrame.src) {
      optionsFrame.src = optionsFrame.dataset.src!;
    }
  });
  app.querySelector("#btn-options-tab")!.addEventListener("click", () => {
    void chrome.runtime.openOptionsPage();
  });

  badgeNew.addEventListener("click", () => {
    window.open(SITE_URL, "_blank", "noopener");
  });

  /* —— 登录 —— */
  let countdownTimer: ReturnType<typeof setInterval> | null = null;
  const btnSend = app.querySelector<HTMLButtonElement>("#btn-send-code")!;
  const startCountdown = (sec: number) => {
    if (countdownTimer) clearInterval(countdownTimer);
    let left = sec;
    btnSend.disabled = true;
    const tick = () => {
      btnSend.textContent = left > 0 ? `${left}s 后可重发` : "获取验证码";
      if (left <= 0) {
        if (countdownTimer) clearInterval(countdownTimer);
        countdownTimer = null;
        btnSend.disabled = false;
      }
      left -= 1;
    };
    tick();
    countdownTimer = setInterval(tick, 1000);
  };

  btnSend.addEventListener("click", async () => {
    showMsg("");
    const phone = app.querySelector<HTMLInputElement>("#phone")!.value.trim();
    if (!CN_PHONE.test(phone)) {
      showMsg("请输入合法的中国大陆 11 位手机号", "err");
      return;
    }
    try {
      await sendSmsCode(phone);
      showMsg("验证码已发送，请查收短信", "ok");
      startCountdown(60);
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    }
  });

  app.querySelector("#btn-login")!.addEventListener("click", async () => {
    showMsg("");
    const phone = app.querySelector<HTMLInputElement>("#phone")!.value.trim();
    const code = app.querySelector<HTMLInputElement>("#code")!.value.trim();
    if (!CN_PHONE.test(phone)) {
      showMsg("请输入合法的手机号", "err");
      return;
    }
    if (!code) {
      showMsg("请输入短信验证码", "err");
      return;
    }
    try {
      const auth = await smsLogin(phone, code);
      await setAuth(auth);
      if (auth.newUser) {
        showMsg("登录成功，欢迎新用户！请前往主站完善简历。", "ok");
      } else {
        showMsg("登录成功，可点击「同步简历」。", "ok");
      }
      await refreshState();
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    }
  });

  app.querySelector("#btn-logout")!.addEventListener("click", async () => {
    showMsg("");
    try {
      await logoutRemote();
      showMsg("已退出登录");
      await refreshState();
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    }
  });

  /* —— 状态刷新 —— */
  let ctaFocusedOnce = false;

  async function refreshState() {
    try {
      const s = await sendBg<{
        ok: boolean;
        hasResume?: boolean;
        mappingCount?: number;
        loggedIn?: boolean;
        userId?: number | null;
        phone?: string | null;
        newUser?: boolean;
      }>({ type: "GET_STATE" });
      if (!s.ok) {
        stateEl.classList.remove("hidden");
        stateEl.textContent = "状态加载失败";
        return;
      }
      stateEl.classList.add("hidden");
      panelGuest.classList.toggle("hidden", !!s.loggedIn);
      tbAccount.classList.toggle("hidden", !s.loggedIn);
      modResume.classList.toggle("hidden", !s.loggedIn);
      modCta.classList.toggle("hidden", !s.loggedIn);
      modRecord.classList.toggle("hidden", !s.loggedIn);

      if (!s.loggedIn) {
        dataStrip.classList.add("hidden");
        recordResult.classList.add("hidden");
        recordResult.innerHTML = "";
        return;
      }

      const ph = s.phone ?? "";
      const phoneEl = app.querySelector<HTMLSpanElement>("#disp-phone")!;
      phoneEl.textContent = ph ? maskPhone(ph) : "已登录";
      phoneEl.title = ph ? maskPhone(ph) : "";

      badgeNew.classList.toggle("hidden", !s.newUser);

      lastHasResume = false;
      syncStatus.textContent = "正在核对当前简历版本…";
      if (ctaState !== "running") setCta("need-sync");
      await populateResumePick();
      if (!ctaFocusedOnce && lastHasResume && ctaState !== "running") {
        ctaFocusedOnce = true;
        btnSmartFill.focus({ preventScroll: true });
      }
      void refreshDataStrip();
    } catch {
      stateEl.classList.remove("hidden");
      stateEl.textContent = "状态加载失败";
    }
  }

  async function populateResumePick() {
    const sel = app.querySelector<HTMLSelectElement>("#resume-pick");
    if (!sel) return;
    const emptyHint = app.querySelector<HTMLElement>("#resume-empty-hint");
    const setEmpty = (empty: boolean) => {
      emptyHint?.classList.toggle("hidden", !empty);
    };
    try {
      const r = await sendBg<{
        ok: boolean;
        list?: {
          /** 雪花 ID：后端可能序列化为字符串，全程按字符串处理避免精度丢失 */
          resumeId: number | string;
          title: string | null;
          isDefault: number | null;
          updatedAt?: string | null;
          fullName: string | null;
        }[];
        selectedResumeId?: number | string | null;
      }>({ type: "FETCH_RESUME_LIST" });
      if (!r.ok || !r.list) {
        syncStatus.textContent = "云端版本核对失败，请重新加载简历";
        sel.innerHTML = `<option value="">加载失败</option>`;
        setEmpty(false);
        return;
      }
      if (!r.list.length) {
        syncStatus.textContent = "暂无可用简历";
        sel.innerHTML = `<option value="">暂无简历</option>`;
        setEmpty(true);
        return;
      }
      setEmpty(false);
      sel.innerHTML = r.list
        .map((it) => {
          const label =
            [it.title, it.fullName].filter(Boolean).join(" · ") ||
            `简历 #${it.resumeId}`;
          const def = it.isDefault === 1 ? "（默认）" : "";
          return `<option value="${it.resumeId}">${escapeHtml(label)}${def}</option>`;
        })
        .join("");
      const selected = r.selectedResumeId != null ? String(r.selectedResumeId) : null;
      // 无存储选择时优先默认简历（与 SW 的 SYNC_RESUME 策略一致），再退列表首条
      const defaultFirst =
        r.list.find((x) => x.isDefault === 1) ?? r.list[0] ?? null;
      const pick =
        selected != null && r.list.some((x) => String(x.resumeId) === selected)
          ? selected
          : defaultFirst != null
            ? String(defaultFirst.resumeId)
            : null;
      if (pick != null) {
        sel.value = pick;
        await sendBg({ type: "SET_SELECTED_RESUME", resumeId: pick });
        const { resumeCacheVersion: version } = await chrome.storage.local.get("resumeCacheVersion");
        if (sel.value !== pick) return;
        const remote = r.list.find(item => String(item.resumeId) === pick);
        const same = version?.resumeId === pick;
        const known = same && version.updatedAt && remote?.updatedAt;
        const latest = known && version.updatedAt === remote.updatedAt;
        lastHasResume = !!latest || !!(same && !known);
        syncStatus.classList.toggle("ok", !!latest);
        syncStatus.classList.toggle("warn", !latest);
        syncStatus.textContent = latest ? "已核对 · 与云端版本一致" : known ? "云端已更新，请同步后填写" :
          same ? "已同步 · 云端版本时间未知" : "请先同步当前选中的简历";
        if (ctaState !== "running") setCta(idleCtaState());
      }
    } catch {
      sel.innerHTML = `<option value="">加载失败</option>`;
    }
  }

  app.querySelector("#resume-pick")!.addEventListener("change", async () => {
    const sel = app.querySelector<HTMLSelectElement>("#resume-pick")!;
    const v = sel.value.trim();
    // 雪花 ID 是字符串，不能 Number()（19 位会丢精度）
    if (!v) return;
    lastHasResume = false;
    setCta("need-sync");
    showMsg("");
    try {
      await sendBg({ type: "SET_SELECTED_RESUME", resumeId: v });
      showMsg("已切换本次填写使用的简历。", "ok");
      await refreshState();
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    }
  });

  /**
   * 我的填写反馈统计（GET /autofill-feedback/stats，§4.6）：
   * 数据条展示「近 N 天命中率」；无数据或旧版后端无此接口时静默隐藏。
   */
  async function refreshDataStrip() {
    try {
      const s = await fetchAutofillFeedbackStats({ days: 30 });
      if (!s || !(s.totalFields > 0)) {
        dataStrip.classList.add("hidden");
        return;
      }
      dsLabel.textContent = `近 ${s.days} 天命中率`;
      dsValue.textContent = `${Math.round((s.fillRate || 0) * 100)}%`;
      dataStrip.classList.remove("hidden");
    } catch {
      /* 接口不可用（旧版后端/未登录）：不展示 */
    }
  }

  /* —— 同步简历 —— */
  btnSync.addEventListener("click", async () => {
    showMsg("");
    btnSync.disabled = true;
    btnSync.textContent = "同步中…";
    try {
      const r = await sendBg<{ ok: boolean; error?: string }>({
        type: "SYNC_RESUME",
      });
      if (!r.ok) {
        // “暂无简历”由卡片内嵌提示（带跳转链接）呈现，不再重复红字
        if (!r.error?.includes("暂无简历")) showMsg(r.error ?? "同步失败", "err");
      } else showMsg("已拉取所选简历草稿到本地（含默认映射若有）。", "ok");
      await refreshState();
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    } finally {
      btnSync.disabled = false;
      btnSync.textContent = "同步简历";
    }
  });

  /* —— 智能一键填入 —— */
  let smartFillRun = 0;
  let smartFillPollTimer: ReturnType<typeof setTimeout> | null = null;
  let activeFillTaskId: string | null = null;
  const clearSmartFillPoll = () => {
    if (smartFillPollTimer != null) {
      clearTimeout(smartFillPollTimer);
      smartFillPollTimer = null;
    }
  };

  btnCancelFill.addEventListener("click", () => {
    if (ctaState !== "running") return;
    smartFillRun += 1;
    clearSmartFillPoll();
    if (activeFillTaskId) {
      void sendBg({ type: "AUTOFILL_RELEASE_TASK_CONTEXT", taskId: activeFillTaskId });
    }
    activeFillTaskId = null;
    void sendBg({ type: "AUTOFILL_BADGE_IDLE" });
    hideNote();
    setDesc(CTA_DESC_DEFAULT);
    setCta(idleCtaState());
    showMsg("已取消本次填入，已写入的字段会保留。", "info");
  });

  btnSmartFill.addEventListener("click", async () => {
    showMsg("");
    hideNote();
    clearSmartFillPoll();
    const myRun = ++smartFillRun;

    const badgeIdle = () => {
      void sendBg({ type: "AUTOFILL_BADGE_IDLE" });
    };
    const releaseCtx = (taskId: string) => {
      void sendBg({ type: "AUTOFILL_RELEASE_TASK_CONTEXT", taskId });
    };

    const fail = (text: string, taskId: string | null) => {
      if (myRun !== smartFillRun) return;
      clearSmartFillPoll();
      if (taskId) releaseCtx(taskId);
      badgeIdle();
      activeFillTaskId = null;
      setDesc(CTA_DESC_DEFAULT);
      showNote(`填入失败：${text}`, "err", true);
      setCta(idleCtaState());
    };

    setCtaRunningLabel("正在分析表单…");
    setCta("running");
    setDesc("正在采集页面并提交任务…");

    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (myRun !== smartFillRun) return;
      if (!tab?.id) {
        fail("无法获取当前标签页", null);
        return;
      }

      const sub = await sendBg<{
        ok: boolean;
        taskId?: string;
        error?: string;
        reviewFields?: PluginPageFormFieldDto[];
        /** 业务错误码（30007 未登录 / 30200 额度不足 / 10001 系统繁忙等） */
        errorCode?: number | null;
        resumeId?: number | string;
        pageUrl?: string | null;
      }>({
        type: "AUTOFILL_SUBMIT_ASYNC",
        tabId: tab.id,
        // 下拉框当前选择作为存储读取为空时的回退（自动选中写存储存在时序窗口）
        resumeId:
          app.querySelector<HTMLSelectElement>("#resume-pick")?.value || null,
      });
      if (myRun !== smartFillRun) return;
      if (!sub?.ok || !sub.taskId) {
        const code = sub?.errorCode ?? null;
        fail(autofillSubmitErrorText(sub?.error ?? "", code), null);
        if (code === 30007) {
          // SW 已清本地登录态，这里刷新面板引导重新登录
          await refreshState();
        }
        return;
      }
      activeFillTaskId = sub.taskId;
      setDesc("已提交，等待云端处理…");

      const taskId = sub.taskId;
      const submitAt = Date.now();
      const resumeId = sub.resumeId;
      const pageUrl = sub.pageUrl ?? null;
      const reviewFields = sub.reviewFields ?? [];
      const draft = resumeId == null ? null : await fetchResumeDetail(resumeId).then(r => r.draft).catch(() => null);
      if (myRun !== smartFillRun) return;
      const required = new Set(reviewFields.filter(f => f.required).map(f => f.selector));
      const filledSelectors = new Set<string>();
      /** 累积逐字段反馈（partial + final，final 覆盖 partial），SUCCEEDED 后统一上报 */
      const fieldResultMap = new Map<string, import("../shared/pluginTypes").PluginFieldFeedbackItem>();
      let siteId: string | null = null;
      let totalApplied = 0;
      let partialApplying = false;
      /** 看门狗提示只弹一次 */
      let watchdogNotified = false;

      const scheduleNext = (delayMs: number, fn: () => void) => {
        clearSmartFillPoll();
        smartFillPollTimer = setTimeout(fn, delayMs);
      };

      const applyPartialResult = async (
        partial: NonNullable<typeof snap.partialResult>
      ) => {
        if (partialApplying) return;
        if (partial.siteId) siteId = partial.siteId;
        const newAssignments = (partial.assignments ?? []).filter(
          (a) => a.selector && !filledSelectors.has(a.selector)
        );
        if (!newAssignments.length) return;
        partialApplying = true;
        try {
          setCtaRunningLabel("正在逐个尝试填入表单…");
          setDesc(`增量写入中（已填 ${totalApplied} 格）…`);
          const pr = await sendBg<{
            ok: boolean;
            applied?: number;
            skipped?: number;
            newSelectors?: string[];
            error?: string;
            fieldResults?: import("../shared/pluginTypes").PluginFieldFeedbackItem[];
          }>({
            type: "AUTOFILL_APPLY_PARTIAL",
            taskId,
            result: partial,
            filledSelectors: [...filledSelectors],
          });
          if (pr.ok && pr.newSelectors) {
            for (const sel of pr.newSelectors) filledSelectors.add(sel);
          }
          totalApplied += pr.applied ?? 0;
          if (pr.fieldResults) {
            for (const fr of pr.fieldResults) {
              if (fr?.selector) fieldResultMap.set(fr.selector, fr);
            }
          }
          // 部分结果已落页：让用户看到「填了一大半」而不是干等终态
          if ((pr.applied ?? 0) > 0) {
            setDesc(`已写入 ${totalApplied} 格，云端继续处理剩余字段…`);
          }
        } catch {
          /* 增量失败不中断轮询，最终 SUCCEEDED 时再全量兜底 */
        } finally {
          partialApplying = false;
        }
      };

      let snap: import("../shared/pluginTypes").PluginAutofillPlanTaskSnapshotVO;
      /** 连续传输层失败次数：业务错误（30100/30007…）立即终局，断网/请求超时给重试预算 */
      let pollTransportFails = 0;
      const POLL_TRANSPORT_MAX_FAILS = 4;

      const pollLoop = async () => {
        if (myRun !== smartFillRun) return;

        if (Date.now() - submitAt > AUTOFILL_MAX_WAIT_MS) {
          fail("等待云端结果超时，已填入的字段会保留", taskId);
          return;
        }

        let pr: Awaited<ReturnType<typeof getAutofillPlanTask>>;
        try {
          pr = await getAutofillPlanTask(taskId);
          pollTransportFails = 0;
        } catch {
          // 传输层错误（断网/请求挂起超时）：退避重试，连续失败才终局
          pollTransportFails++;
          if (pollTransportFails >= POLL_TRANSPORT_MAX_FAILS) {
            fail("网络异常，无法获取填表进度，请检查网络", taskId);
            return;
          }
          setDesc(`网络波动，正在重试获取进度（${pollTransportFails}/${POLL_TRANSPORT_MAX_FAILS}）…`);
          scheduleNext(POLL_BASE_MS * pollTransportFails, () => {
            void pollLoop();
          });
          return;
        }
        if (myRun !== smartFillRun) return;

        if (!pr.ok) {
          // 任务不存在/已过期/无权访问（30100）等：停止轮询并给出指引
          fail(autofillPollErrorText(pr.msg, pr.code), taskId);
          if (pr.code === 30007) {
            await clearAuth();
            await clearResumeSession();
            await refreshState();
          }
          return;
        }

        snap = pr.data;
        const pct = Math.max(
          0,
          Math.min(100, typeof snap.percent === "number" ? snap.percent : 0)
        );
        // 服务端时钟与本地可能有 skew：等待秒数钳制在本地已等待时长内
        const waited = Math.max(
          0,
          Math.min(
            Math.floor((Date.now() - submitAt) / 1000),
            Math.floor((Date.now() - snap.createdAtEpochMs) / 1000)
          )
        );
        if (!partialApplying) {
          setDesc(`${formatAutofillSnapshotLine(snap)} · ${pct}% · 已等待 ${waited}s`);
        }

        if (snap.status === "SUCCEEDED") {
          clearSmartFillPoll();
          // 等在途增量写入收尾：否则 filledSelectors 滞后，终态差集会重复写入在途字段
          while (partialApplying && myRun === smartFillRun) {
            await new Promise((r) => setTimeout(r, 120));
          }
          if (myRun !== smartFillRun) return;
          const res = snap.result && reviewPlan(snap.result, reviewFields, draft);
          if (!res) {
            fail("任务成功但未返回填表数据", taskId);
            return;
          }
          if (res.siteId) siteId = res.siteId;
          if (!res.fillable) {
            releaseCtx(taskId);
            badgeIdle();
            activeFillTaskId = null;
            const hint = res.hint || "当前页面不适合自动填写。";
            setDesc(hint);
            if (/重试/.test(hint)) showNote(hint, "info", true);
            setCta(idleCtaState());
            return;
          }

          setCtaRunningLabel("正在逐个尝试填入表单…");
          setDesc("方案已就绪，正在逐格写入页面…");
          let ar: {
            ok: boolean;
            error?: string;
            frameId?: number;
            retainedFields?: { selector: string; label?: string | null }[];
            fieldLabels?: Record<string, string>;
            result?: { ok: boolean; applied?: number; skipped?: number; error?: string };
            fieldResults?: import("../shared/pluginTypes").PluginFieldFeedbackItem[];
          } | undefined;
          try {
            ar = await sendBg<NonNullable<typeof ar>>({
              type: "AUTOFILL_APPLY_ASYNC_RESULT",
              taskId,
              result: res,
              // §8.3：partial 期间已填成功的字段不重填，终态只补差集
              filledSelectors: [...filledSelectors],
            });
          } catch {
            fail("写回页面时通信异常，请刷新招聘页后重试", taskId);
            return;
          }
          if (myRun !== smartFillRun) return;

          if (!ar?.ok) {
            fail(ar?.error ?? "写回页面失败", taskId);
            return;
          }
          if (ar.result && !ar.result.ok) {
            fail(ar.result.error ?? "写回页面失败", taskId);
            return;
          }
          if (ar.fieldResults) {
            for (const fr of ar.fieldResults) {
              if (fr?.selector) fieldResultMap.set(fr.selector, fr);
            }
          }
          activeFillTaskId = null;
          const resultEntries = [...fieldResultMap.values()];
          const filled = new Set(resultEntries.filter((item) => item.status === "filled").map((item) => item.selector));
          const retained = new Set((ar.retainedFields ?? []).map((item) => item.selector).filter((selector) => !filled.has(selector)));
          const needsReview = new Map<string, { field: PluginBlockedFieldDto; reason: string }>();

          const addReview = (field: PluginBlockedFieldDto, reason: string) => {
            const key = field.selector || field.clientFieldKey || field.dataFormFieldId || field.i18nLabel;
            if (key) needsReview.set(key, { field, reason });
          };
          for (const field of res.blockedFields ?? []) {
            if (field.selector && (filled.has(field.selector) || retained.has(field.selector))) continue;
            const reason = field.reason ?? "";
            const missingValue = /^(missing_value|no_value|missing_resume_value|missing_resume_data)$/.test(reason);

            addReview(field, reason === "confirm_source" ? field.userHint || "请确认来源" : missingValue ? "缺少简历数据" : reason === "no_mapping" || reason === "ambiguous" ? "无法匹配" : "需手动处理");
          }
          for (const item of resultEntries) {
            if (item.status === "error" && !needsReview.has(item.selector)) {
              addReview({ selector: item.selector, clientFieldKey: item.clientFieldKey },
                item.failReason === "readonly" ? "网站已锁定，请核对" :
                  item.failReason === "option_not_found" ? "无法匹配" : "写入失败");
            }
          }
          for (const item of res.assignments ?? []) {
            const selector = item.selector || "";
            if (!selector || retained.has(selector)) continue;
            if (filled.has(selector) && needsBirthDateReview({
              ...item, labelText: item.labelText || ar.fieldLabels?.[selector],
            })) {
              addReview({ selector, clientFieldKey: item.clientFieldKey }, "出生日期建议核对");
            } else if (!filled.has(selector) && !item.value?.trim() && !item.subAssignments?.length) {
              const missingValue = /missing|no_value|缺少|缺失/i.test(item.skipReason || "");
              if (needsReview.has(selector)) continue;
              addReview({ selector, clientFieldKey: item.clientFieldKey }, missingValue ? "缺少简历数据" : "需核对填入方案");
            }
          }
          const written = filled.size;
          const reviews = [...needsReview.values()];
          const missing = reviews.filter(item => item.reason === "缺少简历数据").length;
          const priority = (item: typeof reviews[number]) => {
            const label = ar?.fieldLabels?.[item.field.selector ?? ""] || item.field.i18nLabel || "";
            if (/声明|同意|条款|授权|承诺|验证码/.test(label) || item.field.reason === "confirm_source") return 0;
            if (required.has(item.field.selector ?? "")) return 1;
            return item.reason === "缺少简历数据" ? 3 : 2;
          };
          reviews.sort((left, right) => priority(left) - priority(right));
          const unmatched = [...needsReview.values()].filter((item) => item.reason === "无法匹配").length;
          setDesc(CTA_DESC_DEFAULT);
          if (written > 0) markCtaDone();
          else setCta(idleCtaState());
          badgeIdle();
          const degradedHint = (res.hint ?? "").trim();
          const canRetry = /重试/.test(degradedHint);
          showNote("", "info", canRetry);
          ctaNote.classList.add("fill-review");
          const retry = ctaNote.querySelector(".fill-retry");
          retry?.remove();
          ctaNote.append(elFragment(`
            <div class="fill-review-header" role="status">
              <span class="fill-review-mark${written ? " is-success" : ""}" aria-hidden="true">${written ? "✓" : "–"}</span>
              <div>
                <h2>填写完成 · ${reviews.length ? `${reviews.length} 项待核对` : "无需核对"}</h2>
                <p>已填 ${written} 项 · 已保留 ${retained.size} 项</p>
                ${reviews.length ? `<p>无法匹配 ${unmatched} · 缺少简历数据 ${missing} · 其他待核对 ${reviews.length-missing-unmatched}</p>` : ""}
              </div>
            </div>
          `));

          if (needsReview.size) {
            const details = document.createElement("div");
            details.className = "fill-review-fields";
            details.id = "fill-review-items";
            details.hidden = true;
            const toggle = document.createElement("button");
            toggle.type = "button";
            toggle.className = "fill-review-open";
            toggle.textContent = "查看待核对项";
            toggle.setAttribute("aria-expanded", "false");
            toggle.setAttribute("aria-controls", details.id);
            toggle.addEventListener("click", () => {
              details.hidden = !details.hidden;
              toggle.textContent = details.hidden ? "查看待核对项" : "收起清单";
              toggle.setAttribute("aria-expanded", String(!details.hidden));
            });
            ctaNote.querySelector(".fill-review-header")?.append(toggle);
            const list = document.createElement("ul");
            list.className = "fill-review-list";
            for (const { field, reason } of reviews) {
              const row = document.createElement("li");
              row.className = "fill-review-row";
              const label = (field.selector && ar.fieldLabels?.[field.selector]) || field.i18nLabel ||
                (reason.includes("出生") ? "出生日期" : "待核对字段");
              const copy = document.createElement("div");
              const name = document.createElement("strong");
              name.textContent = label;
              const explanation = document.createElement("span");
              explanation.textContent = (required.has(field.selector ?? "") ? "必填 · " : "") + reason;
              copy.append(name, explanation);
              row.append(copy);
              const frameId = ar.frameId;
              if (frameId != null) {
                const locate = document.createElement("button");
                locate.type = "button";
                locate.className = "fill-review-locate";
                locate.append(elFragment(ICONS.locate), "定位");
                locate.setAttribute("aria-label", `前往字段：${label}`);
                locate.addEventListener("click", async () => {
                  const result = await sendBg<{ ok: boolean }>({
                    type: "REVEAL_AUTOFILL_FIELD", tabId: tab.id, frameId, expectedUrl: pageUrl, field,
                  }).catch(() => undefined);
                  if (!result?.ok) showMsg("字段已变化，请在当前页核对", "info");
                });
                row.append(locate);
              }
              list.append(row);
            }
            details.append(list);
            ctaNote.append(details);
          }

          const resultNotes = fillResultNotes(degradedHint).filter(note => /先选|加载|超时|网络/.test(note));
          if (resultNotes.length || retry) {
            const footer = document.createElement("div");
            footer.className = "fill-review-footer";
            if (resultNotes.length) {
              const notes = document.createElement("div");
              notes.className = "fill-review-notes";
              for (const part of resultNotes) {
                const paragraph = document.createElement("p");
                paragraph.textContent = part;
                notes.append(paragraph);
              }
              footer.append(notes);
            }
            if (retry) footer.append(retry);
            ctaNote.append(footer);
          }

          if (resumeId != null) {
            void sendBg({
              type: "AUTOFILL_SEND_FEEDBACK",
              resumeId,
              taskId,
              pageUrl,
              siteId,
              fields: [...fieldResultMap.values()],
            });
          }
          return;
        }

        if (snap.status === "FAILED") {
          clearSmartFillPoll();
          releaseCtx(taskId);
          badgeIdle();
          // 等在途增量写入收尾后，把 partial 期间已写入字段的成败反馈补报（每页一次的语义保留）
          while (partialApplying && myRun === smartFillRun) {
            await new Promise((r) => setTimeout(r, 120));
          }
          if (resumeId != null && fieldResultMap.size > 0) {
            void sendBg({
              type: "AUTOFILL_SEND_FEEDBACK",
              resumeId,
              taskId,
              pageUrl,
              siteId,
              fields: [...fieldResultMap.values()],
            });
          }
          const em = snap.errorMessage?.trim() || "云端任务失败";
          fail(em, null);
          return;
        }

        // 部分结果立即填入：即使最终降级/失败，用户也已拿到确定性部分
        if (
          (snap.status === "RUNNING" || snap.status === "PENDING") &&
          snap.partialResult?.assignments?.length
        ) {
          void applyPartialResult(reviewPlan(snap.partialResult, reviewFields, draft));
        }

        // 本地看门狗：超过 ~120s 仍未终态，明确提示而不是让界面干等
        if (
          !watchdogNotified &&
          (snap.status === "RUNNING" || snap.status === "PENDING") &&
          Date.now() - submitAt >= AUTOFILL_WATCHDOG_NOTICE_MS
        ) {
          watchdogNotified = true;
          setDesc("AI 仍在处理，可继续等待或点「取消填入」；已填入的字段会保留。");
        }

        const elapsed = Date.now() - submitAt;
        const nextMs =
          elapsed > POLL_SLOW_AFTER_MS ? POLL_SLOW_MS : POLL_BASE_MS;
        scheduleNext(nextMs, () => {
          void pollLoop();
        });
      };

      scheduleNext(POLL_FIRST_MS, () => {
        void pollLoop();
      });
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e), activeFillTaskId);
    }
  });

  /* —— 手动映射填充 —— */
  btnFill.addEventListener("click", async () => {
    showMsg("");
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!tab?.id) {
        showMsg("无法获取当前标签页", "err");
        return;
      }
      const r = await sendBg<{
        ok: boolean;
        error?: string;
        result?: { ok: boolean; filled?: number; error?: string };
      }>({ type: "FILL_TAB", tabId: tab.id });
      if (!r.ok) showMsg(r.error ?? "填充失败", "err");
      else if (r.result && !r.result.ok)
        showMsg(r.result.error ?? "页面内填充失败", "err");
      else
        showMsg(
          `映射规则已写入 ${r.result?.filled ?? 0} 个字段（无映射则为 0）。`,
          "ok"
        );
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    }
  });

  /* —— 记录本页投递（识别入库，对接说明 §5） —— */
  let recordRunning = false;

  /** §5.3 三种场景逐条渲染：识别成功 / 判重命中 / 降级存档 */
  const renderRecordResult = (result: PluginJobApplicationParseResultVO) => {
    const lines: string[] = [];
    if (!result.parsed) {
      lines.push(
        `<div class="record-line warn"><span class="ric">⚠️</span><span>未能识别页面内容，已为你保存网址，可在 App 中补充公司和岗位</span></div>`
      );
    }
    for (const rec of result.records ?? []) {
      const name =
        [rec.companyName, rec.position]
          .filter((s) => s && s.trim())
          .map((s) => escapeHtml(s.trim()))
          .join(" · ") || escapeHtml(rec.applyUrl || "未命名记录");
      const meta = [rec.applyDate, mapJobProgress(rec.progress || "")]
        .filter(Boolean)
        .join(" · ");
      const metaHtml = meta
        ? `<span class="rmeta">（${escapeHtml(meta)}）</span>`
        : "";
      lines.push(
        rec.duplicated
          ? `<div class="record-line dup"><span class="ric">⏭</span><span>之前已记录：${name}${metaHtml}</span></div>`
          : `<div class="record-line ok"><span class="ric">✅</span><span>已记录：${name}${metaHtml}</span></div>`
      );
    }
    if (!lines.length) {
      lines.push(
        `<div class="record-line warn"><span class="ric">⚠️</span><span>本页未识别到投递信息</span></div>`
      );
    }
    lines.push(
      `<div class="record-line tip"><span>可在 App「投递记录」中查看与维护进度</span></div>`
    );
    recordResult.innerHTML = lines.join("");
    recordResult.classList.remove("hidden");
  };

  btnRecord.addEventListener("click", async () => {
    if (recordRunning) return; // 防连点（服务端幂等，此处仅挡重复点击）
    showMsg("");
    recordRunning = true;
    btnRecord.disabled = true;
    recordSpinner.classList.remove("hidden");
    recordLabel.textContent = "正在识别页面投递信息…";
    recordResult.classList.add("hidden");
    recordResult.innerHTML = "";
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!tab?.id) {
        showMsg("无法获取当前标签页", "err");
        return;
      }
      const r = await sendBg<{
        ok: boolean;
        result?: PluginJobApplicationParseResultVO;
        error?: string;
        errorCode?: number | null;
      }>({ type: "JOB_APPLICATION_PARSE_AND_SAVE", tabId: tab.id });
      if (!r.ok || !r.result) {
        const code = r.errorCode ?? null;
        if (code === 30007) {
          // 未登录 / token 失效：SW 已清本地登录态，刷新面板引导重新登录
          showMsg("登录已失效，请重新登录", "err");
          await refreshState();
        } else if (code === 30100) {
          // 额度不足等计费/业务异常：透传服务端文案
          showMsg(r.error || "记录失败，请稍后再试", "err");
        } else {
          showMsg(r.error ? `记录失败：${r.error}` : "记录失败，请重试", "err");
        }
        return;
      }
      renderRecordResult(r.result);
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    } finally {
      recordRunning = false;
      btnRecord.disabled = false;
      recordSpinner.classList.add("hidden");
      recordLabel.textContent = "记录本页投递";
    }
  });

  void refreshState();
}

render();
