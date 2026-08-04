import "./popup.css";
import { COSMIC_SCENE_HTML } from "../shared/cosmicScene";
import {
  getAutofillPlanTask,
  logoutRemote,
  sendSmsCode,
  smsLogin,
} from "../shared/api";
import type { PluginAutofillPlanTaskSnapshotVO } from "../shared/pluginTypes";
import { setAuth } from "../shared/storage";

const CN_PHONE = /^1[3-9]\d{9}$/;

const POLL_FIRST_MS = 480;
const POLL_BASE_MS = 880;
const POLL_SLOW_MS = 1600;
const POLL_SLOW_AFTER_MS = 30_000;
const AUTOFILL_MAX_WAIT_MS = 10 * 60_000;

function mapAutofillPhase(phase: string): string {
  const m: Record<string, string> = {
    RECEIVED: "已接收",
    LOADING_RESUME: "加载简历",
    BUILDING_PROMPT: "构建提示词",
    CALLING_MODEL: "调用模型",
    PARSING_MODEL_JSON: "解析模型输出",
    SANITIZING_PLAN: "校验填表方案",
    COMPLETED: "已完成",
    FAILED: "失败",
  };
  return m[phase] ?? phase;
}

function formatAutofillSnapshotLine(snap: PluginAutofillPlanTaskSnapshotVO): string {
  const phaseCn = mapAutofillPhase(snap.phase);
  const msg = (snap.message || "").trim();
  return msg ? `${phaseCn} · ${msg}` : phaseCn;
}

const app = document.querySelector<HTMLDivElement>("#app")!;

const ICONS = {
  logo: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2z" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path d="M19 3l.8 2.4L22 6l-2.2.6L19 9l-.8-2.4L16 6l2.2-.6L19 3z" fill="currentColor" opacity="0.85"/></svg>`,
  sparkles: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.5 5.5L19 10l-5.5 1.5L12 17l-1.5-5.5L5 10l5.5-1.5L12 3z"/><path d="M19 15l.75 2.25L22 18l-2.25.75L19 21l-.75-2.25L16 18l2.25-.75L19 15z"/></svg>`,
  cloud: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/></svg>`,
  map: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l-6-3V6l6 3 6-3 6 3v9l-6-3-6 3z"/><path d="M9 3v15M15 6v15"/></svg>`,
  info: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>`,
  check: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg>`,
  circle: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/></svg>`,
  alert: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/></svg>`,
  loader: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>`,
  external: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3"/></svg>`,
} as const;

function el(html: string) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}

/** 多根节点 HTML 片段（如背景层 + 内容层） */
function elFragment(html: string): DocumentFragment {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content;
}

