import {
  fetchAutofillContext,
  fetchMappings,
  fetchResumeDetail,
  fetchResumeList,
  postAutofillPlanTask,
  postAutofillFeedback,
} from "../shared/api";
import { normalizeAutofillModuleCounts } from "../shared/autofillContext";
import {
  getAuth,
  getMappings,
  getResumeCache,
  getResumeListCache,
  getSelectedResumeId,
  rememberAutofillExpandContext,
  saveMappings,
  setResumeCache,
  setResumeListCache,
  setSelectedResumeId,
} from "../shared/storage";
import type {
  PluginAutofillFeedbackRequest,
  PluginAutofillPlanResultVO,
  PluginFieldAssignmentDto,
  PluginFieldFeedbackItem,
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

function initSidePanel(): void {
  const sp = chrome.sidePanel;
  if (!sp?.setOptions) return;
  void sp.setOptions({ enabled: true, path: "popup.html" });
  void sp.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
}

chrome.runtime.onInstalled.addListener(initSidePanel);
chrome.runtime.onStartup.addListener(initSidePanel);
initSidePanel();

type AutofillTaskFrameCtx = {
  tabId: number;
  frameId: number;
  fields: PluginPageFormFieldDto[];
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
  tabId: number
): Promise<
  | {
      ok: true;
      picked: { frameId: number; snapshot: PluginPageFormSnapshotDto };
      rid: number;
    }
  | { ok: false; error: string }
> {
  const rid = await getSelectedResumeId();
  if (rid == null) {
    return {
      ok: false,
      error: "请先在扩展中选择简历并点击「从云端同步简历」。",
    };
  }

  let moduleCountsRecord: Record<string, number> | undefined;
  try {
    const vo = await fetchAutofillContext(rid);
    const sm = normalizeAutofillModuleCounts(vo.moduleCounts);
    moduleCountsRecord = Object.fromEntries(sm);
    await rememberAutofillExpandContext(rid, vo, sm);
  } catch {
    /** 条数仅以 GET autofill-context 为准，失败时不做「猜条数」展开 */
    moduleCountsRecord = undefined;
  }

  const snapOpts = { moduleCounts: moduleCountsRecord };
  let picked = await collectSnapshotFromBestFrame(tabId, snapOpts);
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
    }
  }
  if (!picked) {
    const probed = await probeNativeFormFieldCount(tabId);
    const diag = await summarizeCollectSendFailures(tabId);
    let detail =
      "无法通过扩展脚本采集表单。请 Ctrl+F5 强刷本页，并在 chrome://extensions 中「重新加载」本扩展后再试。";
    if (probed > 0) {
      detail =
        `页面内约 ${probed} 个原生控件已探测到，但向各 frame 发采集消息失败或无效。请确认已在招聘页（非扩展侧栏）再试。详情：${diag}`;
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
  return { ok: true, picked, rid };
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
        title: (hint ?? "智能填表进行中：请在扩展侧栏查看进度").slice(0, 220),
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

  return assignments.map((a) => {
    const next: PluginFieldAssignmentDto = { ...a };
    if (next.subAssignments?.length) {
      next.subAssignments = next.subAssignments.map((sub): PluginSubAssignmentDto => {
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
        }
        return s;
      });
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
    if (f.clientFieldKey && !next.clientFieldKey) next.clientFieldKey = f.clientFieldKey;
    return next;
  });
}

type Msg =
  | { type: "SYNC_RESUME" }
  | { type: "GET_STATE" }
  | { type: "FETCH_RESUME_LIST" }
  | { type: "SET_SELECTED_RESUME"; resumeId: number }
  | { type: "SAVE_MAPPINGS"; rules: SiteMappingRule[] }
  | { type: "FILL_TAB"; tabId: number }
  | { type: "AUTOFILL_SUBMIT_ASYNC"; tabId: number }
  | {
      type: "AUTOFILL_APPLY_ASYNC_RESULT";
      taskId: string;
      result: PluginAutofillPlanResultVO;
    }
  | { type: "AUTOFILL_RELEASE_TASK_CONTEXT"; taskId: string }
  | { type: "AUTOFILL_BADGE_IDLE" }
  | {
      type: "AUTOFILL_APPLY_PARTIAL";
      taskId: string;
      result: PluginAutofillPlanResultVO;
      filledSelectors: string[];
    }
  | {
      type: "AUTOFILL_SEND_FEEDBACK";
      resumeId: number;
      taskId: string;
      pageUrl?: string | null;
      siteId?: string | null;
      fields: PluginFieldFeedbackItem[];
    };

chrome.runtime.onMessage.addListener(
  (msg: Msg, _sender, sendResponse: (r: unknown) => void) => {
    (async () => {
      try {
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
            sendResponse({ ok: false, error: "暂无简历，请先在智能投递助手创建简历。" });
            return;
          }
          let rid = await getSelectedResumeId();
          if (rid == null || !list.some((i) => i.resumeId === rid)) {
            const def = list.find((i) => i.isDefault === 1) ?? list[0];
            rid = def?.resumeId ?? null;
          }
          if (rid == null) {
            sendResponse({ ok: false, error: "无法确定要同步的简历。" });
            return;
          }
          await setSelectedResumeId(rid);
          const detail = await fetchResumeDetail(rid);
          await setResumeCache(detail.draft as ResumePayload);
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

        if (msg.type === "AUTOFILL_BADGE_IDLE") {
          await setAutofillBadgeBusy(false);
          sendResponse({ ok: true });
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
          const got = await collectAutofillPick(msg.tabId);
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
            });
          } catch (e) {
            await setAutofillBadgeBusy(false);
            sendResponse({
              ok: false,
              error: e instanceof Error ? e.message : String(e),
            });
          }
          return;
        }

        if (msg.type === "AUTOFILL_APPLY_ASYNC_RESULT") {
          const ctx = await consumeAutofillTaskCtx(msg.taskId);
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
            const assignments = mergeSnapshotFieldMetaIntoAssignments(
              mergeAssignmentLabels(result.assignments ?? [], ctx.fields),
              ctx.fields
            );
            const snapshotFieldLabels = ctx.fields.map(
              (f) => f.labelText ?? null
            );
            const r = (await sendMessageToFrame(ctx.tabId, ctx.frameId, {
              type: "APPLY_ASSIGNMENTS",
              assignments,
              progressive: true,
              stepDelayMs: 680,
              snapshotFieldLabels,
              blockedFields: result.blockedFields ?? [],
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

            const applied = r.applied ?? 0;
            const skipped = r.skipped ?? 0;
            const quiet = applied === 0 && skipped === 0;
            sendResponse({
              ok: true,
              fillable: true,
              result: r,
              fieldResults: r.fieldResults ?? [],
              emptyAssignments: quiet,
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
            const newAssignments = (result.assignments ?? []).filter(
              (a) => a.selector && !alreadyFilled.has(a.selector)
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
              stepDelayMs: 680,
              snapshotFieldLabels,
              blockedFields: result.blockedFields ?? [],
            })) as {
              ok?: boolean;
              applied?: number;
              skipped?: number;
              error?: string;
              fieldResults?: PluginFieldFeedbackItem[];
            };
            const appliedSelectors = newAssignments.map((a) => a.selector);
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
          void postAutofillFeedback(body);
          sendResponse({ ok: true });
          return;
        }

        sendResponse({ ok: false, error: "unknown_message" });
      } catch (e) {
        sendResponse({
          ok: false,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    })();
    return true;
  }
);
