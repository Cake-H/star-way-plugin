import {
  changedTextResult,
  applyAutofillAssignments,
  applyAutofillAssignmentsProgressive,
  educationCascadeRanksOfPlan,
  expandAssignmentSteps,
  resetAutofillCascadeState,
  setEducationCascadePlanRanks,
  setAutofillDateFieldPrecision,
  sortAssignmentsByOrder,
} from "./applyAssignments";
import { collectPageFormSnapshot, enrichSnapshotWithDropdownSamples } from "./formScan";
import { expandResumeSectionsBeforeSnapshot } from "./snapshotExpand";
import {
  clearAllFieldHighlights,
  clearFillingHighlightsOnly,
  highlightBlockedFields,
  revealAutofillField,
  markAutofillStepError,
  markAutofillStepCompleted,
  setAutofillStepHighlight,
} from "./fillHighlights";
import { fillPageFromResume } from "../shared/fill";
import { getMappings, getResumeCache } from "../shared/storage";
import { restoreFloatPanelIfNeeded, toggleFloatPanel } from "./floatPanel";
import { captureJobPageSnapshot } from "./jobSnapshot";
import type {
  PluginBlockedFieldDto,
  PluginFieldAssignmentDto,
} from "../shared/pluginTypes";

type ContentMsg =
  | { type: "RUN_FILL" }
  | { type: "REVEAL_AUTOFILL_FIELD"; expectedUrl: string | null; field: PluginBlockedFieldDto }
  | { type: "TOGGLE_FLOAT_PANEL" }
  | { type: "COLLECT_JOB_PAGE_SNAPSHOT" }
  | {
      type: "COLLECT_SNAPSHOT";
      /** 仅来自 GET autofill-context 的模块条数（采快照前按条数补行，不经本地简历） */
      moduleCounts?: Record<string, number> | null;
    }
  | {
      type: "APPLY_ASSIGNMENTS";
      assignments: PluginFieldAssignmentDto[];
      priorTextChecks?: PluginFieldAssignmentDto[];
      progressive?: boolean;
      stepDelayMs?: number;
      /** 与采集快照 fields 同序的题目标题，用于云端未带 label 时写回兜底 */
      snapshotFieldLabels?: (string | null)[];
      /** 服务端判定需人工的控件（只读/验证码/附件等） */
      blockedFields?: PluginBlockedFieldDto[];
      /**
       * 增量/终态补填批次为 true：不清除已有 fill 标记与高亮（partialResult 期间
       * 已填的控件保留「已完成」描边，也不会被重复写入）。
       */
      preserveMarks?: boolean;
      /** autofill-context 的日期精度映射（clientFieldKey 模式 → date / year_month） */
      dateFieldPrecision?: Record<string, string> | null;
    };

const G = globalThis as typeof globalThis & { __SMARTAPPLY_CS_LISTENER__?: boolean };

/**
 * APPLY_ASSIGNMENTS 串行队列：渐进写入一批耗时数秒~数十秒，增量/终态批次
 * 若并发执行会互相 clearFillMarks、重置级联状态，导致同一控件被交叉重复写入。
 */
let applyAssignmentsQueue: Promise<unknown> = Promise.resolve();

