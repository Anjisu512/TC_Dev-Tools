/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - ContextObserver Panel 메인 로직
 * selected / pselected 를 가로 카드로 표시.
 * - 속성 검색 · JSON 보기 · 모든 속성 · 복사는 카드별로 독립 동작
 * - selected · pselected · Full Context 는 떠 있는 팝업 창 (최소화 · 최대화, 닫기 없음)
 * - Property / Value 셀 클릭 시 클립보드 복사
 */

const CARD_DEFS = [
  { key: 'selected', title: 'selected' },
  { key: 'pselected', title: 'pselected' }
];


const ICON_TRASH = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11M6.2 4.5V3a1 1 0 0 1 1-1h1.6a1 1 0 0 1 1 1v1.5M4 4.5l.6 8.1a1.2 1.2 0 0 0 1.2 1.1h4.4a1.2 1.2 0 0 0 1.2-1.1L12 4.5M6.8 7.2v4.4M9.2 7.2v4.4"/></svg>';

// 복사 · 테마 · 빈 상태 아이콘: 탭 아이콘과 같은 흑백 선(stroke) 스타일
const ICON_COPY = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5V3a1 1 0 0 0-1-1H3.5a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h.5"/></svg>';
const ICON_SUN = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg>';
const ICON_MOON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1z"/></svg>';
const ICON_LAYERS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2.5 8 12 13l9.5-5L12 3z"/><path d="m2.5 12.5 9.5 5 9.5-5"/><path d="m2.5 17 9.5 5 9.5-5"/></svg>';

// 팝업 창 버튼 아이콘 (흑백 선 SVG)
const ICON_WIN_MIN = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 8.5h10"/></svg>';
const ICON_WIN_MAX = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="1"/></svg>';
const ICON_WIN_RESTORE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5.5" width="7.5" height="7.5" rx="1"/><path d="M5.5 5.5V3.5h7v7h-2"/></svg>';
const ICON_WIN_CLOSE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';


// 핀(고정) 버튼: 고정 상태 아이콘 · 팝업 전환 아이콘
const ICON_PIN = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 2.5h5l-.6 3.6 1.6 1.7v1H4.5v-1l1.6-1.7z"/><path d="M8 9.8v3.9"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';
// 팝업으로 열기: 바깥으로 나가는 화살표가 있는 외부 링크 모양 (원래 크기 아이콘과 구분)
const ICON_POPOUT = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M9.5 2H14v4.5"/><path d="M14 2L7.5 8.5"/></svg>';

// FullContext 카드의 JSON 트리 상태 키 (CARD_DEFS 와 분리)
const FULL_KEY = 'full';

// 창 순서 (기본 배치 · 도크 정렬 기준)
const LAYOUT_ORDER = ['selected', 'pselected', 'full'];

// 팝업 최소 너비(px)와 구역 사이 간격(px): 재정렬은 이 너비만큼 들어가는 팝업만 펼친다
const POP_MIN_WIDTH = 260;
const POP_GAP = 8;

// Find Object 결과 카드의 키 접두사 (예: "f:AsOAAATRJ3uLkA")
const FIND_PREFIX = 'f:';
const isFindKey = (key) => key.startsWith(FIND_PREFIX);

const ICON_CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';

// 팝업 창 리사이즈 손잡이: 오른쪽(e), 아래(s), 오른쪽 아래 모서리(se)
const POP_GRIP_HTML = '<span class="pop-grip" data-dir="e"></span><span class="pop-grip" data-dir="s"></span><span class="pop-grip" data-dir="se"></span>';

/**
 * 팝업 창 리사이즈: 손잡이를 끌면 창 크기를 바꾼다. 데스크 밖으로는 나가지 않는다.
 * getRect 는 저장된 위치·크기 객체를 돌려줘야 한다 (그 객체를 직접 고친다).
 */
