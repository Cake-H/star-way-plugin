import { conflictsWithDocumentTarget, deferredDocumentSelectors, needsFinalTextCheck } from "../shared/documentFields";
import {
  fetchAutofillContext,
  fetchMappings,
  fetchResumeDetail,
  fetchResumeList,
  parseAndSaveJobApplication,
  postAutofillPlanTask,
  postAutofillFeedback,
} from "../shared/api";
import { normalizeAutofillModuleCounts } from "../shared/autofillContext";
import {
  getAuth,
  clearAuth,
  clearResumeSession,
  getMappings,
  getResumeCache,
  getResumeListCache,
  getSelectedResumeId,
  normalizeResumeId,
  rememberAutofillExpandContext,
  saveMappings,
  setResumeCache,
  setResumeListCache,
  setSelectedResumeId,
} from "../shared/storage";
import { ApiBusinessError } from "../shared/response";
import type {
  PluginAutofillFeedbackRequest,
  PluginAutofillPlanResultVO,
  PluginFieldAssignmentDto,
  PluginFieldFeedbackItem,
  PluginJobApplicationParseRequest,
  PluginPageFormFieldDto,
  PluginPageFormSnapshotDto,
  PluginSubAssignmentDto,
} from "../shared/pluginTypes";
import type { ResumePayload, SiteMappingRule } from "../shared/types";
import {
  collectOnce,
  collectSnapshotFromBestFrame,
  probeNativeFormFieldCount,
  sendMessageToFrame,
  summarizeCollectSendFailures,
} from "./frameCollect";

const ACTION_DEFAULT_TITLE = "简历一键填入";

/** 悬浮窗开启状态按 tab 记入 session storage：页面刷新后 content 据此自动恢复 */
function floatPanelStorageKey(tabId: number): string {
  return `sa_floatpanel:${tabId}`;
}

/**
 * 点击工具栏图标：在当前页切换悬浮窗（manifest 不配 default_popup 才会触发）。
 * 页面未注入 content（如刚装扩展、页面早已打开）时先注入再切换。
 */
chrome.action.onClicked.addListener((tab) => {
  void (async () => {
    const tabId = tab.id;
    if (tabId == null) return;
    const send = async (): Promise<unknown> => {
      try {
        return await chrome.tabs.sendMessage(
          tabId,
          { type: "TOGGLE_FLOAT_PANEL" },
          { frameId: 0 }
        );
      } catch {
        return null;
      }
    };
    const first = await send();
    if (first != null) return;
    try {
      await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        files: ["content.js"],
      });
    } catch {
      /* 受限页（chrome:// 等）无法注入 */
      return;
    }
    await new Promise((r) => setTimeout(r, 350));
    await send();
  })();
});

type AutofillTaskFrameCtx = {
  tabId: number;
  frameId: number;
  fields: PluginPageFormFieldDto[];
  /** autofill-context 的日期精度映射（clientFieldKey 模式 → date / year_month） */
  datePrecision?: Record<string, string> | null;
};

const autofillTaskFrameById = new Map<string, AutofillTaskFrameCtx>();

/** 与 taskId 对应的 session storage 键（跨 SW 休眠保留 tabId/frameId/fields） */
function autofillCtxStorageKey(taskId: string): string {
  return `sa_autofill_ctx:${taskId}`;
}

async function persistAutofillTaskCtx(
  taskId: string,
  ctx: AutofillTaskFrameCtx
): Promise<void> {
  const sess = chrome.storage.session;
  if (!sess?.set) return;
  try {
    await sess.set({ [autofillCtxStorageKey(taskId)]: ctx });
  } catch {
    /* 快照过大等：仍保留内存；仅长任务且无内存时可能丢 */
  }
}

/**
 * 取出并删除填表上下文（先内存后 session，避免 MV3 SW 休眠清空 Map 后无法写回）。
 */
async function consumeAutofillTaskCtx(
  taskId: string
): Promise<AutofillTaskFrameCtx | null> {
  const key = autofillCtxStorageKey(taskId);
  let ctx = autofillTaskFrameById.get(taskId) ?? null;
  autofillTaskFrameById.delete(taskId);
  if (!ctx && chrome.storage.session?.get) {
    try {
      const bag = await chrome.storage.session.get(key);
      const raw = bag[key];
      if (
        raw &&
        typeof raw === "object" &&
        typeof (raw as AutofillTaskFrameCtx).tabId === "number" &&
        typeof (raw as AutofillTaskFrameCtx).frameId === "number" &&
        Array.isArray((raw as AutofillTaskFrameCtx).fields)
      ) {
        ctx = raw as AutofillTaskFrameCtx;
      }
    } catch {
      /* ignore */
    }
  }
  if (chrome.storage.session?.remove) {
    try {
      await chrome.storage.session.remove(key);
    } catch {
      /* ignore */
    }
  }
  return ctx;
}

