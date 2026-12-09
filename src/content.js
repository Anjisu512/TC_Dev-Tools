/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - Content Script v2
 * Teamcenter AWC 페이지에서 선택된 object 정보 추출
 *
 * 페이지의 선택 정보는 page-bridge.js(MAIN world)를 통해 조회
 */

(() => {
  if (window.__tcDevtoolsContent) return;
  window.__tcDevtoolsContent = true;

  const PAGE_BRIDGE_TIMEOUT_MS = 1000;
  const ALL_PROPS_TIMEOUT_MS = 30000;
  const VALUE_TYPE_NAMES = [
    'Untyped', 'Char', 'Date', 'Double', 'Float', 'Integer', 'Boolean', 'Short',
    'String', 'TypedRef', 'UntypedRef', 'ExternalRef', 'Note', 'TypedRelation', 'Relation'
  ];

  function getDbValues(value) {
    if (Array.isArray(value.dbValues)) return value.dbValues;
    if (value.dbValue !== undefined) return [value.dbValue];
    return null;
  }

  function joinDbValues(dbValues) {
    return dbValues
      .filter(v => v !== null && v !== undefined && v !== '')
      .map(v => String(v))
      .join(' || ');
  }

  /**
   * 값이 입력된 속성인지: dbValues 또는 dbValue 에 빈 값이 아닌 값이 하나라도 있는지
   */
  function hasDbValue(value) {
    if (value === null || value === undefined) return false;
    if (Array.isArray(value)) return value.some(hasDbValue);
    if (typeof value !== 'object') return String(value).trim() !== '';

    const dbValues = getDbValues(value);
    return !!dbValues && dbValues.some(v => v !== null && v !== undefined && String(v).trim() !== '');
  }

  /**
   * Teamcenter 속성 값을 표시용으로 변환
   * dbValues가 여러 개면 "A || B", 하나면 "A"로 표시
   */
  function formatPropValue(value) {
    if (value === null || value === undefined) return '';
    if (typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(formatPropValue);

    const dbValues = getDbValues(value);
    return dbValues ? joinDbValues(dbValues) : JSON.stringify(value);
  }

  /**
   * Type 열 표시값: 속성의 데이터 타입 (예: String, Relation[])
   */
  function getPropType(value) {
    if (Array.isArray(value)) return 'Array';
    if (value === null || typeof value !== 'object') return typeof value;

    const descriptor = value.propertyDescriptor;
    if (!descriptor) return 'object';

    const valueType = descriptor.valueType;
    const typeName = VALUE_TYPE_NAMES[valueType] || (valueType === -1 ? 'Unknown' : `Type(${valueType})`);
    const isArray = descriptor.anArray || (Array.isArray(value.dbValues) && value.dbValues.length > 1);
    return isArray ? `${typeName}[]` : typeName;
  }

  /**
   * Teamcenter object의 properties를 TABLE 행 형식으로 변환
   * @param {Object} selectedObject - 선택된 object
   * @returns {Array} TABLE row 배열
   */
  function convertObjectToTableRows(selectedObject) {
    const rows = [];

    try {
      rows.push({
        property: '[Meta]uid',
        displayName: 'Unique ID',
        type: 'META',
        setCmd: '-',
        value: selectedObject.uid || ''
      });

      rows.push({
        property: '[Meta]type',
        displayName: 'Object Type',
        type: 'META',
        setCmd: '-',
        value: selectedObject.type || ''
      });

      rows.push({
        property: '[Meta]name',
        displayName: 'Object Name',
        type: 'META',
        setCmd: '-',
        value: formatPropValue(selectedObject.name || selectedObject.object_string || selectedObject.objectString)
      });

      const propsObj = selectedObject.props || selectedObject.properties || {};

      Object.entries(propsObj).forEach(([key, value]) => {
        rows.push({
          property: key,
          displayName: value?.propertyDescriptor?.displayName || key,
          type: getPropType(value),
          setCmd: '',
          value: formatPropValue(value),
          hasValue: hasDbValue(value)
        });
      });

      const mainProperties = [
        'objectString', 'object_string', 'revisionDisplayName', 'revisionId',
        'created_date', 'last_mod_date', 'created_by', 'last_mod_by',
        'description', 'creation_date', 'owning_user', 'owning_group'
      ];

      mainProperties.forEach(propName => {
        if (selectedObject[propName] !== undefined &&
            !Object.keys(propsObj).includes(propName)) {

          const value = selectedObject[propName];

          rows.push({
            property: propName,
            displayName: propName,
            type: getPropType(value),
            setCmd: '',
            value: formatPropValue(value)
          });
        }
      });

      return rows;

    } catch (error) {
      console.error('[ContentScript] Error converting object:', error);
      return rows;
    }
  }

  /**
   * page-bridge.js에 선택된 object 요청
   * @returns {Promise<Object|undefined>} { selected, error }, 응답 없음이면 undefined
   */
  function requestSelectedFromPage(allProps) {
    const loadAll = Object.values(allProps || {}).some(Boolean);
    return new Promise((resolve) => {
      const requestId = `${Date.now()}-${Math.random()}`;

      const onReply = (event) => {
        if (event.source !== window || event.data?.source !== 'tc-devtools-page' || event.data.requestId !== requestId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onReply);
        resolve(event.data);
      };

      const timer = setTimeout(() => {
        window.removeEventListener('message', onReply);
        resolve(undefined);
      }, loadAll ? ALL_PROPS_TIMEOUT_MS : PAGE_BRIDGE_TIMEOUT_MS);

      window.addEventListener('message', onReply);
      window.postMessage({ source: 'tc-devtools-content', type: 'GET_SELECTED', requestId, allProps: allProps || {} }, '*');
    });
  }

  /**
   * 카드 하나분의 데이터 (object 정보 + TABLE 행)
   */
  /**
   * 카드 헤더에 붙일 이름: object_name 이 없으면 object_string 값을 쓴다
   */
  function getDisplayName(object) {
    const props = object.props || object.properties || {};
    const name = formatPropValue(props.object_name) || formatPropValue(props.object_string)
      || formatPropValue(object.object_name) || formatPropValue(object.object_string)
      || formatPropValue(object.objectString) || formatPropValue(object.name);
    return String(name ?? '').trim();
  }

  function buildCard(object) {
    if (!object) return { selectedObject: null, tableData: [], raw: null };

    return {
      selectedObject: {
        uid: object.uid,
        type: object.type,
        name: getDisplayName(object)
      },
      tableData: convertObjectToTableRows(object),
      // JSON 보기용 원본 구조 (AW Inspector 의 객체 JSON 과 같은 형태: props / type / uid)
      raw: {
        uid: object.uid,
        type: object.type,
        props: object.props || object.properties || {}
      }
    };
  }

  /**
   * 현재 선택된 object의 context 데이터 반환
   * @param {boolean} allProps - true면 로드되지 않은 속성까지 모두 가져옴
   * @returns {Promise<Object>} context data
   */
  async function getCurrentContext(allProps) {
    try {
      const reply = await requestSelectedFromPage(allProps);

      if (reply === undefined) {
        console.error('[ContentScript] Page bridge not responding');
        return { error: 'Page bridge not responding', tableData: [] };
      }

      if (reply.error) {
        console.error(`[ContentScript] ${reply.error}`);
        return { error: reply.error, tableData: [] };
      }

      const cards = {
        selected: buildCard(reply.selected),
        pselected: buildCard(reply.pselected)
      };

      if (!cards.selected.selectedObject && !cards.pselected.selectedObject) {
        return { error: 'No selected object', tableData: [] };
      }

      return { success: true, cards };

    } catch (error) {
      console.error('[ContentScript] Error getting context:', error);
      return { error: error.message, tableData: [] };
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== 'tc-devtools-page' || event.data.type !== 'CONTEXT_CHANGED') return;
    // 확장을 새로고침하면 이전 content script 는 연결이 끊기므로 호출하지 않는다 (동기 throw 방지)
    if (!chrome.runtime?.id) return;
    try {
      chrome.runtime.sendMessage({ type: 'CONTEXT_CHANGED' }).catch(() => {});
    } catch (_) {
      // Extension context invalidated: AWC 페이지를 새로고침하면 새 content script 가 연결된다
    }
  });

  /**
   * page-bridge.js 에 객체 삭제 요청 (삭제 확인은 패널에서 이미 받음)
   */
  function requestDeleteFromPage(uid, dryRun) {
    return new Promise((resolve) => {
      const requestId = `${Date.now()}-${Math.random()}`;

      const onReply = (event) => {
        if (event.source !== window || event.data?.source !== 'tc-devtools-page' || event.data.requestId !== requestId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onReply);
        resolve(event.data);
      };

      const timer = setTimeout(() => {
        window.removeEventListener('message', onReply);
        resolve(undefined);
      }, ALL_PROPS_TIMEOUT_MS);

      window.addEventListener('message', onReply);
      window.postMessage({ source: 'tc-devtools-content', type: 'DELETE_OBJECT', requestId, uid, dryRun: !!dryRun }, '*');
    });
  }

  /**
   * page-bridge.js 에 전체 ctx 요청 (FullContext 탭)
   */
  function requestFullContextFromPage() {
    return new Promise((resolve) => {
      const requestId = `${Date.now()}-${Math.random()}`;

      const onReply = (event) => {
        if (event.source !== window || event.data?.source !== 'tc-devtools-page' || event.data.requestId !== requestId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onReply);
        resolve(event.data);
      };

      const timer = setTimeout(() => {
        window.removeEventListener('message', onReply);
        resolve(undefined);
      }, ALL_PROPS_TIMEOUT_MS);

      window.addEventListener('message', onReply);
      window.postMessage({ source: 'tc-devtools-content', type: 'GET_FULL_CONTEXT', requestId }, '*');
    });
  }

  /**
   * page-bridge.js 에 XRT 읽기·쓰기 요청 (XRT Viewer 탭)
   * @param {'GET_XRT'|'SET_XRT'} type
   * @param {object} [extra] SET_XRT 일 때 value 를 담는다
   */
  function requestXrtFromPage(type, extra = {}) {
    return new Promise((resolve) => {
      const requestId = `${Date.now()}-${Math.random()}`;

      const onReply = (event) => {
        if (event.source !== window || event.data?.source !== 'tc-devtools-page' || event.data.requestId !== requestId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onReply);
        resolve(event.data);
      };

      // SOA 호출 3개가 순서대로 도므로 Find 조회보다 넉넉한 시간을 준다
      const timer = setTimeout(() => {
        window.removeEventListener('message', onReply);
        resolve(undefined);
      }, 120000);

      window.addEventListener('message', onReply);
      window.postMessage({ source: 'tc-devtools-content', type, requestId, ...extra }, '*');
    });
  }

  /**
   * page-bridge.js 에 UID 목록 조회 요청 (Find Object 탭)
   */
  function requestFindObjectsFromPage(uids) {
    return new Promise((resolve) => {
      const requestId = `${Date.now()}-${Math.random()}`;

      const onReply = (event) => {
        if (event.source !== window || event.data?.source !== 'tc-devtools-page' || event.data.requestId !== requestId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onReply);
        resolve(event.data);
      };

      const timer = setTimeout(() => {
        window.removeEventListener('message', onReply);
        resolve(undefined);
      }, ALL_PROPS_TIMEOUT_MS);

      window.addEventListener('message', onReply);
      window.postMessage({ source: 'tc-devtools-content', type: 'FIND_OBJECTS', requestId, uids: Array.isArray(uids) ? uids : [] }, '*');
    });
  }

  /**
   * page-bridge.js 에 객체 상세(전체 속성) 요청 (Find Object 팝업)
   */
  function requestObjectDetailFromPage(uid, allProps) {
    return new Promise((resolve) => {
      const requestId = `${Date.now()}-${Math.random()}`;

      const onReply = (event) => {
        if (event.source !== window || event.data?.source !== 'tc-devtools-page' || event.data.requestId !== requestId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onReply);
        resolve(event.data);
      };

      const timer = setTimeout(() => {
        window.removeEventListener('message', onReply);
        resolve(undefined);
      }, ALL_PROPS_TIMEOUT_MS);

      window.addEventListener('message', onReply);
      window.postMessage({ source: 'tc-devtools-content', type: 'GET_OBJECT_DETAIL', requestId, uid, allProps: !!allProps }, '*');
    });
  }

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === 'FIND_OBJECT_DETAIL') {
      requestObjectDetailFromPage(request.uid, request.allProps).then((reply) => {
        if (reply === undefined) sendResponse({ detail: { error: 'Page bridge not responding' } });
        else if (reply.error) sendResponse({ detail: { error: reply.error } });
        else sendResponse({ detail: { card: buildCard(reply.object) } });
      });
      return true;
    }

    if (request.type === 'FIND_OBJECTS') {
      requestFindObjectsFromPage(request.uids).then((reply) => {
        if (reply === undefined) sendResponse({ find: { results: [], error: 'Page bridge not responding' } });
        else sendResponse({ find: { results: reply.results || [], error: reply.error } });
      });
      return true;
    }

    if (request.type === 'GET_FULL_CONTEXT') {
      requestFullContextFromPage().then((reply) => {
        if (reply === undefined) sendResponse({ context: { error: 'Page bridge not responding' } });
        else if (reply.error) sendResponse({ context: { error: reply.error } });
        else sendResponse({ context: { success: true, ctx: reply.ctx } });
      });
      return true;
    }

    if (request.type === 'DELETE_OBJECT') {
      requestDeleteFromPage(request.uid, request.dryRun).then((reply) => {
        sendResponse({ result: reply ?? { deleted: false, error: 'Page bridge not responding' } });
      });
      return true;
    }

    if (request.type === 'GET_XRT') {
      requestXrtFromPage('GET_XRT', { datasetName: request.datasetName || '' }).then((reply) => {
        if (reply === undefined) sendResponse({ xrt: { error: 'Page bridge not responding' } });
        else if (reply.error) sendResponse({ xrt: { error: reply.error } });
        else sendResponse({ xrt: { success: true, value: reply.xrt, kind: reply.kind, source: reply.source, warning: reply.warning, name: reply.name || '', saveable: reply.saveable === true, info: reply.info || null } });
      });
      return true;
    }

    if (request.type === 'SAVE_XRT') {
      requestXrtFromPage('SAVE_XRT', { value: request.value }).then((reply) => {
        if (reply === undefined) sendResponse({ xrt: { error: 'Page bridge not responding' } });
        else if (!reply.ok) sendResponse({ xrt: { error: reply.error || '저장에 실패했습니다' } });
        else sendResponse({ xrt: { success: true } });
      });
      return true;
    }

    if (request.type === 'SEARCH_XRT') {
      requestXrtFromPage('SEARCH_XRT', { keyword: request.keyword || '' }).then((reply) => {
        if (reply === undefined) sendResponse({ xrt: { error: 'Page bridge not responding' } });
        else if (reply.error) sendResponse({ xrt: { error: reply.error } });
        else sendResponse({ xrt: { success: true, candidates: reply.candidates || [] } });
      });
      return true;
    }

    if (request.type === 'GET_SUMMARY_XML') {
      requestXrtFromPage('GET_SUMMARY_XML').then((reply) => {
        if (reply === undefined) sendResponse({ xrt: { error: 'Page bridge not responding' } });
        else if (reply.error) sendResponse({ xrt: { error: reply.error } });
        else sendResponse({ xrt: { success: true, uid: reply.uid || '', xml: reply.xml || '', name: reply.name || '', info: reply.info || null } });
      });
      return true;
    }

    if (request.type === 'SET_XRT') {
      requestXrtFromPage('SET_XRT', { value: request.value }).then((reply) => {
        if (reply === undefined) sendResponse({ xrt: { error: 'Page bridge not responding' } });
        else if (!reply.ok) sendResponse({ xrt: { error: reply.error || '적용에 실패했습니다' } });
        else sendResponse({ xrt: { success: true, value: reply.xrt } });
      });
      return true;
    }

    if (request.type === 'BOM_RESET') {
      requestXrtFromPage('BOM_RESET').then((reply) => {
        if (reply === undefined) sendResponse({ bom: { error: 'Page bridge not responding' } });
        else if (!reply.ok) sendResponse({ bom: { error: reply.error || '초기화에 실패했습니다' } });
        else sendResponse({ bom: { success: true } });
      });
      return true;
    }

    if (request.type === 'BOM_LOAD') {
      requestXrtFromPage('BOM_LOAD', { uid: request.uid || '' }).then((reply) => {
        if (reply === undefined) sendResponse({ bom: { error: 'Page bridge not responding' } });
        else if (reply.error) sendResponse({ bom: { error: reply.error } });
        else sendResponse({ bom: { success: true, root: reply.root, bomWindow: reply.bomWindow || '', lineCount: reply.lineCount || 0 } });
      });
      return true;
    }

    if (request.type === 'GET_CURRENT_CONTEXT') {
      getCurrentContext(request.allProps).then((context) => {
        sendResponse({ context: context });
      });

      return true;
    }
  });
})();
