// ========================================
// 공통 파일 API 모듈
// Electron과 Web 환경 모두 지원
// ========================================

// Electron 환경 여부 감지
const isElectron = window.electronAPI?.isElectron === true;

/**
 * Web 환경 파일 저장 (File System Access API → Blob 다운로드 폴백)
 * @param {string} content - 저장할 내용
 * @param {string} suggestedName - 제안 파일명
 * @returns {Promise<boolean|null>} 성공 여부 (null = 사용자가 취소)
 */
async function saveFileWeb(content, suggestedName) {
    if ('showSaveFilePicker' in window && window.showSaveFilePicker) {
        try {
            const handle = await window.showSaveFilePicker({
                suggestedName,
                types: [{
                    description: 'JSON Files',
                    accept: { 'application/json': ['.json'] }
                }]
            });
            const writable = await handle.createWritable();
            await writable.write(content);
            await writable.close();
            return true;
        } catch (e) {
            if (e.name === 'AbortError') return null;
            console.error(e);
            return false;
        }
    } else {
        // 폴백: Blob 다운로드
        const blob = new Blob([content], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        // 파일명 보안 검증
        const safeName = suggestedName.replace(/[<>:"|?*\x00-\x1f]/g, '_');
        a.download = safeName;
        a.click();
        URL.revokeObjectURL(url);
        return true;
    }
}

/**
 * Web 환경 파일 열기 (File System Access API)
 * @returns {Promise<string|null|false>} 파일 내용 (null = 취소, false = 읽기 실패)
 */
async function openFileWeb() {
    if ('showOpenFilePicker' in window && window.showOpenFilePicker) {
        try {
            const [handle] = await window.showOpenFilePicker({
                types: [{
                    description: 'JSON Files',
                    accept: { 'application/json': ['.json'] }
                }]
            });
            const file = await handle.getFile();
            return await file.text();
        } catch (e) {
            if (e.name === 'AbortError') return null;
            console.error(e);
            return false;
        }
    } else {
        return null;
    }
}

/**
 * 파일 API 팩토리 함수
 * @param {string} sampleType - 시료 타입 (soil, water, pesticide, compost, heavy-metal)
 * @returns {Object} FileAPI 인스턴스
 */
function createFileAPI(sampleType) {
    return {
        autoSavePath: null,
        sampleType: sampleType,

        /**
         * 초기화
         * @param {number|string} year - 연도
         */
        async init(year) {
            if (isElectron && window.electronAPI) {
                this.autoSavePath = await window.electronAPI.getAutoSavePath(this.sampleType, year);
            }
        },

        /**
         * 연도 변경 시 경로 업데이트
         * @param {number|string} year - 연도
         */
        async updateAutoSavePath(year) {
            if (isElectron && window.electronAPI) {
                this.autoSavePath = await window.electronAPI.getAutoSavePath(this.sampleType, year);
            }
        },

        /**
         * 파일 저장
         * @param {string} content - 저장할 내용
         * @param {string} suggestedName - 제안 파일명
         * @returns {Promise<boolean|null>} 성공 여부 (null = 사용자가 취소)
         */
        async saveFile(content, suggestedName = 'data.json') {
            if (isElectron && window.electronAPI) {
                const filePath = await window.electronAPI.saveFileDialog({
                    title: '파일 저장',
                    defaultPath: suggestedName,
                    filters: [
                        { name: 'JSON Files', extensions: ['json'] },
                        { name: 'All Files', extensions: ['*'] }
                    ]
                });
                if (filePath) {
                    const result = await window.electronAPI.writeFile(filePath, content);
                    return result.success;
                }
                return null;
            } else {
                // Web 환경: File System Access API 사용
                return await saveFileWeb(content, suggestedName);
            }
        },

        /**
         * 파일 열기
         * @returns {Promise<string|null|false>} 파일 내용 (null = 취소, false = 읽기 실패)
         */
        async openFile() {
            if (isElectron && window.electronAPI) {
                const filePath = await window.electronAPI.openFileDialog({
                    title: '파일 열기',
                    filters: [
                        { name: 'JSON Files', extensions: ['json'] },
                        { name: 'All Files', extensions: ['*'] }
                    ]
                });
                if (filePath) {
                    const result = await window.electronAPI.readFile(filePath);
                    return result.success ? result.content : false;
                }
                return null;
            } else {
                // Web 환경: File System Access API 사용
                return await openFileWeb();
            }
        },

        /**
         * 자동 저장
         * @param {string} content - 저장할 내용
         * @returns {Promise<boolean>} 성공 여부
         */
        async autoSave(content) {
            if (isElectron && this.autoSavePath && window.electronAPI) {
                const result = await window.electronAPI.writeFile(this.autoSavePath, content);
                return result.success;
            }
            return false;
        },

        /**
         * 자동 저장 파일의 접수 목록
         * @returns {Promise<Array|null|false>} null = 파일 없음, false = 읽지 못했거나 형식이 깨졌다
         */
        async loadAutoSave() {
            try {
                const result = await window.electronAPI.readFile(this.autoSavePath);
                if (result.notFound) return null;
                if (!result.success) return false;
                if (!result.content.trim()) return [];
                const parsed = JSON.parse(result.content);
                const logs = parsed.data || parsed;
                return Array.isArray(logs) ? logs : false;
            } catch (error) {
                (window.logger?.error || console.error)('자동 저장 파일 로드 오류:', error);
                return false;
            }
        }
    };
}

// 전역으로 내보내기
window.createFileAPI = createFileAPI;
window.isElectron = isElectron;
