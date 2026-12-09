/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - BOM Viewer 탭
 * 선택 객체의 BOM 을 트리로 보여 준다.
 *  - render(nodes): [{ label, detail?, children? }] 형태의 트리를 그린다
 *  - 노드는 <details> 로 접고 펼친다 (자식이 없으면 잎 노드)
 *  - 데이터 로딩(SOA)은 아직 정해지지 않아 여기서는 하지 않는다
 */

class BomViewer {
  constructor(tabId) {
    this.tabId = tabId;
    this.busy = false;
    this.seq = 0; // 초기화 뒤 도착한 이전 검색 응답은 버린다
    this.tree = document.getElementById('bomTree');
    this.msg = document.getElementById('bomMsg');
    this.uidInput = document.getElementById('bomUidInput');
    this.toolbar = document.getElementById('bomToolbar');
    this.toolbarToggle = document.getElementById('bomToolbarToggle');
    this.expandBtn = document.getElementById('bomExpand');
    this.collapseBtn = document.getElementById('bomCollapse');
  }

  init() {
    this.toolbarToggle?.addEventListener('click', () => this.toggleToolbar());
    this.uidInput?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      this.submit();
    });
    document.getElementById('bomSearch')?.addEventListener('click', () => this.submit());
    this.expandBtn?.addEventListener('click', () => this.setAll(true));
    this.collapseBtn?.addEventListener('click', () => this.setAll(false));
    document.getElementById('bomReset')?.addEventListener('click', () => this.reset());
  }

  /** 검색 전 안내 문구 (처음 상태와 초기화 뒤 상태 공통) */
  showIdle() {
    if (!this.tree) return;
    this.tree.replaceChildren();
    [
      'BOM 데이터를 아직 불러오지 않았습니다.',
      'BOM 데이터 조회 시 모든 Level 의 BOM 구조를 불러오기 때문에 시간이 다소 걸립니다.'
    ].forEach((text) => {
      const p = document.createElement('p');
      p.className = 'bom-empty';
      p.textContent = text;
      this.tree.appendChild(p);
    });
  }

  /** 검색 전 상태로 되돌리고, 서버에 만든 BOM 창과 캐시를 정리한다 */
  reset() {
    this.seq++;
    this.busy = false;
    if (this.uidInput) this.uidInput.value = '';
    this.showIdle();
    this.setMsg('');
    chrome.runtime.sendMessage({ type: 'BOM_RESET', tabId: this.tabId }, (response) => {
      if (chrome.runtime.lastError) {
        this.setMsg(chrome.runtime.lastError.message);
        return;
      }
      if (response?.bom?.error) this.setMsg(response.bom.error);
    });
  }

  /** 검색 도구줄을 접고 펼친다 (갈매기 버튼) */
  toggleToolbar() {
    if (!this.toolbar) return;
    const open = !this.toolbar.classList.contains('is-open');
    this.toolbar.classList.toggle('is-open', open);
    this.toolbarToggle?.setAttribute('aria-expanded', String(open));
    this.toolbarToggle?.setAttribute('title', open ? '검색 영역 접기' : '검색 영역 펼치기');
  }

  /** 입력한 UID 로 검색한다 (Enter 또는 돋보기 버튼) */
  submit() {
    const uid = this.uidInput?.value.trim() || '';
    if (uid) this.load(uid);
  }

  /** UID 로 BOM 을 읽는다: createBOMWindows2 로 최상위 BOMLine 을 가져온 뒤 expandPSAllLevels 로 전 레벨을 펼쳐 트리를 그린다 */
  load(uid) {
    if (this.busy) return;
    this.busy = true;
    const seq = ++this.seq;
    this.setMsg(`UID ${uid} 의 BOM 을 가져오는 중…`);
    chrome.runtime.sendMessage({ type: 'BOM_LOAD', tabId: this.tabId, uid }, (response) => {
      if (seq !== this.seq) return; // 초기화 등으로 무효화된 응답
      this.busy = false;
      if (chrome.runtime.lastError) {
        this.setMsg(chrome.runtime.lastError.message);
        return;
      }
      const bom = response?.bom;
      if (!bom || bom.error) {
        this.setMsg(bom?.error || '응답이 없습니다');
        return;
      }
      this.render([bom.root]);
      this.setMsg(`UID ${uid} · BOMLine ${bom.lineCount}개 전개 완료`);
    });
  }

  /** 트리 전체를 그린다. nodes 가 비어 있으면 빈 상태 문구를 보인다 */
  render(nodes) {
    if (!this.tree) return;
    this.tree.replaceChildren();
    if (!Array.isArray(nodes) || nodes.length === 0) {
      const p = document.createElement('p');
      p.className = 'bom-empty';
      p.textContent = 'BOM 항목이 없습니다.';
      this.tree.appendChild(p);
      this.setMsg('');
      return;
    }
    const ul = document.createElement('ul');
    ul.className = 'bom-list';
    ul.setAttribute('role', 'group');
    nodes.forEach((n) => ul.appendChild(this.renderNode(n, 1)));
    this.tree.appendChild(ul);
    this.setMsg(`최상위 ${nodes.length}개`);
  }

  renderNode(node, depth) {
    const li = document.createElement('li');
    li.className = 'bom-item';
    li.setAttribute('role', 'treeitem');
    li.setAttribute('aria-level', String(depth));
    const hasChildren = Array.isArray(node.children) && node.children.length > 0;

    const row = hasChildren ? document.createElement('details') : document.createElement('div');
    row.className = 'bom-row';
    if (hasChildren) {
      row.open = depth === 1;
      const sum = document.createElement('summary');
      sum.className = 'bom-label';
      sum.appendChild(this.labelNode(node));
      row.appendChild(sum);
      const ul = document.createElement('ul');
      ul.className = 'bom-list';
      ul.setAttribute('role', 'group');
      node.children.forEach((c) => ul.appendChild(this.renderNode(c, depth + 1)));
      row.appendChild(ul);
    } else {
      const leaf = document.createElement('div');
      leaf.className = 'bom-label is-leaf';
      leaf.appendChild(this.labelNode(node));
      row.appendChild(leaf);
    }
    li.appendChild(row);
    return li;
  }

  labelNode(node) {
    const frag = document.createDocumentFragment();
    if (node.position) {
      const pos = document.createElement('span');
      pos.className = 'bom-detail';
      pos.textContent = `[${node.position}] `;
      frag.appendChild(pos);
    }
    const name = document.createElement('span');
    name.className = 'bom-name';
    name.textContent = String(node.label ?? '');
    frag.appendChild(name);
    if (node.detail) {
      const d = document.createElement('span');
      d.className = 'bom-detail';
      d.textContent = String(node.detail);
      frag.appendChild(d);
    }
    if (node.qty) {
      const q = document.createElement('span');
      q.className = 'bom-count';
      q.textContent = `×${node.qty}`;
      frag.appendChild(q);
    }
    return frag;
  }

  setAll(open) {
    this.tree?.querySelectorAll('details').forEach((d) => { d.open = open; });
  }

  setMsg(text) {
    if (this.msg) this.msg.textContent = text;
  }
}

window.BomViewer = BomViewer;
