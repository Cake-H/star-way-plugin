import "../popup/popup.css";
import type { SiteMappingRule } from "../shared/types";
import { getMappings, saveMappings } from "../shared/storage";

const app = document.querySelector<HTMLDivElement>("#app")!;

app.innerHTML = `
  <div class="options-page">
    <h1>简历一键填入 · 设置</h1>
    <p class="muted">在 <code>src/shared/config.ts</code> 修改 API 根地址；此处编辑站点字段映射（JSON）。</p>
    <textarea id="ta" spellcheck="false"></textarea>
    <div class="row">
      <button type="button" class="btn primary" id="save">保存到本地</button>
      <button type="button" class="btn" id="reload">重新加载</button>
    </div>
    <p id="msg" class="err" style="color: var(--accent, #3b82f6)"></p>
    <pre class="sample">示例（数组）：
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

async function load() {
  const rules = await getMappings();
  ta.value = JSON.stringify(rules, null, 2);
  msg.textContent = "";
}

app.querySelector("#save")!.addEventListener("click", async () => {
  msg.textContent = "";
  try {
    const parsed = JSON.parse(ta.value) as SiteMappingRule[];
    if (!Array.isArray(parsed)) throw new Error("必须是 JSON 数组");
    await saveMappings(parsed);
    msg.textContent = "已保存。";
  } catch (e) {
    msg.style.color = "var(--danger, #f87171)";
    msg.textContent = e instanceof Error ? e.message : String(e);
  }
});

app.querySelector("#reload")!.addEventListener("click", () => void load());

void load();
