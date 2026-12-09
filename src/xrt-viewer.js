/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - XRT Viewer 탭
 * 현재 페이지의 XRT 를 읽어 보여 주고, 수정한 값을 서버에 저장한다.
 *  - 보기: 줄 번호, 태그·속성 색상, 태그 단위 접기/펼치기 (읽기 전용)
 *  - 편집: 같은 색상 표시 위에 입력 영역을 겹쳐 수정한다 (접기는 보기에서만 쓴다)
 *  - 문자열이면 XML 로 보고, 객체면 JSON 으로 보여 준다
 */

// ───── XML 색상 표시 ─────

const esc = (s) => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

// 공백(스페이스)은 · 으로 보여 준다 (글자 폭이 같아 줄 맞춤은 그대로다)
const escVisible = (s) => esc(s).replace(/ /g, '<span class="xt-sp">·</span>');

const span = (cls, s) => `<span class="${cls}">${escVisible(s)}</span>`;

/** 태그 한 개(또는 여러 줄 태그의 한 조각)를 이름·속성·값 색으로 나눈다 */
function renderTag(s) {
  const re = /"[^"]*"|'[^']*'|[^\s"'=<>\/?]+|[\s\S]/g;
  const nameLike = /^[^\s"'=<>\/?]+$/;
  let out = '';
  let nameSeen = false;
  let m;
  while ((m = re.exec(s)) !== null) {
    const c = m[0];
    if (c[0] === '"' || c[0] === "'") {
      out += span('xt-val', c);
    } else if (nameLike.test(c)) {
      if (!nameSeen) { out += span('xt-tag', c); nameSeen = true; }
      else out += span('xt-attr', c);
    } else if ('<>/?='.includes(c)) {
      out += span('xt-p', c);
    } else {
      out += escVisible(c);
    }
  }
  return out;
}

function renderPiece(type, piece) {
  if (!piece) return '';
  switch (type) {
    case 'tag': return renderTag(piece);
    case 'comment': return span('xt-cmt', piece);
    case 'pi':
    case 'decl':
    case 'cdata': return span('xt-pi', piece);
    default: return span('xt-txt', piece);
  }
}

/** 텍스트를 XML 조각(텍스트·태그·주석·처리명령)으로 나눈다. 태그에는 여는/닫는/빈 태그 구분과 이름을 붙인다 */
function tokenizeXml(text) {
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</g;
  const tokens = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const s = m[0];
    if (s.startsWith('<!--')) tokens.push({ type: 'comment', text: s });
    else if (s.startsWith('<?')) tokens.push({ type: 'pi', text: s });
    else if (s.startsWith('<![CDATA[')) tokens.push({ type: 'cdata', text: s });
    else if (s.startsWith('<!')) tokens.push({ type: 'decl', text: s });
    else if (s.startsWith('<') && s.length > 1) {
      const closing = s.startsWith('</');
      const selfClosing = /\/\s*>$/.test(s);
      const name = (s.match(/^<\/?\s*([^\s/>]+)/) || [])[1] || '';
      const kind = closing ? 'close' : (selfClosing ? 'self' : 'open');
      tokens.push({ type: 'tag', text: s, kind, name });
    } else {
      tokens.push({ type: 'text', text: s });
    }
  }
  return tokens;
}

/** 토큰을 줄 단위 HTML 로 바꾼다 (여러 줄에 걸친 토큰은 줄마다 따로 색을 입힌다) */
function linesHtml(tokens) {
  const lines = [''];
  for (const token of tokens) {
    token.text.split('\n').forEach((piece, i) => {
      if (i > 0) lines.push('');
      lines[lines.length - 1] += renderPiece(token.type, piece);
    });
  }
  return lines;
}

/**
 * 접을 수 있는 범위를 찾는다: 여는 태그가 끝난 줄 → 닫는 태그가 시작하는 줄
 * 반환: Map(시작줄 → 끝줄). 시작줄 다음부터 끝줄 직전까지가 접힌다.
 */
