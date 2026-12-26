// sanitize.js 의 sanitizeHTML 이 window.DOMPurify 를 읽는다. 없으면 마크업을 통째로 이스케이프해
// 화면에 태그가 글자로 나온다 (SLS-1-320).
//
// 별도 모듈로 둔 이유: entry 본문의 `window.DOMPurify = …` 는 import 호이스팅 때문에
// 다른 import 가 평가된 **뒤에** 실행된다. 이 모듈을 frame-guard 바로 다음에 import 하면
// 이후 모듈보다 먼저 평가된다. (tests/unit/dompurify-global.test.js 가 순서를 지킨다)
import DOMPurify from 'dompurify';

window.DOMPurify = DOMPurify;
