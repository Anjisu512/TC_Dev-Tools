/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - Page Bridge (MAIN world)
 * content script는 격리된 world에서 실행되어 페이지의 JS 객체에 접근할 수 없다.
 * AWC의 서비스는 afxDynamicImport로 가져와야 하므로, 이 스크립트가 페이지 world에서
 * 선택된 object를 읽어 postMessage로 전달하고 선택 변경을 알린다.
 */

(() => {
  if (window.__tcDevtoolsPageBridge) return;
  window.__tcDevtoolsPageBridge = true;

  const MAX_DEPTH = 5;
  const CHANGE_NOTIFY_DELAY_MS = 300;
  const WATCH_RETRY_LIMIT = 30;
  const CONTEXT_KEYS = ['selected', 'pselected'];
  let servicesPromise = null;
  const pendingLoads = new Map();
  const baselineProps = new Map();
  const deletedUids = new Set(); // 삭제 완료된 uid (캐시에 남아 있어도 선택 정보에서 제외)

  /**
   * 페이지 → 패널 응답 전송.
   * postMessage 는 복제할 수 없는 값(Symbol, BigInt, 순환 참조 등)이 섞이면 예외가 난다.
   * 그때는 JSON 으로 정리한 값을 다시 보내서 응답이 끊기지 않게 한다.
   */
  function sendReply(requestId, payload) {
    // 시스템 필드(source, requestId)는 본문 뒤에 둔다. 본문의 source 값(예: XRT 출처 'soa')이 덮어쓰면 응답이 버려진다.
    const message = (body) => ({ ...body, source: 'tc-devtools-page', requestId });
    try {
      window.postMessage(message(payload), '*');
    } catch (error) {
      try {
        const clean = JSON.parse(JSON.stringify(payload, (key, value) => {
          if (typeof value === 'symbol') return String(value);
          if (typeof value === 'bigint') return String(value);
          return value;
        }));
        window.postMessage(message(clean), '*');
      } catch (retryError) {
        window.postMessage(message({ error: `응답을 전송할 수 없습니다: ${retryError?.message || retryError}` }), '*');
      }
    }
  }

  function ensureServices() {
    if (!servicesPromise) {
      servicesPromise = new Promise((resolve, reject) => {
        if (typeof window.afxDynamicImport !== 'function') {
          reject(new Error('afxDynamicImport is not available'));
          return;
        }
        window.afxDynamicImport(
          ['js/appCtxService', 'soa/kernel/clientDataModel', 'soa/dataManagementService', 'js/eventBus'],
          (appCtx, cdm, dms, eventBus) => {
            if (!appCtx || !cdm || !dms) {
              reject(new Error('AWC services are not loaded'));
              return;
            }
            resolve({ appCtx, cdm, dms, eventBus });
          }
        );
      }).catch((error) => {
        servicesPromise = null;
        throw error;
      });
    }
    return servicesPromise;
  }

  function rememberBaseline(obj) {
    if (!baselineProps.has(obj.uid)) {
      baselineProps.set(obj.uid, new Set(Object.keys(obj.props || {})));
    }
  }

  function withBaselineProps(obj) {
    const baseline = baselineProps.get(obj.uid);
    if (!baseline) return obj;

    const props = {};
    for (const name of Object.keys(obj.props || {})) {
      if (baseline.has(name)) {
        props[name] = obj.props[name];
      }
    }
    return { ...obj, props };
  }

  async function getContextObject(key) {
    const { appCtx, cdm } = await ensureServices();
    const ref = appCtx.getCtx?.()?.[key];
    if (!ref?.uid || deletedUids.has(ref.uid)) return null;

    const obj = cdm.getObject?.(ref.uid) || ref;
    rememberBaseline(obj);
    return withBaselineProps(obj);
  }

  async function loadAllProperties(uid) {
    const { cdm, dms } = await ensureServices();
    const obj = cdm.getObject(uid);
    if (!obj) return null;

    const loaded = obj.props || {};
    const missing = [...new Set([
      ...Object.keys(obj.modelType?.propertyDescriptorsMap || {}),
      ...Object.keys(loaded)
    ])].filter(name => !Object.hasOwn(loaded, name));

    if (missing.length > 0) {
      if (typeof dms.getPropertiesUnchecked === 'function') {
        await dms.getPropertiesUnchecked([obj], missing);
      } else {
        await dms.getProperties([obj], missing);
      }
    }

    return cdm.getObject(uid) || obj;
  }

  function loadAllPropertiesOnce(uid) {
    if (!pendingLoads.has(uid)) {
      pendingLoads.set(uid, loadAllProperties(uid).finally(() => pendingLoads.delete(uid)));
    }
    return pendingLoads.get(uid);
  }

  /**
   * selected / pselected 객체를 함께 조회
   * allProps가 true면 각 객체의 전체 속성을 로드한 결과를 반환
   */
  async function getContextObjects(allProps) {
    const objects = {};
    for (const key of CONTEXT_KEYS) {
      const obj = await getContextObject(key);
      objects[key] = obj && allProps?.[key] ? await loadAllPropertiesOnce(obj.uid) : obj;
    }
    return objects;
  }

  function toPlain(value, depth = 0, ancestors = new Set()) {
    if (value === null || typeof value !== 'object') {
      return typeof value === 'function' ? undefined : value;
    }
    if (value instanceof Date) {
      return isNaN(value) ? null : value.toISOString();
    }
    if (depth > MAX_DEPTH || ancestors.has(value)) {
      return undefined;
    }

    ancestors.add(value);
    let result;
    if (Array.isArray(value)) {
      result = value.map(item => toPlain(item, depth + 1, ancestors));
    } else {
      result = {};
      for (const key of Object.keys(value)) {
        let item;
        try {
          item = toPlain(value[key], depth + 1, ancestors);
        } catch (e) {
          continue;
        }
        if (item !== undefined) {
          result[key] = item;
        }
      }
    }
    ancestors.delete(value);
    return result;
  }

  function watchContextChanges(attempt = 0) {
    ensureServices()
      .then(({ eventBus }) => {
        let timer = null;
        const notify = () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            window.postMessage({ source: 'tc-devtools-page', type: 'CONTEXT_CHANGED' }, '*');
          }, CHANGE_NOTIFY_DELAY_MS);
        };
        eventBus.subscribe('appCtx.update', notify);
        eventBus.subscribe('appCtx.register', notify);
      })
      .catch(() => {
        if (attempt < WATCH_RETRY_LIMIT) {
          setTimeout(() => watchContextChanges(attempt + 1), 1000);
        }
      });
  }

  // ── 객체 삭제 (Core-2019-06-DataManagement.unlinkAndDeleteObjects 사용) ──
  let soaPromise = null;

  function ensureSoa() {
    if (!soaPromise) {
      soaPromise = new Promise((resolve, reject) => {
        if (typeof window.afxDynamicImport !== 'function') {
          reject(new Error('afxDynamicImport is not available'));
          return;
        }
        window.afxDynamicImport(['soa/kernel/soaService'], (soa) => {
          if (!soa) {
            reject(new Error('soaService is not loaded'));
            return;
          }
          resolve(soa);
        });
      }).catch((error) => {
        soaPromise = null;
        throw error;
      });
    }
    return soaPromise;
  }

  // ── 삭제 전 연결 확인 ──
  // 연결(참조하는 객체 · 이 객체가 가진 관계 속성)을 모두 모아 확인창에 보여준다.
  // 승인되면 참조하는 객체와의 연결을 끊고(unlinkAndDeleteObjects) 삭제한다.
  // 객체가 소유한 구성요소 관계: 객체와 함께 지워지므로 '연결'로 보지 않는다
  const OWNED_RELATIONS = new Set([
    'iman_master_form', 'iman_master_form_rev', 'iman_specification', 'iman_reference',
    'iman_manifestation', 'iman_rendering', 'tc_attaches', 'revision_list', 'items_tag'
  ]);

  function firstString(prop) {
    const value = prop?.dbValues?.[0];
    return typeof value === 'string' ? value : '';
  }

  function relationNameOf(info) {
    const rel = info?.relation;
    if (typeof rel === 'string' && rel.trim()) return rel.trim();
    if (rel && typeof rel === 'object') {
      const name = rel.name || rel.object_string;
      if (typeof name === 'string' && name.trim()) return name.trim();
    }
    return info?.relationName || info?.relTypeName || info?.propertyName || '';
  }

  async function findLinks(obj) {
    const { cdm, dms } = await ensureServices();
    const soa = await ensureSoa();
    const post = soa.postUnchecked || soa.post;
    if (!post) throw new Error('SOA post method is not available');

    const found = new Map(); // key: uid|relation
    const add = (uid, type, relation, isReferencer = false) => {
      if (typeof uid !== 'string' || !uid || uid === obj.uid) return;
      const key = `${uid}|${relation}`;
      if (!found.has(key)) found.set(key, { uid, type: type || '', relation, referencer: isReferencer });
    };

    // 1) 이 객체를 참조하는 객체 (where-referenced, 예: 폴더가 담고 있는 관계)
    const whereRef = await post.call(soa, 'Core-2007-01-DataManagement', 'whereReferenced', {
      objects: [{ uid: obj.uid, type: obj.type }],
      numLevels: 1
    });
    for (const out of whereRef?.output || []) {
      for (const info of out.info || []) {
        const relation = relationNameOf(info);
        // 관계명을 못 읽은 참조도 누락되지 않도록 '(관계명 미확인)'으로 남긴다.
        // 소유 여부(owned)는 삭제 차단 판단(deleteObject)에서만 사용한다.
        add(info.referencer?.uid, info.referencer?.type, relation || '(관계명 미확인)', true);
      }
    }

    // 연결 대상의 type / 이름 채우기
    const links = [...found.values()];
    const uids = [...new Set(links.map(link => link.uid))];
    if (uids.length) {
      try {
        await dms.loadObjects(uids);
      } catch (error) {
        console.error('[PageBridge] loading linked objects failed:', error);
      }
    }

    return links.map(link => {
      const linked = cdm.getObject(link.uid);
      return {
        ...link,
        owned: OWNED_RELATIONS.has(String(link.relation).toLowerCase()),
        type: link.type || linked?.type || '',
        name: firstString(linked?.props?.object_string) || firstString(linked?.props?.object_name)
      };
    });
  }

  /**
   * 삭제 대상 결정 (AW Inspector 와 동일)
   * 리비전이 아이템의 마지막 리비전이면 리비전이 아니라 아이템 객체를 삭제한다.
   * 리비전 목록을 확인할 수 없으면 삭제하지 않는다(안전 우선).
   */
  async function resolveDeleteTarget(uid) {
    const { cdm, dms } = await ensureServices();
    const obj = (await loadAllProperties(uid)) || cdm.getObject(uid);
    if (!obj) throw new Error(`삭제할 object를 찾을 수 없음: ${uid}`);

    const itemUid = firstString(obj.props?.items_tag);
    if (!itemUid) return { target: obj, item: null };

    await dms.loadObjects([itemUid]);
    let item = cdm.getObject(itemUid);
    if (!item) throw new Error(`아이템을 찾을 수 없음: ${itemUid}`);
    if (typeof dms.getPropertiesUnchecked === 'function') {
      await dms.getPropertiesUnchecked([item], ['revision_list']);
      item = cdm.getObject(itemUid) || item;
    }

    const revisions = (item.props?.revision_list?.dbValues || []).filter(Boolean);
    if (revisions.length === 0) {
      throw new Error('아이템의 리비전 목록을 확인할 수 없어 삭제하지 않았습니다');
    }
    // 마지막 독립 리비전이면 item 을 반환 → 호출부에서 단독 삭제를 막고 안내한다
    if (revisions.length === 1) return { target: obj, item };
    return { target: obj, item: null };
  }

  // SOA 응답 형태: { ServiceData } | { serviceData } | ServiceData 자체 (AW Inspector 의 응답 파싱과 동일)
  function pickServiceData(response) {
    return response?.ServiceData || response?.serviceData || response || {};
  }

  // 실제 삭제된 uid 목록 (문자열 또는 { uid } 객체)
  function listDeletedUids(serviceData) {
    const list = serviceData.deleted || serviceData.Deleted || [];
    return (Array.isArray(list) ? list : [])
      .map(item => (typeof item === 'string' ? item : item?.uid))
      .filter(Boolean);
  }

  /**
   * unlinkAndDeleteObjects 입력 구성 (AW Inspector 와 동일)
   * 대상을 담고 있는 컨테이너(참조하는 객체)별로 그룹을 만든다.
   * 컨테이너가 없으면 컨테이너 미지정 형식으로 보낸다.
   */
  function buildDeleteInput(target, links) {
    const objectsToDelete = [{ uid: target.uid, type: target.type || '' }];
    const groups = new Map();

    links.filter(link => link.referencer).forEach(link => {
      const key = `${link.uid}|${link.relation}`;
      if (groups.has(key)) return;
      groups.set(key, {
        container: { uid: link.uid, type: link.type || 'unknown' },
        objectsToDelete,
        property: link.relation === '(관계명 미확인)' ? '' : link.relation,
        unlinkAlways: false
      });
    });

    if (groups.size === 0) {
      return [{
        container: { uid: 'AAAAAAAAAAAAAA', type: 'unknownType' },
        objectsToDelete,
        property: '',
        unlinkAlways: false
      }];
    }
    return [...groups.values()];
  }

  /**
   * dryRun: 삭제하지 않고 실제 삭제 대상과 연결 여부만 알려준다 (확인창 표시용)
   */
  async function deleteObject(uid, dryRun = false) {
    const { cdm } = await ensureServices();
    const { target, item } = await resolveDeleteTarget(uid);

    // 마지막 독립 리비전은 단독으로 삭제하지 않는다. 아이템 삭제는 사용자가 아이템에서 직접 한다.
    if (item) {
      return {
        deleted: false,
        lastRevision: true,
        targetUid: target.uid,
        targetType: target.type || '',
        itemUid: item.uid,
        itemType: item.type || '',
        itemName: firstString(item.props?.object_string) || firstString(item.props?.object_name)
      };
    }

    const info = {
      targetUid: target.uid,
      targetType: target.type || '',
      targetName: firstString(target.props?.object_string) || firstString(target.props?.object_name)
    };

    const soa = await ensureSoa();
    const post = soa.postUnchecked || soa.post;
    if (!post) throw new Error('SOA post method is not available');

    const links = await findLinks(target);
    // 차단 규칙: 이 객체를 참조하는 객체가 있으면 삭제하지 않는다.
    // 예외: 소유 관계(리비전 → 아이템 등)와, 리비전의 부모 아이템(items_tag)은 참조로 보지 않는다.
    const parentUid = firstString(target.props?.items_tag);
    const blocking = links.filter(link => !link.owned && link.uid !== parentUid);
    if (blocking.length) return { deleted: false, blocked: true, linked: blocking, ...info };
    if (dryRun) return { deleted: false, dryRun: true, linked: [], ...info };

    // 연결을 끊으면서 삭제한다 (확인창에서 사용자가 연결 목록을 보고 승인한 뒤에만 호출됨)
    const deleteInput = buildDeleteInput(target, links);
    const response = await post.call(soa, 'Core-2019-06-DataManagement', 'unlinkAndDeleteObjects', { deleteInput });
    const serviceData = pickServiceData(response);

    // AW Inspector 와 같은 기준: partialErrors 가 있으면 실패, 없으면 서버가 삭제를 수락한 것
    const partialErrors = serviceData.partialErrors || serviceData.PartialErrors || [];
    if (partialErrors.length) {
      const ev = partialErrors[0]?.errorValues?.[0] || partialErrors[0]?.errors?.[0];
      const code = ev?.code ? `[${ev.code}] ` : '';
      throw new Error(`${code}${ev?.message || 'unlinkAndDeleteObjects 실패'}`);
    }

    const deleted = listDeletedUids(serviceData);
    const removed = [...new Set([target.uid, ...deleted])];
    deletedUids.add(uid);
    removed.forEach(id => deletedUids.add(id));
    try {
      if (typeof cdm.removeObjects === 'function') cdm.removeObjects(removed);
      else if (typeof cdm.removeFromCache === 'function') removed.forEach(id => cdm.removeFromCache(id));
    } catch (error) {
      console.error('[PageBridge] cache cleanup failed:', error);
    }
    return { deleted: true, ...info };
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'DELETE_OBJECT') return;

    let reply;
    try {
      reply = await deleteObject(data.uid, !!data.dryRun);
    } catch (error) {
      reply = { deleted: false, error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });

  watchContextChanges();

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'GET_SELECTED') return;

    let reply;
    try {
      const objects = await getContextObjects(data.allProps);
      reply = {
        selected: toPlain(objects.selected) ?? null,
        pselected: toPlain(objects.pselected) ?? null
      };
    } catch (error) {
      reply = { selected: null, error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });

  // FullContext: appCtx.getCtx() 의 전체 값 (selected, pselected, xrt 등 모든 ctx 키)
  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'GET_FULL_CONTEXT') return;

    let reply;
    try {
      const { appCtx } = await ensureServices();
      reply = { ctx: toPlain(appCtx.getCtx?.() || {}) ?? {} };
    } catch (error) {
      reply = { ctx: null, error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });

  // ── Find Object: UID 로 객체 조회 ──
  // 1) dms.loadObjects 로 서버에서 객체를 클라이언트 캐시에 올리고
  // 2) cdm.getObjects([uid]) 로 캐시에서 꺼낸다. 서버에도 없는 UID 는 found: false 로 표시한다.
  async function findObjects(uids) {
    const { cdm, dms } = await ensureServices();
    if (uids.length) await dms.loadObjects(uids);
    const results = [];

    for (const uid of uids) {
      const found = cdm.getObjects([uid]);
      const list = Array.isArray(found) ? found : Object.values(found || {});
      const obj = list.find(item => item?.uid === uid) || null;

      results.push({
        uid,
        found: !!obj,
        type: obj?.type || '',
        name: obj ? (firstString(obj.props?.object_string) || firstString(obj.props?.object_name)) : ''
      });
    }

    return results;
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'FIND_OBJECTS') return;

    let reply;
    try {
      const uids = Array.isArray(data.uids) ? data.uids.slice(0, 100) : [];
      reply = { results: await findObjects(uids) };
    } catch (error) {
      reply = { results: [], error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });

  // ── Find Object 상세: 캐시 객체의 전체 속성 (content 에서 Context Viewer 와 같은 형태로 변환) ──
  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'GET_OBJECT_DETAIL') return;

    let reply;
    try {
      const { cdm } = await ensureServices();
      const cached = cdm.getObject(data.uid);
      if (!cached) {
        reply = { error: '캐시에서 객체를 찾을 수 없습니다' };
      } else if (data.allProps) {
        // 모든 속성: 로드되지 않은 속성까지 서버에서 가져온다
        const obj = await loadAllPropertiesOnce(data.uid);
        reply = { object: toPlain(obj || cached) };
      } else {
        // 기본속성: Context Viewer 와 같이 처음 보았을 때의 속성만 보여준다
        rememberBaseline(cached);
        reply = { object: toPlain(withBaselineProps(cached)) };
      }
    } catch (error) {
      reply = { error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });

  // ── XRT Viewer: 현재 페이지 ctx 의 xrt 읽기 / 쓰기 ──
  // ── AW Inspector 와 같은 SOA 3개로 XRT 읽기 ──
  // 순서: getStyleSheet2 → getDeclarativeStyleSheets → getUnprocessedXRT2 (마지막 응답에서 XRT 를 찾는다)
  const XRT_SOA = {
    styleSheet: { service: 'Internal-AWS2-2016-03-DataManagement', op: 'getStyleSheet2' },
    declarative: { service: 'Internal-AWS2-2016-12-DataManagement', op: 'getDeclarativeStyleSheets' },
    xrt: { service: 'Internal-AWS2-2024-06-DataManagement', op: 'getUnprocessedXRT2' }
  };

  function xrtClientContext() {
    return {
      'ActiveWorkspace:Location': 'com.siemens.splm.clientfx.tcui.xrt.showObjectLocation',
      'ActiveWorkspace:SubLocation': 'com.siemens.splm.client.occmgmt:OccurrenceManagementSubLocation',
      isRedLineMode: '',
      stickyPage: 'false',
      useWalker: 'true'
    };
  }

  // 선택된 객체(uid, type)를 AW Inspector 요청 본문 형식에 넣는다
  function buildXrtInputs(selected) {
    const businessObject = { uid: selected.uid, type: selected.type };
    return {
      styleSheet: {
        processEntireXRT: false,
        input: [{
          businessObject,
          businessObjectType: selected.type,
          styleSheetType: 'SUMMARY',
          clientContext: xrtClientContext(),
          targetPage: '',
          styleSheetLastModDate: ''
        }]
      },
      declarative: {
        processEntireXRT: false,
        input: [{
          targetPage: 'tc_xrt_Content',
          businessObject,
          clientContext: xrtClientContext(),
          businessObjectType: selected.type,
          styleSheetLastModDate: '',
          styleSheetType: 'SUMMARY'
        }]
      },
      xrt: {
        businessObject,
        type: 'H8HDHYPartRevision',
        stylesheetType: 'SUMMARY',
        preferenceLocation: 'Site',
        client: 'AWC',
        location: 'showObjectLocation',
        sublocation: 'OccurrenceManagementSubLocation',
        datasetName: ''
      }
    };
  }

  // 응답 안에서 XML 문자열을 찾는다 (키 이름에 xrt 가 들어간 곳을 먼저 본다)
  function findXrtText(node, depth = 0) {
    if (node === null || node === undefined || depth > 8) return null;
    if (typeof node === 'string') return /^\s*</.test(node) && node.length > 20 ? node : null;
    if (typeof node !== 'object') return null;

    const entries = Object.entries(node).sort(([a], [b]) => Number(/xrt/i.test(b)) - Number(/xrt/i.test(a)));
    for (const [, value] of entries) {
      const found = findXrtText(value, depth + 1);
      if (found) return found;
    }
    return null;
  }

  // 읽기: getUnprocessedXRT2 한 번만 호출한다. 응답의 dsInfo.xrt 가 XRT XML 전체다.
  async function loadXrtFromSoa(selected) {
    const soa = await ensureSoa();
    const post = soa.postUnchecked || soa.post;
    if (!post) throw new Error('SOA post method is not available');

    const inputs = buildXrtInputs(selected);
    let response;
    try {
      response = await post.call(soa, XRT_SOA.xrt.service, XRT_SOA.xrt.op, inputs.xrt);
    } catch (callError) {
      throw new Error(`${XRT_SOA.xrt.op} 실패: ${callError?.message || callError}`);
    }

    const xml = response?.dsInfo?.xrt;
    if (typeof xml === 'string' && xml.trim()) return { xrt: xml, kind: 'string', source: 'soa' };

    // dsInfo.xrt 가 없으면 응답 안에서 '<' 로 시작하는 XML 문자열을 찾고, 그래도 없으면 응답을 JSON 으로 보여 준다
    const text = findXrtText(response);
    if (text) return { xrt: text, kind: 'string', source: 'soa' };

    const keys = Object.keys(response || {}).join(', ') || '(없음)';
    return {
      xrt: toPlain(response) ?? null,
      kind: 'object',
      source: 'soa',
      warning: `dsInfo.xrt 를 찾지 못해 응답을 표시합니다 (최상위 키: ${keys})`
    };
  }

  // 편집용(예정): getStyleSheet2, getDeclarativeStyleSheets 호출. 읽기 경로에서는 호출하지 않는다.
  // 편집(저장) 시 쓰는 요약 dataset: dsInfo.datasetObject = { uid: 'AoFAAEYqJ3uLkA', className: 'Dataset', type: 'XMLRenderingStylesheet' }
  // 편집 기능이 이 두 서비스를 필요로 하면 이 함수를 쓴다.
  async function loadStyleSheetsForEdit(selected) {
    const soa = await ensureSoa();
    const post = soa.postUnchecked || soa.post;
    if (!post) throw new Error('SOA post method is not available');

    const inputs = buildXrtInputs(selected);
    const styleSheet = await post.call(soa, XRT_SOA.styleSheet.service, XRT_SOA.styleSheet.op, inputs.styleSheet);
    const declarative = await post.call(soa, XRT_SOA.declarative.service, XRT_SOA.declarative.op, inputs.declarative);
    return { styleSheet, declarative };
  }

  // GET_XRT: 선택 객체가 있으면 SOA 로 읽고, 없거나 실패하면 appCtx.getCtx('xrt') 값을 쓴다
  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'GET_XRT') return;

    let reply;
    try {
      const { appCtx } = await ensureServices();
      const selected = appCtx.getCtx?.('selected');

      if (selected?.uid) {
        try {
          reply = await loadXrtFromSoa({ uid: selected.uid, type: selected.type || '' });
        } catch (soaError) {
          // SOA 실패 시 ctx 값으로 대신 보여 주고, 원인을 경고로 남긴다
          const raw = appCtx.getCtx?.('xrt');
          reply = {
            xrt: toPlain(raw) ?? null,
            kind: raw === undefined ? 'undefined' : typeof raw,
            source: 'ctx',
            warning: `SOA 호출 실패: ${soaError?.message || soaError}`
          };
        }
      } else {
        const raw = appCtx.getCtx?.('xrt');
        reply = {
          xrt: toPlain(raw) ?? null,
          kind: raw === undefined ? 'undefined' : typeof raw,
          source: 'ctx',
          warning: '선택된 객체가 없어 ctx 값을 표시합니다'
        };
      }
    } catch (error) {
      reply = { xrt: null, error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });

  // SET_XRT: 패널에서 수정한 값을 appCtx 의 xrt 에 등록한다 (문자열 XML 또는 객체 JSON)
  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'SET_XRT') return;

    let reply;
    try {
      const { appCtx } = await ensureServices();
      if (typeof appCtx.registerCtx !== 'function') {
        throw new Error('appCtx.registerCtx 를 사용할 수 없습니다');
      }
      appCtx.registerCtx('xrt', data.value);
      reply = { ok: true, xrt: toPlain(appCtx.getCtx?.('xrt')) ?? null };
    } catch (error) {
      reply = { ok: false, error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });
})();