/**
 * 读取但不删除填表上下文（用于 partialResult 增量写回，task 仍在 RUNNING）。
 */
async function peekAutofillTaskCtx(
  taskId: string
): Promise<AutofillTaskFrameCtx | null> {
  let ctx = autofillTaskFrameById.get(taskId) ?? null;
  if (!ctx && chrome.storage.session?.get) {
    try {
      const bag = await chrome.storage.session.get(autofillCtxStorageKey(taskId));
      const raw = bag[autofillCtxStorageKey(taskId)];
      if (
        raw &&
        typeof raw === "object" &&
        typeof (raw as AutofillTaskFrameCtx).tabId === "number" &&
        typeof (raw as AutofillTaskFrameCtx).frameId === "number" &&
        Array.isArray((raw as AutofillTaskFrameCtx).fields)
      ) {
        ctx = raw as AutofillTaskFrameCtx;
      }
    } catch {
      /* ignore */
    }
  }
  return ctx;
}

async function collectAutofillPick(
  tabId: number,
  fallbackResumeId?: string | number | null
): Promise<
  | {
      ok: true;
      picked: { frameId: number; snapshot: PluginPageFormSnapshotDto };
      rid: string;
      /** autofill-context 的 dateFieldPrecision（采集失败时为 null） */
      datePrecision: Record<string, string> | null;
    }
  | { ok: false; error: string }
> {
  let rid = await getSelectedResumeId();
  if (rid == null) {
    // 存储为空时回退到 popup 下拉框的当前选择并持久化（自动选中写存储存在时序窗口）
    const fb = normalizeResumeId(fallbackResumeId);
    if (fb) {
      await setSelectedResumeId(fb);
      rid = fb;
    }
  }
  if (rid == null) {
    return {
      ok: false,
      error: "请先在扩展中选择简历并点击「从云端同步简历」。",
    };
  }

  let moduleCountsRecord: Record<string, number> | undefined;
  let datePrecision: Record<string, string> | null = null;
  try {
    const vo = await fetchAutofillContext(rid);
    const sm = normalizeAutofillModuleCounts(vo.moduleCounts);
    moduleCountsRecord = Object.fromEntries(sm);
    datePrecision = vo.dateFieldPrecision ?? null;
    await rememberAutofillExpandContext(rid, vo, sm);
  } catch {
    /** 条数仅以 GET autofill-context 为准，失败时不做「猜条数」展开 */
    moduleCountsRecord = undefined;
  }

  // JD separates internships from full-time work and reveals award fields by award type.
  // The counts endpoint gives totals only. Read the selected cloud draft for those subtypes.
  if (moduleCountsRecord && (moduleCountsRecord.work || moduleCountsRecord.competition)) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.url && new URL(tab.url).hostname === "campus.jd.com") {
        const { draft } = await fetchResumeDetail(rid);
        if (Array.isArray(draft.works)) {
          moduleCountsRecord.internship = draft.works.filter(w => /^(INTERN|INTERNSHIP|实习)$/i.test(w?.employmentNature ?? "")).length;
        }
        if (Array.isArray(draft.awards)) {
          for (const award of draft.awards) {
            const name = String(award?.awardName ?? "");
            const kind = /奖学金/.test(name) ? "jdScholarship" : /优秀员工|优秀学生干部|三好学生|优秀毕业生/.test(name)
              ? "jdCommendation" : /竞赛|大赛/.test(name) ? "jdContest" : null;
            if (kind) moduleCountsRecord[kind] = (moduleCountsRecord[kind] ?? 0) + 1;
          }
        }
      }
    } catch (error) {
      console.warn("[sa-expand] JD resume subtype counts unavailable", error instanceof Error ? error.name : "error");
    }
  }
  const snapOpts = { moduleCounts: moduleCountsRecord };
  let picked = await collectSnapshotFromBestFrame(tabId, snapOpts);
  // 0 字段快照等同未采到：走注入重试；仍为空则报诊断错误，不提交空任务白扣额度
  if (picked && !(picked.snapshot.fields?.length > 0)) picked = null;
  if (!picked) {
    const probed = await probeNativeFormFieldCount(tabId);
    if (probed > 0) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          files: ["content.js"],
        });
      } catch {
        /* 可能已注入或策略限制 */
      }
      await new Promise((r) => setTimeout(r, 500));
      picked =
        (await collectOnce(tabId, snapOpts)) ??
        (await collectSnapshotFromBestFrame(tabId, snapOpts));
      if (picked && !(picked.snapshot.fields?.length > 0)) picked = null;
    }
  }
  if (!picked) {
    const probed = await probeNativeFormFieldCount(tabId);
    const diag = await summarizeCollectSendFailures(tabId);
    let detail =
      "无法通过扩展脚本采集表单。请 Ctrl+F5 强刷本页，并在 chrome://extensions 中「重新加载」本扩展后再试。";
    if (probed > 0) {
      detail =
        `页面内约 ${probed} 个原生控件已探测到，但向各 frame 发采集消息失败或无效。请确认焦点在招聘页（非扩展悬浮窗）再试。详情：${diag}`;
    } else if (probed === 0) {
      detail =
        "各 frame 未数到原生 input/textarea/select。若在 DevTools 能看到输入框，可能是 closed Shadow、div 模拟输入或未渲染完成。";
    } else {
      detail = `${detail} 详情：${diag}`;
    }
    return { ok: false, error: detail };
  }
  const snapErr = picked.snapshot.collectError?.trim();
  if (
    snapErr &&
    (!picked.snapshot.fields || picked.snapshot.fields.length === 0)
  ) {
    return {
      ok: false,
      error: `采集脚本已连接，但扫描页面时出错：${snapErr}`,
    };
  }
  const snapObj = picked.snapshot as Record<string, unknown>;
  if (!Array.isArray(snapObj.fields)) {
    return {
      ok: false,
      error:
        typeof snapObj?.error === "string"
          ? String(snapObj.error)
          : "采集页面表单失败。",
    };
  }
  return { ok: true, picked, rid, datePrecision };
}

