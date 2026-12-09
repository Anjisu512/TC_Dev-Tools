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

  // AWC appCtx 를 한 번 읽어 두고, Context(Location·SubLocation)를 현재 화면 값에서 가져온다
  let workspaceAppCtx = null;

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
            workspaceAppCtx = appCtx;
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
    xrt: { service: 'Internal-AWS2-2024-06-DataManagement', op: 'getUnprocessedXRT2' },
    save: { service: 'Internal-AWS2-2024-06-DataManagement', op: 'saveXRT2' },
    search: { service: 'Query-2014-11-Finder', op: 'performSearch' },
    savedQueries: { service: 'Query-2006-03-SavedQuery', op: 'getSavedQueries' }
  };

  // 마지막으로 SOA 에서 읽은 dsInfo (저장할 때 datasetObject·stylesheetContext 등을 그대로 보낸다)
  let xrtSaveContext = null;

  // 현재 AWC appCtx 의 문자열 값 (없으면 '')
  function workspaceCtx(key) {
    const value = workspaceAppCtx?.getCtx?.('locationContext')?.[key];
    return typeof value === 'string' ? value : '';
  }

  // 'com.siemens.splm.client.occmgmt:OccurrenceManagementSubLocation' → 'OccurrenceManagementSubLocation'
  function shortCtxName(value) {
    return String(value || '').split(/[.:]/).pop();
  }

  function xrtClientContext() {
    return {
      'ActiveWorkspace:Location': workspaceCtx('ActiveWorkspace:Location'),
      'ActiveWorkspace:SubLocation': workspaceCtx('ActiveWorkspace:SubLocation'),
      isRedLineMode: '',
      stickyPage: 'false',
      useWalker: 'true'
    };
  }

  // 선택된 객체(uid, type)를 AW Inspector 요청 본문 형식에 넣는다
  // styleCtx: getStyleSheet2 응답의 context. xrt 요청은 이 값을 그대로 쓰고, 없으면 xrt 는 null
  function buildXrtInputs(selected, styleCtx = null) {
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
      xrt: styleCtx ? {
        businessObject,
        type: styleCtx.type || selected.type || '',
        stylesheetType: styleCtx.stylesheetType || '',
        preferenceLocation: styleCtx.preferenceLocation || '',
        client: styleCtx.client || '',
        location: shortCtxName(styleCtx.location),
        sublocation: shortCtxName(styleCtx.sublocation),
        datasetName: ''
      } : null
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

  // 응답 dsInfo.datasetObject 에서 object_name 을 찾는다 (plain 값 또는 props 형식 모두 처리)
  function datasetFileName(response) {
    const dsInfo = response?.dsInfo || {};

    // 1순위: stylesheetContext.datasetName (요청 Context 로 실제 읽힌 스타일시트 이름)
    const contextName = String(dsInfo.stylesheetContext?.datasetName || '').trim();
    if (contextName) return contextName;

    // 2순위: datasetObject.object_name (없는 경우가 많다)
    const dataset = dsInfo.datasetObject;
    if (dataset && typeof dataset.object_name === 'string' && dataset.object_name.trim()) return dataset.object_name.trim();

    // 3순위: ServiceData 에서 같은 uid 객체의 object_name
    const modelObject = dataset?.uid ? response?.ServiceData?.modelObjects?.[dataset.uid] : null;
    return firstString(modelObject?.props?.object_name).trim();
  }

  // 읽기: getUnprocessedXRT2 한 번만 호출한다. 응답의 dsInfo.xrt 가 XRT XML 전체다.
  async function loadXrtFromSoa(selected, datasetName = '', styleCtx = null) {
    if (!styleCtx) throw new Error('getStyleSheet2 의 context 가 없어 getUnprocessedXRT2 를 요청할 수 없습니다');
    const soa = await ensureSoa();
    const post = soa.postUnchecked || soa.post;
    if (!post) throw new Error('SOA post method is not available');

    const inputs = buildXrtInputs(selected, styleCtx);
    // 데이터셋 이름으로 검색하면 xrt 입력의 datasetName 에 넣는다 (비어 있으면 선택 객체의 XRT)
    // 정확한 데이터셋 이름으로 읽는다 (이름 검색은 SEARCH_XRT 에서 한다)
    if (datasetName) inputs.xrt.datasetName = datasetName;
    let response;
    try {
      response = await post.call(soa, XRT_SOA.xrt.service, XRT_SOA.xrt.op, inputs.xrt);
    } catch (callError) {
      throw new Error(`${XRT_SOA.xrt.op} 실패: ${callError?.message || callError}`);
    }

    // 파일명: 응답 dsInfo.datasetObject 의 object_name (XRT 를 담은 데이터셋 이름)
    const name = datasetFileName(response);

    // 저장에 쓸 dsInfo 를 보관한다 (datasetObject 가 있어야 저장할 수 있다)
    const dsInfo = toPlain(response?.dsInfo);
    xrtSaveContext = dsInfo && typeof dsInfo === 'object' && dsInfo.datasetObject ? dsInfo : null;
    const saveable = !!xrtSaveContext;

    // 정보 화면용: 데이터셋 이름·UID 와 실제 요청에 쓴 Context 값
    const dsObject = response?.dsInfo?.datasetObject || {};
    const info = {
      name,
      uid: typeof dsObject.uid === 'string' ? dsObject.uid : '',
      objectType: selected.type || '',
      location: xrtClientContext()['ActiveWorkspace:Location'],
      client: inputs.xrt.client,
      type: inputs.xrt.type,
      stylesheetLocation: inputs.xrt.location,
      sublocation: inputs.xrt.sublocation,
      xrtType: inputs.xrt.stylesheetType
    };

    const xml = response?.dsInfo?.xrt;
    if (typeof xml === 'string' && xml.trim()) return { xrt: xml, kind: 'string', source: 'soa', name, saveable, info };

    // dsInfo.xrt 가 없으면 응답 안에서 '<' 로 시작하는 XML 문자열을 찾고, 그래도 없으면 응답을 JSON 으로 보여 준다
    const text = findXrtText(response);
    if (text) return { xrt: text, kind: 'string', source: 'soa', name, saveable, info };

    const keys = Object.keys(response || {}).join(', ') || '(없음)';
    return {
      xrt: toPlain(response) ?? null,
      kind: 'object',
      source: 'soa',
      warning: `dsInfo.xrt 를 찾지 못해 응답을 표시합니다 (최상위 키: ${keys})`
    };
  }

  // getStyleSheet2: 선택 객체의 SUMMARY 스타일시트 XML 과 응답 context (client, type, location, sublocation, stylesheetType, preferenceLocation)
  async function fetchStyleSheet(selected) {
    const soa = await ensureSoa();
    const post = soa.postUnchecked || soa.post;
    if (!post) throw new Error('SOA post method is not available');

    // Location·SubLocation 이 비어 있으면 요청을 보내지 않는다 (빈 값으로 보내면 다른 스타일시트가 온다)
    const location = workspaceCtx('ActiveWorkspace:Location');
    const subLocation = workspaceCtx('ActiveWorkspace:SubLocation');
    if (!location || !subLocation) {
      throw new Error(`AWC ctx 에서 Location/SubLocation 을 찾지 못해 getStyleSheet2 를 보내지 않았습니다 (Location: '${location}', SubLocation: '${subLocation}')`);
    }

    const { styleSheet } = buildXrtInputs(selected, null);
    let response;
    try {
      response = await post.call(soa, XRT_SOA.styleSheet.service, XRT_SOA.styleSheet.op, styleSheet);
    } catch (callError) {
      throw new Error(`${XRT_SOA.styleSheet.op} 실패: ${callError?.message || callError}`);
    }

    const out = response?.output?.[0] || {};
    const content = out.datasetInfo?.datasetContent;
    return {
      xml: typeof content === 'string' ? content : '',
      context: toPlain(out.context) || null
    };
  }

  // 연계 읽기: getStyleSheet2 의 context 로 getUnprocessedXRT2 를 요청한다 (불러오기·요약 공통)
  async function readStyleChain(selected, datasetName = '') {
    const styleSheet = await fetchStyleSheet(selected);
    const xrt = await loadXrtFromSoa(selected, datasetName, styleSheet.context);
    return { styleSheet, xrt };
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
      const datasetName = typeof data.datasetName === 'string' ? data.datasetName.trim() : '';

      if (datasetName) {
        // 데이터셋 이름 검색: 선택 객체를 기준으로 그 이름의 XRT 를 읽는다
        if (!selected?.uid) throw new Error('데이터셋을 검색하려면 Teamcenter 에서 객체를 먼저 선택하세요');
        reply = (await readStyleChain({ uid: selected.uid, type: selected.type || '' }, datasetName)).xrt;
      } else if (selected?.uid) {
        try {
          reply = (await readStyleChain({ uid: selected.uid, type: selected.type || '' })).xrt;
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

  // SAVE_XRT: 편집한 XML 을 saveXRT2 SOA 로 서버에 저장한다 (마지막 읽기 응답의 dsInfo 를 바탕으로 보낸다)
  async function saveXrtToSoa(xml) {
    if (!xrtSaveContext) {
      throw new Error('SOA 로 읽은 XRT 만 저장할 수 있습니다. 불러오기를 다시 눌러 주세요');
    }
    const soa = await ensureSoa();
    const post = soa.postUnchecked || soa.post;
    if (!post) throw new Error('SOA post method is not available');

    const inputs = { dsInfos: [{ ...xrtSaveContext, xrt: xml }] };
    try {
      await post.call(soa, XRT_SOA.save.service, XRT_SOA.save.op, inputs);
    } catch (callError) {
      throw new Error(`${XRT_SOA.save.op} 실패: ${callError?.message || callError}`);
    }
    xrtSaveContext = { ...xrtSaveContext, xrt: xml };
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'SAVE_XRT') return;

    let reply;
    try {
      if (typeof data.value !== 'string' || !data.value.trim()) throw new Error('저장할 내용이 없습니다');
      await saveXrtToSoa(data.value);
      reply = { ok: true };
    } catch (error) {
      reply = { ok: false, error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });

  // 저장된 검색 목록(getSavedQueries)에서 이름이 SAVED_QUERY_NAME 인 항목의 query.uid 를 찾는다
  const SAVED_QUERY_NAME = 'General...';

  async function findSavedQueryUid(soa, post) {
    let response;
    try {
      response = await post.call(soa, XRT_SOA.savedQueries.service, XRT_SOA.savedQueries.op, {});
    } catch (callError) {
      throw new Error(`${XRT_SOA.savedQueries.op} 실패: ${callError?.message || callError}`);
    }

    // 응답 목록 키는 queries (구버전 savedQueries 도 함께 본다)
    const list = Array.isArray(response?.queries) ? response.queries
      : Array.isArray(response?.savedQueries) ? response.savedQueries
        : [];
    const match = list.find((item) => item?.name === SAVED_QUERY_NAME);
    const uid = match?.query?.uid;
    if (!uid) {
      const names = list.map((item) => item?.name).filter(Boolean).join(', ') || '(없음)';
      throw new Error(`'${SAVED_QUERY_NAME}' 이름의 저장된 검색을 찾지 못했습니다 (응답 이름: ${names})`);
    }
    return uid;
  }

  // SEARCH_XRT: 저장된 검색(Awp0SavedQuerySearchProvider)으로 XMLRenderingStylesheet 를 이름 앞뒤 LIKE 로 찾는다.
  // queryUID 는 넣지 않는다 (프로젝트마다 다르므로 provider 와 type 으로만 검색한다)
  async function searchXrtStylesheets(keyword) {
    const soa = await ensureSoa();
    const post = soa.postUnchecked || soa.post;
    if (!post) throw new Error('SOA post method is not available');

    // 저장된 검색 목록에서 이름이 'General' 로 시작하는 항목의 query.uid 를 queryUID 로 쓴다 (uid 는 하드코딩하지 않는다)
    const queryUID = await findSavedQueryUid(soa, post);

    const searchInput = {
      providerName: 'Awp0SavedQuerySearchProvider',
      searchCriteria: {
        queryUID,
        typeOfSearch: 'ADVANCED_SEARCH',
        Name: `*${keyword.replace(/\*/g, '')}*`,
        Type: 'XMLRenderingStylesheet'
      },
      startIndex: 0,
      maxToReturn: 1000,
      maxToLoad: 1000,
      attributesToInflate: ['object_name', 'object_string', 'owning_user', 'last_mod_date', 'object_type'],
      searchFilterMap: {},
      searchSortCriteria: [{ fieldName: 'last_mod_date', sortDirection: 'DESC' }],
      searchFilterFieldSortType: 'Priority',
      internalPropertyName: ''
    };

    let response;
    try {
      response = await post.call(soa, XRT_SOA.search.service, XRT_SOA.search.op, { searchInput });
    } catch (callError) {
      throw new Error(`${XRT_SOA.search.op} 실패: ${callError?.message || callError}`);
    }

    const seen = new Set();
    const candidates = [];
    for (const obj of Object.values(response?.ServiceData?.modelObjects || {})) {
      const name = firstString(obj?.props?.object_name);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      candidates.push({ uid: obj.uid || '', name });
    }
    return candidates;
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'SEARCH_XRT') return;

    let reply;
    try {
      const keyword = typeof data.keyword === 'string' ? data.keyword.trim() : '';
      if (!keyword) throw new Error('검색어를 입력하세요');
      reply = { candidates: await searchXrtStylesheets(keyword) };
    } catch (error) {
      reply = { candidates: [], error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });

  // GET_SUMMARY_XML: 현재 선택 객체의 SUMMARY stylesheet XML 을 getStyleSheet2 로 읽는다 (선택이 바뀔 때 자동 호출, 읽기 전용)
  async function loadSummaryXml(selected) {
    // 불러오기와 같은 연계 체인(getStyleSheet2 → getUnprocessedXRT2)을 쓴다.
    // 요약은 읽기 전용이므로 저장용 xrtSaveContext 는 이전 값으로 되돌린다.
    const prevSaveContext = xrtSaveContext;
    try {
      const chain = await readStyleChain(selected);
      return { xml: chain.styleSheet.xml, name: chain.xrt.name || '', info: chain.xrt.info || null };
    } finally {
      xrtSaveContext = prevSaveContext;
    }
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'GET_SUMMARY_XML') return;

    let reply;
    try {
      const { appCtx } = await ensureServices();
      const selected = appCtx.getCtx?.('selected');
      if (!selected?.uid) throw new Error('선택된 객체가 없습니다');
      const summary = await loadSummaryXml({ uid: selected.uid, type: selected.type || '' });
      reply = { uid: selected.uid, ...summary };
    } catch (error) {
      reply = { uid: '', xml: '', error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });

  // ── BOM Viewer: UID 로 BOM 창을 만들고 최상위 BOMLine 을 읽는다 (Cad-2013-05-StructureManagement/createBOMWindows2) ──
  // 요청 형식은 실제 응답 확인 결과 그대로 쓴다. 구조 정보 외의 칸은 서버가 채우지 않는 자리표시자다.
  const BOM_SOA = { service: 'Cad-2013-05-StructureManagement', op: 'createBOMWindows2' };
  const BOM_EXPAND_SOA = { service: 'Cad-2008-06-StructureManagement', op: 'expandPSAllLevels' };
  // 서버에 만든 BOM 창을 닫는다 (닫지 않으면 창이 쌓여 느려진다). 서비스·연산 이름은 확인이 필요하다
  const BOM_CLOSE_SOA = { service: 'Cad-2007-01-StructureManagement', op: 'closeBOMWindows' };
  // 마지막으로 만든 BOM 창과 캐시에 넣은 객체 uid (초기화·재검색 때 정리한다)
  let bomState = { windowUid: '', objectUids: [] };

  /** 만든 BOM 창을 서버에서 닫고, 캐시에 넣은 BOM 객체도 지운다 */
  async function releaseBom() {
    const { windowUid, objectUids } = bomState;
    bomState = { windowUid: '', objectUids: [] };
    if (!windowUid && !objectUids.length) return;

    if (windowUid) {
      try {
        const soa = await ensureSoa();
        const post = soa.postUnchecked || soa.post;
        if (post) await post.call(soa, BOM_CLOSE_SOA.service, BOM_CLOSE_SOA.op, { bomWindows: [{ uid: windowUid, type: 'BOMWindow' }] });
      } catch (error) {
        console.error('[PageBridge] closeBOMWindows failed:', error);
      }
    }

    try {
      const { cdm } = await ensureServices();
      if (objectUids.length && typeof cdm.removeObjects === 'function') cdm.removeObjects(objectUids);
    } catch (error) {
      console.error('[PageBridge] BOM cache cleanup failed:', error);
    }
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'BOM_RESET') return;

    let reply;
    try {
      await releaseBom();
      reply = { ok: true };
    } catch (error) {
      reply = { ok: false, error: error?.message || String(error) };
    }
    sendReply(data.requestId, reply);
  });
  const bomPlaceholder = () => ({ uid: 'AAAAAAAAAAAAAA', type: 'unknownType' });

  function buildBomInput(itemRev) {
    return {
      info: [{
        clientId: 'bom-explorer-p1',
        itemRev: { uid: itemRev.uid, type: itemRev.type },
        item: bomPlaceholder(),
        bomView: bomPlaceholder(),
        revRuleConfigInfo: {
          clientId: '',
          revRule: bomPlaceholder(),
          props: {
            unitNo: 0,
            date: '',
            today: false,
            endItem: bomPlaceholder(),
            endItemRevision: bomPlaceholder(),
            overrideFolders: []
          }
        },
        objectsForConfigure: [],
        activeAssemblyArrangement: bomPlaceholder(),
        configContext: bomPlaceholder(),
        bomWinPropFlagMap: {}
      }]
    };
  }

  // expandPSAllLevels 입력: 루트 BOMLine 을 기준으로 전 레벨을 한 번에 전개한다 (Excel Export 와 같은 방식)
  function buildExpandPSAllLevelsInput(bl) {
    return {
      info: {
        parentBomLines: [{ uid: bl.uid, type: bl.type }],
        excludeFilter: 'None2'
      },
      pref: { expItemRev: true }
    };
  }

  function bomNodeOf(props, uid, position) {
    const p = props || {};
    const label = firstString(p.bl_rev_object_name) || firstString(p.object_string) || uid;
    const itemId = firstString(p.bl_item_current_id);
    const revId = firstString(p.bl_rev_item_revision_id);
    return {
      uid,
      position,
      qty: firstString(p.bl_quantity) || '1',
      itemId,
      revId,
      seq: firstString(p.awb0Sequence) || firstString(p.bl_sequence_no) || '',
      label,
      detail: [itemId, revId].filter(Boolean).join(' / '),
      children: []
    };
  }

  /**
   * 같은 부모 아래에서 품번·리비전·awb0Sequence 가 모두 같은 BOMLine 만 한 행으로 압축한다.
   * 압축된 행의 수량은 합산하고, 흡수된 행의 하위 노드는 유지 행에 이어 붙인 뒤 같은 규칙으로 다시 압축한다.
   * 나머지 행은 압축하지 않는다.
   */
  function compressBomTree(root) {
    const compress = (node) => {
      const kept = new Map();
      const list = [];
      (node.children || []).forEach((child) => {
        const key = child.itemId ? `${child.itemId}\u0001${child.revId}\u0001${child.seq}` : `uid:${child.uid}`;
        const first = kept.get(key);
        if (first) {
          first.count += 1;
          const sum = Number(first.qty) + Number(child.qty);
          if (Number.isFinite(sum)) first.qty = String(sum);
          first.children.push(...(child.children || []));
        } else {
          child.count = 1;
          kept.set(key, child);
          list.push(child);
        }
      });
      // 압축 후 빈 번호가 생기지 않도록 남은 행 기준으로 위치번호를 다시 매긴다
      list.forEach((c, i) => { c.position = `${node.position}.${i + 1}`; });
      list.forEach(compress);
      node.children = list;
    };
    if (root) compress(root);
    return root;
  }

  function countBomNodes(node) {
    return node ? 1 + (node.children || []).reduce((sum, c) => sum + countBomNodes(c), 0) : 0;
  }

  /**
   * expandPSAllLevels 응답으로 트리를 만든다.
   * 응답 output[] 의 parent.bomLine 을 키로, children[].bomLine 을 값으로 하는 Map 을 만들고 루트부터 재귀로 붙인다 (Excel Export 와 같은 방식).
   * @returns {{root: object, lineCount: number}}
   */
  function buildBomTree(expandedResponse, rootBl, modelObjects) {
    const childrenMap = new Map();
    (expandedResponse?.output || []).forEach((item) => {
      const parentUid = item?.parent?.bomLine?.uid;
      if (!parentUid) return;
      childrenMap.set(parentUid, (item.children || []).map(c => c.bomLine).filter(Boolean));
    });

    const visited = new Set();
    const build = (bl, position) => {
      if (!bl?.uid || visited.has(bl.uid)) return null;
      visited.add(bl.uid);
      const props = modelObjects?.[bl.uid]?.props || bl.props || {};
      const node = bomNodeOf(props, bl.uid, position);
      (childrenMap.get(bl.uid) || []).forEach((child, index) => {
        const childNode = build(child, `${position}.${index + 1}`);
        if (childNode) node.children.push(childNode);
      });
      return node;
    };

    const root = compressBomTree(build(rootBl, '1'));
    // 완료 안내 개수는 압축 후 최종 행 수
    return { root, lineCount: countBomNodes(root) };
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;

    const data = event.data;
    if (data?.source !== 'tc-devtools-content' || data.type !== 'BOM_LOAD') return;

    let reply;
    try {
      const uid = String(data.uid || '').trim();
      if (!uid) throw new Error('UID 가 비어 있습니다');

      const [found] = await findObjects([uid]);
      if (!found?.found || !found.type) throw new Error(`UID ${uid} 객체를 찾을 수 없습니다`);

      const soa = await ensureSoa();
      const post = soa.postUnchecked || soa.post;
      if (!post) throw new Error('SOA post method is not available');

      const failIfPartial = (res, op) => {
        const errs = pickServiceData(res).partialErrors || [];
        if (errs.length) {
          const ev = errs[0]?.errorValues?.[0] || errs[0]?.errors?.[0];
          throw new Error(ev?.message || `${op} 실패`);
        }
      };

      // 이전 검색의 BOM 창과 캐시를 먼저 정리한다
      await releaseBom();

      const created = await post.call(soa, BOM_SOA.service, BOM_SOA.op, buildBomInput({ uid, type: found.type }));
      failIfPartial(created, BOM_SOA.op);
      const bl = created?.output?.[0]?.bomLine;
      if (!bl?.uid) throw new Error('BOM 최상위 BOMLine 을 찾지 못했습니다');
      bomState.windowUid = created?.output?.[0]?.bomWindow?.uid || '';

      // 최상위부터 전 레벨을 한 번에 전개한다
      const expanded = await post.call(soa, BOM_EXPAND_SOA.service, BOM_EXPAND_SOA.op, buildExpandPSAllLevelsInput(bl));
      failIfPartial(expanded, BOM_EXPAND_SOA.op);

      const modelObjects = {
        ...(pickServiceData(created).modelObjects || {}),
        ...(pickServiceData(expanded).modelObjects || {})
      };
      bomState.objectUids = Object.keys(modelObjects);
      const built = buildBomTree(expanded, bl, modelObjects);
      reply = { root: built.root, lineCount: built.lineCount, bomWindow: bomState.windowUid };
    } catch (error) {
      reply = { error: error?.message || String(error) };
    }

    sendReply(data.requestId, reply);
  });
})();
