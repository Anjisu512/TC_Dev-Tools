/*
 * TC Dev Tools (Siemens Teamcenter Active Workspace Dev Tools by. An Jisu)
 * TC Dev Tools 저작권 고지: 저작권은 jsan@spacesolution.kr 에게 있습니다. 모든 권리 보유.
 * 제작자의 허락 없이 무단으로 개조, 복제, 재배포하거나 상업적으로 이용하는 것을 금지합니다.
 * 문의: jsan@spacesolution.kr
 */
/**
 * TC DevTools - 저장소 관리
 * Chrome Storage API를 통한 로컬 데이터 저장 및 로드
 */

const Storage = {
    // 저장소 타입 정의
    STORAGE_TYPES: {
        LOCAL: 'local',      // 프로필별 로컬 저장소
        SYNC: 'sync',        // 동기화 저장소 (여러 디바이스)
        SESSION: 'session'   // 세션 저장소
    },

    /**
     * 데이터 저장 (Chrome Local Storage)
     * @param {string} key - 저장소 키
     * @param {any} value - 저장할 값
     * @param {string} type - 저장소 타입 (local, sync, session)
     * @returns {Promise}
     */
    set: async (key, value, type = 'local') => {
        return new Promise((resolve, reject) => {
            const storage = chrome.storage[type];
            const data = { [key]: value };

            storage.set(data, () => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    console.log(`[Storage] Saved: ${key}`);
                    resolve();
                }
            });
        });
    },

    /**
     * 데이터 로드
     * @param {string} key - 저장소 키
     * @param {string} type - 저장소 타입
     * @returns {Promise}
     */
    get: async (key, type = 'local') => {
        return new Promise((resolve, reject) => {
            const storage = chrome.storage[type];

            storage.get([key], (result) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    resolve(result[key]);
                }
            });
        });
    },

    /**
     * 여러 데이터 로드
     * @param {array} keys - 로드할 키 배열
     * @param {string} type - 저장소 타입
     * @returns {Promise}
     */
    getMultiple: async (keys, type = 'local') => {
        return new Promise((resolve, reject) => {
            const storage = chrome.storage[type];

            storage.get(keys, (result) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    resolve(result);
                }
            });
        });
    },

    /**
     * 모든 데이터 로드
     * @param {string} type - 저장소 타입
     * @returns {Promise}
     */
    getAll: async (type = 'local') => {
        return new Promise((resolve, reject) => {
            const storage = chrome.storage[type];

            storage.get(null, (result) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    resolve(result);
                }
            });
        });
    },

    /**
     * 데이터 삭제
     * @param {string|array} keys - 삭제할 키 또는 키 배열
     * @param {string} type - 저장소 타입
     * @returns {Promise}
     */
    remove: async (keys, type = 'local') => {
        return new Promise((resolve, reject) => {
            const storage = chrome.storage[type];
            const keyArray = Array.isArray(keys) ? keys : [keys];

            storage.remove(keyArray, () => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    console.log(`[Storage] Removed: ${keyArray.join(', ')}`);
                    resolve();
                }
            });
        });
    },

    /**
     * 저장소 초기화
     * @param {string} type - 저장소 타입
     * @returns {Promise}
     */
    clear: async (type = 'local') => {
        return new Promise((resolve, reject) => {
            const storage = chrome.storage[type];

            storage.clear(() => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    console.log(`[Storage] Cleared: ${type}`);
                    resolve();
                }
            });
        });
    },

    /**
     * 사용자 설정 저장
     * @param {object} settings - 설정 객체
     * @returns {Promise}
     */
    saveSettings: async (settings) => {
        return Storage.set('settings', settings, 'sync');
    },

    /**
     * 사용자 설정 로드
     * @returns {Promise}
     */
    loadSettings: async () => {
        const settings = await Storage.get('settings', 'sync');
        return settings || Storage._getDefaultSettings();
    },

    /**
     * 기본 설정 반환
     * @private
     */
    _getDefaultSettings: () => {
        return {
            theme: 'light',
            jsonIndent: 2,
            autoFormat: true,
            showMockWarning: true,
            defaultLanguage: 'ko',
            tcVersion: 'auto',
            awcVersion: 'auto'
        };
    },

    /**
     * 개발 로그 저장 (최대 100개 항목)
     * @param {object} logEntry - 로그 항목
     * @returns {Promise}
     */
    addLog: async (logEntry) => {
        let logs = await Storage.get('devLogs', 'local') || [];

        if (!Array.isArray(logs)) {
            logs = [];
        }

        logs.unshift({
            ...logEntry,
            timestamp: new Date().toISOString()
        });

        // 최대 100개 항목 유지
        if (logs.length > 100) {
            logs = logs.slice(0, 100);
        }

        await Storage.set('devLogs', logs, 'local');
    },

    /**
     * 개발 로그 로드
     * @returns {Promise}
     */
    getLogs: async () => {
        const logs = await Storage.get('devLogs', 'local');
        return logs || [];
    },

    /**
     * 개발 로그 초기화
     * @returns {Promise}
     */
    clearLogs: async () => {
        await Storage.remove('devLogs', 'local');
    },

    /**
     * 최근 JSON 입력 저장 (최대 10개)
     * @param {string} jsonData - JSON 데이터
     * @returns {Promise}
     */
    addRecentJson: async (jsonData) => {
        let recent = await Storage.get('recentJson', 'local') || [];

        if (!Array.isArray(recent)) {
            recent = [];
        }

        // 중복 제거
        recent = recent.filter(item => item !== jsonData);

        recent.unshift(jsonData);

        // 최대 10개 항목 유지
        if (recent.length > 10) {
            recent = recent.slice(0, 10);
        }

        await Storage.set('recentJson', recent, 'local');
    },

    /**
     * 최근 JSON 로드
     * @returns {Promise}
     */
    getRecentJson: async () => {
        const recent = await Storage.get('recentJson', 'local');
        return recent || [];
    },

    /**
     * 즐겨찾는 코드 스니펫 저장
     * @param {string} name - 스니펫 이름
     * @param {string} code - 코드
     * @param {string} language - 언어
     * @returns {Promise}
     */
    saveFavorite: async (name, code, language = 'javascript') => {
        let favorites = await Storage.get('favoriteSnippets', 'sync') || [];

        if (!Array.isArray(favorites)) {
            favorites = [];
        }

        // 같은 이름의 스니펫이 있으면 업데이트
        const existingIndex = favorites.findIndex(item => item.name === name);

        const snippet = {
            name,
            code,
            language,
            savedAt: new Date().toISOString()
        };

        if (existingIndex >= 0) {
            favorites[existingIndex] = snippet;
        } else {
            favorites.push(snippet);
        }

        await Storage.set('favoriteSnippets', favorites, 'sync');
    },

    /**
     * 즐겨찾는 코드 스니펫 로드
     * @returns {Promise}
     */
    getFavorites: async () => {
        const favorites = await Storage.get('favoriteSnippets', 'sync');
        return favorites || [];
    },

    /**
     * 즐겨찾는 코드 스니펫 삭제
     * @param {string} name - 스니펫 이름
     * @returns {Promise}
     */
    removeFavorite: async (name) => {
        let favorites = await Storage.get('favoriteSnippets', 'sync') || [];

        if (Array.isArray(favorites)) {
            favorites = favorites.filter(item => item.name !== name);
            await Storage.set('favoriteSnippets', favorites, 'sync');
        }
    },

    /**
     * 테마 설정 저장
     * @param {string} theme - 테마 (light, dark)
     * @returns {Promise}
     */
    setTheme: async (theme) => {
        const settings = await Storage.loadSettings();
        settings.theme = theme;
        await Storage.saveSettings(settings);
    },

    /**
     * 테마 설정 로드
     * @returns {Promise}
     */
    getTheme: async () => {
        const settings = await Storage.loadSettings();
        return settings.theme || 'light';
    },

    /**
     * 버전 정보 저장
     * @param {object} versionInfo - 버전 정보
     * @returns {Promise}
     */
    saveVersionInfo: async (versionInfo) => {
        await Storage.set('versionInfo', versionInfo, 'sync');
    },

    /**
     * 버전 정보 로드
     * @returns {Promise}
     */
    getVersionInfo: async () => {
        return await Storage.get('versionInfo', 'sync');
    },

    /**
     * 저장소 크기 정보 조회
     * @param {string} type - 저장소 타입
     * @returns {Promise}
     */
    getStorageInfo: async (type = 'local') => {
        return new Promise((resolve, reject) => {
            chrome.storage[type].getBytesInUse(null, (bytes) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    const quota = chrome.storage[type].QUOTA_BYTES || 10485760; // 10MB
                    resolve({
                        used: bytes,
                        total: quota,
                        percentage: ((bytes / quota) * 100).toFixed(2)
                    });
                }
            });
        });
    }
};

// 모듈 내보내기
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Storage;
}
