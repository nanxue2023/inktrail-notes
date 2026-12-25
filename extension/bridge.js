(() => {
  if (globalThis.inktrailConnected) return;
  globalThis.inktrailConnected = true;
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== "inktrail") return;
    const reader = globalThis.inktrailReader;
    const href = location.href;
    const sheet = new CSSStyleSheet();
    const colors = {sun:"#ffe296", leaf:"#99e6cc", iris:"#d9cafa", jump:"#ffb557"};
    sheet.replaceSync(Object.entries(colors).map(([id,color]) =>
      "::highlight(inktrail-" + id + "){background-color:" + color + ";color:#202629}"
    ).join("\n"));
    document.adoptedStyleSheets.push(sheet);
    let anchors = [], pending, flash, change, closed = false;
    const send = message => {
      if (!closed && location.href === href) port.postMessage(message);
    };
    function paint() {
      if (closed || location.href !== href) return;
      const lookup = anchors.length ? reader.index() : null;
      const ranges = anchors.map(anchor => lookup.locate(anchor));
      for (const color of ["sun","leaf","iris"]) {
        const matches = ranges.filter((range,i) => range && anchors[i].color === color);
        CSS.highlights.set("inktrail-" + color, new Highlight(...matches));
      }
      send({located:anchors.filter((_, i) => ranges[i]).map(a => a.id)});
    }
    function selected() {
      clearTimeout(pending);
      pending = setTimeout(() => send({selection: reader.selection()}), 140);
    }
    const observer = new MutationObserver(() => {
      if (!anchors.length || change) return;
      change = setTimeout(() => { change = null; paint(); }, 650);
    });
    observer.observe(document.body, {subtree:true, childList:true, characterData:true});
    document.addEventListener("selectionchange", selected);
    const nav = setInterval(() => {
      if (location.href !== href) {
        cleanup();
        port.disconnect();
      }
    }, 450);

    function cleanup() {
      closed = true;
      clearInterval(nav);
      for (const id of [pending, flash, change]) clearTimeout(id);
      observer.disconnect();
      document.removeEventListener("selectionchange", selected);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet);
      for (const color of Object.keys(colors)) CSS.highlights.delete("inktrail-" + color);
    }
    port.onDisconnect.addListener(cleanup);
    port.onMessage.addListener(msg => {
      if (location.href !== href) return;
      try {
        if (msg.anchors) {
          anchors = msg.anchors;
          paint();
        }
        if (msg.clear) window.getSelection().removeAllRanges();
        if (msg.jump) {
          const range = reader.index().locate(anchors.find(a => a.id === msg.jump));
          if (!range) return send({error:"原文可能已变动，无法定位这条批注。"});
          const rect = range.getBoundingClientRect();
          range.startContainer.parentElement.scrollIntoView({block:"center",behavior:"instant"});
          if (rect.height < innerHeight) window.scrollBy({top:range.getBoundingClientRect().top - innerHeight * .38, behavior:"instant"});
          CSS.highlights.set("inktrail-jump", new Highlight(range));
          clearTimeout(flash);
          flash = setTimeout(() => CSS.highlights.delete("inktrail-jump"), 1300);
        }
        if (msg.extract) send({article:reader.article(anchors)});
      } catch { send({error:"读取页面失败，请刷新网页后重试。"}); }
    });
    send({href, title: reader.heading()});
    selected();
  });
})();
