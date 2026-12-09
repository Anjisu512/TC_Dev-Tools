/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - Background Service Worker
 * DevTools 확장의 백그라운드 작업
 */

const PANEL_PORT_NAME = 'tc-devtools-panel';
// tabId -> Set<port>: 한 탭을 보는 패널이 여러 개(DevTools 패널 + 독립 창)일 수 있다
const panelPorts = new Map();

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.storage.sync.set({
      theme: 'light',
      version: '0.5.1'
    });
  }
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PANEL_PORT_NAME) return;

  let registeredTabId = null;

  port.onMessage.addListener((message) => {
    if (message.type === 'REGISTER_PANEL') {
      registeredTabId = message.tabId;
      if (!panelPorts.has(registeredTabId)) panelPorts.set(registeredTabId, new Set());
      panelPorts.get(registeredTabId).add(port);
    }
  });

  port.onDisconnect.addListener(() => {
    if (registeredTabId === null) return;
    const ports = panelPorts.get(registeredTabId);
    if (!ports) return;
    ports.delete(port);
    if (ports.size === 0) panelPorts.delete(registeredTabId);
  });
});

/**
 * content script가 페이지 변경을 알리면 해당 탭을 보는 모든 패널(DevTools · 독립 창)에 전달
 */
function notifyPanel(tabId, message) {
  panelPorts.get(tabId)?.forEach((port) => {
    try {
      port.postMessage(message);
    } catch (error) {
      // 이미 닫힌 창의 port 는 무시 (onDisconnect 에서 정리됨)
    }
  });
}

/**
 * content script가 주입될 수 없는 페이지인지 확인
 * (chrome://, 확장 프로그램 페이지, 웹스토어 등)
 */
function isInjectablePage(url) {
  return !!url && /^(https?|file):\/\//.test(url);
}

/**
 * 페이지 브리지(MAIN world)와 content script를 top frame에 주입
 */
function injectScripts(tabId, callback) {
  chrome.scripting.executeScript(
    { target: { tabId }, files: ['src/page-bridge.js'], world: 'MAIN' },
    () => {
      if (chrome.runtime.lastError) {
        callback(chrome.runtime.lastError.message);
        return;
      }
      chrome.scripting.executeScript(
        { target: { tabId }, files: ['src/content.js'] },
        () => callback(chrome.runtime.lastError?.message)
      );
    }
  );
}

/**
 * Content Script로 메시지 전송
 * "Receiving end does not exist" 에러 시 스크립트를 수동 주입 후 1회 재시도
 */
function sendToContentScript(tabId, message, sendResponse, alreadyRetried = false) {
  chrome.tabs.sendMessage(tabId, message, { frameId: 0 }, (response) => {
    if (chrome.runtime.lastError) {
      const errMsg = chrome.runtime.lastError.message;

      if (!alreadyRetried && errMsg.includes('Could not establish connection')) {
        injectScripts(tabId, (injectErr) => {
          if (injectErr) {
            console.error(`[BG] Injection failed: ${injectErr}`);
            sendResponse({ context: { error: injectErr, tableData: [] } });
            return;
          }
          sendToContentScript(tabId, message, sendResponse, true);
        });
        return;
      }

      console.error(`[BG] Content Script Error: ${errMsg}`);
      sendResponse({ context: { error: errMsg, tableData: [] } });
    } else if (response) {
      sendResponse(response);
    } else {
      sendResponse({ context: { error: 'Empty response', tableData: [] } });
    }
  });
}

