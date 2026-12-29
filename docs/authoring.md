# 사이트별 광고 차단과 추적 방지 규칙 작성하기

먼저 공개 페이지에서 **차단할 광고나 추적 요청과 유지할 정상 항목**을 하나씩 고릅니다. AI에 맡길 때도 두 대상을 함께 알려 주세요. 예: “`news.test` 기사 상단의 협찬 배너만 숨기고 기사 제목과 대표 이미지는 유지해 줘.” 아래 `.test` 주소는 설명용이며 실제 접속을 보장하지 않습니다.

## 1. 현재 동작 확인하기

저장소 루트에서 `pnpm build`로 `dist/`를 갱신한 뒤 목적에 맞는 명령 하나를 씁니다. `inspect`는 실제로 페이지를 엽니다. 로그인 정보, 개인 식별자, 서명·토큰이 없는 공개 HTTP(S) 주소만 사용하세요.

```sh
pnpm inspect 'https://news.test/article'  # 새 페이지 조사
pnpm inspect news.test                  # test.json에 등록한 모든 사례 검사
pnpm inspect news.test --screenshots    # 비교 이미지도 임시 폴더에 저장
```

URL을 직접 넘기면 같은 호스트가 등록돼 있어도 화면 조건을 검사하지 않습니다. `candidates`는 자동 적용되지 않는 후보입니다. 개발자 도구에서 실제 요청의 용도와 화면 요소를 확인하세요. `changedPixels`에는 광고 외의 변화도 섞입니다. 화면에 개인정보가 있다면 이미지를 저장하거나 공유하지 마세요.

## 2. 원본 파일 고르기

`sites/`에는 등록 도메인별로 폴더를 하나만 만듭니다. `naver.com`, `www.naver.com`, `news.naver.com`은 모두 `sites/naver.com/`에, `www.mk.co.kr`은 `sites/mk.co.kr/`에 둡니다. 필터와 `test.json`의 `page`에는 실제 호스트를 그대로 씁니다. 필요한 파일만 추가하고, 필터에는 헤더 없이 한 줄에 규칙 하나를 씁니다.

| 사이트 폴더 안의 파일 | 용도 | 빌드 결과 |
| --- | --- | --- |
| `common.txt` | 세 제품이 모두 지원하는 규칙 | 아래 세 목록에 포함 |
| `adguard.txt` | AdGuard 전용 | `dist/adguard.txt` |
| `wblock.txt` | wBlock 전용 | `dist/wblock.txt` |
| `ubo.txt` | uBlock Origin 전용 | `dist/ubo.txt` |
| `script.ts` | 필터로 해결하기 어려운 동작 | `dist/korean-filters.user.js`에 통합 |
| `hosts.json` | 정확한 호스트 배열 또는 두 자리 번호 범위 | 필터의 `{{hosts}}`와 유저스크립트의 `@match`에 적용 |
| `test.json` | 페이지와 기대 결과 | 검사용, 배포 파일에 포함되지 않음 |

제품별 목록은 다음 순서로 합칩니다. `<제품>`은 `adguard`, `wblock`, `ubo` 중 하나이며 각 `sites/*` 묶음은 경로순입니다.

1. `global/network.txt`
2. `global/cosmetic.txt`
3. `sites/*/common.txt`
4. `global/<제품>.txt`
5. `sites/*/<제품>.txt`

여러 사이트에 공통으로 적용할 근거가 있을 때만 `global/`을 씁니다. `dist/`는 빌드할 때 덮어쓰므로 직접 고치지 않습니다.

## 3. 좁은 필터부터 적용하기

폴더명이 필터의 적용 범위를 제한하지 않습니다. `sites/news.test/common.txt`에서 배너만 숨기려면 사이트와 광고 전용 속성을 함께 지정합니다.

```text
news.test##[data-ad-slot="article-top"]
```

이미지 요청 자체를 막아야 한다면 광고 경로와 요청 유형, 요청을 보낸 사이트를 한정합니다. 두 규칙을 처음부터 함께 넣지 말고 하나씩 효과를 확인하세요.

```text
||cdn.test/ads/article-top.png^$image,domain=news.test
```

추적 픽셀을 화면에서 숨겨도 요청은 전송될 수 있습니다. 예를 들어 `news.test`에서 기사 조회를 추적하는 이미지가 `cdn.test/track/view.gif`라면 같은 서버의 기사 이미지까지 막지 않도록 요청 경로를 지정합니다.

```text
||cdn.test/track/view.gif^$image,domain=news.test
```

필터로 부족할 때만 `script.ts` 최상위에 실행 코드를 둡니다. 기본 실행 대상은 폴더명과 정확히 일치하는 호스트입니다. `www.news.test`에서만 실행하려면 `sites/news.test/hosts.json`에 `["www.news.test"]`를 씁니다. 빌드는 목록에 있는 호스트만 `@match`와 `location.hostname` 검사에 사용합니다.

`document-start`에는 본문이 아직 없을 수 있으므로 DOM이 필요하면 `DOMContentLoaded`를 기다립니다. 보조 함수는 같은 폴더의 `helper.ts`에서 내보내고 `script.ts`에서 `import { apply } from './helper.ts';`처럼 불러옵니다. 보조 파일만으로는 실행되지 않습니다.

`global/script.ts`는 모든 사이트에서 사이트별 `script.ts`보다 먼저 실행됩니다. Ad-Shield 로더 중 일부는 사이트 CSS도 불러옵니다. 유저스크립트가 CSS를 복구할 것으로 가정하고 로더를 일괄 차단하거나, 스크립트에만 필요한 허용 규칙을 기본 필터에 추가하지 마세요.

