/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - XRT Viewer 탭
 * 현재 페이지의 appCtx 'xrt' 값을 읽어 편집 영역에 보여 주고, 수정한 값을 다시 적용한다.
 *  - 문자열이면 XML 로 보고, 객체면 JSON 으로 보여 준다
 *  - 적용은 page-bridge 의 appCtx.registerCtx('xrt', …) 로 한다 (확인 창 후 실행)
 */

class XrtViewer {
  constructor(tabId) {
    this.tabId = tabId;
    this.original = '';     // 마지막으로 불러오거나 적용한 원본 텍스트
    this.mode = 'empty';    // 'xml' | 'json' | 'text' | 'empty'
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
      tab: document.querySelector('.tab-btn[data-tab="xrt-viewer"]')
    };
    if (!this.el.editor) return;

    this.el.load.addEventListener('click', () => this.load());
    this.el.revert.addEventListener('click', () => this.revert());
    this.el.validate.addEventListener('click', () => this.validateAndReport());
    this.el.copy.addEventListener('click', () => this.copy());
    this.el.apply.addEventListener('click', () => this.apply());
    this.el.editor.addEventListener('input', () => this.updateDirty());

    // Tab 键은 포커스를 옮기지 않고 들여쓰기 두 칸을 넣는다
    this.el.editor.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      const { selectionStart: start, selectionEnd: end, value } = this.el.editor;
      this.el.editor.value = `${value.slice(0, start)}  ${value.slice(end)}`;
      this.el.editor.selectionStart = this.el.editor.selectionEnd = start + 2;
      this.updateDirty();
    });

    // XRT Viewer 탭을 누를 때마다 페이지에서 다시 읽는다 (수정 중이면 먼저 확인)
    this.el.tab?.addEventListener('click', () => {
      if (!this.isDirty()) this.load();
    });

    this.render();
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

      const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
      this.mode = typeof value === 'string' ? (/^\s*</.test(value) ? 'xml' : 'text') : 'json';
      this.original = text;
      this.el.editor.value = text;
      this.render();
      this.setMessage(`불러옴 · ${text.length.toLocaleString()}자`);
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

    if (!confirm('페이지의 XRT 를 수정한 내용으로 바꿉니다.\n화면이 바로 바뀔 수 있습니다. 적용할까요?')) return;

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
      this.setMessage('페이지에 적용했습니다');
    });
  }

  /* ───── 화면 상태 ───── */

  isDirty() {
    return !!this.el && this.el.editor.value !== this.original;
  }

  updateDirty() {
    this.render();
  }

  showEmpty(message) {
    this.mode = 'empty';
    this.original = '';
    this.el.editor.value = '';
    this.render();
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
    this.el.msg.classList.toggle('is-error', isError);
  }
}