/**
 * DevTools 패널로부터 메시지 수신 및 Content Script로 릴레이
 */
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'CONTEXT_CHANGED') {
    if (sender.tab?.id !== undefined) {
      notifyPanel(sender.tab.id, { type: 'CONTEXT_CHANGED' });
    }
    return false;
  }

  if (request.type === 'DELETE_OBJECT') {
    const targetTabId = request.tabId;

    chrome.tabs.get(targetTabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        sendResponse({ result: { deleted: false, error: 'Tab not found' } });
        return;
      }

      if (!isInjectablePage(tab.url)) {
        sendResponse({ result: { deleted: false, error: 'Not an injectable page' } });
        return;
      }

      sendToContentScript(targetTabId, { type: 'DELETE_OBJECT', uid: request.uid, dryRun: !!request.dryRun }, sendResponse);
    });

    return true;
  }

  if (request.type === 'GET_FULL_CONTEXT') {
    const targetTabId = request.tabId;

    chrome.tabs.get(targetTabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        sendResponse({ context: { error: 'Tab not found' } });
        return;
      }

      if (!isInjectablePage(tab.url)) {
        sendResponse({ context: { error: 'Not an injectable page' } });
        return;
      }

      sendToContentScript(targetTabId, { type: 'GET_FULL_CONTEXT' }, sendResponse);
    });

    return true;
  }

  if (request.type === 'FIND_OBJECTS') {
    const targetTabId = request.tabId;

    chrome.tabs.get(targetTabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        sendResponse({ find: { results: [], error: 'Tab not found' } });
        return;
      }

      if (!isInjectablePage(tab.url)) {
        sendResponse({ find: { results: [], error: 'Not an injectable page' } });
        return;
      }

      sendToContentScript(targetTabId, { type: 'FIND_OBJECTS', uids: request.uids || [] }, sendResponse);
    });

    return true;
  }

  if (request.type === 'FIND_OBJECT_DETAIL') {
    const targetTabId = request.tabId;

    chrome.tabs.get(targetTabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        sendResponse({ detail: { error: 'Tab not found' } });
        return;
      }

      if (!isInjectablePage(tab.url)) {
        sendResponse({ detail: { error: 'Not an injectable page' } });
        return;
      }

      sendToContentScript(targetTabId, { type: 'FIND_OBJECT_DETAIL', uid: request.uid, allProps: !!request.allProps }, sendResponse);
    });

    return true;
  }

  if (request.type === 'GET_XRT' || request.type === 'SET_XRT' || request.type === 'SAVE_XRT' || request.type === 'SEARCH_XRT' || request.type === 'GET_SUMMARY_XML' || request.type === 'BOM_LOAD' || request.type === 'BOM_RESET') {
    const targetTabId = request.tabId;

    chrome.tabs.get(targetTabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        sendResponse({ xrt: { error: 'Tab not found' } });
        return;
      }

      if (!isInjectablePage(tab.url)) {
        sendResponse({ xrt: { error: 'Not an injectable page' } });
        return;
      }

      const message = request.type === 'SET_XRT' ? { type: 'SET_XRT', value: request.value }
        : request.type === 'SAVE_XRT' ? { type: 'SAVE_XRT', value: request.value }
        : request.type === 'SEARCH_XRT' ? { type: 'SEARCH_XRT', keyword: request.keyword || '' }
        : request.type === 'GET_SUMMARY_XML' ? { type: 'GET_SUMMARY_XML' }
        : request.type === 'BOM_LOAD' ? { type: 'BOM_LOAD', uid: request.uid || '' }
        : request.type === 'BOM_RESET' ? { type: 'BOM_RESET' }
        : { type: 'GET_XRT', datasetName: request.datasetName || '' };
      sendToContentScript(targetTabId, message, sendResponse);
    });

    return true;
  }

  if (request.type === 'GET_CURRENT_CONTEXT') {
    const targetTabId = request.tabId;

    if (!targetTabId) {
      sendResponse({ context: { error: 'No tabId provided', tableData: [] } });
      return true;
    }

    chrome.tabs.get(targetTabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        sendResponse({ context: { error: 'Tab not found', tableData: [] } });
        return;
      }

      if (!isInjectablePage(tab.url)) {
        sendResponse({ context: { error: 'Not an injectable page', tableData: [] } });
        return;
      }

      sendToContentScript(targetTabId, { type: 'GET_CURRENT_CONTEXT', allProps: request.allProps || {} }, sendResponse);
    });

    // 비동기 처리를 위해 true 반환
    return true;
  }

  sendResponse({ success: true });
  return true;
});