async function setAutofillBadgeBusy(
  busy: boolean,
  hint?: string
): Promise<void> {
  try {
    if (busy) {
      await chrome.action.setBadgeBackgroundColor({ color: "#4a5568" });
      await chrome.action.setBadgeText({ text: "\u2026" });
      await chrome.action.setTitle({
        title: (hint ?? "智能填表进行中：请在页面悬浮窗查看进度").slice(0, 220),
      });
    } else {
      await chrome.action.setBadgeText({ text: "" });
      await chrome.action.setTitle({ title: ACTION_DEFAULT_TITLE });
    }
  } catch {
    /* 无 action 等 */
  }
}

function resolveLabelTextForSelector(
  selector: string | null | undefined,
  existing: string | null | undefined,
  fields: PluginPageFormFieldDto[],
  map: Map<string, string | null>,
  sameOrder: boolean,
  sameOrderIndex: number
): string | null {
  let labelText = existing ?? (selector ? map.get(selector) ?? null : null);
  if (labelText != null) return labelText;
  if (!selector) return null;
  let bestLabel: string | null = null;
  let bestShortLen = 0;
  for (const f of fields) {
    if (!f.labelText || !f.selector) continue;
    if (f.selector === selector) {
      labelText = f.labelText;
      break;
    }
    const long = f.selector.length >= selector.length ? f.selector : selector;
    const short = f.selector.length < selector.length ? f.selector : selector;
    if (short.length >= 16 && long.includes(short)) {
      if (short.length > bestShortLen) {
        bestShortLen = short.length;
        bestLabel = f.labelText;
      }
    }
  }
  if (labelText == null && bestLabel) labelText = bestLabel;
  if (labelText == null && sameOrder && fields[sameOrderIndex]?.labelText) {
    labelText = fields[sameOrderIndex].labelText ?? null;
  }
  return labelText;
}

function mergeAssignmentLabels(
  assignments: PluginFieldAssignmentDto[],
  fields: PluginPageFormFieldDto[]
): PluginFieldAssignmentDto[] {
  const map = new Map(
    fields.map((f) => [f.selector, f.labelText ?? null] as const)
  );
  const sameOrder =
    assignments.length > 0 && assignments.length === fields.length;
  return assignments.map((a, i) => {
    const labelText = resolveLabelTextForSelector(
      a.selector,
      a.labelText,
      fields,
      map,
      sameOrder,
      i
    );
    const next = { ...a, labelText };
    if (next.subAssignments?.length) {
      next.subAssignments = next.subAssignments.map((sub) => ({
        ...sub,
        labelText: resolveLabelTextForSelector(
          sub.selector,
          sub.labelText,
          fields,
          map,
          false,
          -1
        ),
      }));
    }
    return next;
  });
}