/** 防止 scripting.executeScript 二次注入时重复注册 onMessage */
if (G.__SMARTAPPLY_CS_LISTENER__) {
  /* 已注册，跳过后续（同一 isolated world 下 globalThis 相同） */
} else {
  G.__SMARTAPPLY_CS_LISTENER__ = true;

  chrome.runtime.onMessage.addListener((msg: ContentMsg, _s, sendResponse) => {
    if (msg?.type === "TOGGLE_FLOAT_PANEL") {
      // 仅顶层 frame 响应：content script 注入所有 frame，避免 iframe 里也弹悬浮窗
      if (window.top === window.self) {
        const open = toggleFloatPanel();
        sendResponse({ ok: true, open });
      }
      return true;
    }

    if (msg?.type === "RUN_FILL") {
      void (async () => {
        try {
          const [resume, mappings] = await Promise.all([
            getResumeCache(),
            getMappings(),
          ]);
          if (!resume) {
            sendResponse({ ok: false, error: "no_resume_cache" });
            return;
          }
          const { filled, skipped } = fillPageFromResume(resume, mappings);
          sendResponse({ ok: true, filled, skipped });
        } catch (e) {
          sendResponse({
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      })();
      return true;
    }

    if (msg?.type === "REVEAL_AUTOFILL_FIELD") {
      sendResponse({ ok: msg.expectedUrl === location.href && revealAutofillField(msg.field) });
      return false;
    }

    if (msg?.type === "COLLECT_JOB_PAGE_SNAPSHOT") {
      // 仅顶层 frame 响应：判重键 pageUrl 以用户所见地址为准
      if (window.top !== window.self) return false;
      try {
        sendResponse({ ok: true, snapshot: captureJobPageSnapshot() });
      } catch (e) {
        sendResponse({
          ok: false,
          error: e instanceof Error ? e.message : String(e),
        });
      }
      return true;
    }

    if (msg?.type === "COLLECT_SNAPSHOT") {
      console.log("[sa-cs] COLLECT_SNAPSHOT enter", location.href.slice(0, 60));
      void (async () => {
        try {
          await expandResumeSectionsBeforeSnapshot(
            msg.moduleCounts ?? null
          );
          const page = collectPageFormSnapshot();
          await enrichSnapshotWithDropdownSamples(page.fields);
          console.log("[sa-cs] COLLECT_SNAPSHOT fields=", page.fields.length);
          sendResponse(page);
        } catch (e) {
          sendResponse({
            pageUrl: location.href,
            pageTitle: document.title || undefined,
            fields: [],
            collectError: e instanceof Error ? e.message : String(e),
          });
        }
      })();
      return true;
    }

    if (msg?.type === "APPLY_ASSIGNMENTS") {
      const run = applyAssignmentsQueue.then(() =>
        (async () => {
          try {
            const labels = msg.snapshotFieldLabels;
            const assign = (msg.assignments ?? []).map((a, i) => ({
              ...a,
              // labelText 为空串时 ?? 不会回退；题面是选择器漂移校验的最后防线，
              // 优先级：非空 labelText → 后端逐条 i18nLabel → 快照按位 labels[i]
              labelText:
                (a.labelText?.trim() ? a.labelText : null) ??
                (a.i18nLabel?.trim() ? a.i18nLabel : null) ??
                labels?.[i] ??
                null,
            }));
            const progressive = msg.progressive === true;
            const ordered = sortAssignmentsByOrder(assign);
            const toApply = progressive
              ? ordered.flatMap(expandAssignmentSteps)
              : ordered;
            const delay =
              typeof msg.stepDelayMs === "number" ? msg.stepDelayMs : 120;
            const clearFillMarks = () => {
              document.querySelectorAll("[data-sa-filled]").forEach((n) => {
                if (n instanceof HTMLElement) n.removeAttribute("data-sa-filled");
              });
            };
            // 日期精度按任务带入（无则清空，避免跨任务残留）
            setAutofillDateFieldPrecision(msg.dateFieldPrecision ?? null);
            const preserveMarks = msg.preserveMarks === true;
            resetAutofillCascadeState();
            // 教育级联守卫只等计划里真实存在的上游层级（字节无学院数据下发，
            // 按计划外字段阻塞会让 专业/学历 永远被静默跳过）
            setEducationCascadePlanRanks(educationCascadeRanksOfPlan(toApply));
            const checkEarlierFields = () => (msg.priorTextChecks ?? []).flatMap(step => {
              const mismatch = changedTextResult(step);
              if (!mismatch) return [];
              markAutofillStepError(step, mismatch.failReason);
              return [mismatch];
            });
            if (progressive && toApply.length > 0) {
              if (!preserveMarks) {
                clearFillMarks();
                clearAllFieldHighlights();
              }
              const { applied, skipped, fieldResults } =
                await applyAutofillAssignmentsProgressive(toApply, {
                  stepDelayMs: delay,
                  pauseBeforeWriteMs: 60,
                  pauseAfterWriteMs: 45,
                  onStep: ({ phase, appliedThis, assignment, outcome, failReason }) => {
                    if (phase === "before") {
                      setAutofillStepHighlight(assignment);
                    } else if (outcome === "filled") {
                      markAutofillStepCompleted(assignment);
                    } else if (!appliedThis && outcome === "error") {
                      // 仅真正写失败的画红色描边；主动跳过（已有值/无值）属正常行为
                      markAutofillStepError(assignment, failReason);
                    } else {
                      clearFillingHighlightsOnly();
                    }
                  },
                });
              clearFillingHighlightsOnly();
              highlightBlockedFields(msg.blockedFields ?? []);
              sendResponse({ ok: true, applied, skipped, fieldResults: [...fieldResults, ...checkEarlierFields()] });
            } else {
              if (!preserveMarks) {
                clearFillMarks();
                clearAllFieldHighlights();
              }
              const { applied, skipped, fieldResults } = await applyAutofillAssignments(toApply);
              highlightBlockedFields(msg.blockedFields ?? []);
              sendResponse({ ok: true, applied, skipped, fieldResults: [...fieldResults, ...checkEarlierFields()] });
            }
          } catch (e) {
            sendResponse({
              ok: false,
              error: e instanceof Error ? e.message : String(e),
            });
          }
        })()
      );
      // 队列尾指针吞掉异常，保证后续批次仍能执行
      applyAssignmentsQueue = run.then(
        () => undefined,
        () => undefined
      );
      void run;
      return true;
    }

    return false;
  });

  // 整页刷新/SPA 跳转后恢复此前开启的悬浮窗（按 tab 记忆，手动关闭才清除）
  restoreFloatPanelIfNeeded();
}