Meta 픽셀과 PostHog는 공통 유저스크립트가 초기화 설정과 요청을 확인합니다. 사이트 자체 주소로 보내는 이벤트를 검사할 때는 필터 없이 유저스크립트만 적용한 결과도 확인하세요.

### 두 자리 번호가 바뀌는 사이트

`sites/toki45.com/hosts.json`의 `"toki{00..99}.com"`은 `toki00.com`부터 `toki99.com`까지를 뜻합니다. 같은 폴더에서 아래처럼 `{{hosts}}`를 쓰면 빌드 시 화면 규칙은 쉼표, 요청 규칙은 `|`로 호스트를 연결합니다. 아래 선택자와 경로는 문법 예시입니다.

```text
{{hosts}}##[data-ad-slot="article-top"]
||cdn.test/ads/article-top.png^$image,domain={{hosts}}
```

특정 번호에만 필요한 필터는 호스트를 직접 적으세요. `script.ts`는 목록에 있는 호스트에서만 실행됩니다. 필터의 하위 도메인 적용 여부는 각 제품의 도메인 규칙을 따릅니다. `test.json`의 모든 `page`에는 폴더명과 일치하는 대표 호스트를 씁니다.

## 4. 차단 대상과 정상 항목을 함께 검사하기

위 배너를 숨기는 경우 `sites/news.test/test.json`에 적용 전에는 보이는 광고와 계속 보여야 하는 제목을 지정합니다. 같은 등록 도메인의 여러 호스트는 한 배열에 넣고, 각 `page`에 검사 조건을 하나 이상 적습니다. `pnpm inspect`에는 폴더명이 아니라 검사할 호스트를 넘깁니다.

페이지가 하나라면 기존처럼 객체 하나를 씁니다. `products`를 생략하면 요청은 세 제품에서, 화면은 기본값인 AdGuard로 검사합니다.

```json
{
  "page": "https://news.test/article",
  "hide": ["[data-ad-slot='article-top']"],
  "visible": ["article h1"]
}
```

위 추적 픽셀 규칙을 검사할 때는 같은 CDN의 추적 픽셀과 기사 이미지를 짝지어 등록합니다. 테스트 파일과 실패 로그에 개인정보가 남지 않도록 공개 주소만 씁니다.

```json
{
  "page": "https://news.test/article",
  "block": [{ "url": "https://cdn.test/track/view.gif", "type": "image" }],
  "allow": [{ "url": "https://cdn.test/articles/cover.png", "type": "image" }]
}
```

### 메인·상세·검색 페이지를 한 파일에 등록하기

여러 사례는 비어 있지 않은 배열로 묶습니다. 아래 예시는 메인의 공통 화면 규칙, 기사 상세의 AdGuard·uBO 전용 요청 규칙, 검색의 wBlock 전용 런타임 규칙을 검사합니다.

```json
[
  {
    "page": "https://news.test/",
    "products": ["adguard", "ubo", "wblock"],
    "hide": [".sponsored"],
    "visible": ["main h1"]
  },
  {
    "page": "https://www.news.test/article/42",
    "products": ["adguard", "ubo"],
    "block": [{ "url": "https://cdn.test/ads/article-top.png", "type": "image" }],
    "allow": [{ "url": "https://cdn.test/articles/cover.png", "type": "image" }]
  },
  {
    "page": "https://news.test/search",
    "products": ["wblock"],
    "wblockHide": [".promoted-result"],
    "visible": [".search-result"]
  }
]
```

같은 페이지라도 제품별 기대값이 다르면 `page`가 같은 객체를 따로 쓰세요. `products`에는 `adguard`, `ubo`, `wblock` 중 하나 이상을 중복 없이 넣습니다. `wblockHide`를 쓸 때는 `products`를 생략하거나 `wblock`을 포함하세요.

### 원본별로 필요한 검사 쌍

- 요청 규칙에는 `block`·`allow`, 화면 규칙과 `script.ts`에는 `hide`·`visible`을 함께 적으세요. 두 종류가 있으면 두 쌍이 필요합니다. `wblock.txt`의 런타임 화면 규칙은 `hide` 대신 `wblockHide`를 쓸 수 있습니다.
- 제품 전용 파일에는 그 제품을 검사하는 쌍이 필요합니다. `common.txt`는 같은 폴더의 모든 사례를 합쳐 세 제품을 모두 검사해야 합니다. 예를 들어 위 상세 요청 규칙을 `common.txt`로 옮기면 상세 사례에 `wblock`도 넣거나 같은 호스트에 wBlock 요청 쌍을 추가하세요.
- `global/`도 적용 제품마다 해당 쌍을 갖춘 대표 사례가 필요합니다. 주석이나 `hosts.json`만 있는 폴더는 제외합니다.

## 5. 변경 확인하기

1. 원본을 수정한 뒤 `pnpm check`로 빌드와 회귀 검사를 실행합니다. `pnpm report`로 직전 빌드와 비교해 제품별 추가·삭제 규칙과 영향 사이트를 확인합니다.
2. `pnpm inspect news.test`와 `pnpm inspect www.news.test`로 호스트별 사례를 확인합니다. [Chromium 화면 비교](verification.md)는 기본적으로 필터만 적용합니다. 유저스크립트와 관련된 변경은 `--userscript`를 붙여 병행 사용도 확인하세요.
3. 실제 제품의 필터링 로그에서 광고·추적 요청 차단 여부를 확인하고 화면에서 본문과 이미지를 확인합니다. 정상 콘텐츠까지 사라지면 [원인 규칙 추적](troubleshooting.md)으로 원본 파일과 줄을 찾아 범위를 좁힙니다.