function foldRanges(tokens) {
  const ranges = new Map();
  const stack = [];
  let line = 0;
  for (const token of tokens) {
    const startLine = line;
    line += (token.text.match(/\n/g) || []).length;
    if (token.type !== 'tag') continue;

    if (token.kind === 'open') {
      stack.push({ name: token.name, line: startLine });
    } else if (token.kind === 'close') {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name !== token.name) continue;
        const opened = stack[i];
        stack.length = i;
        if (startLine > opened.line && !ranges.has(opened.line)) ranges.set(opened.line, startLine);
        break;
      }
    }
  }
  return ranges;
}

const normalize = (text) => String(text ?? '').replace(/\r\n?/g, '\n');

const LINE_DIFF_LIMIT = 2000000; // 줄 비교 표 크기 상한 (넘으면 중간 구간 전체를 수정으로 본다)

/**
 * 원본과 편집본을 줄 단위로 비교해 편집본의 줄마다 표시를 돌려준다.
 * 'changed': 추가되거나 고쳐진 줄, 'deleted': 바로 위에서 원본 줄이 지워진 줄, '': 그대로
 */
function markChangedLines(oldText, newText) {
  const a = oldText.split('\n');
  const b = newText.split('\n');
  const marks = new Array(b.length).fill('');

  // 앞뒤로 같은 줄은 먼저 걷어내고, 가운데만 LCS 로 비교한다
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;

  const midA = a.slice(p, a.length - s);
  const midB = b.slice(p, b.length - s);
  const n = midA.length;
  const m = midB.length;
  if (n === 0 && m === 0) return marks;

  if (n * m > LINE_DIFF_LIMIT) {
    for (let j = 0; j < m; j++) marks[p + j] = 'changed';
    return marks;
  }

  // dp[i][j] = midA[i..] 와 midB[j..] 의 최장 공통 줄 수
  const dp = [];
  for (let i = 0; i <= n; i++) dp.push(new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  // 앞에서부터 따라가며 편집본에만 있는 줄(추가·수정)과 원본에만 있던 줄(삭제)을 구분한다
  // 같은 구간(같은 줄이 나오기 전까지)에 추가·수정이 있었으면 삭제 표시는 생략한다 (주황으로 충분)
  let i = 0;
  let j = 0;
  let pendingDelete = false;
  let hunkChanged = false;
  while (i < n || j < m) {
    if (i < n && j < m && midA[i] === midB[j]) {
      if (pendingDelete && !hunkChanged && !marks[p + j]) marks[p + j] = 'deleted';
      pendingDelete = false;
      hunkChanged = false;
      i++;
      j++;
    } else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) {
      marks[p + j] = 'changed';
      hunkChanged = true;
      j++;
    } else {
      pendingDelete = true;
      i++;
    }
  }

  // 삭제된 줄이 맨 끝에 있었으면 뒤쪽 그대로인 첫 줄이나 마지막 줄에 표시한다
  if (pendingDelete && !hunkChanged) {
    const target = Math.min(p + m, b.length - 1);
    if (target >= 0 && !marks[target]) marks[target] = 'deleted';
  }
  return marks;
}

// ───── XRT Viewer 탭 ─────

class XrtViewer {
  constructor(tabId) {
    this.tabId = tabId;
    this.original = '';     // 마지막으로 불러오거나 적용한 원본 텍스트
    this.objectName = '';   // 불러온 XRT 의 선택 객체 이름 (뱃지 옆 파일명)
    this.mode = 'empty';    // 'xml' | 'json' | 'text' | 'empty' (내용 형식)
    this.viewMode = 'view'; // 'view' (보기·접기) | 'edit' (편집)
    this.collapsed = new Set(); // 접힌 태그의 시작 줄 번호
    this.busy = false;
    this.undoStack = [];    // 되돌리기 기록 ({value, start, end})
    this.redoStack = [];    // 다시 실행 기록
    this.current = { value: '', start: 0, end: 0 }; // 마지막으로 기록한 편집 상태
    this.lastInputAt = 0;   // 마지막 입력 시각 (짧은 간격의 입력은 한 번에 되돌린다)
    this.saveable = false;  // SOA 로 읽은 XRT 만 서버에 저장할 수 있다
    this.info = null;       // 정보 박스에 보여 줄 XRT 정보 (불러오기 때 채운다)
  }

