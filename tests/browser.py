"""Run against a recent Chrome supporting CDP Extensions.triggerAction."""
import base64
import json
import os
import time
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = "https://example.test/blog/cache?secret=FILTER_QUERY&utm_source=test#FILTER_FRAGMENT"


class Panel:
    # Side panels are separate CDP targets, outside Playwright's normal tab list.
    def __init__(self, cdp, page, target):
        self.cdp = cdp
        self.page = page
        self.sid = cdp.send("Target.attachToTarget", {"targetId": target})["sessionId"]
        self.results = {}
        cdp.on("Target.receivedMessageFromTarget", self.receive)
        self.seq = 0

    def receive(self, event):
        if event["sessionId"] == self.sid:
            msg = json.loads(event["message"])
            if "id" in msg:
                self.results[msg["id"]] = msg

    def call(self, method, **kwargs):
        self.seq += 1
        message = json.dumps({"method": method, "params": kwargs, "id": self.seq})
        self.cdp.send("Target.sendMessageToTarget", {"sessionId": self.sid, "message": message})
        deadline = time.monotonic() + 5
        while self.seq not in self.results:
            assert time.monotonic() < deadline, method
            self.page.wait_for_timeout(20)
        response = self.results.pop(self.seq)
        assert "error" not in response, response
        return response["result"]

    def js(self, expr):
        response = self.call("Runtime.evaluate", expression=expr, returnByValue=True,
                             awaitPromise=True, userGesture=True)
        assert "exceptionDetails" not in response, response
        return response["result"].get("value")

    def wait(self, expr):
        for _ in range(60):
            if self.js(expr):
                return
            self.page.wait_for_timeout(75)
        raise AssertionError((expr, self.js("document.body.innerText")))

    def click(self, selector):
        self.js(f"document.querySelector({json.dumps(selector)}).click()")

    def capture(self, name):
        if os.getenv("CAPTURE"):
            self.page.wait_for_timeout(400)
            png = self.call("Page.captureScreenshot", format="png")["data"]
            (ROOT / "docs" / (name + ".png")).write_bytes(base64.b64decode(png))


