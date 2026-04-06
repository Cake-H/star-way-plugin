import "./popup.css";
import { logoutRemote, sendSmsCode, smsLogin } from "../shared/api";
import { setAuth } from "../shared/storage";

const CN_PHONE = /^1[3-9]\d{9}$/;

const app = document.querySelector<HTMLDivElement>("#app")!;

function el(html: string) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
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
    el(`
    <div class="wrap">
      <header class="head">
        <h1>简历一键填入</h1>
        <p class="sub" id="head-sub">使用手机号验证码登录，同步云端简历后在招聘页一键填充</p>
      </header>
      <section class="card card-state" id="state">
        <p class="muted state-loading">加载中…</p>
      </section>

      <section class="card hidden" id="panel-guest">
        <h2 class="card-title">登录</h2>
        <label for="phone">手机号</label>
        <input type="tel" id="phone" inputmode="numeric" maxlength="11" autocomplete="tel" placeholder="11 位中国大陆手机号" />
        <div class="row-send">
          <input type="text" id="code" inputmode="numeric" maxlength="8" autocomplete="one-time-code" placeholder="短信验证码" />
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
                <span class="user-greet">欢迎回来</span>
                <span class="user-live-dot" title="已登录"></span>
              </div>
              <div class="user-phone-line" id="disp-phone">—</div>
              <div class="user-id-line hidden" id="user-id-wrap">
                <span class="user-id-label">账号</span>
                <span class="user-id-val" id="disp-uid"></span>
              </div>
            </div>
            <button type="button" class="btn-logout-text" id="btn-logout">退出</button>
          </div>
          <div class="user-quick-stats" id="user-quick-stats"></div>
          <p class="badge-new hidden" id="badge-new">首次注册，请到智能投递助手完善简历资料</p>
        </div>
      </section>

      <section class="actions">
        <button type="button" class="btn" id="btn-sync">从云端同步简历</button>
        <button type="button" class="btn primary" id="btn-fill">填充当前页</button>
      </section>
      <p class="hint">字段映射在「扩展选项」；服务端错误信息会自动显示在下方。</p>
      <p class="msg" id="msg" hidden></p>
    </div>
  `)
  );

  const msgEl = app.querySelector<HTMLParagraphElement>("#msg")!;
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

      if (headSub) {
        headSub.textContent = s.loggedIn
          ? "云端账号已连接，同步简历后即可在招聘页一键填充。"
          : "使用手机号验证码登录，同步云端简历后在招聘页一键填充。";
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
            <span class="stat-chip-icon" aria-hidden="true">${s.hasResume ? "✓" : "○"}</span>
            <span class="stat-chip-text">${s.hasResume ? "本地已有简历缓存" : "尚未同步简历"}</span>
          </div>
          <div class="stat-chip">
            <span class="stat-chip-icon" aria-hidden="true">◇</span>
            <span class="stat-chip-text">字段映射 <strong>${nMap}</strong> 条</span>
          </div>`;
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

  void refreshState();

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
      else showMsg("简历与映射已同步到本地。", "ok");
      await refreshState();
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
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
          `已写入 ${r.result?.filled ?? 0} 个字段（无映射则为 0）。`,
          "ok"
        );
    } catch (e) {
      showMsg(e instanceof Error ? e.message : String(e), "err");
    }
  });
}

render();
