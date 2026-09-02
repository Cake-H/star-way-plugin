import "../popup/popup.css";
import { COSMIC_SCENE_HTML } from "../shared/cosmicScene";
import type { SiteMappingRule } from "../shared/types";
import { getMappings, saveMappings } from "../shared/storage";

const LOGO = `<img src="/logo.png" alt="星途·智能求职助手" style="width:100%;height:100%;object-fit:contain;display:block" />`;

const app = document.querySelector<HTMLDivElement>("#app")!;

/* 悬浮面板抽屉内嵌模式（options.html?embed=1）：去品牌区、紧凑布局（样式见 popup.css） */
if (new URLSearchParams(location.search).has("embed")) {
  document.body.classList.add("embed");
}

app.innerHTML = `
  ${COSMIC_SCENE_HTML}
  <div class="options-page">
    <div class="options-brand">
      <div class="brand-mark" aria-hidden="true">${LOGO}</div>
      <div>
        <h1>扩展选项</h1>
        <span class="brand-tag">星途 · 智能求职助手</span>
      </div>
    </div>
    <p class="options-lead">在 <code>src/shared/config.ts</code> 修改 API 根地址；下方编辑各招聘站的 CSS 选择器 → 简历 JSON 路径映射（本地存储）。</p>
    <section class="card options-card">
      <label for="ta">站点字段映射 JSON</label>
      <textarea id="ta" spellcheck="false" aria-describedby="options-msg"></textarea>
      <div class="row">
        <button type="button" class="btn primary" id="save">保存到本地</button>
        <button type="button" class="btn" id="reload">重新加载</button>
      </div>
      <p id="msg" class="options-msg" role="status"></p>
    </section>
    <pre class="sample">示例（JSON 数组）：
[
  {
    "siteKey": "jobs.example.com/apply",
    "fieldMap": {
      "#name": "basic.name",
      "input[name='phone']": "basic.phone",
      "textarea#intro": "sections.summary"
    },
    "updatedAt": 1712000000000
  }
]</pre>
  </div>
`;

const ta = app.querySelector<HTMLTextAreaElement>("#ta")!;
const msg = app.querySelector<HTMLParagraphElement>("#msg")!;

function setMsg(text: string, kind: "ok" | "err" | "" = "") {
  msg.textContent = text;
  msg.classList.remove("options-msg--ok", "options-msg--err");
  if (kind === "ok") msg.classList.add("options-msg--ok");
  if (kind === "err") msg.classList.add("options-msg--err");
}

async function load() {
  const rules = await getMappings();
  ta.value = JSON.stringify(rules, null, 2);
  setMsg("");
}

app.querySelector("#save")!.addEventListener("click", async () => {
  setMsg("");
  try {
    const parsed = JSON.parse(ta.value) as SiteMappingRule[];
    if (!Array.isArray(parsed)) throw new Error("必须是 JSON 数组");
    await saveMappings(parsed);
    setMsg("已保存到本地。", "ok");
  } catch (e) {
    setMsg(e instanceof Error ? e.message : String(e), "err");
  }
});

app.querySelector("#reload")!.addEventListener("click", () => void load());

void load();