/**
 * 写回前用快照补全 assignment：interactionMode、锚点字段等（模型漏带或改写 selector 时仍可对齐）。
 */
function mergeSnapshotFieldMetaIntoAssignments(
  assignments: PluginFieldAssignmentDto[],
  fields: PluginPageFormFieldDto[]
): PluginFieldAssignmentDto[] {
  const metaFor = (
    sel: string | null | undefined,
    label?: string | null,
    compound?: string | null,
    clientKey?: string | null
  ): PluginPageFormFieldDto | undefined => {
    if (sel?.trim()) {
      const ex = fields.find((f) => f.selector === sel);
      if (ex) return ex;
      for (const f of fields) {
        if (!f.selector) continue;
        const long = f.selector.length >= sel.length ? f.selector : sel;
        const short = f.selector.length < sel.length ? f.selector : sel;
        if (short.length >= 16 && long.includes(short)) return f;
      }
    }
    const lbl = (label || "").trim();
    if (!lbl) return undefined;
    const exact =
      fields.find(
        (f) =>
          (f.labelText || "").trim() === lbl &&
          (compound == null || f.compoundSegment === compound) &&
          (clientKey == null || f.clientFieldKey === clientKey)
      ) ??
      fields.find(
        (f) =>
          (f.labelText || "").trim() === lbl &&
          (compound == null || f.compoundSegment === compound)
      );
    if (exact) return exact;
    return fields.find((f) => {
      const fl = (f.labelText || "").trim();
      return fl && (fl.includes(lbl) || lbl.includes(fl));
    });
  };

  return assignments.flatMap((a) => {
    const next: PluginFieldAssignmentDto = { ...a };
    if (next.subAssignments?.length) {
      next.subAssignments = next.subAssignments.flatMap((sub): PluginSubAssignmentDto[] => {
        // 旧计划可能把 id_number 与 id_type 都指向同一个下拉。以精确快照角色为准。
        const actual = fields.find(field => field.selector === sub.selector);
        if (actual && conflictsWithDocumentTarget(sub, actual)) return [];
        const s: PluginSubAssignmentDto = { ...sub };
        const fs = metaFor(s.selector, s.labelText, null, s.clientFieldKey);
        if (fs) {
          if (fs.interactionMode && !s.interactionMode) s.interactionMode = fs.interactionMode;
          if (fs.dataFormFieldId && !s.dataFormFieldId) s.dataFormFieldId = fs.dataFormFieldId;
          if (fs.i18nLabel && !s.i18nLabel) s.i18nLabel = fs.i18nLabel;
          if (fs.clientFieldKey && !s.clientFieldKey) s.clientFieldKey = fs.clientFieldKey;
          if (fs.labelText && !s.labelText) s.labelText = fs.labelText;
          if (fs.compoundSegment && !s.targetRole) s.targetRole = fs.compoundSegment;
          if (fs.optionLabelsSample?.length && !s.optionLabelsSample) {
            s.optionLabelsSample = fs.optionLabelsSample;
          }
          // §7.6：快照已有值的子控件默认跳过（由 content 执行层判定）
          if (fs.currentValue?.trim() && s.prefilledValue == null) {
            s.prefilledValue = fs.currentValue;
          }
        }
        return [s];
      });
      if (!next.subAssignments.length) return [];
    }
    const f = metaFor(a.selector ?? undefined, a.labelText, a.compoundSegment, a.clientFieldKey);
    if (!f) return next;
    if (f.interactionMode && !next.interactionMode) next.interactionMode = f.interactionMode;
    if (f.compoundSegment && !next.compoundSegment) next.compoundSegment = f.compoundSegment;
    if (f.dataFormFieldId && !next.dataFormFieldId) next.dataFormFieldId = f.dataFormFieldId;
    if (f.i18nLabel && !next.i18nLabel) next.i18nLabel = f.i18nLabel;
    if (f.clientFieldKey && !next.clientFieldKey) next.clientFieldKey = f.clientFieldKey;
    if (f.labelText && !next.labelText) next.labelText = f.labelText;
    if (f.optionLabelsSample?.length && !next.optionLabelsSample) {
      next.optionLabelsSample = f.optionLabelsSample;
    }
    // §7.6：快照已有值的控件默认跳过（LLM 层仍可能对已有值字段下发 assignment）
    if (f.currentValue?.trim() && next.prefilledValue == null) {
      next.prefilledValue = f.currentValue;
    }
    return next;
  });
}

