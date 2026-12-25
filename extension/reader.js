// Runs in the extension's isolated world. No annotation bodies are sent here.
(() => {
  const skip = [
    "script", "style", "noscript", "template", "iframe", "svg", "canvas", "object",
    "input", "textarea", "button", "select", "datalist", "[role=textbox]",
    "[contenteditable]:not([contenteditable=false])", "[hidden]", "[aria-hidden=true]",
    "[inert]", "dialog", "audio", "video"
  ].join(",");
  const noise = [
    "nav", "footer", "aside", "form", "[role=navigation]", "[role=banner]",
    ".comments", "#comments", ".sidebar", ".toc", ".advertisement", ".social-share",
    ".line-numbers-rows", ".copy-button", ".hljs-ln-numbers", ".gutter", "header:not(article header,main header)"
  ].join(",");
  function excluded(el, article = false) {
    if (el.matches(skip) || (article && el.matches(noise))) return true;
    if (el.parentElement?.matches("details:not([open])") && el.tagName !== "SUMMARY") return true;
    const style = getComputedStyle(el);
    return style.display === "none" || style.visibility === "hidden" ||
      style.contentVisibility === "hidden" || style.opacity === "0";
  }

  // Small fingerprints for disambiguation only. Do not store adjacent page text.
  function fingerprint(value) {
    let h = 2166136261;
    for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
    return h >>> 0;
  }
  // Build a single character stream across nested syntax spans and inline markup.
  function index() {
    const nodes = [], starts = new Map();
    let text = "";
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 3) return node.length ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        return excluded(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      starts.set(node, text.length);
      nodes.push(node);
      text += node.data;
    }
    function point(pos) {
      let lo = 0, hi = nodes.length;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (starts.get(nodes[mid]) <= pos) lo = mid;
        else hi = mid;
      }
      return [nodes[lo], pos - starts.get(nodes[lo])];
    }
    function context(pos, length) {
      const end = pos + length;
      return [8, 20, 40].flatMap(size => [
        fingerprint(text.slice(Math.max(0, pos - size), pos)),
        fingerprint(text.slice(end, end + size))
      ]);
    }
    function capture(range, quote) {
      const intersect = nodes.filter(n => range.intersectsNode(n));
      if (!intersect.length) return null;
      const first = intersect[0], last = intersect.at(-1);
      const start = starts.get(first) + (first === range.startContainer ? range.startOffset : 0);
      const end = starts.get(last) + (last === range.endContainer ? range.endOffset : last.length);
      const raw = text.slice(start, end);
      const exact = raw.trim();
      if (!exact || exact.length > 12000) return null;
      const pos = start + raw.indexOf(exact);
      const code = first.parentElement.closest("code, pre");
      const isCode = !!code && code.contains(last);
      return {quote, exact, pos, isCode, nearby: context(pos, exact.length)};
    }
    function locate({exact, pos, nearby}) {
      if (!exact) return null;
      let winner = -1, best = -1, tied = false;
      for (let i = text.indexOf(exact); i !== -1; i = text.indexOf(exact, i + 1)) {
        const matches = context(i, exact.length).filter((h,j) => h === nearby[j]).length;
        const score = matches + (i === pos ? 0.5 : 0);
        if (score > best) {
          best = score;
          winner = i;
          tied = false;
        } else if (score === best) tied = true;
      }
      if (winner < 0 || tied) return null;
      const range = new Range();
      range.setStart(...point(winner));
      const [end, offset] = point(winner + exact.length - 1);
      range.setEnd(end, offset + 1);
      return range;
    }
    return {capture, locate};
  }

  function selection() {
    const s = window.getSelection();
    if (!s?.rangeCount || s.isCollapsed || document.activeElement?.closest(skip)) return null;
    const range = s.getRangeAt(0);
    const quote = s.toString().trim();
    if (!quote || !document.body.contains(range.commonAncestorContainer)) return null;
    if (quote.length > 12000) return {error: "选文太长，请分段选取（最多 12,000 字符）。"};
    if ([...document.querySelectorAll("input, textarea, select, [contenteditable], [role=textbox]")]
      .some(el => range.intersectsNode(el))) return {error: "请避开输入框和可编辑区域。"};
    return index().capture(range, quote);
  }

  function main() {
    const candidates = document.querySelectorAll(
      "article, [itemprop=articleBody], .post-content, .entry-content, .article-content, .markdown-body, .post-body, .blog-content"
    );
    const score = el => el.innerText?.length || 0;
    return [...candidates].filter(el => el.getClientRects().length && !el.closest(skip + ",aside,nav,footer") && !excluded(el, true))
      .sort((a,b) => score(b) - score(a))[0] ||
      document.querySelector("main, [role=main], #content, .content") || document.body;
  }

  function heading() {
    const h1 = [...main().querySelectorAll("h1")].find(node =>
      node.getClientRects().length && !node.closest(skip) && !excluded(node, true));
    return (h1?.innerText || document.title || location.hostname).trim().slice(0, 300);
  }

  function article(anchors) {
    const root = main();
    if (!root.getClientRects().length || excluded(root, true) || root.closest(skip)) return "";
    const lookup = anchors.length ? index() : null;
    const marks = anchors.map((a, i) => ({range:lookup.locate(a), number:i+1})).filter(a => a.range);
    const marked = new Set();
    const join = el => Array.from(el.childNodes, render).join("");
    const escape = str => str.replace(/[\\`*_[\]<>!|~#]/g, "\\$&");
    function raw(n) {
      if (n.nodeType === 3) return n.data;
      if (n.nodeType !== 1 || excluded(n, true)) return "";
      if (n.tagName === "BR") return "\n";
      return Array.from(n.childNodes, raw).join("");
    }
    function fence(s) {
      return "`".repeat(Math.max(3, ...(s.match(/`+/g) || []).map(m => m.length + 1)));
    }
    function block(el, s) {
      if (!s.trim()) return "\n";
      const labels = [];
      for (const {range,number} of marks) {
        if (!marked.has(number) && range.intersectsNode(el)) {
          marked.add(number);
          labels.push("〔批注 " + number + "〕");
        }
      }
      return "\n\n" + s.trim() + (labels.length ? "\n\n" + labels.join(" ") : "") + "\n\n";
    }
    function render(el) {
      if (el.nodeType === 3) return escape(el.data.replace(/\s+/g, " "));
      if (el.nodeType !== 1 || excluded(el, true)) return "";
      const tag = el.tagName;
      if (tag === "DETAILS" && !el.open) return el.querySelector(":scope > summary") ? render(el.querySelector(":scope > summary")) : "";
      if (tag === "BR") return "  \n";
      if (tag === "HR") return "\n\n---\n\n";
      if (tag === "IMG") return el.alt ? "（图片：" + escape(el.alt) + "）" : "";
      if (tag === "PRE") {
        const code = el.querySelector("code") || el;
        const lang = (code.className + " " + el.className).match(/(?:lang(?:uage)?-)([\w+-]+)/i)?.[1] || "";
        const lines = [...code.querySelectorAll(":scope > .line, :scope > div")];
        const s = (lines.length ? lines.map(raw).join("\n") : raw(code)).replace(/\n$/, "");
        const f = fence(s);
        return block(el, f + lang + "\n" + s + "\n" + f);
      }
      if (tag === "CODE" || tag === "KBD") {
        const s = raw(el).replace(/\n/g," ");
        const f = s.includes("`") ? fence(s) : "`";
        return f + (s.includes("`") ? " " + s + " " : s) + f;
      }
      if (tag === "TABLE") {
        const rows = [...el.rows].filter(r => !excluded(r, true) && !r.closest(skip))
          .map(row => [...row.cells].map(cell => render(cell).trim().replace(/\n+/g, " ")));
        if (!rows.length) return "";
        const cols = Math.max(...rows.map(row => row.length));
        rows.splice(1, 0, Array(cols).fill("---"));
        return block(el, rows.map(row => "| " + row.concat(Array(cols - row.length).fill("")).join(" | ") + " |").join("\n"));
      }
      if (tag === "OL" || tag === "UL") {
        const items = [...el.children].filter(li => li.tagName === "LI" && !excluded(li, true));
        const lines = items.map((li,i) => {
          const bullet = tag === "OL" ? ((el.start || 1) + i) + ". " : "- ";
          return bullet + join(li).trim().replace(/\n+/g, "\n" + " ".repeat(bullet.length));
        });
        return block(el, lines.join("\n"));
      }
      const s = join(el);
      if (!s.trim()) return s;
      if (/^H[1-6]$/.test(tag)) {
        if (tag === "H1" && el.innerText.trim() === heading()) return "";
        return block(el, "#".repeat(Math.min(6, Number(tag[1]) + 1)) + " " + s.trim());
      }
      if (tag === "BLOCKQUOTE") return block(el, s.trim().replace(/^/gm, "> "));
      if (tag === "EM" || tag === "I") return "*" + s + "*";
      if (tag === "STRONG" || tag === "B") return "**" + s + "**";
      if (/^(P|DT|DD|FIGCAPTION|ADDRESS|SUMMARY)$/.test(tag)) return block(el, s);
      if (/^(DIV|SECTION|ARTICLE|MAIN|FIGURE|HEADER)$/.test(tag)) return "\n\n" + s.trim() + "\n\n";
      return s;
    }
    // Collapse structural whitespace only outside fenced code.
    let delimiter = "";
    return render(root).trim().split(/(^[ \t>]*`{3,}[^\n]*$)/gm).map((part, i) => {
      if (i % 2) {
        const ticks = part.match(/`+/)[0];
        if (!delimiter || delimiter === ticks) delimiter = delimiter ? "" : ticks;
        return part;
      }
      return delimiter ? part : part.replace(/\n[ \t\n]*\n/g, "\n\n");
    }).join("");
  }
  globalThis.inktrailReader = {index, selection, article, heading};
})();
