import {storageKey, markdown} from "./model.js";

const $ = id => document.getElementById(id);
const paths = {
  lock:"M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 15v2",
  books:"M3 4h4v16H3z M10 4v16 M14 5l4-1 4 15-4 1z",
  globe:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M2 12h20 M12 2q-9 10 0 20 9-10 0-20",
  close:"M6 6l12 12M6 18L18 6",
  edit:"M14 5l5 5 M4 15L17 2l5 5-13 13-6 1z",
  trash:"M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7",
  back:"M20 12H4 M11 5l-7 7 7 7",
  copy:"M8 8h13v13H8z M4 16H3V3h13v1",
  export:"M12 16V2 M7 7l5-5 5 5 M6 11H3v10h18V11h-3",
  download:"M12 16V2 M7 11l5 5 5-5 M3 16v5h18v-5",
  pin:"M8 3h8l-1 8 4 4H5l4-4z M12 15v7",
  target:"M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0 M12 1v5 M12 18v5 M1 12h5 M18 12h5 M12 12h.01"
};
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [key,value] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",
    "stroke-width":1.8,"stroke-linejoin":"round","stroke-linecap":"round","aria-hidden":true})) {
    svg.setAttribute(key,value);
  }
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d",paths[name]);
  svg.append(path);
  return svg;
}
document.querySelectorAll("[data-icon]").forEach(el => el.replaceChildren(icon(el.dataset.icon)));
function el(tag,cls,text) {
  const element = document.createElement(tag);
  element.className = cls;
  if (text) element.textContent = text;
  return element;
}
function action(label, symbol, onClick) {
  const button = el("button", "icon small" + (symbol === "trash" ? " red" : ""));
  button.title = label;
  button.setAttribute("aria-label",label);
  button.append(icon(symbol));
  button.onclick = onClick;
  return button;
}
let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").hidden = true, 3000);
}
function confirmAction(question, accept) {
  const box = $("confirmBox");
  if (box.open) return Promise.resolve(false);
  $("question").textContent = question;
  $("accept").textContent = accept;
  box.returnValue = "cancel";
  box.showModal();
  return new Promise(resolve => box.onclose = () => resolve(box.returnValue === "ok"));
}

let page, port, draft, preview, view, currentTab, generation = 0, timer;
const windowId = (await chrome.windows.getCurrent()).id;
const drafts = new Map();
const storage = chrome.storage.local;
function show(name) {
  view = name;
  for (const id of ["home","shelf","preview"]) $(id).hidden = id !== name;
  $("actions").hidden = name !== "home" || !page;
  $("transfer").hidden = name !== "preview";
  $("library").hidden = name !== "home";
}
function offline(message) {
  $("page").hidden = true;
  $("offline").hidden = false;
  $("actions").hidden = true;
  $("reason").textContent = message;
}
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(connect, 130);
}
async function connect() {
  const token = ++generation;
  if (draft && page) drafts.set(page.key, {...draft, body:$("body").value});
  if (port) port.disconnect();
  port = page = draft = null;
  $("editor").hidden = true;
  $("export").disabled = false;
  offline("正在连接当前标签页…");
  try {
    const [tab] = await chrome.tabs.query({active:true,windowId});
    if (generation !== token || !tab) return;
    currentTab = tab.id;
    if (tab.url && !/^https?:/.test(tab.url)) {
      offline("请在普通 HTTP 或 HTTPS 网页上使用。Chrome 内部页面和扩展商店不支持批注。");
      return;
    }
    const [frame] = await chrome.scripting.executeScript({
      target:{tabId:tab.id}, files:["reader.js","bridge.js"]
    });
    if (generation !== token) return;
    const channel = chrome.tabs.connect(tab.id, {documentId:frame.documentId, name:"inktrail"});
    port = channel;
    channel.onDisconnect.addListener(() => {
      if (port === channel) schedule();
    });
    channel.onMessage.addListener(async msg => {
      if (generation !== token) return;
      if (msg.href) {
        const key = await storageKey(msg.href);
        const record = (await storage.get(key))[key];
        if (token !== generation) return;
        page = {key, href:msg.href, title:msg.title, notes:record?.notes || []};
        $("host").querySelector("span").textContent = new URL(msg.href).hostname;
        $("title").textContent = msg.title;
        $("offline").hidden = true;
        $("page").hidden = false;
        $("actions").hidden = view !== "home";
        $("home").scrollTop = 0;
        if (drafts.has(key)) edit(drafts.get(key));
        render();
        return;
      }
      if (!page) return;
      if (msg.error) {
        $("export").disabled = false;
        toast(msg.error);
      }
      if (msg.located) {
        for (const card of $("cards").children) {
          card.querySelector(".missing").hidden = msg.located.includes(card.dataset.id);
        }
      }
      if ("selection" in msg && view === "home") {
        const s = msg.selection;
        if (s?.error) return toast(s.error);
        if (s && draft && ($("body").value || draft.id)) {
          if (s.pos !== draft.pos || s.exact !== draft.exact) toast("请先保存或取消正在编辑的批注");
        } else if (s) {
          edit({...s, color:"sun", body:""});
          $("home").scrollTop = 0;
        } else if (draft && !draft.id && !$("body").value && document.activeElement !== $("body")) {
          cancel(false);
        }
      }
      if ("article" in msg) {
        $("export").disabled = false;
        if (view === "home") openPreview(page, msg.article);
      }
    });
  } catch {
    if (token === generation) offline("请在文章页点击 Chrome 工具栏中的 InkTrail 图标，授权读取当前标签页。扩展商店等受限页面无法使用。");
  }
}