type Msg =
  | { type: "SYNC_RESUME" }
  | { type: "GET_STATE" }
  | { type: "FETCH_RESUME_LIST" }
  | { type: "SET_SELECTED_RESUME"; resumeId: number | string }
  | { type: "SAVE_MAPPINGS"; rules: SiteMappingRule[] }
  | { type: "FILL_TAB"; tabId: number }
  | { type: "REVEAL_AUTOFILL_FIELD"; tabId: number; frameId: number; expectedUrl: string | null; field: import("../shared/pluginTypes").PluginBlockedFieldDto }
  | { type: "FLOAT_PANEL_GET_STATE" }
  | { type: "FLOAT_PANEL_SET_STATE"; open: boolean }
  | {
      type: "AUTOFILL_SUBMIT_ASYNC";
      tabId: number;
      /** popup 下拉框当前选择（存储读取为空时的回退，雪花 ID 字符串原样透传） */
      resumeId?: number | string | null;
    }
  | {
      type: "AUTOFILL_APPLY_ASYNC_RESULT";
      taskId: string;
      result: PluginAutofillPlanResultVO;
      /** partialResult 期间已成功写入的 selector（终态只补填差集，§8.3） */
      filledSelectors?: string[];
    }
  | { type: "AUTOFILL_RELEASE_TASK_CONTEXT"; taskId: string }
  | { type: "AUTOFILL_BADGE_IDLE" }
  | { type: "JOB_APPLICATION_PARSE_AND_SAVE"; tabId: number }
  | {
      type: "AUTOFILL_APPLY_PARTIAL";
      taskId: string;
      result: PluginAutofillPlanResultVO;
      filledSelectors: string[];
    }
  | {
      type: "AUTOFILL_SEND_FEEDBACK";
      resumeId: number | string;
      taskId: string;
      pageUrl?: string | null;
      siteId?: string | null;
      fields: PluginFieldFeedbackItem[];
    };

