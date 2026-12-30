/**
 * @fileoverview 렌더러의 파일 읽기·쓰기 허용 판정 — 메인 프로세스 전용 (SLS-1-336)
 *
 * 허용은 두 가지뿐이다: 앱이 이름을 정한 파일, 사용자가 대화상자에서 고른 그 파일(한 번).
 * 폴더 단위로 열지 않는다 — settings.json 에 쓸 수 있으면 렌더러가 허용 범위를 스스로 넓힌다.
 */

const PROTECTED_FILES = ['settings.json', 'firebase-auth.json'];

/** file: URL 이 root 아래인가. 화면의 fetch('file://…') 를 앱 파일로 묶는다 (SLS-1-344) */
function isInside(url, root, p = require('node:path'), toPath = require('node:url').fileURLToPath) {
    if (!url.startsWith('file:')) return false;
    try {
        // loadFile 은 경로의 % 를 그대로 두므로, %XX 가 아닌 % 는 여기서 %25 로 바꾼다
        const rel = p.relative(root, toPath(url.replace(/%(?![0-9a-f]{2})/gi, '%25')));
        return rel !== '' && rel !== '..' && !rel.startsWith(`..${p.sep}`) && !p.isAbsolute(rel);
    } catch {
        return false;
    }
}

/**
 * @param {{ p: import('node:path').PlatformPath, realpath: (f: string) => Promise<string>, sampleTypes: string[],
 *           getUserData: () => string, getAutoSaveFolder: () => string | undefined }} deps
 */
function createFileAccess({ p, realpath, sampleTypes, getUserData, getAutoSaveFolder, isLink = async () => false }) {
    const approved = { read: new Set(), write: new Set() };
    const autoSaveName = new RegExp(`^auto-save(-(${sampleTypes.join('|')}))?(-\\d{4})?\\.json$`, 'i');
    const lower = (s) => s.toLowerCase();
    const fold = (s) => (p.sep === '\\' ? lower(s) : s);

    /** 심볼릭 링크를 푼 경로. 아직 없는 파일은 상위 폴더만 푼다. */
    async function resolveReal(filePath) {
        const absolute = p.resolve(filePath);
        try {
            return p.resolve(await realpath(absolute));
        } catch {
            // 끊어진 링크는 어디에 파일이 생길지 알 수 없다
            if (await isLink(absolute).catch(() => false)) return '';
            try {
                return p.join(await realpath(p.dirname(absolute)), p.basename(absolute));
            } catch {
                return absolute;
            }
        }
    }

    return {
        /** 대화상자 결과만 넘긴다. 렌더러가 부를 수 있는 IPC 로 노출하지 않는다. */
        approve(mode, filePath) {
            approved[mode].add(p.resolve(filePath));
        },

        /** @returns {Promise<{valid: boolean, resolvedPath?: string, error?: string}>} */
        async check(mode, filePath) {
            if (!filePath || typeof filePath !== 'string') {
                return { valid: false, error: '유효하지 않은 파일 경로입니다.' };
            }
            const absolute = p.resolve(filePath);
            const wasApproved = approved[mode].delete(absolute); // 확인과 동시에 소모한다
            // 거부할 네트워크 경로는 realpath 도 부르지 않는다 — 부르는 것만으로 그 서버에 접속한다
            const under = (dir) => !!dir && lower(absolute).startsWith(lower(p.join(dir, p.sep)));
            if (p.sep === '\\' && absolute.startsWith('\\\\') && !wasApproved && !under(getUserData()) && !under(getAutoSaveFolder())) {
                return { valid: false, error: '허용되지 않은 경로입니다.' };
            }
            const real = await resolveReal(filePath);
            if (!real) return { valid: false, error: '허용되지 않은 경로입니다.' };
            const userData = await resolveReal(getUserData());
            const dir = p.dirname(real);
            const name = p.basename(real);

            // macOS 디스크도 보통 대소문자를 가리지 않으므로 거부는 OS와 무관하게 무시하고 비교한다
            const isProtected = lower(dir) === lower(userData) && PROTECTED_FILES.includes(lower(name));
            if (!isProtected) {
                if (wasApproved) return { valid: true, resolvedPath: real };
                const inUserData = fold(dir) === fold(userData);
                if (inUserData && fold(name) === 'crop-data.json') return { valid: true, resolvedPath: real };
                if (autoSaveName.test(name)) {
                    const folder = getAutoSaveFolder();
                    if (inUserData || (folder && fold(dir) === fold(await resolveReal(folder)))) {
                        return { valid: true, resolvedPath: real };
                    }
                }
            }
            return { valid: false, error: '허용되지 않은 경로입니다.' };
        }
    };
}

module.exports = { createFileAccess, isInside };
