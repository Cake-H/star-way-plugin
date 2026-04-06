import { fetchCurrentResume, fetchMappings } from "../shared/api";
import {
  getAuth,
  getMappings,
  getResumeCache,
  saveMappings,
  setResumeCache,
} from "../shared/storage";
import type { ResumePayload, SiteMappingRule } from "../shared/types";

type Msg =
  | { type: "SYNC_RESUME" }
  | { type: "GET_STATE" }
  | { type: "SAVE_MAPPINGS"; rules: SiteMappingRule[] }
  | { type: "FILL_TAB"; tabId: number };

chrome.runtime.onMessage.addListener(
  (msg: Msg, _sender, sendResponse: (r: unknown) => void) => {
    (async () => {
      try {
        if (msg.type === "GET_STATE") {
          const [resume, mappings, auth] = await Promise.all([
            getResumeCache(),
            getMappings(),
            getAuth(),
          ]);
          sendResponse({
            ok: true,
            hasResume: !!resume,
            mappingCount: mappings.length,
            loggedIn: !!auth.accessToken,
            userId: auth.userId,
            phone: auth.phone,
            newUser: auth.newUser,
          });
          return;
        }
        if (msg.type === "SYNC_RESUME") {
          const [resume, remoteMappings] = await Promise.all([
            fetchCurrentResume(),
            fetchMappings().catch(() => [] as SiteMappingRule[]),
          ]);
          await setResumeCache(resume as ResumePayload);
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
            const r = await chrome.tabs.sendMessage(msg.tabId, {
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