function bindPopupResize(el, { getRect, getDesk, apply, minWidth = POP_MIN_WIDTH, minHeight = 120 }) {
  el.querySelectorAll('.pop-grip').forEach((grip) => {
    grip.addEventListener('pointerdown', (event) => {
      if (el.classList.contains('is-max') || el.classList.contains('is-min') || el.classList.contains('is-pinned')) return;
      event.preventDefault();

      const dir = grip.dataset.dir;
      const rect = getRect();
      const desk = getDesk();
      const start = { ...rect };
      const startX = event.clientX;
      const startY = event.clientY;

      const move = (e) => {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (dir.includes('e')) {
          rect.width = Math.max(minWidth, Math.min(start.width + dx, desk.clientWidth - rect.left));
        }
        if (dir.includes('s')) {
          rect.height = Math.max(minHeight, Math.min(start.height + dy, desk.clientHeight - rect.top));
        }
        apply();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  });
}

class ContextObserverPanel {
  constructor() {
    this.cards = { selected: null, pselected: null };
    this.ui = {};   // key -> { viewMode, propMode, filter }  propMode: 'base' | 'all' | 'filled'
    this.els = {};  // key -> 카드 DOM 참조
    this.pendingDelete = null; // 삭제 확인 대기 중인 { key, uid, type }
    // 창 상태: normal(떠 있음) · max(전체 영역) · min(하단 도크). 기본: 두 창 펼침, Full Context 는 최소화
    this.popups = {
      selected: { state: 'normal', prevState: 'normal', rect: null },
      pselected: { state: 'normal', prevState: 'normal', rect: null },
      full: { state: 'min', prevState: 'normal', rect: null }
    };
    this.popupZ = 20;
    CARD_DEFS.forEach(def => {
      this.ui[def.key] = { viewMode: 'table', propMode: 'base', filter: '', jsonExpandAll: false, jsonToggled: new Set() };
    });
    this.ui[FULL_KEY] = { filter: '', jsonExpandAll: false, jsonToggled: new Set() };
    this.fullContext = null;   // 마지막으로 받은 전체 ctx
    this.findKeys = [];        // 열려 있는 Find 결과 카드 키 (열린 순서)
    this.findColorSeq = 0;     // Find 카드 색 순번 (is-c1 ~ is-c4)
    this.pinnedKey = null;     // 오른쪽 고정 영역에 올라가 있는 Find 카드 키 (한 번에 하나)

    // 두 가지 실행 방식:
    //  - DevTools 패널 (chrome.devtools 사용 가능) → 검사 중인 탭 id 를 DevTools 에서 받는다
    //  - 독립 창 (?standalone=1&tabId=…) → chrome.devtools 가 없으므로 URL 의 tabId 를 쓴다
    const params = new URLSearchParams(location.search);
    this.standalone = params.get('standalone') === '1';
    this.tabId = this.standalone
      ? Number(params.get('tabId'))
      : chrome.devtools.inspectedWindow.tabId;

    this.init();
  }

  async init() {
    try {
      // ⭐ 검사 중인 탭 id (DevTools 또는 독립 창이 연결된 탭)
      const inspectedTabId = this.tabId;

      // 테마 로드
      const theme = await Storage.getTheme();
      this.applyTheme(theme);

      this.setupEventListeners();
      this.setupTabs();
      this.setupFullContext();
      this.setupServerAddress();
      this.setupPopOut();
      this.setupFindObject();
      this.setupFindWindows();
      this.xrt = new XrtViewer(this.tabId);
      this.xrt.init();
      this.bom = new BomViewer(this.tabId);
      this.bom.init();
      document.getElementById('ctxAlign')?.addEventListener('click', () => this.alignPopups());
      document.getElementById('ctxToolbarToggle')?.addEventListener('click', () => this.toggleToolbar('ctxToolbar', 'ctxToolbarToggle'));
      document.getElementById('findToolbarToggle')?.addEventListener('click', () => this.toggleToolbar('findToolbar', 'findToolbarToggle'));
      this.setupFindSplitter();
      this.setupFindColumns();
      this.buildCards();
      this.applyLayout();

      // 초기: Mock 데이터 로드 (실제 데이터가 올 때까지)
      this.loadMockData();

      this.listenForContextChanges(inspectedTabId);
      this.requestContextUpdate();
    } catch (error) {
      console.error('[Panel] Init error:', error);
    }
  }

  /**
   * 상단 탭 전환: data-tab 과 같은 id 의 .tab-pane 을 보여준다
   */
  setupTabs() {
    const buttons = document.querySelectorAll('.tab-btn[data-tab]');
    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        buttons.forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-pane').forEach(pane => {
          pane.classList.toggle('active', pane.id === target);
        });
      });
    });
  }

  /**
   * 헤더에 현재 접속 서버(host:port)를 표시한다. 페이지가 이동하면 다시 읽는다.
   */
  setupServerAddress() {
    const label = document.getElementById('serverAddress');
    if (!label) return;

    const applyHost = (host) => {
      const ok = typeof host === 'string' && host !== '';
      label.textContent = ok ? host : '접속 정보 없음';
      label.title = ok ? `현재 접속 서버: ${host}` : '현재 접속 서버를 확인할 수 없습니다';
      // 독립 창은 작업 표시줄에서 어느 서버 창인지 구분되도록 제목에도 넣는다
      if (this.standalone) document.title = ok ? `TC DevTool · ${host}` : 'TC DevTool';
    };

    if (this.standalone) {
      // 독립 창: 검사 중인 탭의 URL 에서 host 를 읽고, 그 탭이 이동하면 다시 읽는다
      const readFromTab = () => {
        chrome.tabs.get(this.tabId, (tab) => {
          if (chrome.runtime.lastError || !tab?.url) {
            applyHost('');
            return;
          }
          try {
            applyHost(new URL(tab.url).host);
          } catch {
            applyHost('');
          }
        });
      };
      readFromTab();
      chrome.tabs.onUpdated.addListener((tabId, info) => {
        if (tabId === this.tabId && info.status === 'complete') readFromTab();
      });
      return;
    }

    const show = () => {
      try {
        chrome.devtools.inspectedWindow.eval('location.host', (host, error) => {
          applyHost(!error ? host : '');
        });
      } catch (error) {
        console.warn('[Panel] server address unavailable:', error);
        applyHost('');
      }
    };

    show();
    chrome.devtools.network?.onNavigated?.addListener(show);
  }

  /**
   * 헤더의 "새 창으로 열기" 버튼: 같은 탭을 보는 독립 창을 하나 더 연다.
   * 창마다 카드·검색·접힘 상태가 따로 있으므로 여러 개를 동시에 띄워 다중 검색할 수 있다.
   */
  setupPopOut() {
    const btn = document.getElementById('popOutBtn');
    if (!btn) return;
    btn.addEventListener('click', () => this.openPopOutWindow());
  }

  openPopOutWindow() {
    if (!Number.isInteger(this.tabId)) {
      console.warn('[Panel] 검사 중인 탭 id 를 알 수 없어 새 창을 열 수 없습니다');
      return;
    }
    const url = chrome.runtime.getURL(`src/panel.html?standalone=1&tabId=${this.tabId}`);
    chrome.windows.create({ url, type: 'popup', width: 1180, height: 780 }, () => {
      if (chrome.runtime.lastError) {
        console.warn('[Panel] 새 창 열기 실패:', chrome.runtime.lastError.message);
      }
    });
  }

  /**
   * Find Object: Enter 로 UID 조회 (쉼표·공백·세미콜론으로 여러 개 입력 가능)
   */
  setupFindObject() {
    const input = document.getElementById('findInput');
    if (!input) return;

    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      this.findObjects(input.value);
    });

    document.getElementById('findGo')?.addEventListener('click', () => this.findObjects(input.value));
  }

  /**
   * 입력한 UID 들을 페이지의 cdm.getObjects([uid]) 로 조회해 표에 나열한다
   */
  findObjects(raw) {
    // 구분자: 공백 · 쉼표 · 세미콜론 · '||' (파이프 문자는 모두 같은 구분자)
    const uids = [...new Set(String(raw).split(/[\s,;|]+/).map(s => s.trim()).filter(Boolean))];
    if (uids.length === 0) {
      this.renderFindResults([]);
      this.setFindMessage('UID를 입력하세요');
      return;
    }

    this.setFindMessage('조회 중…');
    chrome.runtime.sendMessage({ type: 'FIND_OBJECTS', tabId: this.tabId, uids }, (response) => {
      if (chrome.runtime.lastError) {
        this.renderFindResults([]);
        this.setFindMessage(chrome.runtime.lastError.message);
        return;
      }

      const error = response?.find?.error || response?.context?.error || response?.error;
      if (error) {
        this.renderFindResults([]);
        this.setFindMessage(error);
        return;
      }

      const results = response?.find?.results || [];
      this.renderFindResults(results);
      this.setFindMessage(results.some(r => !r.found) ? '서버에서 찾지 못한 UID가 있습니다' : '');
    });
  }

  renderFindResults(results) {
    const rows = document.getElementById('findRows');
    const empty = document.getElementById('findEmpty');
    const count = document.getElementById('findCount');
    if (!rows || !empty || !count) return;

    rows.replaceChildren(...results.map((result, index) => this.buildFindRow(result, index)));
    empty.hidden = results.length > 0;
    count.textContent = `결과 ${results.length}건`;
  }

  buildFindRow(result, index) {
    const row = document.createElement('div');
    row.className = result.found ? 'find-row' : 'find-row is-missing';
    row.dataset.uid = result.uid;

    const cells = [
      ['c-no', String(index + 1)],
      ['c-type', result.found ? result.type : ''],
      ['c-name', result.found ? result.name : ''],
      ['c-uid', result.uid],
      ['c-state', result.found ? '찾음' : '없음']
    ];
    cells.forEach(([className, text]) => {
      const cell = document.createElement('span');
      cell.className = className;
      if (className === 'c-type' && text) {
        // 타입은 배지 모양: 배지 자체가 칸 너비를 넘지 않고 말줄임으로 잘린다
        const chip = document.createElement('span');
        chip.className = 'type-chip';
        chip.textContent = text;
        cell.append(chip);
      } else {
        cell.textContent = text || '';
      }
      row.append(cell);
    });
    return row;
  }

  /**
   * Find Object 결과: 행을 클릭하면 Context Viewer 와 같은 팝업 카드를 연다 (키는 "f:" + uid)
   */
  setupFindWindows() {
    const rows = document.getElementById('findRows');
    rows?.addEventListener('click', (event) => {
      const row = event.target.closest('.find-row');
      if (!row || row.classList.contains('is-missing')) return;
      this.openFindCard(row.dataset.uid);
    });

    // 행 영역을 좌우로 스크롤하면 고정된 헤더도 같은 만큼 옮겨 열이 어긋나지 않게 한다
    const head = document.getElementById('findHeadWrap');
    rows?.addEventListener('scroll', () => {
      if (head) head.scrollLeft = rows.scrollLeft;
    });

    document.getElementById('findAlign')?.addEventListener('click', () => this.alignPopups(this.findKeys));
    document.getElementById('findMinAll')?.addEventListener('click', () => this.minimizeAllFindCards());
    document.getElementById('findCloseMin')?.addEventListener('click', () => this.closeMinimizedFindCards());
  }

  /**
   * 키가 올라가는 데스크 · 도크 (Context Viewer 와 Find Object 는 각자 자기 책상을 쓴다)
   */
  deskFor(key) {
    return document.getElementById(isFindKey(key) ? 'findDesk' : 'ctxDesk');
  }

  dockFor(key) {
    return document.getElementById(isFindKey(key) ? 'findChips' : 'ctxChips');
  }

  /**
   * 같은 구역을 나누는 창 묶음: Context 는 LAYOUT_ORDER, Find 는 열린 Find 카드들
   */
  groupKeys(key) {
    return isFindKey(key) ? this.findKeys : LAYOUT_ORDER;
  }

  allPopupKeys() {
    return [...LAYOUT_ORDER, ...this.findKeys];
  }

  /**
   * Find 결과 카드 열기 (같은 uid 가 이미 있으면 그 창을 앞으로 가져온다)
   */
  openFindCard(uid) {
    const key = `${FIND_PREFIX}${uid}`;
    if (this.els[key]) {
      this.restorePopup(key);
      this.focusPopup(key);
      return;
    }

    const desk = document.getElementById('findDesk');
    if (!desk || desk.clientWidth === 0) return;

    // 처음 열 때는 조금씩 어긋나게 띄운다 (재정렬 버튼으로 구역에 맞출 수 있다)
    const step = (this.findKeys.length % 6) * 24;
    const width = Math.max(280, Math.min(560, desk.clientWidth - 24));
    const height = Math.max(220, Math.min(440, desk.clientHeight - 24));
    const left = Math.max(0, Math.min(12 + step, desk.clientWidth - width - 6));
    const top = Math.max(0, Math.min(12 + step, desk.clientHeight - height - 6));

    this.findKeys.push(key);
    this.ui[key] ={ viewMode: 'table', propMode: 'base', filter: '', jsonExpandAll: false, jsonToggled: new Set() };
    // 고정 자리가 비어 있으면 오른쪽 고정 영역에 올리고, 이미 고정된 카드가 있으면 최소화 칩으로 연다
    const pinFree = !this.pinnedKey;
    this.popups[key] = { state: pinFree ? 'pin' : 'min', prevState: 'normal', rect: { left, top, width, height } };
    if (pinFree) this.pinnedKey = key;
    this.cards[key] = null;

    // 창마다 다른 색: 순서대로 is-c1 ~ is-c4 를 돌아가며 붙인다
    this.findColorSeq = (this.findColorSeq % 4) + 1;
    // 제목은 uid (최소화된 칩에도 uid 가 보인다), 이름은 renderCard 에서 uid 옆에 붙는다
    this.createPopupCard(key, { title: uid, desk, cardClass: 'find', extraClass: `is-c${this.findColorSeq}` });
    this.setCardBusy(key, '불러오는 중…');
    this.renderCard(key);
    this.applyLayout();
    this.focusPopup(key);
    this.requestFindDetail(key);
  }

  /**
   * 카드의 속성 데이터를 다시 읽는다: Context 카드는 선택 객체 전체, Find 카드는 그 객체 하나
   */
  requestCardData(key) {
    if (isFindKey(key)) this.requestFindDetail(key);
    else this.requestContextUpdate();
  }

  /**
   * Find 카드: 객체 상세(속성)를 캐시에서 읽는다. 모든 속성 모드면 서버에서 빠진 속성까지 로드한다.
   */
  requestFindDetail(key) {
    const uid = key.slice(FIND_PREFIX.length);
    const allProps = this.ui[key].propMode !== 'base';

    chrome.runtime.sendMessage(
      { type: 'FIND_OBJECT_DETAIL', tabId: this.tabId, uid, allProps },
      (response) => {
        if (!this.els[key]) return;   // 그 사이 카드를 지웠으면 무시
        this.clearCardBusy(key);

        if (chrome.runtime.lastError) {
          this.showCardMessage(key, chrome.runtime.lastError.message, false, 4000);
          return;
        }

        const error = response?.detail?.error;
        if (error) {
          this.showCardMessage(key, error, false, 4000);
          return;
        }

        this.cards[key] = response?.detail?.card || null;
        this.renderCard(key);
      }
    );
  }

  setCardBusy(key, text) {
    const msg = this.els[key]?.msg;
    if (!msg) return;
    msg.dataset.busy = '1';
    msg.classList.remove('is-error');
    msg.textContent = text;
  }

  clearCardBusy(key) {
    const msg = this.els[key]?.msg;
    if (!msg?.dataset.busy) return;
    delete msg.dataset.busy;
    msg.textContent = '';
    msg.classList.remove('is-error');
  }

  /**
   * Find 카드 제거 (확인 후 객체를 삭제했을 때)
   */
  removeFindCard(key) {
    this.els[key]?.root.remove();
    delete this.els[key];
    delete this.cards[key];
    delete this.ui[key];
    delete this.popups[key];
    this.findKeys = this.findKeys.filter(k => k !== key);
    if (this.pinnedKey === key) this.pinnedKey = null;
    this.applyLayout();
  }

  /**
   * Find 도크(칩 + 재정렬)는 Find 카드가 하나라도 있을 때만 보인다
   */
  /**
   * Find 도구줄 · 칩 도크 표시 상태
   * - 전부 최소화 · 재정렬: Find 창이 하나라도 있을 때
   * - 최소화 모두 닫기 · 칩 도크: 최소화된 Find 창이 하나라도 있을 때
   */
  refreshFindDock() {
    const anyFind = this.findKeys.length > 0;
    const anyMin = this.findKeys.some(key => this.isPopupMinimized(key));
    const setHidden = (id, hidden) => {
      const el = document.getElementById(id);
      if (el) el.hidden = hidden;
    };
    setHidden('findActions', !anyFind);
    setHidden('findMinAll', !anyFind);
    setHidden('findCloseMin', !anyMin);
    setHidden('findDock', !anyMin);
    setHidden('findPinEmpty', !!this.pinnedKey);
  }

  /**
   * Find 카드 제목: 펼침 = "타입 · uid", 최소화 = "타입 - 이름"
   * 최소화 칩에 마우스를 올리면 "타입 - 이름(uid)" 전체가 보인다
   */
  applyFindTitle(key) {
    const els = this.els[key];
    if (!els) return;

    const uid = key.slice(FIND_PREFIX.length);
    const object = this.cards[key]?.selectedObject;
    const type = object?.type || '';
    const name = object?.name || '';
    const isMin = this.isPopupMinimized(key);

    let text = uid;
    if (object) {
      text = isMin
        ? [type, name || uid].filter(Boolean).join(' - ')
        : [type, uid].filter(Boolean).join(' · ');
    }
    els.root.querySelector('.card-title').textContent = text;

    const tip = object && isMin
      ? [type, name ? `${name}(${uid})` : uid].filter(Boolean).join(' - ')
      : '';
    els.root.querySelector('.card-head').title = tip;
  }

  /**
   * 떠 있는 Find 창을 모두 최소화한다
   */
  minimizeAllFindCards() {
    this.findKeys.forEach(key => {
      const st = this.popups[key];
      if (st.state === 'min' || st.state === 'pin') return;   // 고정된 카드는 그대로 둔다
      st.prevState = st.state;
      st.state = 'min';
    });
    this.applyLayout();
  }

  isPinned(key) {
    return this.popups[key]?.state === 'pin';
  }

  /**
   * 고정 영역에서 차지한 위치·크기 (findDesk 기준). 팝업으로 바꿀 때 이 크기를 그대로 쓴다.
   */
  pinRectOf(key) {
    const root = this.els[key]?.root;
    const desk = document.getElementById('findDesk');
    if (!root || !desk) return null;

    const r = root.getBoundingClientRect();
    const d = desk.getBoundingClientRect();
    if (r.width === 0 || d.width === 0) return null;
    return { left: r.left - d.left, top: r.top - d.top, width: r.width, height: r.height };
  }

  /**
   * 카드가 올라갈 자리: 최소화 → 하단 칩 트레이, 고정 → 오른쪽 고정 영역, 그 밖 → 데스크
   */
  targetFor(key) {
    const state = this.popups[key]?.state;
    if (state === 'min') return this.dockFor(key);
    if (state === 'pin') return document.getElementById('findPin');
    return this.deskFor(key);
  }

  /**
   * 핀 ↔ 팝업 전환
   */
  togglePin(key) {
    if (this.isPinned(key)) this.unpinFindCard(key);
    else this.pinFindCard(key);
  }

  /**
   * 팝업(또는 최소화) 카드를 오른쪽 고정 영역에 올린다. 이미 다른 카드가 고정돼 있으면 그 카드는 팝업으로 내려간다.
   */
  pinFindCard(key) {
    const st = this.popups[key];
    if (!st) return;
    // 고정 자리를 뺏긴 카드는 최소화 칩으로 내려간다
    if (this.pinnedKey && this.pinnedKey !== key) this.unpinFindCard(this.pinnedKey, 'min');
    st.prevState = st.state === 'max' ? 'max' : 'normal';
    st.state = 'pin';
    this.pinnedKey = key;
    this.applyLayout();
  }

  /**
   * 고정된 카드를 팝업(nextState 기본값) 또는 최소화로 바꾼다. 팝업은 고정 때의 크기 그대로 열린다.
   */
  unpinFindCard(key, nextState = 'normal') {
    const st = this.popups[key];
    if (!st || st.state !== 'pin') return;
    st.rect = this.pinRectOf(key);   // 반드시 상태를 바꾸기 전에 측정한다
    st.state = nextState;
    if (this.pinnedKey === key) this.pinnedKey = null;
    this.applyLayout();
    this.focusPopup(key);
  }

  /**
   * 최소화된 Find 창을 모두 닫는다 (떠 있는 창은 그대로)
   */
  closeMinimizedFindCards() {
    this.findKeys
      .filter(key => this.isPopupMinimized(key))
      .forEach(key => this.removeFindCard(key));
  }

  setFindMessage(text) {
    const msg = document.getElementById('findMsg');
    if (msg) msg.textContent = text || '';
  }

  loadMockData() {
    try {
      this.cards = {
        selected: {
          selectedObject: { uid: 'mock', type: 'Mock', name: '샘플 데이터' },
          tableData: ContextObserverMockData.getTableData()
        },
        pselected: { selectedObject: null, tableData: [] }
      };
      this.renderAll();
    } catch (error) {
      console.error('[Panel] Mock data load error:', error);
    }
  }

  /**
   * 페이지의 선택/컨텍스트가 바뀔 때만 갱신 요청
   */
  listenForContextChanges(inspectedTabId) {
    const port = chrome.runtime.connect({ name: 'tc-devtools-panel' });
    port.postMessage({ type: 'REGISTER_PANEL', tabId: inspectedTabId });
    port.onMessage.addListener((message) => {
      if (message.type === 'CONTEXT_CHANGED') {
        this.requestContextUpdate();
      }
    });
    port.onDisconnect.addListener(() => this.listenForContextChanges(inspectedTabId));
  }

  /**
   * Content Script에서 현재 Context 업데이트 요청
   * 카드별 "전체 속성 로드" 여부를 함께 보낸다: { selected: bool, pselected: bool }
   * (기본속성 외의 모드는 전체 속성이 필요하다)
   */
  requestContextUpdate() {
    if (!this.isPopupMinimized('full')) this.requestFullContext();

    const inspectedTabId = this.tabId;
    const allProps = Object.fromEntries(CARD_DEFS.map(def => [def.key, this.ui[def.key].propMode !== 'base']));

    chrome.runtime.sendMessage(
      { type: 'GET_CURRENT_CONTEXT', tabId: inspectedTabId, allProps },
      (response) => {
        if (chrome.runtime.lastError) {
          CARD_DEFS.forEach(def => this.showCardMessage(def.key, `Service Worker 오류: ${chrome.runtime.lastError.message}`, false, 4000));
          return;
        }

        if (response?.context) {
          this.updateContext(response.context);
        }
      }
    );
  }

  updateContext(context) {
    if (context.error) {
      if (context.error === 'No selected object') {
        // Find 카드는 건드리지 않고 Context 두 카드만 비운다
        this.cards.selected = null;
        this.cards.pselected = null;
        this.renderAll();
        this.clearBusyMessages();
        this.xrt?.onSelectionChanged('');
        return;
      }
      CARD_DEFS.forEach(def => this.showCardMessage(def.key, `${context.error}`, false, 4000));
      return;
    }

    if (context.cards) {
      // Find 카드는 그대로 두고 Context 두 카드만 갱신한다
      this.cards.selected = context.cards.selected;
      this.cards.pselected = context.cards.pselected;
      this.renderAll();
      this.clearBusyMessages();
      // 선택 객체가 바뀌면 XRT Viewer 가 해당 객체의 요약 XML 을 가져온다
      this.xrt?.onSelectionChanged(this.cards.selected?.selectedObject?.uid || '');
    }
  }

  setupEventListeners() {
    // 탭 전환
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const tabName = e.currentTarget.getAttribute('data-tab');
        this.switchTab(tabName);
      });
    });

    // 테마 토글
    document.getElementById('themeToggle')?.addEventListener('click', () => {
      this.toggleTheme();
    });

    // 삭제 확인 대화상자
    const backdrop = document.getElementById('confirmBackdrop');
    document.getElementById('confirmCancel')?.addEventListener('click', () => this.closeConfirm());
    document.getElementById('confirmOk')?.addEventListener('click', () => this.confirmDelete());
    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop) this.closeConfirm();
    });
    const noticeBackdrop = document.getElementById('noticeBackdrop');
    document.getElementById('noticeOk')?.addEventListener('click', () => this.closeNotice());
    noticeBackdrop?.addEventListener('click', (e) => {
      if (e.target === noticeBackdrop) this.closeNotice();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!backdrop.hidden) this.closeConfirm();
      if (!noticeBackdrop.hidden) this.closeNotice();
    });
  }

  /**
   * 카드 DOM을 한 번만 만든다 (검색 입력 포커스가 렌더링마다 끊기지 않도록)
   */
  buildCards() {
    const desk = document.getElementById('ctxDesk');

    CARD_DEFS.forEach(def => {
      this.createPopupCard(def.key, { title: def.title, desk, cardClass: def.key });
    });

    // Full Context 창 (정적 마크업): 같은 팝업 버튼과 드래그를 연결
    this.setupFullCardLayout(document.getElementById('fullCard'));
  }

  /**
   * 팝업 카드 하나를 만든다. Context Viewer 의 selected · pselected 와 Find Object 결과가 같은 구조를 쓴다.
   * @param {string} key 카드 키 (Find 결과는 "f:" + uid)
   * @param {{title: string, desk: HTMLElement, cardClass: string, extraClass?: string}} opts
   */
  createPopupCard(key, { title, desk, cardClass, extraClass = '' }) {
    const root = document.createElement('section');
    root.className = `obj-card pop-win card-${cardClass} ${extraClass}`.trim();
    root.innerHTML = `
      <header class="card-head">
        <div class="card-tools">
          <button type="button" class="card-btn is-danger" data-act="delete" aria-label="삭제" title="삭제">${ICON_TRASH}</button>
        </div>
        <div class="card-id">
          <span class="card-title">${this.escapeHtml(title)}</span>
          <span class="card-object"></span>
        </div>
        <div class="card-acts"></div>
      </header>
      <div class="card-search">
        <input type="text" class="card-filter" placeholder="속성 검색... (uid, name, state)" aria-label="${this.escapeHtml(title)} 속성 검색">
        <div class="card-view">
          <button type="button" class="card-btn" data-act="json">JSON</button>
          <div class="card-seg" role="group" aria-label="속성 보기 모드">
            <button type="button" class="card-seg-btn" data-mode="base">기본속성</button>
            <button type="button" class="card-seg-btn" data-mode="all">모든속성</button>
            <button type="button" class="card-seg-btn" data-mode="filled">값 입력된 속성만</button>
          </div>
          <div class="card-json-tools" hidden>
            <button type="button" class="card-btn" data-act="json-collapse" title="JSON 전체 접기">전체접기</button>
            <button type="button" class="card-btn" data-act="json-expand" title="JSON 전체 펼치기">전체펼치기</button>
            <button type="button" class="card-btn is-icon" data-act="copy" title="복사" aria-label="복사">${ICON_COPY}</button>
          </div>
        </div>
      </div>
      <div class="card-body"></div>
      <footer class="card-foot">
        <span class="card-count"></span>
        <span class="card-msg"></span>
      </footer>
    `;
    desk.appendChild(root);

    const $ = (selector) => root.querySelector(selector);
    const els = {
      root,
      maxBtn: null,
      object: $('.card-object'),
      json: $('[data-act="json"]'),
      modeBtns: root.querySelectorAll('[data-mode]'),
      copy: $('[data-act="copy"]'),
      jsonTools: $('.card-json-tools'),
      jsonCollapse: $('[data-act="json-collapse"]'),
      jsonExpand: $('[data-act="json-expand"]'),
      remove: $('[data-act="delete"]'),
      filter: $('.card-filter'),
      body: $('.card-body'),
      count: $('.card-count'),
      msg: $('.card-msg')
    };
    this.els[key] = els;

    // 최소화 · 최대화 버튼과 드래그 (닫기 버튼은 없다)
    this.setupPopupControls(key);

    els.filter.addEventListener('input', (e) => {
      this.ui[key].filter = e.target.value.trim().toLowerCase();
      this.renderCard(key);
    });

    els.json.addEventListener('click', () => {
      const state = this.ui[key];
      state.viewMode = state.viewMode === 'table' ? 'json' : 'table';
      this.renderCard(key);
    });

    // 속성 보기 모드: 기본속성 ↔ 나머지 전환 시에만 페이지에서 다시 읽는다
    els.modeBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const state = this.ui[key];
        const next = btn.dataset.mode;
        if (next === state.propMode) return;

        const needsLoad = (next === 'base') !== (state.propMode === 'base');
        state.propMode = next;
        this.renderCard(key);
        if (!needsLoad) return;

        els.msg.dataset.busy = '1';
        els.msg.classList.remove('is-error');
        els.msg.textContent = next === 'base' ? '기본 속성으로 전환 중…' : '모든 속성 불러오는 중…';
        this.requestCardData(key);
      });
    });

    els.copy.addEventListener('click', () => this.copyCard(key));
    els.jsonCollapse.addEventListener('click', () => this.setJsonExpandAll(key, false));
    els.jsonExpand.addEventListener('click', () => this.setJsonExpandAll(key, true));
    els.remove.addEventListener('click', () => this.askDelete(key));

    // 셀 클릭 복사 (tbody는 렌더링마다 바뀌므로 body에 위임)
    els.body.addEventListener('click', (e) => {
      const cell = e.target.closest('td.cell-copy');
      if (cell) this.copyCell(key, cell);
    });

    return els;
  }

  /**
   * 팝업 창 공통: 최소화 · 최대화 버튼, 헤더 드래그, 맨 위로 가져오기. 닫기 버튼은 만들지 않는다.
   */
  setupPopupControls(key) {
    const { root } = this.els[key];
    const acts = root.querySelector('.card-acts');
    // Find 결과 카드만 핀(고정 ↔ 팝업) 버튼과 닫기 버튼이 있다 (Context 창은 닫을 수 없다)
    const findOnly = isFindKey(key);
    acts.innerHTML = (findOnly ? `<button type="button" class="fw-btn" data-act="pin" title="핀 고정" aria-label="핀 고정">${ICON_PIN}</button>` : '')
      + `<button type="button" class="fw-btn" data-act="min" title="최소화" aria-label="최소화">${ICON_WIN_MIN}</button>`
      + `<button type="button" class="fw-btn" data-act="max" title="최대화" aria-label="최대화">${ICON_WIN_MAX}</button>`
      + (findOnly ? `<button type="button" class="fw-btn is-close" data-act="close" title="닫기" aria-label="닫기">${ICON_WIN_CLOSE}</button>` : '');
    this.els[key].maxBtn = acts.querySelector('[data-act="max"]');
    this.els[key].pinBtn = acts.querySelector('[data-act="pin"]');

    acts.addEventListener('click', (event) => {
      const act = event.target.closest('[data-act]')?.dataset.act;
      if (act === 'pin') this.togglePin(key);
      else if (act === 'min') this.minimizePopup(key);
      else if (act === 'max') this.toggleMaxPopup(key);
      else if (act === 'close') this.removeFindCard(key);
    });

    root.addEventListener('pointerdown', () => this.focusPopup(key));

    // 크기 조절 손잡이
    root.insertAdjacentHTML('beforeend', POP_GRIP_HTML);
    bindPopupResize(root, {
      getRect: () => this.popupRect(key),
      getDesk: () => this.deskFor(key),
      apply: () => this.applyPopupRect(key)
    });

    // 헤더 드래그 (떠 있는 상태에서만). 최소화된 칩을 누르면 원래 크기로 돌아온다
    const head = root.querySelector('.card-head');
    head.addEventListener('pointerdown', (event) => {
      if (event.target.closest('.fw-btn')) return;
      const st = this.popups[key];
      if (st.state === 'min') {
        this.restorePopup(key);
        return;
      }
      if (st.state !== 'normal') return;

      event.preventDefault();
      const desk = this.deskFor(key);
      const rect = this.popupRect(key);
      const offsetX = event.clientX - rect.left;
      const offsetY = event.clientY - rect.top;

      const move = (e) => {
        rect.left = Math.max(0, Math.min(e.clientX - offsetX, desk.clientWidth - rect.width));
        rect.top = Math.max(0, Math.min(e.clientY - offsetY, desk.clientHeight - 30));
        this.applyPopupRect(key);
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  focusPopup(key) {
    this.popupZ += 1;
    this.els[key].root.style.zIndex = String(this.popupZ);
  }

  /**
   * 창의 위치·크기. 처음 쓸 때 기본값을 정하고, 이후에는 사용자가 옮긴 값을 유지한다.
   * 기본: selected · pselected 는 좌우 반반, Full Context 는 오른쪽 위에 뜬다.
   */
  popupRect(key) {
    const st = this.popups[key];
    if (st.rect) return st.rect;

    const desk = this.deskFor(key);
    const rect = this.zoneRect(key);
    // 탭이 숨겨진 상태(크기 0)에서 만든 값은 저장하지 않는다
    if (desk.clientWidth > 0 && desk.clientHeight > 0) st.rect = rect;
    return rect;
  }

  applyPopupRect(key) {
    const { root } = this.els[key];
    const rect = this.popupRect(key);
    root.style.left = `${rect.left}px`;
    root.style.top = `${rect.top}px`;
    root.style.width = `${rect.width}px`;
    root.style.height = `${rect.height}px`;
  }

  isPopupMinimized(key) {
    return this.popups[key].state === 'min';
  }

  minimizePopup(key) {
    const st = this.popups[key];
    if (st.state === 'min' || st.state === 'pin') return;
    st.prevState = st.state;
    st.state = 'min';
    this.onLayoutChanged();
  }

  restorePopup(key) {
    const st = this.popups[key];
    if (st.state !== 'min') return;
    st.state = st.prevState === 'max' ? 'max' : 'normal';
    this.onLayoutChanged();
    this.focusPopup(key);
  }

  toggleMaxPopup(key) {
    const st = this.popups[key];
    if (st.state === 'pin') return;
    if (st.state === 'min') st.state = st.prevState === 'max' ? 'max' : 'normal';
    st.state = st.state === 'max' ? 'normal' : 'max';
    this.onLayoutChanged();
    this.focusPopup(key);
  }

  /**
   * Full Context 창: 팝업 공통 버튼과 드래그를 연결한다
   */
  setupFullCardLayout(root) {
    this.els.full = { root, maxBtn: null };
    this.setupPopupControls('full');
  }

  onLayoutChanged() {
    this.applyLayout();
    if (!this.isPopupMinimized('full')) this.requestFullContext();
  }

  /**
   * 창 상태(떠 있음 · 최대화 · 최소화 도크)를 DOM에 반영한다
   */
  applyLayout() {
    this.allPopupKeys().forEach(key => {
      const els = this.els[key];
      if (!els) return;

      const st = this.popups[key];
      const { root } = els;
      const target = this.targetFor(key);
      if (root.parentElement !== target) target.append(root);

      root.classList.toggle('is-min', st.state === 'min');
      root.classList.toggle('is-max', st.state === 'max');
      root.classList.toggle('is-pinned', st.state === 'pin');

      if (st.state === 'normal') {
        this.applyPopupRect(key);
      } else {
        // 최대화·최소화는 CSS 클래스가 위치와 크기를 정한다
        root.style.left = '';
        root.style.top = '';
        root.style.width = '';
        root.style.height = '';
      }

      if (els.maxBtn) {
        const isMax = st.state === 'max';
        els.maxBtn.innerHTML = isMax ? ICON_WIN_RESTORE : ICON_WIN_MAX;
        els.maxBtn.title = isMax ? '이전 크기' : '최대화';
        els.maxBtn.setAttribute('aria-label', els.maxBtn.title);
      }

      if (els.pinBtn) {
        const pinned = st.state === 'pin';
        els.pinBtn.innerHTML = pinned ? ICON_POPOUT : ICON_PIN;
        els.pinBtn.title = pinned ? '팝업으로 전환' : '핀 고정';
        els.pinBtn.setAttribute('aria-label', els.pinBtn.title);
      }
    });

    this.findKeys.forEach(key => this.applyFindTitle(key));
    this.refreshFindDock();
  }

  /**
   * 정렬: 보이는 창(최소화되지 않은 창)을 기본 구역에 가로로 나란히 놓는다.
   * 최대화 상태는 풀고, 최소화된 창은 도크에 그대로 둔다.
   * @param {string[]} keys 정렬할 묶음 (Context 기본: LAYOUT_ORDER, Find: 열린 Find 카드)
   */
  alignPopups(keys = LAYOUT_ORDER) {
    // 전부 최소화된 상태면 최초 화면처럼 다시 펼친다 (Context 는 Full Context 를 최소화로 유지)
    if (keys.every(key => this.isPopupMinimized(key))) {
      keys.filter(key => key !== FULL_KEY).forEach(key => {
        this.popups[key].state = 'normal';
      });
    }

    keys.forEach(key => {
      const st = this.popups[key];
      st.rect = null;
      if (st.state === 'max') st.state = 'normal';
    });

    // 화면 너비에 최소 너비씩 들어가는 개수만 펼치고, 넘치는 뒤쪽 팝업은 최소화 상태로 만든다
    const candidates = keys.filter(key => !this.isPopupMinimized(key) && !this.isPinned(key));
    const desk = keys.length ? this.deskFor(keys[0]) : null;
    if (desk && desk.clientWidth > 0) {
      const capacity = Math.max(1, Math.floor((desk.clientWidth - POP_GAP) / (POP_MIN_WIDTH + POP_GAP)));
      candidates.slice(capacity).forEach(key => {
        const st = this.popups[key];
        st.prevState = 'normal';
        st.state = 'min';
      });
    }

    const visible = keys.filter(key => !this.isPopupMinimized(key) && !this.isPinned(key));
    visible.forEach(key => {
      this.popups[key].rect = this.zoneRect(key);
    });
    this.onLayoutChanged();
  }

  /**
   * 기본 구역: 보이는 창 수만큼 가로로 균등 분할한 자리. 창 순서는 selected → pselected → full
   */
  zoneRect(key) {
    const desk = this.deskFor(key);
    const dw = desk.clientWidth;
    const dh = desk.clientHeight;
    const gap = POP_GAP;
    // 핀 상태 카드는 오른쪽 고정 영역에 있으므로 구역 나누기에서 뺀다
    const visible = this.groupKeys(key).filter(k => k === key || (!this.isPopupMinimized(k) && !this.isPinned(k)));
    // 팝업 최소 너비(260px) 아래로는 줄이지 않는다: 헤더 버튼이 잘리지 않도록
    const colW = Math.max(POP_MIN_WIDTH, (dw - gap * (visible.length + 1)) / visible.length);
    const index = visible.indexOf(key);
    return {
      left: gap + index * (colW + gap),
      top: gap,
      width: colW,
      height: Math.max(120, dh - gap * 2)
    };
  }

  renderAll() {
    CARD_DEFS.forEach(def => this.renderCard(def.key));
  }

  /**
   * 카드 하나를 현재 상태(검색어, JSON/TABLE, 모든 속성)에 맞춰 갱신
   */
  renderCard(key) {
    const els = this.els[key];
    if (!els) return;

    const state = this.ui[key];
    const card = this.cards[key];
    const object = card?.selectedObject || null;

    els.root.classList.toggle('is-empty', !object);
    const nameText = object?.name ? ` (${object.name})` : '';
    if (isFindKey(key)) {
      // Find 카드: 제목은 "타입 · uid" (최소화 시 "타입 - 이름"), 그 옆에 (이름)
      this.applyFindTitle(key);
      els.object.textContent = object ? nameText.trim() : '';
    } else {
      els.object.textContent = object ? `${object.type} : ${object.uid}${nameText}` : '선택된 object 없음';
    }
    els.object.title = object?.uid || '';

    els.json.textContent = state.viewMode === 'json' ? 'TABLE' : 'JSON';
    els.json.classList.toggle('is-on', state.viewMode === 'json');
    els.jsonTools.hidden = state.viewMode !== 'json';
    els.modeBtns.forEach(btn => {
      const active = btn.dataset.mode === state.propMode;
      btn.classList.toggle('is-on', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    els.remove.disabled = !object;

    if (!object) {
      const empty = document.createElement('div');
      empty.className = 'card-empty';
      empty.innerHTML = `<span class="card-empty-icon">${ICON_LAYERS}</span><span>선택된 object가 없습니다</span>`;
      els.body.replaceChildren(empty);
      els.count.textContent = '';
      return;
    }

    const all = this.scopeRows(key);
    const rows = this.filterRows(all, state.filter);

    if (state.viewMode === 'json') {
      els.body.replaceChildren(this.buildJsonTree(key, this.buildCardJson(key, rows)));
    } else {
      els.body.replaceChildren(this.buildTable(rows, key));
    }

    els.count.textContent = state.filter ? `${rows.length} / ${all.length}개` : `${all.length}개 속성`;
  }

  buildTable(rows, key) {
    const table = document.createElement('table');
    table.className = 'data-table';
    table.innerHTML = `
      <colgroup><col><col><col><col></colgroup>
      <thead>
        <tr>
          <th>Property</th>
          <th>Display Name</th>
          <th>Type</th>
          <th>Value</th>
        </tr>
      </thead>
    `;

    const tbody = document.createElement('tbody');
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" class="cell-none">검색 결과 없음</td></tr>';
    } else {
      rows.forEach(row => tbody.appendChild(this.createRowElement(row)));
    }
    table.appendChild(tbody);

    // Find Object 결과 표와 같은 열 경계 손잡이 (드래그 조절 · 더블클릭 자동 맞춤)
    const headRow = table.querySelector('thead tr');
    this.bindColumnGrips(
      headRow,
      (index) => this.measureColumn(headRow, table.querySelectorAll('tbody tr'), index),
      (widths) => this.applyCardColumnWidths(key, table, widths),
      { fillLast: true }
    );
    // 이전에 조절해 둔 열 너비가 있으면 다시 적용한다
    if (this.ui[key]?.colWidths) this.applyCardColumnWidths(key, table, this.ui[key].colWidths);

    return table;
  }

  createRowElement(row) {
    const tr = document.createElement('tr');
    tr.className = 'data-row';

    const tdProperty = document.createElement('td');
    tdProperty.className = 'cell-property cell-copy';
    tdProperty.dataset.copy = row.property;
    tdProperty.title = '클릭하여 복사';
    // 글자는 말줄임으로 줄어들고, 복사 힌트는 항상 끝에 보이도록 따로 둔다
    const propText = document.createElement('span');
    propText.className = 'cell-text';
    propText.textContent = row.property;
    tdProperty.append(propText, this.createCopyHint());
    tr.appendChild(tdProperty);

    const tdDisplayName = document.createElement('td');
    tdDisplayName.className = 'cell-display-name';
    tdDisplayName.textContent = row.displayName;
    tr.appendChild(tdDisplayName);

    const tdType = document.createElement('td');
    tdType.className = 'cell-type';
    const typeBadge = document.createElement('span');
    typeBadge.className = 'type-badge';
    typeBadge.textContent = row.type;
    typeBadge.style.setProperty('--badge-color', this.getTypeColor(row.type));
    tdType.appendChild(typeBadge);
    tr.appendChild(tdType);

    const tdValue = document.createElement('td');
    tdValue.className = 'cell-value cell-copy';
    tdValue.title = '클릭하여 복사';
    if (Array.isArray(row.value)) {
      tdValue.innerHTML = row.value
        .map(v => `<div class="value-item">${this.escapeHtml(String(v))}</div>`)
        .join('');
      tdValue.dataset.copy = row.value.join(' || ');
    } else {
      tdValue.textContent = String(row.value);
      tdValue.dataset.copy = String(row.value);
    }
    // 복사 힌트: 마우스를 올리면 나타나고, 복사하면 체크 표시로 바뀐다
    tdValue.appendChild(this.createCopyHint());
    tr.appendChild(tdValue);

    return tr;
  }

  /**
   * Property / Value 셀 클릭 → 클립보드 복사 (셀 번쩍임 + 카드 하단 메시지)
   */
  /**
   * 복사 힌트 아이콘: 셀에 마우스를 올리면 보이고, 복사하면 체크 표시로 바뀐다 (CSS .copy-hint)
   */
  createCopyHint() {
    const hint = document.createElement('span');
    hint.className = 'copy-hint';
    hint.innerHTML = ICON_COPY;
    return hint;
  }

  copyCell(key, cell) {
    const text = cell.dataset.copy ?? cell.textContent;

    navigator.clipboard.writeText(text)
      .then(() => {
        cell.classList.remove('is-copied');
        void cell.offsetWidth; // 애니메이션 재시작
        cell.classList.add('is-copied');

        // Value 셀의 복사 힌트를 체크 표시로 바꿔 복사됐음을 보여주고, 잠시 뒤 복사 아이콘으로 돌아간다
        const hint = cell.querySelector('.copy-hint');
        if (hint) {
          hint.innerHTML = ICON_CHECK;
          hint.classList.add('is-done');
          clearTimeout(cell.copyHintTimer);
          cell.copyHintTimer = setTimeout(() => {
            hint.classList.remove('is-done');
            hint.innerHTML = ICON_COPY;
          }, 1500);
        }
        const shown = text.length > 48 ? `${text.slice(0, 48)}…` : text;
        this.showCardMessage(key, `복사됨: ${shown || '(빈 값)'}`, true);
      })
      .catch((err) => {
        console.error('Copy error:', err);
        this.showCardMessage(key, '복사 실패', false);
      });
  }

  /**
   * 현재 속성 보기 모드에 해당하는 행
   * - 기본속성 / 모든속성: 받은 행 그대로 (기본속성 여부는 페이지에서 결정됨)
   * - 값 입력된 속성만: dbValues / dbValue 에 값이 있는 행만
   */
  scopeRows(key) {
    const rows = this.cards[key]?.tableData || [];
    if (this.ui[key].propMode !== 'filled') return rows;
    return rows.filter(row => this.hasValue(row));
  }

  /**
   * 값이 입력된 행: 화면에 보이는 값이 공백이 아니고, 원본 dbValues/dbValue 검사도 통과한 행
   */
  hasValue(row) {
    const values = Array.isArray(row.value) ? row.value : [row.value];
    const shownText = values.some(v => String(v ?? '').trim() !== '');
    return shownText && row.hasValue !== false;
  }

  /**
   * 카드 검색: property / displayName / type / value 에서 부분 일치
   */
  filterRows(rows, filter) {
    if (!filter) return rows;

    return rows.filter(row => {
      const values = Array.isArray(row.value) ? row.value : [row.value];
      return [row.property, row.displayName, row.type, ...values]
        .some(text => String(text ?? '').toLowerCase().includes(filter));
    });
  }

  /**
   * JSON 보기/복사용 데이터
   * 원본이 있으면 AW Inspector 와 같은 구조(props / type / uid)로, 현재 모드·검색에 맞는 속성만 담는다.
   * 원본이 없으면(목업 등) 행 기준 요약을 쓴다.
   */
  buildCardJson(key, rows) {
    const card = this.cards[key];

    if (card?.raw) {
      const names = new Set(rows.map(row => row.property));
      const props = {};
      Object.entries(card.raw.props || {}).forEach(([name, value]) => {
        if (names.has(name)) props[name] = value;
      });
      return { props, type: card.raw.type, uid: card.raw.uid };
    }

    const properties = {};
    rows.forEach(row => {
      properties[row.property] = {
        displayName: row.displayName,
        type: row.type,
        value: row.value
      };
    });
    return {
      selectedObject: card?.selectedObject || null,
      properties
    };
  }

  /**
   * JSON 트리 토글 후 다시 그리기: FullContext 카드와 일반 카드를 구분한다
   */
  refreshJson(key) {
    if (key === FULL_KEY) this.renderFullContext();
    else this.renderCard(key);
  }

  /**
   * FullContext: 페이지의 전체 ctx 를 받아 저장한다 (탭이 열려 있을 때만 호출)
   */
  requestFullContext() {
    const tabId = this.tabId;
    const msg = document.getElementById('fullMsg');

    chrome.runtime.sendMessage({ type: 'GET_FULL_CONTEXT', tabId }, (response) => {
      if (chrome.runtime.lastError) {
        msg.textContent = chrome.runtime.lastError.message;
        return;
      }

      const context = response?.context;
      if (context?.error) {
        msg.textContent = context.error;
        return;
      }

      if (context?.ctx) {
        this.fullContext = context.ctx;
        msg.textContent = '';
      }
      this.renderFullContext();
    });
  }

  /**
   * 검색어(키 이름 부분 일치)에 맞는 ctx 키만 골라낸다
   */
  fullContextData() {
    const keys = Object.keys(this.fullContext || {});
    const filter = this.ui[FULL_KEY].filter;
    const shown = filter ? keys.filter(key => key.toLowerCase().includes(filter)) : keys;
    return { keys, shown, data: Object.fromEntries(shown.map(key => [key, this.fullContext[key]])) };
  }

  renderFullContext() {
    const body = document.getElementById('fullBody');
    const count = document.getElementById('fullCount');

    if (!this.fullContext) {
      const empty = document.createElement('div');
      empty.className = 'card-empty';
      empty.innerHTML = `<span class="card-empty-icon">${ICON_LAYERS}</span><span>불러온 Full Context가 없습니다</span>`;
      body.replaceChildren(empty);
      count.textContent = '';
      return;
    }

    const { keys, shown, data } = this.fullContextData();
    body.replaceChildren(this.buildJsonTree(FULL_KEY, data));
    count.textContent = this.ui[FULL_KEY].filter
      ? `${shown.length} / ${keys.length}개 ctx 키`
      : `${keys.length}개 ctx 키`;
  }

  setupFullContext() {
    document.getElementById('fullFilter').addEventListener('input', (e) => {
      this.ui[FULL_KEY].filter = e.target.value.trim().toLowerCase();
      this.renderFullContext();
    });

    document.getElementById('fullCollapse').addEventListener('click', () => this.setJsonExpandAll(FULL_KEY, false));
    document.getElementById('fullExpand').addEventListener('click', () => this.setJsonExpandAll(FULL_KEY, true));

    document.getElementById('fullCopy').addEventListener('click', () => {
      const msg = document.getElementById('fullMsg');
      if (!this.fullContext) {
        msg.textContent = '복사할 Full Context 없음';
        return;
      }
      navigator.clipboard.writeText(JSON.stringify(this.fullContextData().data, null, 2))
        .then(() => { msg.textContent = '복사 완료!'; })
        .catch(() => { msg.textContent = '복사 실패'; });
    });
  }

  /**
   * JSON 트리 DOM 생성 (접기/펼치기 가능)
   */
  buildJsonTree(key, data) {
    const tree = document.createElement('div');
    tree.className = 'json-tree';
    tree.appendChild(this.createJsonNode(key, data, null, '', 0));
    return tree;
  }

  /**
   * 노드 하나: 객체/배열이면 접기 토글이 붙고, 값이면 한 줄로 표시한다.
   * 접힘 상태는 경로(path) 기준으로 기억하므로 검색·모드 전환 후에도 유지된다.
   * @param {string|null} label 객체 키 (배열 원소는 null)
   */
  createJsonNode(key, value, label, path, depth) {
    const node = document.createElement('div');
    node.className = 'json-node';

    const isObject = value !== null && typeof value === 'object';
    const entries = !isObject ? []
      : Array.isArray(value) ? value.map((v, i) => [String(i), v])
      : Object.entries(value);
    const inline = !isObject || entries.length === 0
      || (Array.isArray(value) && value.every(v => v === null || typeof v !== 'object'));

    const appendLabel = () => {
      if (label === null) return;
      const keySpan = document.createElement('span');
      keySpan.className = 'json-key';
      keySpan.textContent = `"${label}"`;
      node.append(keySpan, document.createTextNode(': '));
    };

    const span = (className, text) => {
      const el = document.createElement('span');
      el.className = className;
      el.textContent = text;
      return el;
    };

    if (inline) {
      if (depth > 0) {
        const spacer = document.createElement('span');
        spacer.className = 'json-spacer';
        node.appendChild(spacer);
      }
      appendLabel();
      const text = JSON.stringify(value) ?? 'undefined';
      const type = value === null ? 'null' : typeof value;
      // 빈 {} · [] 는 강조하지 않고, 내용이 있는 배열·객체 값만 강조한다
      const isEmpty = isObject && entries.length === 0;
      const kind = isEmpty ? 'empty' : ({ string: 'str', number: 'num', boolean: 'bool', null: 'null' }[type] || 'obj');
      node.appendChild(span(`json-val json-${kind}`, text));
      return node;
    }

    const isArray = Array.isArray(value);
    const open = this.isJsonOpen(key, path, depth);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'json-toggle';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.title = open ? '접기' : '펼치기';
    toggle.innerHTML = ICON_CHEVRON;

    const flip = () => {
      const toggled = this.ui[key].jsonToggled;
      if (toggled.has(path)) toggled.delete(path);
      else toggled.add(path);
      this.refreshJson(key);
    };
    toggle.addEventListener('click', flip);
    node.appendChild(toggle);

    appendLabel();
    node.appendChild(span('json-brace', isArray ? '[' : '{'));

    if (!open) {
      const summary = span('json-summary', ` ${entries.length}개 항목 `);
      summary.addEventListener('click', flip);
      node.append(summary, span('json-brace', isArray ? ']' : '}'));
      return node;
    }

    const children = document.createElement('div');
    children.className = 'json-children';
    entries.forEach(([childKey, childValue]) => {
      children.appendChild(this.createJsonNode(
        key,
        childValue,
        isArray ? null : childKey,
        `${path}/${childKey}`,
        depth + 1
      ));
    });
    node.appendChild(children);

    const close = document.createElement('div');
    close.className = 'json-close';
    close.appendChild(span('json-brace', isArray ? ']' : '}'));
    node.appendChild(close);
    return node;
  }

  /**
   * 기본 펼침 규칙 + 사용자가 토글한 경로 반영
   */
  isJsonOpen(key, path, depth) {
    const state = this.ui[key];
    // 기본: 루트({})만 펼치고 1depth 값은 보이되 그 안은 접는다. 전체펼치기면 모두 펼친다.
    const baseOpen = state.jsonExpandAll || depth === 0;
    return baseOpen !== state.jsonToggled.has(path);
  }

  /**
   * 카드의 JSON 트리를 전체 접기/펼치기 (개별 토글 상태는 초기화)
   */
  setJsonExpandAll(key, expanded) {
    const state = this.ui[key];
    state.jsonExpandAll = expanded;
    state.jsonToggled.clear();
    this.refreshJson(key);
  }

  /**
   * 카드 하나를 현재 보기 모드(TABLE/JSON) 그대로 복사
   */
  copyCard(key) {
    const card = this.cards[key];
    const state = this.ui[key];

    if (!card?.selectedObject) {
      this.showCardMessage(key, '복사할 object 없음', false);
      return;
    }

    const rows = this.filterRows(this.scopeRows(key), state.filter);
    let content;

    if (state.viewMode === 'json') {
      content = JSON.stringify(this.buildCardJson(key, rows), null, 2);
    } else {
      const headers = ['Property', 'Display Name', 'Type', 'Value'];
      const body = rows.map(row => [
        row.property,
        row.displayName,
        row.type,
        Array.isArray(row.value) ? row.value.join(' | ') : row.value
      ]);
      content = [headers, ...body].map(line => line.join('\t')).join('\n');
    }

    navigator.clipboard.writeText(content)
      .then(() => this.showCardMessage(key, '복사 완료!', true))
      .catch((err) => {
        console.error('Copy error:', err);
        this.showCardMessage(key, '복사 실패', false);
      });
  }

  showCardMessage(key, text, ok, duration = 1800) {
    const msg = this.els[key]?.msg;
    if (!msg) return;

    msg.textContent = text;
    msg.classList.toggle('is-error', !ok);
    setTimeout(() => {
      if (msg.textContent === text) {
        msg.textContent = '';
        msg.classList.remove('is-error');
      }
    }, duration);
  }

  clearBusyMessages() {
    CARD_DEFS.forEach(def => {
      const msg = this.els[def.key]?.msg;
      if (msg?.dataset.busy) {
        delete msg.dataset.busy;
        msg.textContent = '';
      }
    });
  }

  /**
   * 삭제 확인 대화상자 열기 (기본 포커스는 '취소')
   */
  askDelete(key) {
    const object = this.cards[key]?.selectedObject;
    if (!object?.uid) return;

    // 먼저 dryRun 으로 실제 삭제 대상(마지막 리비전이면 아이템)과 연결 여부를 확인한다
    this.showCardMessage(key, '삭제 대상 확인 중…', true, 15000);

    chrome.runtime.sendMessage(
      { type: 'DELETE_OBJECT', tabId: this.tabId, uid: object.uid, dryRun: true },
      (response) => {
        if (chrome.runtime.lastError) {
          this.showCardMessage(key, '삭제 대상 확인 실패', false, 4000);
          this.showDeleteFailure(chrome.runtime.lastError.message);
          return;
        }

        const result = response?.result;

        if (result?.lastRevision) {
          this.showCardMessage(key, '마지막 독립 리비전', false, 4000);
          this.showLastRevisionNotice(result);
          return;
        }

        if (result?.blocked) {
          this.showCardMessage(key, '참조된 객체가 있어 삭제하지 않음', false, 4000);
          this.showReferencedNotice(result);
          return;
        }

        if (!result?.dryRun) {
          const error = result?.error || response?.context?.error || '알 수 없는 오류';
          this.showCardMessage(key, '삭제 대상 확인 실패', false, 4000);
          this.showDeleteFailure(error);
          return;
        }

        this.showCardMessage(key, '', true, 1);
        this.pendingDelete = { key, uid: object.uid };

        document.getElementById('confirmMessage').textContent = '선택한 객체를 삭제할까요?';
        document.getElementById('confirmTarget').textContent = `(${result.targetType || '?'}) ${result.targetUid}`;
        document.getElementById('confirmBackdrop').hidden = false;
        document.getElementById('confirmCancel').focus();
      }
    );
  }

  closeConfirm() {
    document.getElementById('confirmBackdrop').hidden = true;
    this.pendingDelete = null;
  }

  /**
   * 안내 대화상자 (확인 버튼만)
   */
  showNotice({ title, message, detail = '' }) {
    document.getElementById('noticeTitle').textContent = title;
    document.getElementById('noticeMessage').textContent = message;
    document.getElementById('noticeDetail').textContent = detail;
    document.getElementById('noticeBackdrop').hidden = false;
    document.getElementById('noticeOk').focus();
  }

  closeNotice() {
    document.getElementById('noticeBackdrop').hidden = true;
  }

  /**
   * 삭제 실패 안내. 참조 때문에 실패한 경우 그 이유를 먼저 설명하고, 서버 사유는 아래에 붙인다.
   */
  showDeleteFailure(error) {
    const isReference = /refer|참조|link/i.test(error);

    this.showNotice({
      title: '삭제할 수 없습니다',
      message: isReference
        ? '이 객체는 다른 객체에서 참조되고 있어 삭제할 수 없습니다. 참조하는 객체를 먼저 정리한 뒤 다시 시도해 주세요.'
        : '객체를 삭제하지 못했습니다. 아래 사유를 확인해 주세요.',
      detail: error
    });
  }

  /**
   * 참조 차단 안내: 이 객체를 참조하는 객체 목록을 보여준다 (삭제하지 않음)
   */
  showReferencedNotice(result) {
    const MAX_SHOWN = 30;
    const links = result.linked || [];
    const lines = links.slice(0, MAX_SHOWN).map(link => {
      const relation = link.relation ? `[${link.relation}] ` : '';
      const name = link.name ? `${link.name} ` : '';
      return `• ${relation}(${link.type || '?'}) ${name}${link.uid}`;
    });
    if (links.length > MAX_SHOWN) {
      lines.push(`… 외 ${links.length - MAX_SHOWN}개`);
    }

    this.showNotice({
      title: '삭제할 수 없습니다',
      message: `이 객체는 아래 ${links.length}개 객체에서 참조되고 있어 삭제할 수 없습니다. 참조를 먼저 정리한 뒤 다시 시도해 주세요.`,
      detail: [`대상: (${result.targetType || '?'}) ${result.targetUid}`, '', '참조하는 객체:', ...lines].join('\n')
    });
  }

  /**
   * 마지막 독립 리비전: 단독으로 삭제하지 않고, 아이템을 삭제해야 한다고 안내한다
   */
  showLastRevisionNotice(result) {
    const name = result.itemName ? ` · ${result.itemName}` : '';
    this.showNotice({
      title: '마지막 독립 리비전입니다',
      message: '마지막 리비전은 단독으로 삭제할 수 없습니다. 아이템을 삭제해야 합니다.',
      detail: `아이템: (${result.itemType || 'Item'}) ${result.itemUid}${name}`
    });
  }

  /**
   * 확인 후 실제 삭제 요청 → 성공 시 카드 갱신
   */
  confirmDelete() {
    const target = this.pendingDelete;
    if (!target) return;
    this.closeConfirm();

    this.showCardMessage(target.key, '삭제 중…', true, 15000);

    chrome.runtime.sendMessage(
      { type: 'DELETE_OBJECT', tabId: this.tabId, uid: target.uid },
      (response) => {
        if (chrome.runtime.lastError) {
          this.showCardMessage(target.key, chrome.runtime.lastError.message, false, 4000);
          return;
        }

        if (response?.result?.blocked) {
          this.showCardMessage(target.key, '참조된 객체가 있어 삭제하지 않음', false, 4000);
          this.showReferencedNotice(response.result);
          return;
        }

        if (response?.result?.lastRevision) {
          this.showLastRevisionNotice(response.result);
          return;
        }

        if (response?.result?.deleted) {
          const result = response.result;
          const doneText = `삭제 완료: ${result.targetUid || target.uid}`;
          if (isFindKey(target.key)) {
            // Find 카드는 객체가 사라졌으므로 창을 지우고 하단 상태 줄에 알린다
            this.removeFindCard(target.key);
            this.setFindMessage(doneText);
          } else {
            this.showCardMessage(target.key, doneText, true);
            this.requestContextUpdate();
          }
          return;
        }

        const error = response?.result?.error || response?.context?.error || '알 수 없는 오류';
        this.showCardMessage(target.key, '삭제 실패', false, 4000);
        this.showDeleteFailure(error);
      }
    );
  }

  /**
   * Type별 색상 반환
   */
  getTypeColor(type) {
    const colorMap = {
      'META': '#56b6c2',
      'String': '#98c379',
      'Char': '#98c379',
      'Note': '#98c379',
      'Date': '#61afef',
      'Integer': '#c678dd',
      'Short': '#c678dd',
      'Double': '#c678dd',
      'Float': '#c678dd',
      'Boolean': '#e5c07b',
      'Relation': '#d19a66',
      'TypedRelation': '#d19a66',
      'Array': '#d19a66',
      'TypedRef': '#e06c75',
      'UntypedRef': '#e06c75',
      'ExternalRef': '#e06c75'
    };
    return colorMap[type.replace('[]', '')] || '#abb2bf';
  }

  /**
   * Context Viewer 도구줄(재정렬): 평소에는 접혀 있고, 갈매기 버튼으로 펼친다
   */
  toggleToolbar(barId, btnId) {
    const bar = document.getElementById(barId);
    const btn = document.getElementById(btnId);
    if (!bar || !btn) return;
    const open = !bar.classList.contains('is-open');
    bar.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.title = open ? '접기' : '펼치기';
  }

  /**
   * 결과 표 열 너비: 헤더 칸 오른쪽 경계를 끌어 그 열의 너비를 줄이거나 늘린다 (최소 40px)
   */
  setupFindColumns() {
    const table = document.querySelector('#find-object .find-table');
    const thead = table?.querySelector('.find-thead');
    if (!table || !thead) return;

    this.bindColumnGrips(
      thead,
      (index) => this.measureColumn(thead, table.querySelectorAll('.find-row'), index),
      (widths) => this.applyFindColumnWidths(table, widths),
      { fillLast: true }
    );
  }

  /**
   * 열 경계 손잡이(공통): 헤더 칸 오른쪽 경계를 끌면 그 열 너비가 바뀌고, 더블클릭하면 내용에 맞춘다.
   * @param {HTMLElement} headRow 헤더 칸을 자식으로 가진 요소 (자식 순서 = 열 순서)
   * @param {(index:number)=>number} measure 열의 자연 너비(px): 말줄임 없이 다 보일 때의 너비
   * @param {(widths:number[])=>void} apply 열 너비(px 배열)를 표에 적용
   */
  bindColumnGrips(headRow, measure, apply, options = {}) {
    const COL_MIN = 40;
    const snapshot = () => [...headRow.children].map(c => c.getBoundingClientRect().width);

    [...headRow.children].forEach((cell, index) => {
      const label = document.createElement('span');
      label.className = 'th-label';
      label.textContent = cell.textContent;

      // fillLast: 마지막 열은 손잡이 없이 남은 가로 공간을 모두 차지한다
      if (options.fillLast && index === headRow.children.length - 1) {
        cell.replaceChildren(label);
        return;
      }

      const grip = document.createElement('i');
      grip.className = 'col-grip';
      grip.title = '드래그: 열 너비 조절 · 더블클릭: 내용에 맞춤';
      cell.replaceChildren(label, grip);

      grip.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        // 드래그 시작 시점의 모든 열 너비를 px 로 고정한 뒤 이 열만 바꾼다
        const widths = snapshot();
        const startX = event.clientX;
        const startWidth = widths[index];

        const move = (e) => {
          widths[index] = Math.max(COL_MIN, startWidth + (e.clientX - startX));
          apply(widths);
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          grip.classList.remove('is-drag');
        };

        grip.classList.add('is-drag');
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });

      // 더블클릭: 이 열에서 가장 긴 내용이 잘리지 않는 너비로 맞춘다
      grip.addEventListener('dblclick', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const widths = snapshot();
        widths[index] = Math.max(COL_MIN, Math.ceil(measure(index)) + 4);
        apply(widths);
      });
    });
  }

  /**
   * 열의 자연 너비: 헤더 칸과 모든 행의 해당 칸 중 가장 넓은 값 (잘리지 않을 때의 너비)
   */
  measureColumn(headRow, bodyRows, index) {
    const cells = [];
    const head = headRow.children[index];
    if (head) cells.push(head);
    bodyRows.forEach(row => {
      const cell = row.children[index];
      if (cell) cells.push(cell);
    });
    return cells.reduce((max, el) => Math.max(max, this.measureNaturalWidth(el)), 0);
  }

  /**
   * 속성 카드 표의 열 너비 적용. 한 번이라도 조절하면 고정 레이아웃(말줄임)으로 바뀌고, 표 너비는 열 합계가 된다.
   * 너비는 카드별로 기억해 두었다가 표를 다시 그릴 때도 그대로 쓴다.
   */
  applyCardColumnWidths(key, table, widths) {
    if (this.ui[key]) this.ui[key].colWidths = widths.slice();
    table.classList.add('is-fixed');

    // 마지막 열(Value)은 너비를 지정하지 않아 남은 공간을 모두 쓴다. 최소 180px는 표 전체 너비로 보장한다.
    const cols = [...table.querySelectorAll('colgroup col')];
    const last = cols.length - 1;
    const LAST_MIN = 180;
    let fixedSum = 0;
    cols.forEach((col, i) => {
      if (i === last) {
        col.style.width = '';
        return;
      }
      col.style.width = `${Math.round(widths[i])}px`;
      fixedSum += Math.round(widths[i]);
    });
    table.style.width = `max(100%, ${fixedSum + LAST_MIN}px)`;
  }

  /**
   * 열 너비(px 배열)를 표에 적용한다. 열 전체 너비도 함께 넣어 넘치면 가로 스크롤이 생기게 한다.
   * 칸 사이 간격 16px × (열 수 - 1) + 좌우 여백 28px (헤더·행 공통)
   */
  applyFindColumnWidths(table, widths) {
    // 마지막 열(상태)은 손잡이 없이 남은 가로 공간을 모두 차지한다 (최소 56px)
    const LAST_MIN = 56;
    const last = widths.length - 1;
    const fixed = widths.slice(0, last);
    const cols = [...fixed.map(w => `${Math.round(w)}px`), `minmax(${LAST_MIN}px, 1fr)`];
    table.style.setProperty('--find-cols', cols.join(' '));
    const total = fixed.reduce((sum, w) => sum + w, 0) + LAST_MIN + last * 16 + 28;
    table.style.setProperty('--find-total', `${Math.round(total)}px`);
  }

  /**
   * 말줄임 없이 한 줄로 펼쳤을 때의 너비를 잰다 (복제본을 잠깐 붙였다가 지운다)
   */
  measureNaturalWidth(el) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.col-grip').forEach(node => node.remove());
    clone.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;width:auto;max-width:none;min-width:0;overflow:visible;white-space:nowrap;text-overflow:clip;';
    clone.querySelectorAll('*').forEach(node => {
      node.style.maxWidth = 'none';
      node.style.width = 'auto';
      node.style.overflow = 'visible';
      node.style.textOverflow = 'clip';
    });

    el.parentElement.append(clone);
    const width = clone.getBoundingClientRect().width;
    clone.remove();
    return width;
  }

  /**
   * Find 결과 표와 고정 영역 사이 구분선을 드래그해 표의 너비를 바꾼다
   */
  setupFindSplitter() {
    const splitter = document.getElementById('findSplitter');
    const table = document.querySelector('#find-object .find-table');
    const stage = document.querySelector('#find-object .find-stage');
    if (!splitter || !table || !stage) return;

    const TABLE_MIN = 320;
    const PIN_MIN = 240;

    splitter.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = table.getBoundingClientRect().width;

      const move = (e) => {
        const max = stage.clientWidth - splitter.offsetWidth - PIN_MIN;
        const width = Math.max(TABLE_MIN, Math.min(startWidth + (e.clientX - startX), max));
        table.style.width = `${width}px`;
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        splitter.classList.remove('is-drag');
      };

      splitter.classList.add('is-drag');
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  switchTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.remove('active');
    });
    document.querySelectorAll('.tab-pane').forEach(pane => {
      pane.classList.remove('active');
    });

    document.querySelector(`[data-tab="${tabName}"]`)?.classList.add('active');
    document.getElementById(tabName)?.classList.add('active');
  }

  applyTheme(theme) {
    const root = document.documentElement;

    if (theme === 'light') {
      root.style.colorScheme = 'light';
      root.classList.add('light-mode');
      root.classList.remove('dark-mode');
      document.getElementById('themeToggle').innerHTML = ICON_SUN;
    } else {
      root.style.colorScheme = 'dark';
      root.classList.add('dark-mode');
      root.classList.remove('light-mode');
      document.getElementById('themeToggle').innerHTML = ICON_MOON;
    }

    Storage.setTheme(theme);
  }

  toggleTheme() {
    const root = document.documentElement;
    const isDark = root.classList.contains('dark-mode');
    this.applyTheme(isDark ? 'light' : 'dark');
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}

new ContextObserverPanel();