  init() {
    this.el = {
      load: document.getElementById('xrtLoad'),
      revert: document.getElementById('xrtRevert'),
      validate: document.getElementById('xrtValidate'),
      copy: document.getElementById('xrtCopy'),
      save: document.getElementById('xrtSave'),
      datasetInput: document.getElementById('xrtDatasetInput'),
      candidates: document.getElementById('xrtCandidates'),
      infoBtn: document.getElementById('xrtInfo'),
      infoBox: document.getElementById('xrtInfoBox'),
      infoMain: document.getElementById('xrtInfoMain'),
      infoCtx: document.getElementById('xrtInfoCtx'),
      splitter: document.getElementById('xrtSplitter'),
      searchBox: document.getElementById('xrtSearchBox'),
      searchToggle: document.getElementById('xrtSearchToggle'),
      search: document.getElementById('xrtSearch'),
      editor: document.getElementById('xrtEditor'),
      kind: document.getElementById('xrtKind'),
      name: document.getElementById('xrtName'),
      dirty: document.getElementById('xrtDirty'),
      msg: document.getElementById('xrtMsg'),
      code: document.getElementById('xrtCode'),
      view: document.getElementById('xrtView'),
      gutter: document.getElementById('xrtGutter'),
      hl: document.getElementById('xrtHl'),
      segBtns: document.querySelectorAll('.xrt-seg-btn'),
      tab: document.querySelector('.tab-btn[data-tab="xrt-viewer"]')
    };
    if (!this.el.editor) return;

    this.el.load.addEventListener('click', () => this.load());
    this.el.revert.addEventListener('click', () => this.revert());
    this.el.validate.addEventListener('click', () => this.validateAndReport());
    this.el.copy.addEventListener('click', () => this.copy());
    this.el.save.addEventListener('click', () => this.save());
    this.el.search.addEventListener('click', () => this.search());
    this.el.searchToggle.addEventListener('click', () => this.toggleSearchBox());
    this.el.infoBtn.addEventListener('click', () => this.toggleInfo());
    this.initSplitter();
    this.el.datasetInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) this.search();
    });
    this.el.editor.addEventListener('input', () => {
      this.recordEdit();
      this.updateDirty();
    });

    // Ctrl+Z 되돌리기, Ctrl+Y / Ctrl+Shift+Z 다시 실행 (한글 입력 중에는 무시한다)
    this.el.editor.addEventListener('keydown', (event) => {
      if (event.isComposing || !(event.ctrlKey || event.metaKey)) return;
      if (event.code === 'KeyZ' && !event.shiftKey) {
        event.preventDefault();
        this.undo();
      } else if (event.code === 'KeyY' || (event.code === 'KeyZ' && event.shiftKey)) {
        event.preventDefault();
        this.redo();
      }
    });

    // 편집 영역: 색상 표시·줄 번호와 스크롤을 맞춘다
    this.el.editor.addEventListener('scroll', () => this.syncScroll());

    // Tab 키는 포커스를 옮기지 않고 들여쓰기 두 칸을 넣는다
    this.el.editor.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      const { selectionStart: start, selectionEnd: end, value } = this.el.editor;
      this.el.editor.value = `${value.slice(0, start)}  ${value.slice(end)}`;
      this.el.editor.selectionStart = this.el.editor.selectionEnd = start + 2;
      this.recordEdit(true);
      this.updateDirty();
    });

    // 보기 모드: 태그 접기/펼치기 (줄 앞 화살표)
    this.el.view.addEventListener('click', (event) => {
      const button = event.target.closest('.xrt-fold');
      if (!button) return;
      const line = Number(button.dataset.line);
      if (this.collapsed.has(line)) this.collapsed.delete(line);
      else this.collapsed.add(line);
      this.renderView();
    });

    this.el.segBtns.forEach((btn) => {
      btn.addEventListener('click', () => this.setViewMode(btn.dataset.mode));
    });

    // XRT Viewer 탭을 누를 때마다 페이지에서 다시 읽는다 (수정 중이면 먼저 확인)
    this.el.tab?.addEventListener('click', () => {
      if (!this.isDirty()) this.load();
    });

    this.render();
    this.setViewMode('view');
  }

  /* ───── 읽기 ───── */

  /**
   * XRT 를 읽는다. datasetName 이 있으면 그 이름의 데이터셋 XRT 를 검색해서 읽고, 없으면 현재 페이지의 XRT 를 읽는다.
   */
  load(datasetName = '') {
    if (this.busy) return;
    if (this.isDirty() && !confirm('수정한 내용이 사라집니다. 불러올까요?')) return;

    this.setBusy(true);
    this.setMessage(datasetName ? `데이터셋 ${datasetName} 을(를) 검색하는 중…` : '페이지에서 XRT 를 읽는 중…');

    chrome.runtime.sendMessage({ type: 'GET_XRT', tabId: this.tabId, datasetName }, (response) => {
      this.setBusy(false);

      if (chrome.runtime.lastError) {
        this.setMessage(chrome.runtime.lastError.message, true);
        return;
      }

      const result = response?.xrt;
      if (result?.error) {
        this.setMessage(result.error, true);
        return;
      }

      const value = result?.value;
      if (value === null || value === undefined) {
        this.showEmpty('페이지 ctx 에 xrt 가 없습니다');
        return;
      }

      const text = normalize(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
      this.mode = typeof value === 'string' ? (/^\s*</.test(value) ? 'xml' : 'text') : 'json';
      this.original = text;
      this.objectName = typeof result.name === 'string' ? result.name.trim() : '';
      this.saveable = result.saveable === true;
      this.collapsed.clear();
      this.el.editor.value = text;
      this.resetHistory();
      this.render();
      this.refreshCode();
      this.setMessage(`불러오기 완료 · ${text.length.toLocaleString()}자${result.warning ? ` · ${result.warning}` : ''}`, !!result.warning && result.source !== 'soa');
      // 불러오기가 성공하면 정보 버튼을 보여 준다 (새 내용이므로 열려 있던 정보 박스는 닫는다)
      this.info = result.info || null;
      this.el.infoBtn.hidden = false;
      this.closeInfo();
    });
  }

  /* ───── 편집 ───── */

  /* ───── 되돌리기 · 다시 실행 ───── */

  snapshot() {
    const { value, selectionStart, selectionEnd } = this.el.editor;
    return { value, start: selectionStart, end: selectionEnd };
  }

  /** 불러오기로 새 내용이 들어오면 기록을 비운다 */
  resetHistory() {
    this.undoStack = [];
    this.redoStack = [];
    this.current = this.snapshot();
    this.lastInputAt = 0;
  }

  /**
   * 내용이 바뀐 뒤에 부른다. 짧은 간격의 입력(0.8초 이내)은 한 번에 되돌리도록 묶는다.
   * force 가 true 면 묶지 않고 바로 기록한다 (Tab, 원본으로 되돌리기).
   */
  recordEdit(force = false) {
    const now = Date.now();
    const coalesce = !force && now - this.lastInputAt < 800;
    if (!coalesce) {
      this.undoStack.push(this.current);
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
    this.current = this.snapshot();
    this.lastInputAt = force ? 0 : now;
  }

  undo() {
    if (this.undoStack.length === 0) {
      this.setMessage('되돌릴 내용이 없습니다');
      return;
    }
    this.redoStack.push(this.snapshot());
    this.restore(this.undoStack.pop());
  }

  redo() {
    if (this.redoStack.length === 0) {
      this.setMessage('다시 실행할 내용이 없습니다');
      return;
    }
    this.undoStack.push(this.snapshot());
    this.restore(this.redoStack.pop());
  }

  restore(snap) {
    const editor = this.el.editor;
    editor.value = snap.value;
    editor.selectionStart = snap.start;
    editor.selectionEnd = snap.end;
    this.current = this.snapshot();
    this.lastInputAt = 0;
    this.updateDirty();
  }

  /* ───── 정보 화면: stylesheet 원본 XML(왼쪽) · schema 정보(오른쪽) ───── */

  /** 정보 버튼: 불러온 XRT 의 Name·UID·Context 를 정보 박스에 보여 준다 (다시 누르면 닫는다) */
  toggleInfo() {
    if (!this.el.infoBox.hidden) {
      this.closeInfo();
      return;
    }
    if (!this.info) {
      this.setMessage('정보가 없습니다. 다시 불러오세요', true);
      return;
    }
    this.renderInfo(this.info);
    this.el.infoBox.hidden = false;
    this.el.splitter.hidden = false;
    this.el.infoBtn.classList.add('is-active');
    this.el.infoBtn.setAttribute('aria-pressed', 'true');
  }

  closeInfo() {
    if (!this.el?.infoBox) return;
    this.el.infoBox.hidden = true;
    this.el.splitter.hidden = true;
    this.el.infoBtn.classList.remove('is-active');
    this.el.infoBtn.setAttribute('aria-pressed', 'false');
  }

  /** 정보 박스: XRT Info 와 Stylesheet Context 두 섹션을 채운다 */
  renderInfo(info) {
    const fill = (dl, pairs) => {
      dl.replaceChildren();
      for (const [key, value] of pairs) {
        const dt = document.createElement('dt');
        dt.textContent = key;
        const dd = document.createElement('dd');
        dd.textContent = value || '-';
        dl.append(dt, dd);
      }
    };

    fill(this.el.infoMain, [
      ['Name', info.name],
      ['UID', info.uid],
      ['Object Type', info.objectType],
      ['Location', info.location]
    ]);
    fill(this.el.infoCtx, [
      ['Client', info.client],
      ['Type', info.type],
      ['Location', info.stylesheetLocation],
      ['Sublocation', info.sublocation],
      ['XRT Type', info.xrtType]
    ]);
  }

  /** 가운데 splitter 를 드래그해 정보 박스 너비를 바꾼다. 더블클릭하면 기본 3:1 로 되돌린다 */
  initSplitter() {
    const splitter = this.el.splitter;
    const info = this.el.infoBox;
    const split = document.getElementById('xrtSplit');
    const MIN_WIDTH = 160;
    if (!splitter || !info || !split) return;

    splitter.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      splitter.setPointerCapture(event.pointerId);
      splitter.classList.add('is-drag');

      const move = (e) => {
        const rect = split.getBoundingClientRect();
        const max = rect.width - MIN_WIDTH - 6;
        const width = Math.min(Math.max(rect.right - e.clientX - 3, MIN_WIDTH), max);
        info.style.flex = `0 0 ${Math.round(width)}px`;
      };
      const up = () => {
        splitter.classList.remove('is-drag');
        splitter.removeEventListener('pointermove', move);
        splitter.removeEventListener('pointerup', up);
        splitter.removeEventListener('pointercancel', up);
      };
      splitter.addEventListener('pointermove', move);
      splitter.addEventListener('pointerup', up);
      splitter.addEventListener('pointercancel', up);
    });

    splitter.addEventListener('dblclick', () => {
      info.style.flex = '';
    });
  }

  /* ───── 선택 객체의 요약 XML 자동 표시 (읽기 전용) ───── */

  /** panel.js 가 선택 객체가 바뀔 때 부른다. XRT 탭이 열려 있을 때만 가져온다 */
  onSelectionChanged(uid) {
    if (!this.el || uid === this.summaryUid) return;
    this.summaryUid = uid;
    if (!uid) return;
    if (!document.getElementById('xrt-viewer')?.classList.contains('active')) return;
    if (this.isDirty()) {
      this.setMessage('수정 중이라 선택 객체의 요약 XML 로 바꾸지 않았습니다', true);
      return;
    }
    this.loadSummary(uid);
  }

  /** 선택 객체의 SUMMARY stylesheet XML 을 편집 영역에 보여 준다. 저장은 하지 않는다 (읽기 전용) */
  loadSummary(uid) {
    if (this.busy) return;

    this.setBusy(true);
    this.setMessage('선택 객체의 요약 XML 을 가져오는 중…');
    chrome.runtime.sendMessage({ type: 'GET_SUMMARY_XML', tabId: this.tabId }, (response) => {
      this.setBusy(false);

      if (chrome.runtime.lastError) {
        this.setMessage(chrome.runtime.lastError.message, true);
        return;
      }
      const result = response?.xrt;
      if (result?.error) {
        this.setMessage(result.error, true);
        return;
      }
      // 가져오는 사이에 선택이 바뀌었으면 결과를 버린다
      if (result?.uid !== uid) return;

      const text = normalize(result.xml || '');
      if (!text.trim()) {
        this.showEmpty('이 객체에 적용된 요약 XML 이 없습니다');
        return;
      }

      this.mode = /^\s*</.test(text) ? 'xml' : 'text';
      this.original = text;
      this.objectName = result.name || '';   // 뱃지 옆 스타일시트 이름
      this.saveable = false;                 // 요약 XML 은 저장 대상이 아니다
      this.info = result.info || null;
      this.el.infoBtn.hidden = !this.info;
      this.closeInfo();
      this.collapsed.clear();
      this.el.editor.value = text;
      this.resetHistory();
      this.render();
      this.refreshCode();
      this.setMessage(`요약 XML · ${text.length.toLocaleString()}자 (읽기 전용)`);
    });
  }

  /** 검색 버튼: 누르면 검색창이 나오고 버튼이 눌린 상태가 된다. 다시 누르면 검색창과 결과를 숨긴다 */
  toggleSearchBox() {
    const open = this.el.searchBox.hidden;
    this.el.searchBox.hidden = !open;
    this.el.searchToggle.classList.toggle('is-active', open);
    this.el.searchToggle.setAttribute('aria-pressed', String(open));
    if (open) {
      this.el.datasetInput.focus();
    } else {
      // 닫으면 입력값, 결과 목록, 검색 관련 안내 문구를 모두 지운다
      this.el.datasetInput.value = '';
      this.el.candidates.hidden = true;
      this.el.candidates.replaceChildren();
      if (/검색/.test(this.el.msg.textContent)) this.setMessage('');
    }
  }

  /** 입력한 이름으로 XRT 스타일시트를 검색한다 */
  search() {
    const keyword = this.el.datasetInput.value.trim();
    if (!keyword) {
      this.setMessage('스타일시트 이름을 입력하세요', true);
      return;
    }
    if (this.busy) return;

    this.setBusy(true);
    this.setMessage(`"${keyword}" 을(를) 검색하는 중…`);
    this.el.candidates.hidden = true;

    chrome.runtime.sendMessage({ type: 'SEARCH_XRT', tabId: this.tabId, keyword }, (response) => {
      this.setBusy(false);

      if (chrome.runtime.lastError) {
        this.setMessage(chrome.runtime.lastError.message, true);
        return;
      }
      const result = response?.xrt;
      if (result?.error) {
        this.setMessage(result.error, true);
        return;
      }

      const list = result?.candidates || [];
      if (list.length === 0) {
        this.setMessage('검색 결과가 없습니다', true);
      } else if (list.length === 1) {
        this.load(list[0].name);
      } else {
        this.showCandidates(list);
      }
    });
  }

  /** 검색 결과가 여러 개면 이름 버튼으로 보여 주고, 고르면 그 XRT 를 불러온다 */
  showCandidates(list) {
    const box = this.el.candidates;
    box.replaceChildren();
    for (const item of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'xrt-cand';
      btn.textContent = item.name;
      btn.title = item.name;
      btn.addEventListener('click', () => {
        box.hidden = true;
        this.load(item.name);
      });
      box.appendChild(btn);
    }
    box.hidden = false;
    this.setMessage(`검색 결과 ${list.length}개 · 불러올 항목을 고르세요`);
  }

  /** 편집한 XRT 를 saveXRT2 로 서버에 저장한다 (확인 후, 형식 검사를 먼저 한다) */
  save() {
    if (this.busy || !this.saveable) return;
    const text = this.el.editor.value;
    if (!text.trim()) {
      this.setMessage('저장할 내용이 없습니다', true);
      return;
    }
    if (this.mode === 'xml' || this.mode === 'json') {
      const check = this.validate(text);
      if (!check.ok) {
        this.setMessage(`저장 전 형식 오류: ${check.message}`, true);
        return;
      }
    }
    if (!confirm('편집한 XRT 를 서버에 저장합니다. 계속할까요?')) return;

    this.setBusy(true);
    this.setMessage('서버에 저장하는 중…');
    chrome.runtime.sendMessage({ type: 'SAVE_XRT', tabId: this.tabId, value: text }, (response) => {
      this.setBusy(false);

      if (chrome.runtime.lastError) {
        this.setMessage(chrome.runtime.lastError.message, true);
        return;
      }
      const result = response?.xrt;
      if (result?.error) {
        this.setMessage(result.error, true);
        return;
      }

      // 저장 성공: 저장한 내용을 새 원본으로 본다 (수정 표시 해제)
      this.original = text;
      this.render();
      this.refreshCode();
      this.setMessage('서버에 저장했습니다');
    });
  }

  revert() {
    this.el.editor.value = this.original;
    this.recordEdit(true);
    this.updateDirty();
    this.setMessage('원본으로 되돌렸습니다');
  }

  copy() {
    const text = this.el.editor.value;
    if (!text) {
      this.setMessage('복사할 내용이 없습니다', true);
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => this.setMessage('클립보드에 복사했습니다'),
      () => this.setMessage('복사하지 못했습니다', true)
    );
  }

  /**
   * 형식 검사: XML 은 파서 오류를, JSON 은 JSON.parse 결과를 본다.
   * @returns {{ok: boolean, message: string}}
   */
  validate(text = this.el.editor.value) {
    if (!text.trim()) return { ok: false, message: '내용이 비어 있습니다' };

    if (this.mode === 'json') {
      try {
        JSON.parse(text);
        return { ok: true, message: 'JSON 형식이 올바릅니다' };
      } catch (error) {
        return { ok: false, message: `JSON 오류: ${error.message}` };
      }
    }

    if (this.mode === 'xml') {
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      const parserError = doc.querySelector('parsererror');
      if (parserError) {
        return { ok: false, message: `XML 오류: ${parserError.textContent.split('\n')[0].trim()}` };
      }
      return { ok: true, message: 'XML 형식이 올바릅니다' };
    }

    return { ok: true, message: '텍스트 형식입니다 (검사 대상 아님)' };
  }

  validateAndReport() {
    const result = this.validate();
    this.setMessage(result.message, !result.ok);
    return result.ok;
  }

  /* ───── 보기 · 편집 전환 ───── */

  setViewMode(mode) {
    this.viewMode = mode;
    this.el.code.classList.toggle('is-view', mode === 'view');
    this.el.code.classList.toggle('is-edit', mode === 'edit');
    this.el.segBtns.forEach((btn) => {
      const on = btn.dataset.mode === mode;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    this.refreshCode();
  }

  /** 현재 모드에 맞게 색상 표시를 다시 그린다 */
  refreshCode() {
    if (!this.el?.code) return;
    if (this.viewMode === 'edit') this.paintEdit();
    else this.renderView();
  }

  /** 보기: 줄 번호 · 접기 화살표 · 색상 표시 (접힌 태그 안쪽 줄은 숨긴다) */
  renderView() {
    const text = normalize(this.el.editor.value);
    const tokens = tokenizeXml(text);
    const lines = linesHtml(tokens);
    const folds = foldRanges(tokens);

    const hidden = new Set();
    for (const [start, end] of folds) {
      if (!this.collapsed.has(start)) continue;
      for (let i = start + 1; i < end; i++) hidden.add(i);
    }

    let html = '';
    lines.forEach((code, i) => {
      if (hidden.has(i)) return;
      const foldable = folds.has(i);
      const collapsed = foldable && this.collapsed.has(i);
      const toggle = foldable
        ? `<button type="button" class="xrt-fold" data-line="${i}" aria-expanded="${!collapsed}" title="${collapsed ? '펼치기' : '접기'}">${collapsed ? '▸' : '▾'}</button>`
        : '<span class="xrt-fold-gap"></span>';
      const ellipsis = collapsed ? '<span class="xrt-ellipsis">…</span>' : '';
      html += `<div class="xrt-row${collapsed ? ' is-collapsed' : ''}"><span class="xrt-ln">${i + 1}</span>${toggle}<span class="xrt-code-line">${code || ' '}${ellipsis}</span></div>`;
    });

    this.el.view.innerHTML = html;
  }

  /** 편집: 색상 표시 레이어와 줄 번호를 입력 영역 내용에 맞춘다 */
  paintEdit() {
    const text = normalize(this.el.editor.value);
    const tokens = tokenizeXml(text);
    this.el.hl.innerHTML = tokens.map((t) => renderPiece(t.type, t.text)).join('') + '\n';

    // 줄 번호: 원본과 달라진 줄은 주황(추가·수정), 줄이 지워진 자리는 빨강으로 표시한다
    const marks = markChangedLines(normalize(this.original), text);
    let numbers = '';
    marks.forEach((mark, i) => {
      const title = mark === 'changed' ? ' title="수정·추가된 줄"' : mark === 'deleted' ? ' title="이 줄 위에서 원본 줄이 삭제됨"' : '';
      numbers += `<span class="xrt-ln-e${mark ? ` is-${mark}` : ''}"${title}>${i + 1}</span>`;
    });
    this.el.gutter.innerHTML = numbers;

    this.syncScroll();
  }

  syncScroll() {
    if (!this.el?.editor) return;
    this.el.hl.scrollTop = this.el.editor.scrollTop;
    this.el.hl.scrollLeft = this.el.editor.scrollLeft;
    this.el.gutter.scrollTop = this.el.editor.scrollTop;
  }

  /* ───── 화면 상태 ───── */

  isDirty() {
    return !!this.el && this.el.editor.value !== this.original;
  }

  updateDirty() {
    this.render();
    this.refreshCode();
  }

  showEmpty(message) {
    this.mode = 'empty';
    this.original = '';
    this.objectName = '';
    this.saveable = false;
    this.info = null;
    this.el.infoBtn.hidden = true;
    this.closeInfo();
    this.collapsed.clear();
    this.el.editor.value = '';
    this.resetHistory();
    this.render();
    this.refreshCode();
    this.setMessage(message);
  }

  setBusy(flag) {
    this.busy = flag;
    this.render();
  }

  render() {
    if (!this.el) return;
    const hasText = this.el.editor.value.length > 0;
    const dirty = this.isDirty();
    const kindLabel = { xml: 'XML', json: 'JSON', text: 'TEXT', empty: '-' }[this.mode] || '-';

    this.el.kind.textContent = kindLabel;
    // 뱃지 옆에 "(객체 이름).xml" 을 붙인다 (XML 형식이고 이름이 있을 때만)
    const showName = this.mode === 'xml' && !!this.objectName;
    this.el.name.hidden = !showName;
    this.el.name.textContent = showName
      ? (/\.xml$/i.test(this.objectName) ? this.objectName : `${this.objectName}.xml`)
      : '';
    this.el.name.title = this.el.name.textContent;
    this.el.dirty.hidden = !dirty;
    this.el.revert.disabled = !dirty || this.busy;
    this.el.save.disabled = !dirty || this.busy || !hasText || !this.saveable;
    this.el.search.disabled = this.busy;
    this.el.validate.disabled = this.busy || !hasText;
    this.el.copy.disabled = !hasText;
    this.el.load.disabled = this.busy;
  }

  setMessage(text, isError = false) {
    this.el.msg.textContent = text;
    this.el.msg.title = text;   // 말줄임 표시 시 마우스를 올리면 전체 문구가 보인다
    this.el.msg.classList.toggle('is-error', isError);
  }
}
