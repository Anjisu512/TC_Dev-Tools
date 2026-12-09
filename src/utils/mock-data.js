/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - ContextObserver Mock 데이터 (TABLE 형식)
 * Property | Display Name | Type | Set Cmd | Value
 */

const ContextObserverMockData = {
  /**
   * TABLE 형식의 Context 데이터
   * Property 행단위 구조
   */
  getTableData: () => {
    return [
      // Meta 정보
      {
        property: '[Meta]uid',
        displayName: 'Unique ID',
        type: 'META',
        setCmd: '-',
        value: 'AcBAgAWHJ3uLkA'
      },
      {
        property: '[Meta]type',
        displayName: 'Object Type',
        type: 'META',
        setCmd: '-',
        value: 'H8HDHYECRRevision'
      },
      {
        property: '[Meta]name',
        displayName: 'Object Name',
        type: 'META',
        setCmd: '-',
        value: 'TRD-26-ECR0003/-;2-Check template'
      },
      {
        property: '[Meta]state',
        displayName: 'Object State',
        type: 'META',
        setCmd: '-',
        value: 'Complete'
      },
      {
        property: '[Meta]revision',
        displayName: 'Revision',
        type: 'META',
        setCmd: '-',
        value: '-'
      },

      // Relations
      {
        property: 'H8ECRHasImpactedItem',
        displayName: '변경 대상',
        type: 'Relation[]',
        setCmd: '',
        value: ['QjJAQ8neJ3uLkA', 'wyGAQ8neJ3uLkA']
      },

      // String Arrays
      {
        property: 'awp0CellProperties',
        displayName: '개체 셀 속성',
        type: 'String[]',
        setCmd: '',
        value: [
          '설계 변경 제목:Check template',
          '문서번호:TRD-26-ECR0003',
          '리비전:-'
        ]
      },

      // Additional Properties
      {
        property: 'object_string',
        displayName: '객체 표시명',
        type: 'String',
        setCmd: '',
        value: 'TRD-26-ECR0003 - Check template'
      },
      {
        property: 'creation_date',
        displayName: '작성 일자',
        type: 'DateTime',
        setCmd: '',
        value: '2026-11-20 10:30:00'
      },
      {
        property: 'last_mod_date',
        displayName: '수정 일자',
        type: 'DateTime',
        setCmd: '',
        value: '2026-12-08 11:00:00'
      },
      {
        property: 'owning_user',
        displayName: '소유자',
        type: 'String',
        setCmd: '',
        value: 'user01'
      }
    ];
  },

  /**
   * JSON 형식 (필터링/검색용)
   */
  getFullContext: () => {
    const tableData = ContextObserverMockData.getTableData();
    const contextObj = {
      selectedObject: {
        uid: 'AcBAgAWHJ3uLkA',
        type: 'H8HDHYECRRevision',
        name: 'TRD-26-ECR0003/-;2-Check template'
      },
      properties: {}
    };

    // TABLE 데이터를 JSON으로 변환
    tableData.forEach(row => {
      contextObj.properties[row.property] = {
        displayName: row.displayName,
        type: row.type,
        value: row.value
      };
    });

    return contextObj;
  }
};

// 모듈 내보내기
if (typeof module !== 'undefined' && module.exports) {
  module.exports = ContextObserverMockData;
}
