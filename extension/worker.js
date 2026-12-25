chrome.storage.local.setAccessLevel({accessLevel: "TRUSTED_CONTEXTS"});

chrome.action.onClicked.addListener(tab => {
  chrome.sidePanel.open({windowId: tab.windowId}).then(() => {
    // An already open panel needs to retry after activeTab is granted.
    chrome.runtime.sendMessage({activate: tab.id}).catch(() => {});
  }).catch(console.warn);
});
