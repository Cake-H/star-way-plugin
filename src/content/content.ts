import {
  applyAutofillAssignments,
  applyAutofillAssignmentsProgressive,
  expandAssignmentSteps,
  resetAutofillCascadeState,
  sortAssignmentsByOrder,
} from "./applyAssignments";
import { collectPageFormSnapshot, enrichSnapshotWithDropdownSamples } from "./formScan";
import { expandResumeSectionsBeforeSnapshot } from "./snapshotExpand";
import {
  clearAllFieldHighlights,
  finalizeAutofillStepHighlights,
  highlightBlockedFields,
  markAutofillStepSkipped,
  setAutofillStepHighlight,
} from "./fillHighlights";
import { fillPageFromResume } from "../shared/fill";
import { getMappings, getResumeCache } from "../shared/storage";
import type {
  PluginBlockedFieldDto,
  PluginFieldAssignmentDto,
} from "../shared/pluginTypes";

type ContentMsg =
  | { type: "RUN_FILL" }
  | {
      type: "COLLECT_SNAPSHOT";
      /** 仅来自 GET autofill-context 的模块条数（采快照前按条数补行，不经本地简历） */
      moduleCounts?: Record<string, number> | null;
    }
  | {
      type: "APPLY_ASSIGNMENTS";
      assignments: PluginFieldAssignmentDto[];
      progressive?: boolean;
      stepDelayMs?: number;
      /** 与采集快照 fields 同序的题目标题，用于云端未带 label 时写回兜底 */
      snapshotFieldLabels?: (string | null)[];
      /** 服务端判定需人工的控件（只读/验证码/附件等） */
      blockedFields?: PluginBlockedFieldDto[];
    };

const G = globalThis as typeof globalThis & { __SMARTAPPLY_CS_LISTENER__?: boolean };

/** 防止 scripting.executeScript 二次注入时重复注册 onMessage */
if (G.__SMARTAPPLY_CS_LISTENER__) {
  /* 已注册，跳过后续（同一 isolated world 下 globalThis 相同） */
} else {
  G.__SMARTAPPLY_CS_LISTENER__ = true;

  chrome.runtime.onMessage.addListener((msg: ContentMsg, _s, sendResponse) => {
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

    if (msg?.type === "COLLECT_SNAPSHOT") {
      void (async () => {
        try {
          await expandResumeSectionsBeforeSnapshot(
            msg.moduleCounts ?? null
          );
          const page = collectPageFormSnapshot();
          await enrichSnapshotWithDropdownSamples(page.fields);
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
      void (async () => {
        try {
          const labels = msg.snapshotFieldLabels;
          const assign = (msg.assignments ?? []).map((a, i) => ({
            ...a,
            labelText: a.labelText ?? labels?.[i] ?? null,
          }));
          const progressive = msg.progressive === true;
          const ordered = sortAssignmentsByOrder(assign);
          const toApply = progressive
            ? ordered.flatMap(expandAssignmentSteps)
            : ordered;
          const delay =
            typeof msg.stepDelayMs === "number" ? msg.stepDelayMs : 680;
          const clearFillMarks = () => {
            document.querySelectorAll("[data-sa-filled]").forEach((n) => {
              if (n instanceof HTMLElement) n.removeAttribute("data-sa-filled");
            });
          };
          resetAutofillCascadeState();
          if (progressive && toApply.length > 0) {
            clearFillMarks();
            clearAllFieldHighlights();
            const { applied, skipped, fieldResults } =
              await applyAutofillAssignmentsProgressive(toApply, {
                stepDelayMs: delay,
                pauseBeforeWriteMs: 260,
                pauseAfterWriteMs: 200,
                onStep: ({ phase, appliedThis, assignment }) => {
                  if (phase === "before") {
                    setAutofillStepHighlight(assignment);
                  } else if (!appliedThis) {
                    markAutofillStepSkipped(assignment);
                  }
                },
              });
            finalizeAutofillStepHighlights();
            highlightBlockedFields(msg.blockedFields ?? []);
            sendResponse({ ok: true, applied, skipped, fieldResults });
          } else {
            clearFillMarks();
            clearAllFieldHighlights();
            const { applied, skipped, fieldResults } = await applyAutofillAssignments(toApply);
            highlightBlockedFields(msg.blockedFields ?? []);
            sendResponse({ ok: true, applied, skipped, fieldResults });
          }
        } catch (e) {
          sendResponse({
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      })();
      return true;
    }

    return false;
  });
}