chrome.runtime.onMessage.addListener(
  (msg: Msg, sender, sendResponse: (r: unknown) => void) => {
    (async () => {
      try {
        if (msg.type === "FLOAT_PANEL_GET_STATE") {
          const tabId = sender.tab?.id;
          if (tabId == null || !chrome.storage.session?.get) {
            sendResponse({ ok: true, open: false });
            return;
          }
          try {
            const bag = await chrome.storage.session.get(floatPanelStorageKey(tabId));
            sendResponse({ ok: true, open: bag[floatPanelStorageKey(tabId)] === true });
          } catch {
            sendResponse({ ok: true, open: false });
          }
          return;
        }

        if (msg.type === "FLOAT_PANEL_SET_STATE") {
          const tabId = sender.tab?.id;
          if (tabId != null && chrome.storage.session?.set) {
            try {
              await chrome.storage.session.set({
                [floatPanelStorageKey(tabId)]: msg.open === true,
              });
            } catch {
              /* ignore */
            }
          }
          sendResponse({ ok: true });
          return;
        }

        if (msg.type === "GET_STATE") {
          const [resume, mappings, auth, selId, list] = await Promise.all([
            getResumeCache(),
            getMappings(),
            getAuth(),
            getSelectedResumeId(),
            getResumeListCache(),
          ]);
          const title =
            selId != null
              ? (list.find((i) => i.resumeId === selId)?.title ?? null)
              : null;
          sendResponse({
            ok: true,
            hasResume: !!resume,
            mappingCount: mappings.length,
            loggedIn: !!auth.accessToken,
            userId: auth.userId,
            phone: auth.phone,
            newUser: auth.newUser,
            selectedResumeId: selId,
            selectedResumeTitle: title,
            resumeListCount: list.length,
          });
          return;
        }

        if (msg.type === "FETCH_RESUME_LIST") {
          const list = await fetchResumeList();
          await setResumeListCache(list);
          const selectedResumeId = await getSelectedResumeId();
          sendResponse({ ok: true, list, selectedResumeId });
          return;
        }

        if (msg.type === "SET_SELECTED_RESUME") {
          await setSelectedResumeId(msg.resumeId);
          sendResponse({ ok: true });
          return;
        }

        if (msg.type === "SYNC_RESUME") {
          const list = await fetchResumeList();
          await setResumeListCache(list);
          if (!list.length) {
            sendResponse({ ok: false, error: "暂无简历，请先在星途·智能求职助手创建简历。" });
            return;
          }
          let rid = await getSelectedResumeId();
          if (rid == null || !list.some((i) => String(i.resumeId) === rid)) {
            const def = list.find((i) => i.isDefault === 1) ?? list[0];
            rid = def?.resumeId != null ? String(def.resumeId) : null;
          }
          if (rid == null) {
            sendResponse({ ok: false, error: "无法确定要同步的简历。" });
            return;
          }
          await setSelectedResumeId(rid);
          const detail = await fetchResumeDetail(rid);
          await setResumeCache(detail.draft as ResumePayload, String(rid), detail.updatedAt);
          const remoteMappings = await fetchMappings().catch(
            () => [] as SiteMappingRule[]
          );
          if (remoteMappings.length) await saveMappings(remoteMappings);
          sendResponse({ ok: true });
          return;
        }

        if (msg.type === "SAVE_MAPPINGS") {
          await saveMappings(msg.rules);
          sendResponse({ ok: true });
          return;
        }

        if (msg.type === "FILL_TAB") {
          try {
            const picked = await collectSnapshotFromBestFrame(msg.tabId);
            if (!picked) {
              sendResponse({
                ok: false,
                error:
                  "无法与页面通信（请刷新招聘页后重试；表单若在 iframe 中已自动尝试子框架）。",
              });
              return;
            }
            const r = await sendMessageToFrame(msg.tabId, picked.frameId, {
              type: "RUN_FILL",
            });
            sendResponse({ ok: true, result: r });
          } catch {
            sendResponse({
              ok: false,
              error:
                "无法与页面通信（可能为受限页或未注入脚本），请刷新招聘页后重试。",
            });
          }
          return;
        }

        if (msg.type === "REVEAL_AUTOFILL_FIELD") {
          const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (active?.id !== msg.tabId || (sender.tab?.id != null && sender.tab.id !== msg.tabId)) {
            sendResponse({ ok: false });
            return;
          }
          const result = await sendMessageToFrame(msg.tabId, msg.frameId, msg).catch(() => null);
          sendResponse(result ?? { ok: false });
          return;
        }

        if (msg.type === "AUTOFILL_BADGE_IDLE") {
          await setAutofillBadgeBusy(false);
          sendResponse({ ok: true });
          return;
        }

        if (msg.type === "JOB_APPLICATION_PARSE_AND_SAVE") {
          type SnapResp =
            | { ok: true; snapshot: PluginJobApplicationParseRequest }
            | { ok: false; error?: string }
            | undefined;
          const collect = async (): Promise<SnapResp> => {
            try {
              return (await sendMessageToFrame(msg.tabId, 0, {
                type: "COLLECT_JOB_PAGE_SNAPSHOT",
              })) as SnapResp;
            } catch {
              return undefined;
            }
          };

          let r = await collect();
          if (!r) {
            // 页面早已打开导致 content 未注入：与点击扩展图标一致的注入重试
            try {
              await chrome.scripting.executeScript({
                target: { tabId: msg.tabId, frameIds: [0] },
                files: ["content.js"],
              });
            } catch {
              sendResponse({
                ok: false,
                error: "当前页面不支持采集（受限页面），请在招聘/投递页面使用。",
              });
              return;
            }
            await new Promise((res) => setTimeout(res, 350));
            r = await collect();
          }
          if (!r) {
            sendResponse({
              ok: false,
              error: "无法与页面通信，请刷新页面后重试。",
            });
            return;
          }
          if (!r.ok || !r.snapshot?.pageUrl) {
            sendResponse({
              ok: false,
              error:
                (!r.ok && r.error) || "页面快照采集失败，请刷新页面后重试。",
            });
            return;
          }

          try {
            const result = await parseAndSaveJobApplication({
              pageUrl: r.snapshot.pageUrl,
              pageTitle: r.snapshot.pageTitle || undefined,
              textContent: r.snapshot.textContent || undefined,
            });
            sendResponse({ ok: true, result });
          } catch (e) {
            const code = e instanceof ApiBusinessError ? e.code : null;
            if (code === 30007) {
              // 未登录 / token 失效：清本地登录态，引导重新登录
              await clearAuth();
              await clearResumeSession();
            }
            sendResponse({
              ok: false,
              error: e instanceof Error ? e.message : String(e),
              errorCode: code,
            });
          }
          return;
        }

        if (msg.type === "AUTOFILL_RELEASE_TASK_CONTEXT") {
          autofillTaskFrameById.delete(msg.taskId);
          if (chrome.storage.session?.remove) {
            try {
              await chrome.storage.session.remove(
                autofillCtxStorageKey(msg.taskId)
              );
            } catch {
              /* ignore */
            }
          }
          sendResponse({ ok: true });
          return;
        }

        if (msg.type === "AUTOFILL_SUBMIT_ASYNC") {
          await setAutofillBadgeBusy(true, "填表任务生成中…");
          const got = await collectAutofillPick(msg.tabId, msg.resumeId);
          if (!got.ok) {
            await setAutofillBadgeBusy(false);
            sendResponse({ ok: false, error: got.error });
            return;
          }
          try {
            const submit = await postAutofillPlanTask({
              resumeId: got.rid,
              page: got.picked.snapshot,
            });
            const frameCtx: AutofillTaskFrameCtx = {
              tabId: msg.tabId,
              frameId: got.picked.frameId,
              fields: got.picked.snapshot.fields as PluginPageFormFieldDto[],
              datePrecision: got.datePrecision,
            };
            autofillTaskFrameById.set(submit.taskId, frameCtx);
            await persistAutofillTaskCtx(submit.taskId, frameCtx);
            sendResponse({
              ok: true,
              taskId: submit.taskId,
              tabId: msg.tabId,
              frameId: got.picked.frameId,
              resumeId: got.rid,
              pageUrl: got.picked.snapshot.pageUrl ?? null,
              reviewFields: got.picked.snapshot.fields.map(({selector,labelText,i18nLabel,clientFieldKey,required,currentValue}) =>
                ({selector,labelText,i18nLabel,clientFieldKey,required,currentValue:currentValue?.trim() ? "1" : ""})),
            });
          } catch (e) {
            await setAutofillBadgeBusy(false);
            const code = e instanceof ApiBusinessError ? e.code : null;
            if (code === 30007) {
              // 未登录 / token 失效：清本地登录态，引导重新登录
              await clearAuth();
              await clearResumeSession();
            }
            sendResponse({
              ok: false,
              error: e instanceof Error ? e.message : String(e),
              errorCode: code,
            });
          }
          return;
        }

        if (msg.type === "AUTOFILL_APPLY_ASYNC_RESULT") {
          // 先 peek：写回失败时上下文保留，用户恢复页面后可重试，不必重新扣额度
          const ctx = await peekAutofillTaskCtx(msg.taskId);
          if (!ctx) {
            await setAutofillBadgeBusy(false);
            sendResponse({
              ok: false,
              error:
                "填表上下文已失效（例如扩展已重新加载或存储已满），请重新发起一键填表。",
            });
            return;
          }
          try {
            const result = msg.result;
            // §8.3：result 是 partial 的超集，只需补填「result 有而 partial 未填成功」的差集
            const alreadyFilled = new Set(msg.filledSelectors ?? []);
            const plan = result.assignments ?? [];
            const diffAssignments = plan.filter(a => a.selector && !alreadyFilled.has(a.selector));
            const priorTextChecks = mergeSnapshotFieldMetaIntoAssignments(
              mergeAssignmentLabels(plan.filter(a => alreadyFilled.has(a.selector)), ctx.fields), ctx.fields
            ).flatMap(a => a.subAssignments?.length
              ? a.subAssignments.map(sub => ({ ...sub, targetRole: sub.targetRole ?? null }))
              : [a]).filter(needsFinalTextCheck);
            const assignments = mergeSnapshotFieldMetaIntoAssignments(
              mergeAssignmentLabels(diffAssignments, ctx.fields),
              ctx.fields
            );
            const snapshotFieldLabels = ctx.fields.map(
              (f) => f.labelText ?? null
            );
            const r = (await sendMessageToFrame(ctx.tabId, ctx.frameId, {
              type: "APPLY_ASSIGNMENTS",
              assignments,
              progressive: true,
              stepDelayMs: 120,
              snapshotFieldLabels,
              blockedFields: result.blockedFields ?? [],
              priorTextChecks,
              // 增量补填：保留 partial 期间已填控件的描边与 fill 标记
              preserveMarks: alreadyFilled.size > 0,
              dateFieldPrecision: ctx.datePrecision ?? null,
            })) as {
              ok?: boolean;
              applied?: number;
              skipped?: number;
              error?: string;
              fieldResults?: PluginFieldFeedbackItem[];
            };

            if (!r || r.ok === false) {
              sendResponse({
                ok: false,
                error: r?.error ?? "写回页面失败，请刷新后重试。",
              });
              return;
            }

            // 写回成功后才消费任务上下文
            await consumeAutofillTaskCtx(msg.taskId);
            const applied = r.applied ?? 0;
            const skipped = r.skipped ?? 0;
            const quiet = applied === 0 && skipped === 0;
            sendResponse({
              ok: true,
              fillable: true,
              result: r,
              fieldResults: r.fieldResults ?? [],
              emptyAssignments: quiet,
              frameId: ctx.frameId,
              retainedFields: ctx.fields
                .filter((field) => field.selector && field.currentValue?.trim())
                .map((field) => ({ selector: field.selector, label: field.labelText || field.i18nLabel })),
              fieldLabels: Object.fromEntries(ctx.fields
                .filter((field) => field.selector)
                .map((field) => [field.selector, field.labelText || field.i18nLabel || "未命名字段"])),
            });
          } catch {
            sendResponse({
              ok: false,
              error: "填值计划已生成，但无法写回页面，请刷新后重试。",
            });
          } finally {
            await setAutofillBadgeBusy(false);
          }
          return;
        }

        if (msg.type === "AUTOFILL_APPLY_PARTIAL") {
          const ctx = await peekAutofillTaskCtx(msg.taskId);
          if (!ctx) {
            sendResponse({ ok: false, error: "填表上下文已失效" });
            return;
          }
          try {
            const result = msg.result;
            const alreadyFilled = new Set(msg.filledSelectors ?? []);
            const deferred = deferredDocumentSelectors(ctx.fields);
            const newAssignments = (result.assignments ?? []).filter(
              (a) => a.selector && !alreadyFilled.has(a.selector) && !deferred.has(a.selector) &&
                !a.subAssignments?.some(sub => deferred.has(sub.selector))
            );
            if (!newAssignments.length) {
              sendResponse({ ok: true, applied: 0, skipped: 0, newSelectors: [] });
              return;
            }
            const assignments = mergeSnapshotFieldMetaIntoAssignments(
              mergeAssignmentLabels(newAssignments, ctx.fields),
              ctx.fields
            );
            const snapshotFieldLabels = ctx.fields.map(
              (f) => f.labelText ?? null
            );
            const r = (await sendMessageToFrame(ctx.tabId, ctx.frameId, {
              type: "APPLY_ASSIGNMENTS",
              assignments,
              progressive: true,
              stepDelayMs: 120,
              snapshotFieldLabels,
              blockedFields: result.blockedFields ?? [],
              // 首个增量批次清零高亮，后续批次保留此前已填控件的描边
              preserveMarks: alreadyFilled.size > 0,
              dateFieldPrecision: ctx.datePrecision ?? null,
            })) as {
              ok?: boolean;
              applied?: number;
              skipped?: number;
              error?: string;
              fieldResults?: PluginFieldFeedbackItem[];
            };
            /**
             * 仅把「实际写入成功」的 assignment 计入已填集合：失败的留在差集里，
             * 终态 result 到来时会重试。复合行需全部子项成功才算已填。
             */
            const filledSet = new Set(
              (r?.fieldResults ?? [])
                .filter((fr) => fr?.status === "filled" && fr.selector)
                .map((fr) => fr.selector as string)
            );
            const appliedSelectors = newAssignments
              .filter((a) => {
                const subs = a.subAssignments ?? [];
                if (subs.length) {
                  return subs.every((s) => s.selector && filledSet.has(s.selector));
                }
                return !!a.selector && filledSet.has(a.selector);
              })
              .map((a) => a.selector as string);
            sendResponse({
              ok: r?.ok !== false,
              applied: r?.applied ?? 0,
              skipped: r?.skipped ?? 0,
              newSelectors: appliedSelectors,
              fieldResults: r?.fieldResults ?? [],
              error: r?.error,
            });
          } catch {
            sendResponse({ ok: false, error: "增量写回失败" });
          }
          return;
        }

        if (msg.type === "AUTOFILL_SEND_FEEDBACK") {
          const body: PluginAutofillFeedbackRequest = {
            resumeId: msg.resumeId,
            taskId: msg.taskId,
            pageUrl: msg.pageUrl ?? null,
            siteId: msg.siteId ?? null,
            fields: msg.fields ?? [],
          };
          // fire-and-forget 但需 await：SW 在 sendResponse 后随时可被回收，
          // 不 await 的话请求可能尚未发出就被终止
          await postAutofillFeedback(body);
          sendResponse({ ok: true });
          return;
        }

        sendResponse({ ok: false, error: "unknown_message" });
      } catch (e) {
        // 任意接口抛出 30007（登录失效）：统一清本地登录态与简历会话
        if (e instanceof ApiBusinessError && e.code === 30007) {
          await clearAuth();
          await clearResumeSession();
        }
        sendResponse({
          ok: false,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    })();
    return true;
  }
);