function edit(note) {
  draft = {...note};
  $("mode").textContent = note.id ? "编辑批注" : "添加批注";
  $("excerpt").textContent = note.quote;
  $("body").value = note.body;
  $("editor").hidden = false;
  $("empty").hidden = true;
  choose(note.color);
  updateSave();
}
function choose(color) {
  draft.color = color;
  $("excerpt").dataset.color = color;
  for (const swatch of $("palette").children) {
    swatch.setAttribute("aria-pressed", swatch.dataset.color === color);
  }
}
for (const swatch of $("palette").children) swatch.onclick = () => choose(swatch.dataset.color);
function updateSave() {
  $("save").textContent = draft?.id ? "保存修改" : $("body").value.trim() ? "保存批注" : "仅高亮";
}
$("body").oninput = updateSave;
function cancel(clear = true) {
  if (page) drafts.delete(page.key);
  draft = null;
  $("body").value = "";
  $("excerpt").textContent = "";
  $("editor").hidden = true;
  $("empty").hidden = !!page?.notes.length;
  if (clear) port?.postMessage({clear:true});
}
$("cancel").onclick = () => cancel();
$("body").onkeydown = e => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) $("editor").requestSubmit();
};

// Serialize read-modify-write across extension windows.
async function update(key, change) {
  try {
    await navigator.locks.request(key, async () => {
      const old = (await storage.get(key))[key];
      const next = change(old);
      if (next?.notes.length) await storage.set({[key]:{...next, updated:Date.now()}});
      else await storage.remove(key);
    });
    return true;
  } catch (e) {
    toast(e.message === "stale" ? "内容已变动，请重新打开后再试" : "无法写入本机，请检查可用存储空间");
    return false;
  }
}
$("editor").onsubmit = async e => {
  e.preventDefault();
  if (!page || !draft || $("save").disabled) return;
  const {key,title} = page;
  const previous = draft;
  const note = {...draft, body:$("body").value.trim(), id:draft.id || crypto.randomUUID()};
  $("save").disabled = true;
  const ok = await update(key, old => {
    const notes = old?.notes || [];
    if (previous.id && !notes.some(n => n.id === previous.id)) throw Error("stale");
    return {title, notes:[...notes.filter(n => n.id !== note.id), note].sort((a,b) => a.pos-b.pos)};
  });
  $("save").disabled = false;
  if (ok && draft === previous) cancel();
};
async function removeNote(note) {
  const key = page.key;
  if (!await confirmAction("删除这条批注和高亮？","删除")) return;
  const ok = await update(key, old => old && ({...old,notes:old.notes.filter(n => n.id !== note.id)}));
  if (ok && draft?.id === note.id) cancel();
}
function render() {
  const notes = page.notes;
  $("cards").replaceChildren();
  $("count").textContent = notes.length;
  $("hint").hidden = !notes.length;
  $("empty").hidden = !!notes.length || !!draft;
  notes.forEach((note,i) => {
    const card = el("article","card");
    card.dataset.id = note.id;
    card.dataset.color = note.color;
    const top = el("div","row");
    const missing = el("span","missing","未定位");
    missing.hidden = true;
    const jump = () => port.postMessage({jump:note.id});
    top.append(el("span","num",String(i+1).padStart(2,"0")), missing, el("span","grow"),
      action("定位原文","target",jump), action("编辑","edit",() => {
        if (draft && (draft.id || $("body").value)) return toast("请先保存或取消正在编辑的批注");
        edit(note);
        $("home").scrollTop = 0;
        $("body").focus();
      }), action("删除","trash",() => removeNote(note)));
    const quote = el("button","jump",note.quote);
    quote.dir = "auto";
    quote.title = "定位原文";
    quote.onclick = jump;
    card.append(top,quote);
    if (note.body) card.append(el("div","content",note.body));
    $("cards").append(card);
  });
  port.postMessage({anchors:notes.map(({id,color,exact,pos,nearby}) => ({id,color,exact,pos,nearby}))});
}