def run(ctx, downloads):
    tab = ctx.pages[0]
    cdp = ctx.browser.new_browser_cdp_session()
    cdp.send("Browser.setDownloadBehavior", {"behavior": "allow", "downloadPath": downloads})
    extension_id = cdp.send("Extensions.loadUnpacked", {"path": str(Path(os.getenv("EXTENSION_PATH", ROOT / "extension")).resolve())})["id"]
    ctx.route("https://example.test/**", lambda route: route.fulfill(
        path=ROOT / "tests/article.html", content_type="text/html"))
    tab.goto(URL)
    if not ctx.service_workers:
        ctx.wait_for_event("serviceworker", timeout=5000)
    target = cdp.send("Target.getTargets", {"filter": [{"type": "tab"}]})["targetInfos"][0]
    cdp.send("Extensions.triggerAction", {"id": extension_id, "targetId": target["targetId"]})
    for _ in range(50):
        panels = [t for t in cdp.send("Target.getTargets")["targetInfos"]
                  if t["url"] == f"chrome-extension://{extension_id}/panel.html"]
        if panels:
            break
        tab.wait_for_timeout(100)
    assert panels, "Toolbar did not open side panel"
    ui = Panel(cdp, tab, panels[0]["targetId"])
    ui.wait("document.querySelector('#page')?.hidden === false")
    print("Toolbar and activeTab OK", ui.js("[innerWidth,innerHeight]"))
    ui.capture("empty")

    def select(selector):
        tab.eval_on_selector(selector, "el => getSelection().selectAllChildren(el)")
        ui.wait("!document.querySelector('#editor').hidden")

    def write(text):
        ui.js("document.querySelector('#body').value=" + json.dumps(text))
        ui.js("document.querySelector('#body').dispatchEvent(new Event('input'))")

    for i, (selector, color, text) in enumerate([
        ("#first", "sun", "如何估算数据库在这段时间的峰值负载？"),
        ("#second", "leaf", "这里的保证只在单个进程内成立。"),
        ("#third", "iris", "如果第一个请求超时，其他请求会怎样？"),
        ("#repeat", "sun", ""),
    ], 1):
        select(selector)
        write(text)
        ui.click(f"#palette [data-color={color}]")
        if i == 3:
            ui.capture("editor")
        ui.click("#save")
        ui.wait(f"document.querySelectorAll('#cards .card').length === {i}")
        tab.wait_for_function("c => CSS.highlights.get('inktrail-' + c)?.size > 0", arg=color)
        if i == 3:
            ui.capture("notes")
            ui.click("#export")
            ui.wait("!document.querySelector('#preview').hidden")
            ui.capture("preview")
            ui.click("#preview .back")
    print("Selection, highlighting, local save OK")
    data = ui.js("chrome.storage.local.get(null)")
    assert len(data) == 1 and "FILTER_" not in str(data) and "example.test" not in str(data)
    assert not tab.evaluate("document.body.innerText.includes('峰值负载')")
    tab.reload()
    tab.wait_for_function("CSS.highlights.get('inktrail-sun')?.size === 2", timeout=6000)
    tab.evaluate("document.body.prepend('new content')")
    tab.wait_for_timeout(800)
    assert tab.evaluate("[...CSS.highlights.get('inktrail-sun')][1].startContainer.parentNode.id") == "repeat"
    ui.click(".jump")
    tab.wait_for_function("CSS.highlights.has('inktrail-jump')", timeout=3000)
    ui.click("[aria-label=编辑]")
    write("更新后的问题")
    ui.click("#save")
    ui.wait("document.querySelector('.content').innerText === '更新后的问题'")
    ui.click("#export")
    ui.wait("!document.querySelector('#preview').hidden")
    out = ui.js("document.querySelector('#output').value")
    assert "> return loadFromDB(key)" in out
    assert "FILTER_" not in out and "example.test" not in out, out
    for s in ["```go\nvalue", "````\nexample", "\n\n\nlast_line()", "〔批注 2〕",
              "### 批注 4", "更新后的问题", "| 策略 | 粒度 |", "- 超时与重试"]:
        assert s in out, (s, out)
    ui.click("#source")
    out = ui.js("document.querySelector('#output').value")
    assert "https://example.test/blog/cache>" in out and "FILTER_" not in out
    ui.click("#full")
    assert "loadFromDB" in ui.js("document.querySelector('#output').value")
    assert "value, err" not in ui.js("document.querySelector('#output').value")
    ui.click("#full")
    ui.click("#download")
    for _ in range(40):
        files = list(Path(downloads).glob("*.md"))
        if files:
            break
        tab.wait_for_timeout(100)
    assert files and files[0].read_text() == out
    print("Restore, locate, edit, privacy filters and download OK")
    ui.click("#preview .back")
    other = ctx.new_page()
    other.goto(URL.replace("cache", "other"))
    ui.wait("!document.querySelector('#offline').hidden && !document.querySelector('#reason').innerText.includes('正在')")
    tab.bring_to_front()
    ui.wait("!document.querySelector('#page').hidden && document.querySelectorAll('.card').length === 4")
    tab.evaluate("history.pushState({}, '', '/new')")
    ui.wait("document.querySelector('#count').textContent === '0'")
    tab.go_back()
    ui.wait("document.querySelector('#count').textContent === '4'")
    ui.click("[aria-label=删除]")
    ui.click("#accept")
    ui.wait("document.querySelector('#count').textContent === '3'")
    ui.click("#library")
    ui.wait("document.querySelector('.record-actions') !== null")
    ui.click(".record-actions button")
    assert ui.js("document.querySelector('#full').disabled")
    ui.click("#preview .back")
    ui.click("[aria-label=删除本页全部批注]")
    ui.click("#accept")
    ui.wait("document.querySelector('#count').textContent === '0'")
    assert not ui.js("chrome.storage.local.get(null)")
    print("Tab isolation, SPA navigation, library and deletion OK")


if __name__ == "__main__":
    with TemporaryDirectory() as downloads, sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            "", executable_path=os.getenv("CHROME"), channel="chromium" if not os.getenv("CHROME") else None,
            args=["--enable-unsafe-extension-debugging", "--window-size=1280,1040"],
            ignore_default_args=["--disable-extensions"], no_viewport=True, locale="zh-CN")
        try:
            run(context, downloads)
        finally:
            context.close()
