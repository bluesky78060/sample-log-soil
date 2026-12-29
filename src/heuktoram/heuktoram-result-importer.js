/**
 * HeuktoramResultImporter
 *
 * 흙토람 결과 입력 페이지 — 엑셀 가져오기 모달 (Phase 1: 텍스트 붙여넣기).
 * 설계 문서: docs-internal/HEUKTORAM_RESULT_EXCEL_IMPORT_MODAL_DESIGN.md
 *
 * 사용법:
 *   const importer = new HeuktoramResultImporter({
 *       resultFields, fieldLabels, fieldRanges,
 *       getFlatRows, getTestResults, applyResults, syncToSiblings, saveTestResults,
 *   });
 *   importer.init();
 *   importer.open();
 *
 * @global window.HeuktoramResultImporter
 */
(function () {
    'use strict';

    // ============================================================
    // 상수
    // ============================================================
    const FILE_SIZE_WARN  = 5  * 1024 * 1024;   // 5MB: 경고만
    const FILE_SIZE_HARD  = 50 * 1024 * 1024;   // 50MB: 거부
    // 🚨 단위가 '셀'이 아니라 **'시료(행)'** 이다 (SLS-1-257).
    //    예전엔 셀 하나가 한 줄이라 50이 셀 개수였고, 분석항목이 10개인 탓에
    //    **시료 5건이면 상한이 꽉 찼다.** 가로 표로 바꾸면서 100시료로 올렸다.
    const PREVIEW_MATCHED_LIMIT   = 100;         // 미리보기 시료(행) 최대 표시
    const PREVIEW_UNMATCHED_LIMIT = 20;          // 미리보기 미매칭 행 최대 표시
    const UTF8_BOM = '﻿';                   // CSV 한글 인식용 BOM (Excel)

    // ============================================================
    // 자동 매핑 사전 (lowercase·공백제거 정규화 키)
    // ============================================================
    const HEADER_PATTERNS = {
        // 매칭 키 후보
        '시료번호':                 { type: 'matchKey' },
        '시료이름':                 { type: 'matchKey' },
        '연번':                     { type: 'matchKey' },
        '번호':                     { type: 'matchKey' },
        '검체':                     { type: 'matchKey' },
        '정체':                     { type: 'matchKey' }, // 오타 대응
        '접수번호':                 { type: 'matchKey' },

        // 흙토람 결과 필드
        'ph':                       { type: 'field', key: 'pH' },
        'ec':                       { type: 'field', key: 'ec' },
        'calculatedecvalue':        { type: 'field', key: 'ec' },
        '유기물':                   { type: 'field', key: 'organicMatter' },
        '최종결과값om(g/kg)':         { type: 'field', key: 'organicMatter' },
        'om(g/kg)':                 { type: 'field', key: 'organicMatter' },
        'om':                       { type: 'field', key: 'organicMatter' },
        '인산':                     { type: 'field', key: 'availableP' },
        '유효인산':                 { type: 'field', key: 'availableP' },
        '규산':                     { type: 'field', key: 'silica' },
        '유효규산':                 { type: 'field', key: 'silica' },
        // 🚨 '교환성'과 '치환성'이 **둘 다** 쓰인다 (SLS-1-258).
        //    사전에는 '치환성'만 있었는데 **앱의 기본 서식은 '교환성'**을 쓴다.
        //    그래서 자기 서식을 올려도 칼륨·칼슘·마그네슘이 자동 매핑되지 않았다.
        '교환성칼륨':               { type: 'field', key: 'exK' },
        '교환성칼슘':               { type: 'field', key: 'exCa' },
        '교환성마그네슘':           { type: 'field', key: 'exMg' },
        // 기본 서식의 표기 — 사전에는 영문 약어(ec/cec)만 있었다
        '전기전도도':               { type: 'field', key: 'ec' },
        '양이온치환용량':           { type: 'field', key: 'cec' },
        '치환성칼륨':               { type: 'field', key: 'exK' },

        // ── 현장에서 쓰이는 다른 표기 (SLS-1-258) ──
        // ⚠️ 짧은 낱말은 **정확일치로만** 걸린다(부분일치는 4자 이상). 그래서
        //    '산도'·'칼륨' 같은 것도 단독 머리글일 때만 잡히고 오탐이 잘 안 난다.
        // ⚠️ K2O·CaO 같은 **산화물 표기는 넣지 않는다.** 같은 성분이라도 단위·환산이
        //    달라(칼륨은 cmol+/kg, K2O는 mg/kg) 그대로 넣으면 값의 의미가 바뀐다.
        '산도':                     { type: 'field', key: 'pH' },
        '토양산도':                 { type: 'field', key: 'pH' },
        '유기물함량':               { type: 'field', key: 'organicMatter' },
        '유효인산(p2o5)':           { type: 'field', key: 'availableP' },
        '인산함량':                 { type: 'field', key: 'availableP' },
        '유효규산(sio2)':           { type: 'field', key: 'silica' },
        '규산함량':                 { type: 'field', key: 'silica' },
        '칼륨':                     { type: 'field', key: 'exK' },
        '교환성k':                  { type: 'field', key: 'exK' },
        '치환성k':                  { type: 'field', key: 'exK' },
        '칼슘':                     { type: 'field', key: 'exCa' },
        '교환성ca':                 { type: 'field', key: 'exCa' },
        '치환성ca':                 { type: 'field', key: 'exCa' },
        '마그네슘':                 { type: 'field', key: 'exMg' },
        '교환성mg':                 { type: 'field', key: 'exMg' },
        '치환성mg':                 { type: 'field', key: 'exMg' },
        '전기전도도(ec)':           { type: 'field', key: 'ec' },
        '염농도':                   { type: 'field', key: 'ec' },
        '석회시용량':               { type: 'field', key: 'limeReq' },
        '석회필요량':               { type: 'field', key: 'limeReq' },
        // 🚨 '양이온교환용량'이 표준 표기다. 기본 서식은 '치환'을 쓴다 — 둘 다 넣는다.
        '양이온교환용량':           { type: 'field', key: 'cec' },
        '양이온치환용량(cec)':      { type: 'field', key: 'cec' },
        '양이온교환용량(cec)':      { type: 'field', key: 'cec' },
        '염기치환용량':             { type: 'field', key: 'cec' },
        // 매칭 키 표기
        '시료no':                   { type: 'matchKey' },
        '시료번호no':               { type: 'matchKey' },
        '검체번호':                 { type: 'matchKey' },
        '샘플번호':                 { type: 'matchKey' },
        '의뢰번호':                 { type: 'matchKey' },
        'k':                        { type: 'field', key: 'exK' },
        '치환성칼슘':               { type: 'field', key: 'exCa' },
        'ca':                       { type: 'field', key: 'exCa' },
        '치환성마그네슘':           { type: 'field', key: 'exMg' },
        'mg':                       { type: 'field', key: 'exMg' },
        '석회요구량':               { type: 'field', key: 'limeReq' },
        '석회소요량':               { type: 'field', key: 'limeReq' },
        'no3-n':                    { type: 'field', key: 'NO3N' },
        'no3n':                     { type: 'field', key: 'NO3N' },
        'nh4-n':                    { type: 'field', key: 'NH4N' },
        'nh4n':                     { type: 'field', key: 'NH4N' },
        'cec':                      { type: 'field', key: 'cec' },
        '검정일자':                 { type: 'field', key: 'testDate' },
        '검정일':                   { type: 'field', key: 'testDate' },
        '토양오염도':               { type: 'field', key: 'soiling' },
        '성토':                     { type: 'field', key: 'soiling' },
        '토성':                     { type: 'field', key: 'clay' },
        '점토함량':                 { type: 'field', key: 'clay' },
        '용도코드':                 { type: 'field', key: 'usageCode' },
        '용도구분':                 { type: 'field', key: 'usageCode' },
    };

    function normalizeHeader(text) {
        return String(text || '').replace(/[\s\r\n]/g, '').toLowerCase();
    }

    function escapeHtml(s) {
        if (window.escapeHTML) return window.escapeHTML(String(s ?? ''));
        return String(s ?? '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function csvEscape(s) {
        const v = String(s ?? '');
        return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    }

    // ============================================================
    // 클래스
    // ============================================================
    class HeuktoramResultImporter {
        /**
         * @param {Object} cfg
         * @param {string[]} cfg.resultFields                - 흙토람 필드 키 배열
         * @param {Object<string,string>} cfg.fieldLabels    - 필드키 → 한글 라벨
         * @param {Object} cfg.fieldRanges                   - 필드키 → {min,max,label,unit}
         * @param {() => Array} cfg.getFlatRows              - 현재 화면 시료 행 목록
         * @param {() => Object} cfg.getTestResults          - 현재 결과 객체
         * @param {(rowKey:string, field:string, value:any) => void} cfg.applyResult
         * @param {(rowKey:string, field:string, value:any) => void} cfg.syncToSiblings
         * @param {(row:Object) => Array} [cfg.getSiblingRows]  - 저장 시 함께 바뀌는 행 (SLS-1-312)
         * @param {(row:Object) => string} [cfg.bundleOf]       - 행의 묶음 id, 아니면 ''
         * @param {() => (boolean|void|Promise<boolean|void>)} cfg.saveTestResults false(또는 false 로 풀리는 Promise) = 못 썼다, 안내는 저장 쪽이 띄웠다
         * @param {() => number} [cfg.getGeneration]         - 행을 다시 짠 횟수, 미리보기와 다르면 저장하지 않는다
         * @param {() => void} [cfg.rerender]                - 저장 후 화면 재렌더 콜백
         * @param {Object} [cfg.headerAliases]               - 헤더 별칭 추가/덮어쓰기 (SLS-1-205)
         */
        constructor(cfg) {
            this.cfg = cfg;
            this._els = null;
            this._patternCache = null;
            this._state = this._initialState();
        }

        /**
         * 헤더 자동 매핑 사전. **cfg.headerAliases가 기본 맵을 덮어쓴다.**
         *
         * 덮어쓰기가 필요한 이유: 기본 맵의 '인산'은 토양의 availableP(유효인산)를
         * 가리킨다. 퇴비는 같은 헤더를 phosphorus로 써야 하는데, 기본 맵이 이기면
         * allowedFields 화이트리스트에 걸려 **에러 없이 조용히 매핑 실패**한다.
         *
         * 키는 normalizeHeader(공백 제거 + 소문자화)로 정규화해 병합한다 —
         * 정규화 전 키를 그대로 넣으면 조회에 걸리지 않는다.
         */
        _patterns() {
            if (this._patternCache) return this._patternCache;
            const merged = { ...HEADER_PATTERNS };
            for (const [k, v] of Object.entries(this.cfg.headerAliases || {})) {
                merged[normalizeHeader(k)] = v;
            }
            this._patternCache = merged;
            return merged;
        }

        _initialState() {
            return {
                mode: 'file',                     // 'file' | 'paste'
                // 파일 모드
                fileName: '',
                sheets: {},                       // { [sheetName]: { rows: any[][], maxCol: number } }
                sheetNames: [],
                activeSheet: '',
                headerRowIdx: 0,                  // 0-based; -1이면 헤더 없음
                headerMerge: false,               // true면 headerRowIdx와 그 다음 행을 합쳐 머리글로 (SLS-1-258)
                headerAuto: false,                // 이번 판정이 자동이었나 (화면 안내용)
                headerManualSheets: new Set(),    // 사용자가 헤더 행을 손으로 고른 시트 — 자동이 덮지 않는다
                // 텍스트 모드
                rawText: '',
                hasHeader: true,
                // 공통
                matchKeyCol: -1,                  // -1 = 미지정
                fieldMapping: {},                 // { [fieldKey]: colIdx }
                fieldDecimals: {},                // { [fieldKey]: number } 0=정수, 1~3=소수점 자리수
                opts: {
                    skipEmpty: true,
                    syncSiblings: true,
                    conflictPolicy: 'preview',    // 'preview' | 'overwrite' | 'fillBlank' | 'skip'
                },
                preview: null,
            };
        }

        /** 숫자 값을 지정 소수점 자리수로 포맷 (숫자가 아니면 원본 반환) */
        _formatValue(value, decimals) {
            if (value == null || value === '') return '';
            // 이미 문자열 형태로 들어온 경우 trim
            const raw = String(value).trim();
            if (raw === '') return '';
            const num = Number(raw);
            if (Number.isNaN(num)) return raw;        // 숫자 아니면 원본 (날짜·문자 등)
            if (typeof decimals !== 'number' || decimals < 0) return raw;
            return num.toFixed(Math.min(decimals, 6));
        }

        // ============================================================
        // 초기화
        // ============================================================
        init() {
            this._cacheElements();

            if (!this._els.modal) {
                (window.logger?.warn || console.warn)('HeuktoramResultImporter: 모달 마크업 없음');
                return;
            }

            this._bindInputControls();
            this._bindOptionControls();
        }

        /** 모달 DOM 요소 캐시 (this._els 구성) */
        _cacheElements() {
            this._els = {
                modal:        document.getElementById('resultImporterModal'),
                openBtn:      document.getElementById('importResultBtn'),
                closeBtn:     document.getElementById('closeResultImporterBtn'),
                cancelBtn:    document.getElementById('cancelResultImporterBtn'),
                saveBtn:      document.getElementById('saveResultImporterBtn'),
                csvBtn:       document.getElementById('downloadUnmatchedCsvBtn'),
                autoMapBtn:   document.getElementById('autoMapImporterBtn'),
                clearBtn:     document.getElementById('clearImporterBtn'),
                // 모드 토글 + 패널
                modeRads:     document.querySelectorAll('input[name="importerMode"]'),
                fileMode:     document.getElementById('importerFileMode'),
                pasteMode:    document.getElementById('importerPasteMode'),
                // 파일 모드
                dropzone:     document.getElementById('importerDropzone'),
                fileInput:    document.getElementById('importerFileInput'),
                selectFileBtn:document.getElementById('importerSelectFileBtn'),
                fileInfo:     document.getElementById('importerFileInfo'),
                fileControls: document.getElementById('importerFileControls'),
                sheetSelect:  document.getElementById('importerSheetSelect'),
                headerRow:    document.getElementById('importerHeaderRow'),
                noHeaderCB:   document.getElementById('importerNoHeader'),
                filePreview:  document.getElementById('importerFilePreview'),
                filePreviewBody: document.getElementById('importerFilePreviewBody'),
                // 텍스트 모드
                textarea:     document.getElementById('importerTextarea'),
                hasHeaderCB:  document.getElementById('importerHasHeader'),
                // 공통
                matchKeySel:  document.getElementById('importerMatchKey'),
                fieldMapArea: document.getElementById('importerFieldMapping'),
                skipEmptyCB:  document.getElementById('importerSkipEmpty'),
                syncSibCB:    document.getElementById('importerSyncSiblings'),
                conflictRads: document.querySelectorAll('input[name="importerConflictPolicy"]'),
                summary:      document.getElementById('importerSummary'),
                previewList:  document.getElementById('importerPreviewList'),
            };
        }

        /** 열기/닫기 · 텍스트 입력 · 모드 토글 · 파일 선택/드롭 이벤트 바인딩 */
        _bindInputControls() {
            this._els.openBtn?.addEventListener('click', () => this.open());
            this._els.closeBtn?.addEventListener('click', () => this.close());
            this._els.cancelBtn?.addEventListener('click', () => this.close());
            this._els.modal.querySelector('.modal-overlay')
                ?.addEventListener('click', () => this.close());

            this._els.textarea?.addEventListener('input', () => {
                this._state.rawText = this._els.textarea.value;
                this._refreshAfterInput();
            });
            this._els.hasHeaderCB?.addEventListener('change', () => {
                this._state.hasHeader = this._els.hasHeaderCB.checked;
                this._refreshAfterInput();
            });

            // 모드 토글
            this._els.modeRads?.forEach(r => r.addEventListener('change', () => {
                if (r.checked) this._switchMode(r.value);
            }));

            // 파일 모드: 파일 선택 / 드래그앤드롭
            this._els.selectFileBtn?.addEventListener('click', () => this._els.fileInput?.click());
            this._els.fileInput?.addEventListener('change', (e) => {
                const f = e.target.files?.[0];
                if (f) this._handleFile(f);
                e.target.value = '';
            });
            const dz = this._els.dropzone;
            if (dz) {
                dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('is-dragover'); });
                dz.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
                dz.addEventListener('drop', (e) => {
                    e.preventDefault();
                    dz.classList.remove('is-dragover');
                    const f = e.dataTransfer?.files?.[0];
                    if (f) this._handleFile(f);
                });
                dz.addEventListener('click', (e) => {
                    if (e.target === dz || e.target.closest('.importer-dropzone-text, .importer-dropzone-icon')) {
                        this._els.fileInput?.click();
                    }
                });
                dz.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        this._els.fileInput?.click();
                    }
                });
            }
        }

        /** 시트/헤더 · 매핑키 · 옵션 · 액션 버튼 · ESC 이벤트 바인딩 */
        _bindOptionControls() {
            // 시트 변경 / 헤더 행 / 헤더 없음
            this._els.sheetSelect?.addEventListener('change', () => {
                this._state.activeSheet = this._els.sheetSelect.value;
                this._applyHeaderDetection();
                this._refreshAfterInput();
                this._renderFilePreview();
            });
            this._els.headerRow?.addEventListener('input', () => {
                // 자동 판정이 값을 채우는 중이면 수동 전환이 아니다 (SLS-1-258)
                if (this._suppressHeaderInput) return;
                // 손으로 고른 시트는 이후 자동이 덮지 않는다
                if (this._state.activeSheet) this._state.headerManualSheets.add(this._state.activeSheet);
                this._state.headerAuto = false;
                this._state.headerMerge = false;   // 직접 지정하면 합치기는 끈다
                const v = parseInt(this._els.headerRow.value, 10);
                if (!Number.isNaN(v) && v >= 1) {
                    this._state.headerRowIdx = v - 1;
                    this._refreshAfterInput();
                    this._renderFilePreview();
                }
            });
            this._els.noHeaderCB?.addEventListener('change', () => {
                if (this._els.noHeaderCB.checked) {
                    this._state.headerRowIdx = -1;
                    if (this._els.headerRow) this._els.headerRow.disabled = true;
                } else {
                    const v = parseInt(this._els.headerRow?.value || '1', 10);
                    this._state.headerRowIdx = (Number.isNaN(v) ? 0 : Math.max(0, v - 1));
                    if (this._els.headerRow) this._els.headerRow.disabled = false;
                }
                this._refreshAfterInput();
                this._renderFilePreview();
            });
            this._els.matchKeySel?.addEventListener('change', () => {
                this._state.matchKeyCol = parseInt(this._els.matchKeySel.value, 10);
                if (Number.isNaN(this._state.matchKeyCol)) this._state.matchKeyCol = -1;
                this._recomputePreview();
                this._renderPreview();
            });
            this._els.skipEmptyCB?.addEventListener('change', () => {
                this._state.opts.skipEmpty = this._els.skipEmptyCB.checked;
                this._recomputePreview();
                this._renderPreview();
            });
            this._els.syncSibCB?.addEventListener('change', () => {
                this._state.opts.syncSiblings = this._els.syncSibCB.checked;
            });
            this._els.conflictRads?.forEach(r => r.addEventListener('change', () => {
                if (r.checked) {
                    this._state.opts.conflictPolicy = r.value;
                    this._recomputePreview();
                    this._renderPreview();
                }
            }));

            this._els.autoMapBtn?.addEventListener('click', () => this._autoMap());
            this._els.clearBtn?.addEventListener('click', () => this._clear());
            this._els.csvBtn?.addEventListener('click', () => this._downloadUnmatchedCsv());
            this._els.saveBtn?.addEventListener('click', () => this._commit());

            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && !this._els.modal.classList.contains('hidden')) {
                    this.close();
                }
            });
        }

        // ============================================================
        // 열기/닫기
        // ============================================================
        open() {
            if (!this._els?.modal) return;
            this._state = this._initialState();
            // 설정에서 default 소수점 자리수 복사
            this._state.fieldDecimals = { ...(this.cfg.fieldDecimals || {}) };
            // UI 초기화
            if (this._els.textarea) this._els.textarea.value = '';
            if (this._els.hasHeaderCB) this._els.hasHeaderCB.checked = true;
            if (this._els.skipEmptyCB) this._els.skipEmptyCB.checked = true;
            if (this._els.syncSibCB) this._els.syncSibCB.checked = true;
            if (this._els.fileInput) this._els.fileInput.value = '';
            if (this._els.fileInfo) {
                this._els.fileInfo.classList.add('hidden');
                this._els.fileInfo.textContent = '';
            }
            this._els.fileControls?.classList.add('hidden');
            this._els.filePreview?.classList.add('hidden');
            if (this._els.sheetSelect) this._els.sheetSelect.innerHTML = '';
            if (this._els.headerRow) {
                this._els.headerRow.value = '1';
                this._els.headerRow.disabled = false;
            }
            this._state.headerMerge = false;
            this._state.headerAuto = false;
            this._state.headerManualSheets = new Set();
            if (this._els.noHeaderCB) this._els.noHeaderCB.checked = false;
            this._els.modeRads?.forEach(r => { r.checked = (r.value === this._state.mode); });
            this._els.conflictRads?.forEach(r => { r.checked = (r.value === 'preview'); });
            this._switchMode(this._state.mode);
            this._renderFieldMappingArea();
            this._refreshAfterInput();
            this._els.modal.classList.remove('hidden');
        }

        _switchMode(mode) {
            // 모드가 실제로 변경될 때 인덱스 기반 매핑 초기화 (M-3 fix)
            // — file/paste 두 모드의 컬럼 인덱스가 같은 의미를 갖지 않으므로
            //   이전 매핑이 그대로 적용되면 잘못된 컬럼이 매칭/저장됨
            if (this._state.mode !== mode) {
                this._state.matchKeyCol = -1;
                this._state.fieldMapping = {};
            }
            this._state.mode = mode;
            if (mode === 'file') {
                this._els.fileMode?.classList.remove('hidden');
                this._els.pasteMode?.classList.add('hidden');
            } else {
                this._els.fileMode?.classList.add('hidden');
                this._els.pasteMode?.classList.remove('hidden');
                this._els.textarea?.focus();
            }
            this._refreshAfterInput();
        }

        close() {
            if (!this._els?.modal) return;
            this._els.modal.classList.add('hidden');
        }

        // ============================================================
        // 입력 데이터 파싱 (mode 분기)
        // ============================================================
        _parseInput() {
            if (this._state.mode === 'file') {
                return this._parseFileInput();
            }
            return this._parseTextInput();
        }

        _parseTextInput() {
            const text = this._state.rawText || '';
            if (!text.trim()) return { headers: [], rows: [], maxCol: 0 };

            const lines = text.split(/\r?\n/).filter(l => l.length > 0);
            const split = lines.map(l => l.split('\t'));
            const maxCol = split.reduce((m, r) => Math.max(m, r.length), 0);

            let headers, rows;
            if (this._state.hasHeader && split.length > 0) {
                headers = split[0].slice();
                rows = split.slice(1);
            } else {
                headers = Array.from({ length: maxCol }, (_, i) => `열 ${i + 1}`);
                rows = split;
            }
            rows = rows.map(r => {
                const padded = r.slice();
                while (padded.length < maxCol) padded.push('');
                return padded.slice(0, maxCol);
            });
            return { headers, rows, maxCol };
        }

        _parseFileInput() {
            const sheetName = this._state.activeSheet;
            const sheet = sheetName ? this._state.sheets[sheetName] : null;
            if (!sheet || !sheet.rows || sheet.rows.length === 0) {
                return { headers: [], rows: [], maxCol: 0 };
            }
            const allRows = sheet.rows;
            const maxCol = sheet.maxCol;
            const hIdx = this._state.headerRowIdx;

            let headers, rows;
            if (hIdx >= 0 && hIdx < allRows.length) {
                if (this._state.headerMerge && hIdx + 1 < allRows.length) {
                    // 🚨 합칠 때 데이터는 **hIdx + 2**부터다. +1로 두면 부 머리글(4행)이
                    //    데이터로 섞여 들어간다.
                    headers = this._mergeHeaderRows(allRows[hIdx], allRows[hIdx + 1], maxCol);
                    rows = allRows.slice(hIdx + 2);
                } else {
                    headers = (allRows[hIdx] || []).slice();
                    rows = allRows.slice(hIdx + 1);
                }
            } else {
                headers = Array.from({ length: maxCol }, (_, i) => `열 ${i + 1}`);
                rows = allRows;
            }
            // 셀 정규화 + maxCol 패딩, 빈 행 제외
            rows = rows
                .map(r => {
                    const padded = (r || []).map(c => this._normalizeCell(c));
                    while (padded.length < maxCol) padded.push('');
                    return padded.slice(0, maxCol);
                })
                .filter(r => r.some(c => c !== '' && c != null));

            // 헤더도 정규화
            headers = headers.map(c => this._normalizeCell(c));
            while (headers.length < maxCol) headers.push('');
            headers = headers.slice(0, maxCol);

            return { headers, rows, maxCol };
        }

        _normalizeCell(value) {
            if (value == null) return '';
            // Date 객체 → ISO 날짜 (YYYY-MM-DD)
            if (value instanceof Date && !Number.isNaN(value.getTime())) {
                const y = value.getFullYear();
                const m = String(value.getMonth() + 1).padStart(2, '0');
                const d = String(value.getDate()).padStart(2, '0');
                return `${y}-${m}-${d}`;
            }
            return String(value);
        }

        // ============================================================
        // 파일 처리
        // ============================================================
        async _handleFile(file) {
            if (!file) return;
            // 외부 엑셀 파싱(읽기)은 반드시 보안 패치판(window.XLSXRead, SheetJS 0.20.x)만 사용.
            // window.XLSX(xlsx-js-style, 0.18 기반, prototype pollution/ReDoS 취약)로는 절대 폴백하지 않음
            // — 스타일 내보내기(쓰기) 전용으로만 별도 사용 (SLS-1-131 H-1, SLS-1-172)
            const XLSX = window.XLSXRead;
            if (!XLSX) {
                window.showToast?.('엑셀 라이브러리(XLSX)를 사용할 수 없습니다.', 'error');
                return;
            }
            // 50MB 초과는 거부 (메모리 폭증 방지), 5MB 초과는 경고만
            if (file.size > FILE_SIZE_HARD) {
                window.showToast?.(`파일이 너무 큽니다 (${(file.size / 1024 / 1024).toFixed(0)}MB > 50MB 한계).`, 'error');
                return;
            }
            if (file.size > FILE_SIZE_WARN) {
                window.showToast?.(`파일 큰 편입니다 (${(file.size / 1024 / 1024).toFixed(1)}MB). 처리에 시간이 걸릴 수 있습니다.`, 'warning');
            }
            try {
                const buffer = await file.arrayBuffer();
                const wb = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: true });
                if (!wb.SheetNames || wb.SheetNames.length === 0) {
                    window.showToast?.('시트를 찾을 수 없습니다.', 'error');
                    return;
                }

                const sheets = {};
                const sheetNames = [];
                for (const name of wb.SheetNames) {
                    const ws = wb.Sheets[name];
                    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: false });
                    const maxCol = aoa.reduce((m, r) => Math.max(m, (r || []).length), 0);
                    sheets[name] = { rows: aoa, maxCol };
                    sheetNames.push(name);
                }

                // 상태 업데이트
                this._state.fileName = file.name;
                this._state.sheets = sheets;
                this._state.sheetNames = sheetNames;
                this._state.activeSheet = sheetNames[0];
                // 🚨 초기화를 **먼저** 하고 자동 판정을 **나중에** 한다 (SLS-1-258 코드리뷰).
                //    순서가 뒤바뀌면 판정 결과를 바로 아래 초기화가 덮어써서,
                //    파일을 처음 열 때는 자동 인식이 통째로 무효가 된다(시트를 바꿔야만 동작).
                this._state.headerRowIdx = 0;
                this._state.headerMerge = false;
                this._state.headerAuto = false;
                this._state.headerManualSheets = new Set();   // 새 파일이면 수동 표식도 초기화
                this._state.fieldMapping = {};
                this._state.matchKeyCol = -1;
                this._applyHeaderDetection();

                // M-4 fix: paste 모드에서 파일 드롭 시 자동으로 file 모드 전환
                // (_switchMode가 mode 변경 검사로 fieldMapping reset을 또 시도하지만
                //  바로 위에서 이미 비웠으므로 idempotent)
                if (this._state.mode !== 'file') {
                    this._state.mode = 'file';
                    this._els.modeRads?.forEach(r => { r.checked = (r.value === 'file'); });
                    this._els.fileMode?.classList.remove('hidden');
                    this._els.pasteMode?.classList.add('hidden');
                }

                this._renderFileInfo();
                this._renderSheetSelect();
                if (this._els.headerRow) {
                    this._els.headerRow.value = '1';
                    this._els.headerRow.disabled = false;
                }
                if (this._els.noHeaderCB) this._els.noHeaderCB.checked = false;
                this._els.fileControls?.classList.remove('hidden');
                this._els.filePreview?.classList.remove('hidden');

                this._refreshAfterInput();
                this._renderFilePreview();
                window.showToast?.(`✅ ${file.name} 로드 완료 (시트 ${sheetNames.length}개)`, 'success');
            } catch (e) {
                (window.logger?.error || console.error)('엑셀 파일 파싱 실패:', e);
                window.showToast?.('엑셀 파일을 읽을 수 없습니다.', 'error');
            }
        }

        _renderFileInfo() {
            const el = this._els.fileInfo;
            if (!el) return;
            const sizeKB = this._state.fileName
                ? `(${this._state.sheetNames.length}개 시트)` : '';
            el.innerHTML = `<span class="material-icons-outlined">description</span> <strong>${escapeHtml(this._state.fileName)}</strong> ${escapeHtml(sizeKB)}`;
            el.classList.remove('hidden');
        }

        _renderSheetSelect() {
            const sel = this._els.sheetSelect;
            if (!sel) return;
            sel.innerHTML = '';
            for (const name of this._state.sheetNames) {
                const opt = document.createElement('option');
                opt.value = name;
                const sheet = this._state.sheets[name];
                opt.textContent = `${name} (${sheet.rows.length}행)`;
                sel.appendChild(opt);
            }
            sel.value = this._state.activeSheet;
        }

        _renderFilePreview() {
            const body = this._els.filePreviewBody;
            if (!body) return;
            const sheet = this._state.sheets[this._state.activeSheet];
            if (!sheet) { body.innerHTML = ''; return; }

            const SHOW = 5;
            const allRows = sheet.rows.slice(0, SHOW + Math.max(0, this._state.headerRowIdx));
            const hIdx = this._state.headerRowIdx;

            const trs = allRows.map((r, i) => {
                const isHeader = (i === hIdx);
                const cls = isHeader ? 'is-header-row' : '';
                const tds = (r || []).slice(0, sheet.maxCol).map(c => `<td>${escapeHtml(this._normalizeCell(c))}</td>`).join('');
                return `<tr class="${cls}"><td class="row-num">${i + 1}</td>${tds}</tr>`;
            }).join('');

            body.innerHTML = `<table class="importer-mini-table"><tbody>${trs}</tbody></table>
                <p class="importer-help importer-preview-note">${hIdx >= 0
                    ? `${this._state.headerMerge ? `${hIdx + 1}~${hIdx + 2}행을 합쳐 헤더로 사용` : `${hIdx + 1}행이 헤더 (강조 표시)`}`
                      + ` · ${this._state.headerAuto ? '자동 인식' : '직접 지정'}`
                    : '헤더 없음 — 모든 행이 데이터'} · 첫 ${Math.min(SHOW, sheet.rows.length)}행만 표시</p>`;
        }

        _refreshAfterInput() {
            this._renderMatchKeySelect();
            this._renderFieldMappingArea();
            this._recomputePreview();
            this._renderPreview();
        }

        // ============================================================
        // 자동 매핑
        // ============================================================
        // ============================================================
        // 머리글 행 자동 인식 (SLS-1-258)
        // ============================================================
        //
        // 🚨 앱 기본 서식은 머리글이 **두 줄**이다.
        //      3행: … 접수번호 …            화학성분값
        //      4행:                 점토함량  pH  유기물 …
        //    한 줄만 읽으면 매칭 키와 결과 항목을 **동시에 얻을 수 없다.**
        //    그래서 1행(제목) 고정이던 것을 사전으로 채점해 고르고, 합치는 편이 나으면 합친다.
        //
        // ⚠️ 새 사전을 만들지 않는다. `_autoMap`이 쓰는 것과 **같은 규칙**으로 센다 —
        //    갈리면 "자동으로 고른 행인데 자동 매핑이 안 붙는" 일이 생긴다.

        HEADER_SCAN_ROWS() { return 8; }   // 머리글이 6~7행인 서식도 있다

        /** 한 행이 사전에 몇 칸이나 걸리나 */
        _scoreHeaderRow(row) {
            const patterns = this._patterns();
            let n = 0;
            for (const cell of (row || [])) {
                const norm = normalizeHeader(String(cell ?? ''));
                if (!norm) continue;
                let rule = patterns[norm];
                if (!rule) {
                    const partial = Object.keys(patterns).find(k => k.length >= 4 && norm.includes(k));
                    if (partial) rule = patterns[partial];
                }
                if (rule) n++;
            }
            return n;
        }

        /**
         * 두 행을 합친다. 열마다 빈 것을 빼고 공백으로 잇는다.
         * ⚠️ 열 수가 다를 수 있어 maxCol까지 맞춘 뒤 합친다 — 안 그러면 뒤쪽 열이 잘린다.
         */
        _mergeHeaderRows(a, b, maxCol) {
            const out = [];
            for (let i = 0; i < maxCol; i++) {
                const x = String((a || [])[i] ?? '').trim();
                const y = String((b || [])[i] ?? '').trim();
                out.push([x, y].filter(Boolean).join(' '));
            }
            return out;
        }

        /**
         * 앞 몇 행을 채점해 머리글 행을 고른다.
         * @returns {{idx:number, merge:boolean}} 점수가 전부 0이면 {0,false} (지금 동작 유지)
         */
        _detectHeaderRow(allRows, maxCol) {
            const limit = Math.min(this.HEADER_SCAN_ROWS(), (allRows || []).length);
            let best = { idx: 0, merge: false, score: 0 };
            for (let i = 0; i < limit; i++) {
                const single = this._scoreHeaderRow(allRows[i]);
                // 동점이면 위쪽 행 — 아래로 갈수록 데이터일 가능성이 크다
                if (single > best.score) best = { idx: i, merge: false, score: single };
            }
            // ⚠️ 짝의 두 번째 행은 탐색 범위 밖이어도 본다 — 마지막 후보 행이 주 머리글이고
            //    바로 다음이 부 머리글인 서식을 놓치지 않기 위해서다 (코드리뷰 지적).
            for (let i = 0; i < limit && i + 1 < (allRows || []).length; i++) {
                const merged = this._scoreHeaderRow(
                    this._mergeHeaderRows(allRows[i], allRows[i + 1], maxCol));
                // 🚨 **엄격히 클 때만** 합친다. 동점이면 단일 —
                //    한 줄 서식을 괜히 두 줄로 읽어 데이터 행을 먹으면 안 된다.
                if (merged > best.score) best = { idx: i, merge: true, score: merged };
            }
            return { idx: best.idx, merge: best.merge };
        }

        /** 파일 로드·시트 변경 시 자동 판정 (사용자가 손댄 시트는 건드리지 않는다) */
        _applyHeaderDetection() {
            const name = this._state.activeSheet;
            const sheet = name ? this._state.sheets[name] : null;
            if (!sheet || !sheet.rows || !sheet.rows.length) return;
            if (this._state.headerRowIdx < 0) return;                    // '헤더 없음'이면 손대지 않는다
            if (this._state.headerManualSheets.has(name)) return;        // 손으로 고른 시트

            const { idx, merge } = this._detectHeaderRow(sheet.rows, sheet.maxCol);
            this._state.headerRowIdx = idx;
            this._state.headerMerge = merge;
            this._state.headerAuto = true;
            // ⚠️ 값 대입이 수동 전환으로 읽히지 않게 가드를 세운다
            this._suppressHeaderInput = true;
            if (this._els.headerRow) this._els.headerRow.value = String(idx + 1);
            this._suppressHeaderInput = false;
        }

        _autoMap() {
            const { headers } = this._parseInput();
            if (headers.length === 0) {
                window.showToast?.('먼저 데이터를 붙여넣으세요.', 'warning');
                return;
            }
            // M-2 fix: cfg.resultFields(필터링된 화이트리스트)에 있는 필드만 매핑
            // — HEADER_PATTERNS에는 testDate/NO3N 등도 있으나 모달 UI에서는 제외됨.
            //   화이트리스트가 없으면 보이지 않는 필드가 자동 매핑되어 의도치 않은 저장 발생.
            const allowedFields = new Set(this.cfg.resultFields || []);
            const mapping = {};
            let matchKey = -1;
            headers.forEach((h, idx) => {
                const norm = normalizeHeader(h);
                // m-2 fix: 정확 매치 우선, 실패 시 길이 4+ 사전 키로 부분 매치 fallback
                // (짧은 키 'k'/'om'/'mg'는 단위 등에 우연 매치할 위험이 있어 제외)
                const patterns = this._patterns();
                let rule = patterns[norm];
                if (!rule) {
                    const partialKey = Object.keys(patterns).find(k =>
                        k.length >= 4 && norm.includes(k)
                    );
                    if (partialKey) rule = patterns[partialKey];
                }
                if (!rule) return;
                if (rule.type === 'matchKey' && matchKey === -1) {
                    matchKey = idx;
                } else if (rule.type === 'field' && allowedFields.has(rule.key) && !mapping[rule.key]) {
                    // 동일 컬럼이 이미 다른 필드로 잡혀있지 않은지
                    if (!Object.values(mapping).includes(idx)) {
                        mapping[rule.key] = idx;
                    }
                }
            });
            this._state.matchKeyCol = matchKey;
            this._state.fieldMapping = mapping;
            // UI 동기화
            if (this._els.matchKeySel) this._els.matchKeySel.value = String(matchKey);
            this._renderFieldMappingArea();
            this._recomputePreview();
            this._renderPreview();

            const found = Object.keys(mapping).length + (matchKey >= 0 ? 1 : 0);
            window.showToast?.(`자동 매핑 ${found}건 적용 (매칭 키 ${matchKey >= 0 ? '✅' : '❌'})`,
                found > 0 ? 'success' : 'warning');
        }

        _clear() {
            this._state.rawText = '';
            this._state.matchKeyCol = -1;
            this._state.fieldMapping = {};
            this._state.sheets = {};
            this._state.sheetNames = [];
            this._state.activeSheet = '';
            this._state.fileName = '';
            this._state.headerRowIdx = 0;
            if (this._els.textarea) this._els.textarea.value = '';
            if (this._els.fileInput) this._els.fileInput.value = '';
            if (this._els.fileInfo) {
                this._els.fileInfo.classList.add('hidden');
                this._els.fileInfo.textContent = '';
            }
            if (this._els.sheetSelect) this._els.sheetSelect.innerHTML = '';
            if (this._els.headerRow) this._els.headerRow.value = '1';
            if (this._els.noHeaderCB) this._els.noHeaderCB.checked = false;
            this._els.fileControls?.classList.add('hidden');
            this._els.filePreview?.classList.add('hidden');
            this._refreshAfterInput();
        }

        // ============================================================
        // 매칭 키 셀렉트 / 필드 매핑 UI 렌더
        // ============================================================
        _renderMatchKeySelect() {
            const sel = this._els.matchKeySel;
            if (!sel) return;
            const { headers } = this._parseInput();
            sel.innerHTML = '<option value="-1">— 컬럼 선택 —</option>';
            headers.forEach((h, idx) => {
                const opt = document.createElement('option');
                opt.value = String(idx);
                opt.textContent = `${idx + 1}열${h ? ` · ${String(h).slice(0, 20)}` : ''}`;
                sel.appendChild(opt);
            });
            sel.value = String(this._state.matchKeyCol);
        }

        _renderFieldMappingArea() {
            const area = this._els.fieldMapArea;
            if (!area) return;
            const { headers } = this._parseInput();

            const fields = this.cfg.resultFields;
            const labels = this.cfg.fieldLabels || {};
            area.innerHTML = '';

            const frag = document.createDocumentFragment();
            for (const fieldKey of fields) {
                const row = document.createElement('div');
                row.className = 'importer-field-row';

                const label = document.createElement('span');
                label.className = 'importer-field-label';
                label.textContent = labels[fieldKey] || fieldKey;

                const select = document.createElement('select');
                select.className = 'importer-field-select';
                select.dataset.fieldKey = fieldKey;
                select.innerHTML = '<option value="-1">미매핑</option>';
                headers.forEach((h, idx) => {
                    const opt = document.createElement('option');
                    opt.value = String(idx);
                    opt.textContent = `${idx + 1}열${h ? ` · ${String(h).slice(0, 16)}` : ''}`;
                    select.appendChild(opt);
                });
                const cur = this._state.fieldMapping[fieldKey];
                select.value = (typeof cur === 'number' && cur >= 0) ? String(cur) : '-1';
                select.addEventListener('change', () => {
                    const v = parseInt(select.value, 10);
                    if (Number.isNaN(v) || v < 0) {
                        delete this._state.fieldMapping[fieldKey];
                    } else {
                        this._state.fieldMapping[fieldKey] = v;
                    }
                    this._recomputePreview();
                    this._renderPreview();
                });

                // 소수점 자리수 input (0=정수, 1~3=자리수)
                const decimalsWrap = document.createElement('label');
                decimalsWrap.className = 'importer-decimals-inline';
                decimalsWrap.title = '소수점 자리수 (0=정수 반올림, 1·2·3=해당 자리수까지)';
                decimalsWrap.innerHTML = '<span>소수점:</span>';
                const decInput = document.createElement('input');
                decInput.type = 'number';
                decInput.min = '0';
                decInput.max = '4';
                decInput.step = '1';
                decInput.className = 'importer-decimals-input';
                const curDec = this._state.fieldDecimals[fieldKey];
                decInput.value = (typeof curDec === 'number' && curDec >= 0) ? String(curDec) : '';
                decInput.placeholder = '원본';
                decInput.addEventListener('input', () => {
                    const raw = decInput.value.trim();
                    if (raw === '') {
                        delete this._state.fieldDecimals[fieldKey];
                    } else {
                        const v = parseInt(raw, 10);
                        if (!Number.isNaN(v) && v >= 0 && v <= 4) {
                            this._state.fieldDecimals[fieldKey] = v;
                        }
                    }
                    this._recomputePreview();
                    this._renderPreview();
                });
                decimalsWrap.appendChild(decInput);

                row.appendChild(label);
                row.appendChild(select);
                row.appendChild(decimalsWrap);
                frag.appendChild(row);
            }
            area.appendChild(frag);
        }

        // ============================================================
        // 매칭 + 미리보기 계산
        // ============================================================
        _recomputePreview() {
            const { rows } = this._parseInput();
            const fields = Object.keys(this._state.fieldMapping);
            if (rows.length === 0 || this._state.matchKeyCol < 0 || fields.length === 0) {
                this._state.preview = null;
                return;
            }

            const flatRows = (this.cfg.getFlatRows?.() || []).filter(r => !r.isSubLot);
            const keyMap = new Map();
            for (const r of flatRows) {
                const k = String(r.displayNumber ?? r.log?.receptionNumber ?? '').trim();
                if (k) keyMap.set(k, r);
            }
            const testResults = this.cfg.getTestResults?.() || {};
            const ranges = this.cfg.fieldRanges || {};

            // m-1 fix: 매칭 키 컬럼이 흙토람 필드에도 매핑된 경우 경고 수집
            const dupCols = Object.entries(this._state.fieldMapping)
                .filter(([_, c]) => c === this._state.matchKeyCol)
                .map(([f, _]) => f);

            const result = {
                matched: [],          // { rowKey, sampleNumber, field, oldValue, newValue, hasConflict, willApply, rangeWarning }
                unmatched: [],        // { excelRowIdx, key, rawRow }
                stats: { matchedCells: 0, unmatchedRows: 0, conflicts: 0, rangeWarnings: 0, totalRows: rows.length },
                warnings: [],         // 사용자에게 표시할 일반 경고 메시지
            };

            if (dupCols.length > 0) {
                const labels = this.cfg.fieldLabels || {};
                const dupNames = dupCols.map(f => labels[f] || f).join(', ');
                result.warnings.push(`⚠️ 매칭 키 컬럼이 ${dupNames}에도 매핑됨 — 시료번호가 결과값으로 저장될 수 있음`);
            }

            rows.forEach((row, ri) => {
                const rawKey = row[this._state.matchKeyCol];
                const key = String(rawKey ?? '').trim();
                if (!key) {
                    result.unmatched.push({ excelRowIdx: ri, key: '', rawRow: row });
                    result.stats.unmatchedRows++;
                    return;
                }
                const target = keyMap.get(key);
                if (!target) {
                    result.unmatched.push({ excelRowIdx: ri, key, rawRow: row });
                    result.stats.unmatchedRows++;
                    return;
                }

                for (const field of fields) {
                    const colIdx = this._state.fieldMapping[field];
                    const rawVal = row[colIdx];
                    const trimmed = (rawVal == null) ? '' : String(rawVal).trim();

                    if (this._state.opts.skipEmpty && trimmed === '') continue;

                    // 소수점 자리수 적용 (숫자가 아니면 원본 유지)
                    const decimals = this._state.fieldDecimals[field];
                    let value = (typeof decimals === 'number')
                        ? this._formatValue(trimmed, decimals)
                        : trimmed;

                    // 최소값 미만/음수 입력 시 min으로 자동 보정
                    let clampedFrom = null;
                    if (value !== '' && ranges[field]) {
                        const num = Number(value);
                        if (!Number.isNaN(num) && num < ranges[field].min) {
                            clampedFrom = num;
                            value = String(ranges[field].min);
                        }
                    }

                    // 저장하면 함께 바뀌는 행(같은 본번·같은 묶음)의 기존 값도 본다 (SLS-1-312).
                    // 대상 행만 보면 「빈 칸만 채우기」에서도 복사가 묶인 행의 값을 덮는다.
                    const ownOld = (testResults[target.key] || {})[field] ?? '';
                    const mateOld = (this.cfg.getSiblingRows?.(target) || [])
                        .map(r => (testResults[r.key] || {})[field]).find(v => v != null && v !== '' && String(v) !== value);
                    const oldValue = (ownOld !== '' && ownOld != null) ? ownOld : (mateOld ?? '');
                    const hasConflict = (oldValue !== '' && oldValue != null && String(oldValue) !== value) || mateOld !== undefined;

                    let willApply = true;
                    if (hasConflict) {
                        if (this._state.opts.conflictPolicy === 'fillBlank') willApply = false;
                        else if (this._state.opts.conflictPolicy === 'skip') willApply = false;
                        // overwrite, preview → willApply true
                    }

                    let rangeWarning = null;
                    if (clampedFrom !== null) {
                        rangeWarning = `${ranges[field].label}: ${clampedFrom}${ranges[field].unit || ''} → 최소값 ${ranges[field].min}으로 보정`;
                        result.stats.rangeWarnings++;
                    } else if (value !== '' && ranges[field]) {
                        const num = Number(value);
                        if (!Number.isNaN(num) && num > ranges[field].max) {
                            rangeWarning = `${ranges[field].label}: ${num}${ranges[field].unit || ''} (범위 ${ranges[field].min}~${ranges[field].max})`;
                            result.stats.rangeWarnings++;
                        }
                    }

                    if (willApply) result.stats.matchedCells++;
                    if (hasConflict) result.stats.conflicts++;

                    result.matched.push({
                        rowKey: target.key,
                        sampleNumber: key,
                        field,
                        oldValue,
                        newValue: value,
                        hasConflict,
                        willApply,
                        rangeWarning,
                        bundleId: this.cfg.bundleOf?.(target) || '',
                    });
                }
            });

            this._markBundleConflicts(result);

            result.generation = this.cfg.getGeneration?.();
            this._state.preview = result;
        }

        /**
         * 한 시료 묶음 안에서 번호마다 값이 다르면 그 칸은 저장하지 않는다 (SLS-1-312).
         * 그대로 두면 복사 때문에 뒤 행의 값이 앞 행을 조용히 덮는다. 어느 값이 맞는지는 사람이 정한다.
         */
        _markBundleConflicts(result) {
            const byBundleField = new Map();
            for (const m of result.matched) {
                if (!m.bundleId) continue;
                const k = `${m.bundleId}\u0000${m.field}`;
                if (!byBundleField.has(k)) byBundleField.set(k, []);
                byBundleField.get(k).push(m);
            }
            const fieldLabels = this.cfg.fieldLabels || {};
            const bundleConflictMsgs = [];
            for (const list of byBundleField.values()) {
                if (new Set(list.map(m => m.newValue)).size < 2) continue;
                for (const m of list) {
                    if (m.willApply) result.stats.matchedCells--;
                    m.willApply = false;
                    m.bundleConflict = true;
                }
                result.stats.bundleConflicts = (result.stats.bundleConflicts || 0) + 1;
                const f = list[0].field;
                bundleConflictMsgs.push(`${fieldLabels[f] || f}(${list.map(m => `${m.sampleNumber}: ${m.newValue}`).join(', ')})`);
            }
            if (bundleConflictMsgs.length > 0) {
                const head = bundleConflictMsgs.slice(0, 3).join(' · ');
                const tail = bundleConflictMsgs.length > 3 ? ` … 외 ${bundleConflictMsgs.length - 3}건` : '';
                result.warnings.push(`⚠️ 한 시료로 묶인 번호의 값이 서로 달라 저장하지 않습니다: ${head}${tail}`);
            }
        }

        // ============================================================
        // 미리보기 렌더
        // ============================================================
        _renderPreview() {
            const summary = this._els.summary;
            const list = this._els.previewList;
            const saveBtn = this._els.saveBtn;
            const csvBtn = this._els.csvBtn;
            if (!summary || !list || !saveBtn) return;

            const p = this._state.preview;
            if (!p) {
                summary.innerHTML = '<span class="importer-summary-muted">데이터·매칭 키·필드 매핑을 모두 지정하면 미리보기가 표시됩니다.</span>';
                list.innerHTML = '';
                saveBtn.disabled = true;
                if (csvBtn) csvBtn.disabled = true;
                return;
            }

            const willApplyCount = p.matched.filter(m => m.willApply).length;
            const badges = [
                `<span class="badge badge-ok">✅ ${willApplyCount}셀 저장 예정</span>`,
                `<span class="badge badge-warn">⚠️ ${p.stats.unmatchedRows}건 미매칭</span>`,
                `<span class="badge badge-info">🔵 ${p.stats.conflicts}건 기존값 충돌</span>`,
                `<span class="badge badge-warn">⚠️ ${p.stats.rangeWarnings}건 범위 초과</span>`,
                `<span class="importer-summary-muted">전체 행 ${p.stats.totalRows}건</span>`,
            ].join(' ');
            // m-1: 일반 경고 메시지 (매칭 키 중복 등)
            const warningsHtml = (p.warnings && p.warnings.length > 0)
                ? `<div class="importer-warning-bar">${p.warnings.map(w => escapeHtml(w)).join('<br>')}</div>`
                : '';
            summary.innerHTML = badges + warningsHtml;

            const labels = this.cfg.fieldLabels || {};

            // ══════════════════════════════════════════════════════════════
            // 시료 단위로 묶어 **가로 표**로 그린다 (SLS-1-257).
            //
            // 예전엔 셀 하나가 <li> 하나였다. 분석항목이 10개라 시료 하나가 10줄을 먹었고,
            // 상한 50이 **시료 5건이면 꽉 찼다.** 게다가 같은 항목이 시료마다 흩어져
            // 시료 간 비교가 안 됐고, 엑셀(가로 입력)과 모양이 달라 대응도 어려웠다.
            //
            // ⚠️ 한 시료번호에 같은 항목이 두 번 오면(엑셀에 같은 번호가 여러 행)
            //    **마지막 것을 남긴다.** 저장 루프가 matched를 순서대로 돌며 덮어쓰므로
            //    (아래 _save의 `for (const m of p.matched)`), 마지막 값이 실제로 저장된다.
            //    Map.set을 순서대로 부르면 자연히 그렇게 된다 — 화면과 저장을 일치시킨다.
            // ══════════════════════════════════════════════════════════════
            const bySample = new Map();
            for (const m of p.matched) {
                let g = bySample.get(m.sampleNumber);
                if (!g) { g = { cells: new Map() }; bySample.set(m.sampleNumber, g); }
                g.cells.set(m.field, m);
            }
            // 🚨 점수는 **덮어쓰기가 끝난 뒤** 남은 셀로만 계산한다 (SLS-1-257 코드리뷰).
            //    묶는 도중에 누적하면, 겹친 앞쪽 셀의 충돌 점수가 남아 화면엔 멀쩡한 시료가
            //    "확인 필요"로 맨 위에 올라온다 — 표시와 정렬이 어긋난다.
            const scoreOf = (m) => (m.hasConflict ? 2 : 0) + (m.rangeWarning ? 1 : 0) + (m.willApply ? 0 : 1);
            for (const g of bySample.values()) {
                g.score = 0;
                for (const m of g.cells.values()) g.score = Math.max(g.score, scoreOf(m));
            }

            // 열은 **실제 매핑된 항목만**. 순서는 resultFields 기준 — 엑셀·앱과 같은 순서라야
            // 눈이 따라간다. (매핑 해제 시 fieldMapping에서 키를 delete하므로 키 존재 = 매핑됨)
            const mapped = new Set(Object.keys(this._state.fieldMapping || {}));
            const cols = (this.cfg.resultFields || []).filter(f => mapped.has(f));

            // 확인이 필요한 시료를 위로 (충돌 2 / 범위초과 1). 동점이면 시료번호 순.
            // 열에 없는 항목만 가진 시료는 빈 줄이 되므로 표에서 뺀다
            const colSet = new Set(cols);
            const groups = [...bySample.entries()]
                .filter(([, g]) => [...g.cells.keys()].some(f => colSet.has(f)))
                .sort((a, b) =>
                    b[1].score - a[1].score ||
                    String(a[0]).localeCompare(String(b[0]), 'ko', { numeric: true }));
            const shown = groups.slice(0, PREVIEW_MATCHED_LIMIT);

            const head = `<tr><th scope="col">시료번호</th>${
                cols.map(f => `<th scope="col">${escapeHtml(labels[f] || f)}</th>`).join('')}</tr>`;

            const body = shown.map(([sampleNumber, g]) => {
                const tds = cols.map(f => {
                    const m = g.cells.get(f);
                    if (!m) return '<td class="is-empty"></td>';   // 이 시료엔 그 항목이 없다
                    const cls = [];
                    const tip = [];
                    if (m.hasConflict) {
                        cls.push('is-conflict');
                        tip.push(`기존값 ${m.oldValue} → ${m.newValue}`);
                    }
                    if (m.bundleConflict) {
                        cls.push('is-conflict');
                        tip.push('묶인 번호끼리 값이 다름');
                    }
                    if (m.rangeWarning) { cls.push('is-warn'); tip.push(m.rangeWarning); }
                    // 🚨 색만으로 구분하지 않는다 — 건너뜀은 취소선이 함께 붙는다
                    if (!m.willApply) { cls.push('is-skip'); tip.push('건너뜁니다'); }
                    const title = tip.length ? ` title="${escapeHtml(tip.join(' · '))}"` : '';
                    return `<td class="${cls.join(' ')}"${title}>${escapeHtml(m.newValue)}</td>`;
                }).join('');
                return `<tr><th scope="row">${escapeHtml(sampleNumber)}</th>${tds}</tr>`;
            }).join('');

            const tableHtml = shown.length
                ? `<div class="importer-pv-scroll"><table class="importer-pv-table">
                     <thead>${head}</thead><tbody>${body}</tbody></table></div>`
                : '';

            // ⚠️ 넘칠 때 **시료 기준**임을 밝힌다. 안 그러면 100이 셀 개수로 읽혀
            //    "왜 이것밖에 안 보이나"가 된다.
            const tableOverflow = groups.length > PREVIEW_MATCHED_LIMIT
                // ⚠️ '보이는 것'과 '저장되는 것'을 구분해 적는다 (코드리뷰).
                //    안 그러면 표에 100건만 보이니 100건만 저장된다고 오해한다.
                ? `<div class="importer-preview-overflow">… 표에는 시료 ${PREVIEW_MATCHED_LIMIT}건까지만 보입니다 (전체 ${groups.length}시료) — <strong>저장은 전체가 대상입니다</strong></div>`
                : '';

            // 미매칭은 표에 자리가 없다(시료번호를 못 찾은 것) — 아래에 따로 나열한다
            const unmatchedItems = p.unmatched.slice(0, PREVIEW_UNMATCHED_LIMIT).map(u =>
                `<li class="importer-preview-item is-unmatched">
                    <span class="importer-preview-key">${escapeHtml(u.key || '(빈 키)')}</span>
                    <span class="badge badge-warn">미매칭</span>
                </li>`).join('');
            const unmatchedOverflow = p.unmatched.length > PREVIEW_UNMATCHED_LIMIT
                ? `<li class="importer-preview-overflow">… 미매칭 ${p.unmatched.length}건 중 ${PREVIEW_UNMATCHED_LIMIT}건만 표시</li>`
                : '';
            const unmatchedHtml = unmatchedItems
                ? `<ul class="importer-preview-ul">${unmatchedItems}${unmatchedOverflow}</ul>`
                : '';

            list.innerHTML = (tableHtml || unmatchedHtml)
                ? tableHtml + tableOverflow + unmatchedHtml
                : '<div class="importer-preview-empty">저장될 항목이 없습니다.</div>';

            saveBtn.disabled = willApplyCount === 0;
            saveBtn.textContent = willApplyCount > 0 ? `${willApplyCount}셀 저장` : '저장';
            if (csvBtn) csvBtn.disabled = p.unmatched.length === 0;
        }

        // ============================================================
        // 저장 커밋
        // ============================================================
        _commit() {
            const p = this._state.preview;
            if (!p || this._committing) return;
            // 미리보기 뒤 다른 창의 수정으로 행이 다시 짜였으면 미리보기의 행 키는 옛 자리다 (SLS-1-314)
            if (p.generation !== this.cfg.getGeneration?.()) {
                this._recomputePreview();
                this._renderPreview();
                window.showToast?.('⚠️ 다른 창에서 접수나 결과가 바뀌어 미리보기를 새로 만들었습니다. 확인 후 다시 저장하세요.', 'warning');
                return;
            }
            const apply = this.cfg.applyResult;
            const sync = this.cfg.syncToSiblings;
            const save = this.cfg.saveTestResults;
            if (typeof apply !== 'function' || typeof save !== 'function') {
                window.showToast?.('저장 콜백이 연결되지 않았습니다.', 'error');
                return;
            }

            let applied = 0;
            for (const m of p.matched) {
                if (!m.willApply) continue;
                apply(m.rowKey, m.field, m.newValue);
                if (this._state.opts.syncSiblings && typeof sync === 'function') {
                    sync(m.rowKey, m.field, m.newValue);
                }
                applied++;
            }
            const saved = save();
            this.cfg.rerender?.();
            const session = this._state; // open()이 새로 갈아 끼운다 — 기다리는 사이 다시 연 창은 닫지 않는다
            // 못 썼으면 성공을 알리지도 창을 닫지도 않는다 (SLS-1-326)
            const done = (ok) => {
                this._committing = false;
                if (ok === false) return;
                window.showToast?.(`✅ ${applied}셀 저장 완료${p.stats.unmatchedRows > 0 ? ` (미매칭 ${p.stats.unmatchedRows}건)` : ''}`,
                    'success');
                if (this._state === session) this.close();
            };
            if (saved && typeof saved.then === 'function') {
                this._committing = true;
                saved.then(done, () => done(false));
            } else done(saved);
        }

        // ============================================================
        // 미매칭 CSV 다운로드
        // ============================================================
        _downloadUnmatchedCsv() {
            const p = this._state.preview;
            if (!p || p.unmatched.length === 0) return;
            const { headers } = this._parseInput();
            const csvHeaders = ['_원본행번호', ...headers.map((h, i) => h || `열${i + 1}`)].map(csvEscape).join(',');
            const lines = [csvHeaders];
            // M-1 fix: 모드별 실제 엑셀 행번호 계산
            // - file 모드: headerRowIdx가 0-based이므로 헤더 다음 행은 headerRowIdx + 2 (1-based)
            //              헤더 없음(-1)이면 첫 행이 데이터 → 1
            // - paste 모드: 헤더 있으면 +2, 없으면 +1
            const baseOffset = (this._state.mode === 'file')
                ? (this._state.headerRowIdx >= 0 ? this._state.headerRowIdx + 2 : 1)
                : (this._state.hasHeader ? 2 : 1);
            for (const u of p.unmatched) {
                const cells = [String(u.excelRowIdx + baseOffset), ...u.rawRow].map(csvEscape);
                lines.push(cells.join(','));
            }
            const csv = UTF8_BOM + lines.join('\r\n'); // UTF-8 BOM (Excel 한글 인식)
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `흙토람_미매칭_${new Date().toISOString().slice(0, 10)}.csv`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }
    }

    // 글로벌 노출
    window.HeuktoramResultImporter = HeuktoramResultImporter;
})();