async function library() {
  const query = $("search").value.trim().toLowerCase();
  const all = Object.entries(await storage.get(null)).filter(([key]) => key.startsWith("page:"));
  $("records").replaceChildren();
  for (const [key,record] of all.sort((a,b) => b[1].updated - a[1].updated)) {
    const {title, notes} = record;
    if (![title, ...notes.flatMap(n => [n.quote,n.body])].some(s => s.toLowerCase().includes(query))) continue;
    const card = el("div","card");
    const row = el("div","row record-actions");
    const read = el("button","","查看与导出");
    read.onclick = () => openPreview(record, "");
    row.append(read, el("span","grow"), action("删除本页全部批注","trash",async () => {
      if (!await confirmAction("永久删除这篇文章的 " + notes.length + " 条本地批注？","全部删除")) return;
      const ok = await update(key, old => {
        if (old?.updated !== record.updated) throw Error("stale");
        return null;
      });
      if (ok) {
        drafts.delete(key);
        if (key === page?.key) cancel();
      }
    }));
    card.append(el("h2","record-title",title),el("small","",notes.length + " 条批注 · " + new Date(record.updated).toLocaleDateString()),row);
    $("records").append(card);
  }
  if (!$("records").children.length) $("records").append(el("p","",query ? "没有匹配的批注。" : "保存批注后，可以在这里查找和导出。"));
}
$("library").onclick = () => { show("shelf"); library(); };
$("search").oninput = library;
$("shelf").querySelector(".back").onclick = () => show("home");

$("export").onclick = () => {
  if (draft) return toast("请先保存或取消当前批注");
  $("export").disabled = true;
  port.postMessage({extract:true});
};
function openPreview(record, article) {
  preview = {...record, article, from:view};
  $("full").disabled = !article || !record.notes.length;
  $("full").checked = !!article;
  $("source").disabled = !record.href;
  $("source").checked = false;
  $("prompt").checked = true;
  show("preview");
  regenerate();
}
function measure() {
  const size = $("output").value.length;
  $("length").textContent = size.toLocaleString() + " 字符 · 预览修改不会写回批注";
  $("copy").disabled = $("download").disabled = !size;
}
function regenerate() {
  $("notice").textContent = !preview.href ? "批注库只保存选文与批注。请在原网页导出完整正文。" :
    !preview.article ? "未提取到正文，请检查页面是否已加载。" :
    $("source").checked ? "已移除网址参数和片段，路径仍可能包含个人信息。请检查后分享。" :
    "分享前请检查正文和批注，也可以直接修改下方内容。";
  preview.original = markdown({...preview, article:$("full").checked ? preview.article : "",
    source:$("source").checked, prompt:$("prompt").checked});
  $("output").value = preview.original;
  measure();
}
const changed = () => preview.original !== $("output").value;
for (const option of document.querySelectorAll(".options input")) {
  option.onchange = async () => {
    if (changed() && !await confirmAction("更改选项会覆盖预览中的手动修改。","重新生成")) {
      option.checked = !option.checked;
      return;
    }
    regenerate();
  };
}
$("output").oninput = measure;
$("preview").querySelector(".back").onclick = async () => {
  if (changed() && !await confirmAction("返回会丢弃预览中的手动修改。","返回")) return;
  show(preview.from);
  if (view === "shelf") library();
  $("output").value = "";
  preview = null;
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("output").value);
    toast("已复制 Markdown");
  } catch {
    $("output").select();
    toast("已全选，请按 Ctrl / ⌘ + C 复制");
  }
};
$("download").onclick = () => {
  const url = URL.createObjectURL(new Blob([$("output").value],{type:"text/markdown;charset=utf-8"}));
  const link = el("a","");
  link.href = url;
  link.download = "InkTrail-" + new Date().toISOString().slice(0,10) + ".md";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};

chrome.storage.onChanged.addListener((changes,area) => {
  if (area !== "local") return;
  if (page && changes[page.key]) {
    page.notes = changes[page.key].newValue?.notes || [];
    render();
  }
  if (view === "shelf") library();
});
chrome.tabs.onActivated.addListener(info => { if (info.windowId === windowId) schedule(); });
chrome.tabs.onUpdated.addListener((id,change,tab) => {
  if (id === currentTab && tab.active && (change.status === "complete" || change.url)) schedule();
});
chrome.runtime.onMessage.addListener(msg => { if (msg.activate === currentTab || !page) schedule(); });
$("retry").onclick = connect;
show("home");
connect();
