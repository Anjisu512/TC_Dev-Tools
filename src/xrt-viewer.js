/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - XRT Viewer 탭
 * 현재 페이지의 XRT 를 읽어 보여 주고, 수정한 값을 다시 적용한다.
 *  - 보기: 줄 번호, 태그·속성 색상, 태그 단위 접기/펼치기 (읽기 전용)
 *  - 편집: 같은 색상 표시 위에 입력 영역을 겹쳐 수정한다 (접기는 보기에서만 쓴다)
 *  - 문자열이면 XML 로 보고, 객체면 JSON 으로 보여 준다
 *  - 적용은 page-bridge 의 appCtx.registerCtx('xrt', …) 로 한다 (확인 창 후 실행)
 */

// ───── XML 색상 표시 ─────

const esc = (s) => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const span = (cls, s) => `<span class="${cls}">${esc(s)}</span>`;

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
      out += esc(c);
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

// ───── XRT Viewer 탭 ─────

class XrtViewer {
  constructor(tabId) {
    this.tabId = tabId;
    this.original = '';     // 마지막으로 불러오거나 적용한 원본 텍스트
    this.mode = 'empty';    // 'xml' | 'json' | 'text' | 'empty' (내용 형식)
    this.viewMode = 'view'; // 'view' (보기·접기) | 'edit' (편집)
    this.collapsed = new Set(); // 접힌 태그의 시작 줄 번호
    this.busy = false;
  }

  init() {
    this.el = {
      load: document.getElementById('xrtLoad'),
      revert: document.getElementById('xrtRevert'),
      validate: document.getElementById('xrtValidate'),
      copy: document.getElementById('xrtCopy'),
      apply: document.getElementById('xrtApply'),
      editor: document.getElementById('xrtEditor'),
      kind: document.getElementById('xrtKind'),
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
    this.el.apply.addEventListener('click', () => this.apply());
    this.el.editor.addEventListener('input', () => this.updateDirty());

    // 편집 영역: 색상 표시·줄 번호와 스크롤을 맞춘다
    this.el.editor.addEventListener('scroll', () => this.syncScroll());

    // Tab 키는 포커스를 옮기지 않고 들여쓰기 두 칸을 넣는다
    this.el.editor.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      const { selectionStart: start, selectionEnd: end, value } = this.el.editor;
      this.el.editor.value = `${value.slice(0, start)}  ${value.slice(end)}`;
      this.el.editor.selectionStart = this.el.editor.selectionEnd = start + 2;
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

  load() {
    if (this.busy) return;
    if (this.isDirty() && !confirm('수정한 내용이 사라집니다. 페이지에서 다시 불러올까요?')) return;

    this.setBusy(true);
    this.setMessage('페이지에서 XRT 를 읽는 중…');

    chrome.runtime.sendMessage({ type: 'GET_XRT', tabId: this.tabId }, (response) => {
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
      this.collapsed.clear();
      this.el.editor.value = text;
      this.render();
      this.refreshCode();
      const from = result.source === 'soa' ? 'SOA(getUnprocessedXRT2)에서 불러옴' : '페이지 ctx 에서 불러옴';
      this.setMessage(`${from} · ${text.length.toLocaleString()}자${result.warning ? ` · ${result.warning}` : ''}`, !!result.warning && result.source !== 'soa');
    });
  }

  /* ───── 편집 ───── */

  revert() {
    this.el.editor.value = this.original;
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

  /* ───── 적용 ───── */

  apply() {
    if (this.busy) return;
    if (!this.isDirty()) return;
    if (!this.validateAndReport()) return;

    if (!confirm('페이지의 XRT 를 수정한 내용으로 바꿉니다. 적용할까요?')) return;

    const text = this.el.editor.value;
    const value = this.mode === 'json' ? JSON.parse(text) : text;

    this.setBusy(true);
    this.setMessage('페이지에 적용하는 중…');

    chrome.runtime.sendMessage({ type: 'SET_XRT', tabId: this.tabId, value }, (response) => {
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

      this.original = text;
      this.render();
      this.refreshCode();
      this.setMessage('페이지에 적용했습니다');
    });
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

    const count = text.split('\n').length;
    let numbers = '';
    for (let i = 1; i <= count; i++) numbers += `${i}\n`;
    this.el.gutter.textContent = numbers;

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
    this.collapsed.clear();
    this.el.editor.value = '';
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
    this.el.dirty.hidden = !dirty;
    this.el.revert.disabled = !dirty || this.busy;
    this.el.apply.disabled = !dirty || this.busy || !hasText;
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