function maskPhone(phone: string): string {
  if (phone.length !== 11) return phone;
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

function formatUidShort(uid: number | null | undefined): string {
  if (uid == null) return "";
  const s = String(uid);
  return s.length > 14 ? `${s.slice(0, 10)}…` : s;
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

function render() {
  app.innerHTML = "";
  app.appendChild(
    elFragment(`
    ${COSMIC_SCENE_HTML}
    <div class="wrap">
      <header class="brand">
        <div class="brand-mark" aria-hidden="true">${ICONS.logo}</div>
        <div class="brand-text">
          <h1>智能投递助手</h1>
          <span class="brand-tag">星途 · 简历一键填入</span>
          <p class="sub" id="head-sub">使用手机号验证码登录，同步云端简历后在招聘页一键填充</p>
        </div>
      </header>

      <section class="card card-state" id="state">
        <p class="muted state-loading">加载中…</p>
      </section>

      <section class="card hidden" id="panel-guest">
        <h2 class="card-title">登录账号</h2>
        <label for="phone">手机号</label>
        <input type="tel" id="phone" inputmode="numeric" maxlength="11" autocomplete="tel" placeholder="11 位中国大陆手机号" />
        <div class="row-send">
          <input type="text" id="code" inputmode="numeric" maxlength="8" autocomplete="one-time-code" placeholder="短信验证码" aria-label="短信验证码" />
          <button type="button" class="btn btn-send" id="btn-send-code">获取验证码</button>
        </div>
        <button type="button" class="btn primary btn-block" id="btn-login">验证并登录</button>
      </section>

      <section class="card user-panel hidden" id="panel-user">
        <div class="user-profile">
          <div class="user-profile-row">
            <div class="user-avatar" id="user-avatar" aria-hidden="true">?</div>
            <div class="user-profile-text">
              <div class="user-profile-head">
                <span class="user-greet">已连接</span>
                <span class="user-live-dot" title="已登录"></span>
              </div>
              <div class="user-phone-line" id="disp-phone">—</div>
              <div class="user-id-line hidden" id="user-id-wrap">
                <span class="user-id-label">账号</span>
                <span class="user-id-val" id="disp-uid"></span>
              </div>
            </div>
            <button type="button" class="btn-ghost" id="btn-logout">退出</button>
          </div>
          <div class="user-quick-stats" id="user-quick-stats"></div>
          <div class="resume-pick-block" id="resume-pick-block">
            <label for="resume-pick" class="resume-pick-label">用于填充的简历</label>
            <select id="resume-pick" class="resume-pick-select"></select>
            <p class="resume-pick-hint muted" id="resume-pick-hint"></p>
          </div>
          <p class="badge-new hidden" id="badge-new">${ICONS.alert}<span>首次注册，请到智能投递助手完善简历资料</span></p>
        </div>
      </section>

      <section class="action-hero hidden" id="action-hero">
        <p class="action-hero-label">AI 填表</p>
        <p class="action-hero-desc">采集当前招聘页表单，云端生成填值计划并逐格写入</p>
        <button type="button" class="btn cta" id="btn-smart-fill">${ICONS.sparkles}<span>智能一键填入</span></button>
      </section>

      <div class="actions-secondary hidden" id="actions-logged">
        <button type="button" class="btn" id="btn-sync">${ICONS.cloud}<span>同步简历</span></button>
        <button type="button" class="btn" id="btn-fill">${ICONS.map}<span>映射填充</span></button>
      </div>

      <p class="footer-hint" id="footer-hint">
        ${ICONS.info}
        <span>在<strong>浏览器侧栏</strong>打开本面板，可与招聘页并排操作；填表进度见下方。字段映射请在扩展选项中维护。</span>
      </p>
      <a class="footer-link" id="link-options" href="#" role="button">${ICONS.external}<span>打开扩展选项</span></a>

      <p class="msg" id="msg" hidden></p>
      <section class="card autofill-progress hidden" id="autofill-progress" aria-live="polite">
        <div class="autofill-progress-top">
          <span class="autofill-progress-title" id="autofill-progress-title">${ICONS.loader}<span>一键填表</span></span>
          <span class="muted autofill-progress-wait" id="autofill-progress-wait"></span>
        </div>
        <div class="autofill-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <div class="autofill-progress-fill" id="autofill-progress-bar"></div>
        </div>
        <p class="autofill-progress-phase muted" id="autofill-progress-phase"></p>
        <p class="autofill-progress-status" id="autofill-progress-status"></p>
      </section>
    </div>
  `)
  );

  const msgEl = app.querySelector<HTMLParagraphElement>("#msg")!;
  const progressRoot = app.querySelector<HTMLElement>("#autofill-progress")!;
  const progressTrack = app.querySelector<HTMLDivElement>(".autofill-progress-track")!;
  const progressBar = app.querySelector<HTMLDivElement>("#autofill-progress-bar")!;
  const progressTitle = app.querySelector<HTMLSpanElement>("#autofill-progress-title")!;
  const progressTitleText = progressTitle.querySelector("span");
  const progressWait = app.querySelector<HTMLSpanElement>("#autofill-progress-wait")!;
  const progressPhase = app.querySelector<HTMLParagraphElement>("#autofill-progress-phase")!;
  const progressStatus = app.querySelector<HTMLParagraphElement>("#autofill-progress-status")!;
  const actionHero = app.querySelector("#action-hero")!;
  const actionsLogged = app.querySelector("#actions-logged")!;
  const footerHint = app.querySelector("#footer-hint")!;

  let smartFillRun = 0;
  let smartFillPollTimer: ReturnType<typeof setTimeout> | null = null;
  const clearSmartFillPoll = () => {
    if (smartFillPollTimer != null) {
      clearTimeout(smartFillPollTimer);
      smartFillPollTimer = null;
    }
  };

  const setAutofillProgressVisible = (visible: boolean) => {
    progressRoot.classList.toggle("hidden", !visible);
  };

  const setProgressPercent = (pct: number) => {
    const v = Math.max(0, Math.min(100, pct));
    progressBar.style.width = `${v}%`;
    progressTrack.setAttribute("aria-valuenow", String(Math.round(v)));
  };

  const resetAutofillProgressCard = () => {
    setProgressPercent(0);
    progressPhase.textContent = "";
    progressStatus.textContent = "";
    progressWait.textContent = "";
  };

  const showMsg = (text: string, kind: "err" | "ok" | "info" = "info") => {
    msgEl.textContent = text;
    msgEl.hidden = !text;
    msgEl.classList.remove("msg-err", "msg-ok", "msg-info");
    msgEl.classList.add(
      kind === "err" ? "msg-err" : kind === "ok" ? "msg-ok" : "msg-info"
    );
  };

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

  const panelGuest = app.querySelector("#panel-guest")!;
  const panelUser = app.querySelector("#panel-user")!;

  async function refreshState() {
    const box = app.querySelector("#state");
    const headSub = app.querySelector<HTMLParagraphElement>("#head-sub");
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
      if (!box) return;
      if (!s.ok) {
        box.classList.remove("hidden");
        box.innerHTML = `<p class="muted">状态加载失败</p>`;
        return;
      }
      panelGuest.classList.toggle("hidden", !!s.loggedIn);
      panelUser.classList.toggle("hidden", !s.loggedIn);
      box.classList.toggle("hidden", !!s.loggedIn);
      actionHero.classList.toggle("hidden", !s.loggedIn);
      actionsLogged.classList.toggle("hidden", !s.loggedIn);
      footerHint.classList.toggle("hidden", !s.loggedIn);

      if (headSub) {
        headSub.textContent = s.loggedIn
          ? "云端账号已连接。选择简历并同步后，在招聘页使用 AI 一键填入。"
          : "登录后可同步云端简历，在网申页智能填充表单。";
      }

      if (s.loggedIn) {
        const ph = s.phone ?? "";
        const avatar = app.querySelector<HTMLDivElement>("#user-avatar")!;
        avatar.textContent =
          ph.length === 11 ? ph.slice(-4) : ph.length >= 4 ? ph.slice(-4) : ph || "?";
        avatar.title = ph ? maskPhone(ph) : "";

        app.querySelector("#disp-phone")!.textContent = ph
          ? maskPhone(ph)
          : "已登录";

        const uidEl = app.querySelector("#disp-uid")!;
        const uidWrap = app.querySelector("#user-id-wrap")!;
        if (s.userId != null) {
          uidEl.textContent = formatUidShort(s.userId);
          uidWrap.classList.remove("hidden");
          uidWrap.title = `完整 ID：${s.userId}`;
        } else {
          uidWrap.classList.add("hidden");
        }

        app
          .querySelector("#badge-new")!
          .classList.toggle("hidden", !s.newUser);

        const nMap = s.mappingCount ?? 0;
        const stats = app.querySelector("#user-quick-stats")!;
        stats.innerHTML = `
          <div class="stat-chip ${s.hasResume ? "stat-chip--ok" : ""}">
            ${s.hasResume ? ICONS.check : ICONS.circle}
            <span class="stat-chip-text">${s.hasResume ? "本地已有简历草稿" : "尚未同步简历草稿"}</span>
          </div>
          <div class="stat-chip">
            ${ICONS.map}
            <span class="stat-chip-text">字段映射 <strong>${nMap}</strong> 条</span>
          </div>`;
        void populateResumePick();
      } else {
        const nMap = s.mappingCount ?? 0;
        box.innerHTML = `
          <p class="state-strip-title">登录前状态</p>
          <div class="state-strip">
            <span class="pill pill-wait">未登录</span>
            <span class="pill">${s.hasResume ? "本地已有简历" : "暂无本地简历"}</span>
            <span class="pill">映射 ${nMap} 条</span>
          </div>`;
      }
    } catch {
      if (box) {
        box.classList.remove("hidden");
        box.innerHTML = `<p class="muted">状态加载失败</p>`;
      }
    }
  }

  async function populateResumePick() {
    const sel = app.querySelector<HTMLSelectElement>("#resume-pick");
    const hint = app.querySelector<HTMLParagraphElement>("#resume-pick-hint");
    if (!sel || !hint) return;
    try {
      const r = await sendBg<{
        ok: boolean;
        list?: {
          resumeId: number;
          title: string | null;
          isDefault: number | null;
          fullName: string | null;
        }[];
        selectedResumeId?: number | null;
      }>({ type: "FETCH_RESUME_LIST" });
      if (!r.ok || !r.list) {
        sel.innerHTML = `<option value="">加载失败</option>`;
        return;
      }
      if (!r.list.length) {
        sel.innerHTML = `<option value="">暂无简历</option>`;
        hint.textContent = "请先在智能投递助手创建简历。";
        return;
      }
      hint.textContent = "";
      sel.innerHTML = r.list
        .map((it) => {
          const label =
            [it.title, it.fullName].filter(Boolean).join(" · ") ||
            `简历 #${it.resumeId}`;
          const def = it.isDefault === 1 ? "（默认）" : "";
          return `<option value="${it.resumeId}">${escapeHtml(label)}${def}</option>`;
        })
        .join("");
      const pick =
        r.selectedResumeId != null &&
        r.list.some((x) => x.resumeId === r.selectedResumeId)
          ? r.selectedResumeId
          : r.list[0]?.resumeId;
      if (pick != null) {
        sel.value = String(pick);
        await sendBg({ type: "SET_SELECTED_RESUME", resumeId: pick });
      }
    } catch {
      sel.innerHTML = `<option value="">加载失败</option>`;
    }
  }

  function escapeHtml(s: string): string {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  app.querySelector("#resume-pick")!.addEventListener("change", async () => {
    const sel = app.querySelector<HTMLSelectElement>("#resume-pick")!;
    const v = Number(sel.value);
    if (!Number.isFinite(v) || v <= 0) return;
    showMsg("");
    try {
      await sendBg({ type: "SET_SELECTED_RESUME", resumeId: v });
      showMsg("已切换简历，建议再点「从云端同步简历」更新本地草稿。", "ok");
      await refreshState();
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    }
  });

  void refreshState();

  app.querySelector("#link-options")!.addEventListener("click", (e) => {
    e.preventDefault();
    void chrome.runtime.openOptionsPage();
  });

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
        showMsg("登录成功，可点击「从云端同步简历」。", "ok");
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
      showMsg("已退出登录", "ok");
      await refreshState();
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    }
  });

  app.querySelector("#btn-sync")!.addEventListener("click", async () => {
    showMsg("");
    try {
      const r = await sendBg<{ ok: boolean; error?: string }>({
        type: "SYNC_RESUME",
      });
      if (!r.ok) showMsg(r.error ?? "同步失败", "err");
      else showMsg("已拉取所选简历草稿到本地（含默认映射若有）。", "ok");
      await refreshState();
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    }
  });

  const btnSmartFill = app.querySelector<HTMLButtonElement>("#btn-smart-fill")!;
  const btnSmartFillLabel = btnSmartFill.querySelector("span");
  btnSmartFill.addEventListener("click", async () => {
    showMsg("");
    clearSmartFillPoll();
    const myRun = ++smartFillRun;
    const prevLabel = btnSmartFillLabel?.textContent ?? "智能一键填入";
    btnSmartFill.disabled = true;
    if (btnSmartFillLabel) btnSmartFillLabel.textContent = "填表中…";

    const badgeIdle = () => {
      void sendBg({ type: "AUTOFILL_BADGE_IDLE" });
    };
    const releaseCtx = (taskId: string) => {
      void sendBg({ type: "AUTOFILL_RELEASE_TASK_CONTEXT", taskId });
    };

    const restoreBtn = () => {
      if (myRun !== smartFillRun) return;
      btnSmartFill.disabled = false;
      if (btnSmartFillLabel) btnSmartFillLabel.textContent = prevLabel;
    };

    const fail = (text: string, taskId: string | null, kind: "err" | "info" = "err") => {
      if (myRun !== smartFillRun) return;
      clearSmartFillPoll();
      if (taskId) releaseCtx(taskId);
      badgeIdle();
      showMsg(text, kind);
      progressStatus.textContent = text;
      setProgressPercent(0);
      setAutofillProgressVisible(true);
      restoreBtn();
    };

    setAutofillProgressVisible(true);
    if (progressTitleText) progressTitleText.textContent = "智能一键填表";
    resetAutofillProgressCard();
    progressStatus.textContent = "正在采集页面并提交任务…";
    setProgressPercent(3);

    let activeTaskId: string | null = null;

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
        resumeId?: number;
        pageUrl?: string | null;
      }>({ type: "AUTOFILL_SUBMIT_ASYNC", tabId: tab.id });
      if (myRun !== smartFillRun) return;
      if (!sub.ok || !sub.taskId) {
        fail(sub.error ?? "提交填表任务失败", null);
        return;
      }
      activeTaskId = sub.taskId;
      progressStatus.textContent = "已提交，正在轮询云端进度…";
      setProgressPercent(6);

      const taskId = sub.taskId;
      const submitAt = Date.now();
      const resumeId = sub.resumeId;
      const pageUrl = sub.pageUrl ?? null;
      const filledSelectors = new Set<string>();
      /** 累积逐字段反馈（partial + final，final 覆盖 partial），SUCCEEDED 后统一上报 */
      const fieldResultMap = new Map<string, import("../shared/pluginTypes").PluginFieldFeedbackItem>();
      let siteId: string | null = null;
      let totalApplied = 0;
      let totalSkipped = 0;
      let partialApplying = false;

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
          progressStatus.textContent = `增量写入中（已填 ${totalApplied} 格）…`;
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
          totalSkipped += pr.skipped ?? 0;
          if (pr.fieldResults) {
            for (const fr of pr.fieldResults) {
              if (fr?.selector) fieldResultMap.set(fr.selector, fr);
            }
          }
        } catch {
          /* 增量失败不中断轮询，最终 SUCCEEDED 时再全量兜底 */
        } finally {
          partialApplying = false;
        }
      };

      let snap: import("../shared/pluginTypes").PluginAutofillPlanTaskSnapshotVO;

      const pollLoop = async () => {
        if (myRun !== smartFillRun) return;

        if (Date.now() - submitAt > AUTOFILL_MAX_WAIT_MS) {
          fail("等待云端结果超时，请关闭侧栏后重试一键填表。", taskId);
          return;
        }

        const pr = await getAutofillPlanTask(taskId);
        if (myRun !== smartFillRun) return;

        if (!pr.ok) {
          fail(pr.msg || "轮询失败", taskId);
          return;
        }

        snap = pr.data;
        const pct = Math.max(
          0,
          Math.min(100, typeof snap.percent === "number" ? snap.percent : 0)
        );
        setProgressPercent(pct);
        progressPhase.textContent = formatAutofillSnapshotLine(snap);
        const waited = Math.max(
          0,
          Math.floor((Date.now() - snap.createdAtEpochMs) / 1000)
        );
        progressWait.textContent = `已等待 ${waited}s`;

        if (snap.status === "SUCCEEDED") {
          clearSmartFillPoll();
          const res = snap.result;
          if (!res) {
            fail("任务成功但未返回填表数据，请重试。", taskId);
            return;
          }
          if (res.siteId) siteId = res.siteId;
          if (!res.fillable) {
            releaseCtx(taskId);
            badgeIdle();
            const hint = res.hint || "当前页面不适合自动填写。";
            showMsg(hint, "info");
            progressStatus.textContent = hint;
            setProgressPercent(100);
            restoreBtn();
            return;
          }

          progressStatus.textContent = "方案已就绪，正在逐格写入页面…";
          const ar = await sendBg<{
            ok: boolean;
            error?: string;
            emptyAssignments?: boolean;
            result?: { ok: boolean; applied?: number; skipped?: number; error?: string };
            fieldResults?: import("../shared/pluginTypes").PluginFieldFeedbackItem[];
          }>({
            type: "AUTOFILL_APPLY_ASYNC_RESULT",
            taskId,
            result: res,
          });
          if (myRun !== smartFillRun) return;

          if (!ar.ok) {
            fail(ar.error ?? "写回页面失败", taskId);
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
          const a = (ar.result?.applied ?? 0) + totalApplied;
          const sk = (ar.result?.skipped ?? 0) + totalSkipped;
          if (ar.emptyAssignments === true && totalApplied === 0) {
            showMsg(
              "云端未返回可自动写入的项（0 条）。请核对简历与模型输出；需人工项已在页面上尝试标红。",
              "info"
            );
            progressStatus.textContent = "已完成（无可写入项）";
            setProgressPercent(100);
            restoreBtn();
            return;
          }
          showMsg(`智能填表完成：已写入 ${a} 个控件，跳过 ${sk} 个。`, "ok");
          progressStatus.textContent = `写入 ${a} 个，跳过 ${sk} 个`;
          setProgressPercent(100);
          restoreBtn();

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
          const em = snap.errorMessage?.trim() || "云端任务失败";
          showMsg(em, "err");
          progressStatus.textContent = em;
          setProgressPercent(0);
          restoreBtn();
          return;
        }

        if (snap.status === "RUNNING" && snap.partialResult?.assignments?.length) {
          void applyPartialResult(snap.partialResult);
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
      fail(e instanceof Error ? e.message : String(e), activeTaskId);
    }
  });

  app.querySelector("#btn-fill")!.addEventListener("click", async () => {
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
}

render();
