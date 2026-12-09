/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - DevTools 패널 생성
 * Chrome DevTools에 "TC DevTool" 패널을 추가
 * 패널 내에 ContextObserver 탭을 포함
 */

console.log('[DevTools] Creating panel...');

// DevTools 패널 생성
chrome.devtools.panels.create(
  'TC DevTool',                              // 탭 이름
  'img/icon-16.png',                         // 아이콘
  chrome.runtime.getURL('src/panel.html'),   // ✅ 절대 경로 사용!
  function(panel) {
    console.log('[DevTools] TC DevTool panel created successfully');
  }
);
