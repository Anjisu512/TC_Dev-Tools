/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - 포맷팅 유틸리티
 * JSON, 코드 등의 포맷팅 및 가독성 개선
 */

const Formatter = {
    /**
     * JSON 문자열을 포맷하여 반환
     * @param {string} jsonString - 포맷할 JSON 문자열
     * @param {number} indent - 들여쓰기 칸수 (기본값: 2)
     * @returns {object} { success: boolean, data: formatted JSON or error message }
     */
    formatJson: (jsonString, indent = 2) => {
        try {
            if (!jsonString || jsonString.trim() === '') {
                return {
                    success: false,
                    message: 'JSON 데이터를 입력해주세요.'
                };
            }

            const parsed = JSON.parse(jsonString);
            const formatted = JSON.stringify(parsed, null, indent);

            return {
                success: true,
                data: formatted,
                info: `${Formatter._countLines(formatted)} 줄, ${Formatter._getSize(formatted)}`
            };
        } catch (error) {
            return {
                success: false,
                message: `JSON 파싱 오류: ${error.message}`
            };
        }
    },

    /**
     * JSON 문자열을 최소화 (한 줄로)
     * @param {string} jsonString - JSON 문자열
     * @returns {object} { success: boolean, data: minified JSON }
     */
    minifyJson: (jsonString) => {
        try {
            const parsed = JSON.parse(jsonString);
            const minified = JSON.stringify(parsed);

            return {
                success: true,
                data: minified,
                info: `${minified.length} bytes`
            };
        } catch (error) {
            return {
                success: false,
                message: `JSON 파싱 오류: ${error.message}`
            };
        }
    },

    /**
     * JavaScript 객체를 JSON 문자열로 변환
     * @param {object} obj - JavaScript 객체
     * @param {number} indent - 들여쓰기 칸수
     * @returns {string} 포맷된 JSON 문자열
     */
    objectToJson: (obj, indent = 2) => {
        try {
            return JSON.stringify(obj, null, indent);
        } catch (error) {
            return `Error: ${error.message}`;
        }
    },

    /**
     * JSON 경로에서 값 추출
     * @param {object} obj - JSON 객체
     * @param {string} path - 점 표기법 경로 (예: "data.user.name")
     * @returns {any} 경로의 값
     */
    getValueByPath: (obj, path) => {
        const keys = path.split('.');
        let result = obj;

        for (const key of keys) {
            if (result && typeof result === 'object' && key in result) {
                result = result[key];
            } else {
                return undefined;
            }
        }

        return result;
    },

    /**
     * JSON에서 특정 키로 검색
     * @param {object} obj - JSON 객체
     * @param {string} searchKey - 검색할 키
     * @returns {array} 매칭된 항목 배열
     */
    searchInJson: (obj, searchKey) => {
        const results = [];

        const search = (current, path = '') => {
            if (typeof current === 'object' && current !== null) {
                for (const key in current) {
                    if (key.toLowerCase().includes(searchKey.toLowerCase())) {
                        results.push({
                            path: path ? `${path}.${key}` : key,
                            key: key,
                            value: current[key]
                        });
                    }
                    search(current[key], path ? `${path}.${key}` : key);
                }
            }
        };

        search(obj);
        return results;
    },

    /**
     * 코드에 구문 강조 추가
     * @param {string} code - 소스 코드
     * @param {string} language - 언어 타입 (javascript, json 등)
     * @returns {string} HTML 형식의 강조된 코드
     */
    highlightCode: (code, language = 'javascript') => {
        if (language === 'json') {
            return Formatter._highlightJson(code);
        } else if (language === 'javascript') {
            return Formatter._highlightJavaScript(code);
        }
        return code;
    },

    /**
     * JSON 구문 강조
     * @private
     */
    _highlightJson: (json) => {
        return json
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g, (match) => {
                let cls = 'number';
                if (/^"/.test(match)) {
                    cls = /:$/.test(match) ? 'key' : 'string';
                } else if (/true|false/.test(match)) {
                    cls = 'boolean';
                } else if (/null/.test(match)) {
                    cls = 'null';
                }
                return `<span class="${cls}">${match}</span>`;
            });
    },

    /**
     * JavaScript 구문 강조
     * @private
     */
    _highlightJavaScript: (code) => {
        return code
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/\b(let|const|var|function|return|if|else|for|while|do|switch|case|break|continue|new|this|super|extends|class)\b/g, '<span class="keyword">$1</span>')
            .replace(/\/\/.*$/gm, '<span class="comment">$&</span>')
            .replace(/\/\*[\s\S]*?\*\//g, '<span class="comment">$&</span>')
            .replace(/(['"])(?:\\.|[^\\\1])*?\1/g, '<span class="string">$&</span>')
            .replace(/\b(true|false|null|undefined)\b/g, '<span class="boolean">$1</span>')
            .replace(/\b\d+\b/g, '<span class="number">$&</span>');
    },

    /**
     * 줄 수 계산
     * @private
     */
    _countLines: (text) => {
        return text.split('\n').length;
    },

    /**
     * 파일 크기 표시
     * @private
     */
    _getSize: (text) => {
        const bytes = new Blob([text]).size;
        if (bytes < 1024) {
            return `${bytes}B`;
        } else if (bytes < 1024 * 1024) {
            return `${(bytes / 1024).toFixed(2)}KB`;
        } else {
            return `${(bytes / (1024 * 1024)).toFixed(2)}MB`;
        }
    },

    /**
     * 타이머 포맷팅 (밀리초를 가독성 있는 형식으로)
     * @param {number} ms - 밀리초
     * @returns {string} 포맷된 시간
     */
    formatDuration: (ms) => {
        if (ms < 1000) {
            return `${ms}ms`;
        } else if (ms < 60000) {
            return `${(ms / 1000).toFixed(2)}s`;
        } else {
            return `${(ms / 60000).toFixed(2)}m`;
        }
    },

    /**
     * 타임스탬프 포맷팅
     * @param {string} timestamp - ISO 타임스탬프
     * @returns {string} 포맷된 시간
     */
    formatTimestamp: (timestamp) => {
        try {
            const date = new Date(timestamp);
            return date.toLocaleString('ko-KR');
        } catch (error) {
            return timestamp;
        }
    },

    /**
     * 데이터 타입 감지
     * @param {any} value - 값
     * @returns {string} 타입 문자열
     */
    getDataType: (value) => {
        if (value === null) return 'null';
        if (Array.isArray(value)) return 'array';
        if (typeof value === 'object') return 'object';
        return typeof value;
    },

    /**
     * 깊이 있는 객체 복사
     * @param {object} obj - 복사할 객체
     * @returns {object} 복사된 객체
     */
    deepCopy: (obj) => {
        if (obj === null || typeof obj !== 'object') {
            return obj;
        }

        if (obj instanceof Date) {
            return new Date(obj.getTime());
        }

        if (obj instanceof Array) {
            return obj.map(item => Formatter.deepCopy(item));
        }

        if (obj instanceof Object) {
            const copy = {};
            for (const key in obj) {
                if (obj.hasOwnProperty(key)) {
                    copy[key] = Formatter.deepCopy(obj[key]);
                }
            }
            return copy;
        }
    }
};

// 모듈 내보내기
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Formatter;
}
