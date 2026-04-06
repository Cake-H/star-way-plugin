import { fillPageFromResume } from "../shared/fill";
import { getMappings, getResumeCache } from "../shared/storage";

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg?.type !== "RUN_FILL") return;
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
});
