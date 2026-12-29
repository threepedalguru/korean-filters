# korean-filters

광고 차단과 추적 방지를 위해 직접 작성한 규칙을 AdGuard, wBlock, uBlock Origin용 필터로 빌드합니다. 필터만으로 처리하기 어려운 사이트별 동작은 유저스크립트 하나로 묶습니다.

## 필터 구독하기

사용하는 광고차단기 옆의 **GitHub Raw** 링크 주소를 복사해 아래 방법으로 추가하세요. Raw에 연결할 수 없을 때는 같은 행의 jsDelivr 주소를 대신 쓰세요. 두 주소를 모두 등록할 필요는 없습니다.

| 광고차단기 | GitHub Raw (권장) | jsDelivr (대체) | 추가 방법 |
| --- | --- | --- | --- |
| AdGuard | [adguard.txt](https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/adguard.txt) | [adguard.txt](https://cdn.jsdelivr.net/gh/threepedalguru/korean-filters@dist/adguard.txt) | 필터 설정에서 사용자 정의 필터에 URL을 추가합니다. |
| wBlock | [wblock.txt](https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/wblock.txt) | [wblock.txt](https://cdn.jsdelivr.net/gh/threepedalguru/korean-filters@dist/wblock.txt) | 설정에서 `Show All Lists`를 켜고 필터 목록에 URL을 추가합니다. |
| uBlock Origin | [ubo.txt](https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/ubo.txt) | [ubo.txt](https://cdn.jsdelivr.net/gh/threepedalguru/korean-filters@dist/ubo.txt) | 대시보드 → 필터 목록 → 가져오기에 URL을 붙여 넣고 변경사항을 적용합니다. |

### 유저스크립트 설치하기 (선택)

유저스크립트 관리자가 설치된 브라우저에서 [GitHub Raw 설치 링크](https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/korean-filters.user.js)나 [jsDelivr 설치 링크](https://cdn.jsdelivr.net/gh/threepedalguru/korean-filters@dist/korean-filters.user.js)를 열고 설치를 승인하세요. 공통 스크립트는 모든 웹사이트에서 실행됩니다. 어느 링크로 설치해도 자동 업데이트에는 GitHub Raw를 사용합니다.

### 업데이트

`main`에 푸시하면 GitHub Actions가 `pnpm check`를 실행합니다. 검사를 통과한 최신 커밋의 필터 3개와 유저스크립트만 `dist` 브랜치에 배포합니다. 검사에 실패하면 이전 배포본을 유지합니다.

GitHub Raw는 [jsDelivr의 브랜치 캐시(12시간)](https://github.com/jsdelivr/jsdelivr#caching)보다 변경 사항을 빠르게 반영합니다. 실제 적용 시점은 광고차단기와 유저스크립트 관리자의 갱신 주기에 따라 달라집니다.

## 직접 빌드하기

[설치 안내](docs/setup.md)에 따라 Node.js 24.22.1, pnpm 12.31.0, Rust와 Cargo를 준비한 뒤 저장소 루트에서 실행하세요.

```sh
pnpm install --frozen-lockfile
pnpm setup:wbe
pnpm setup:browser
pnpm check
```

`pnpm check`에는 빌드가 포함됩니다. 파일만 다시 만들 때는 `pnpm build`를 실행하세요.

| 대상 | 빌드 결과 |
| --- | --- |
| AdGuard | `dist/adguard.txt` |
| wBlock | `dist/wblock.txt` |
| uBlock Origin | `dist/ubo.txt` |
| 유저스크립트 관리자 | `dist/korean-filters.user.js` |

`dist/rule-map.json`과 `dist/changes.json`은 로컬 확인용이며 구독 목록이 아닙니다.

`global/script.ts`는 Ad-Shield 로더를 쓰는 모든 사이트에서 실행되는 공통 유저스크립트입니다. 로더를 실행 전에 제거하고 사이트 CSS·탐지 상태를 복구하며, `sites/<host>/script.ts`가 있으면 그 뒤에 실행됩니다.

예를 들어 `news.test`에서 `cdn.test/track/view.gif`로 보내는 추적 픽셀 요청은 차단하고 같은 서버의 기사 이미지 `cdn.test/articles/cover.png`는 허용하도록 [규칙과 검사 사례를 작성합니다](docs/authoring.md#3-좁은-필터부터-적용하기).

- [페이지·제품별 검사 등록](docs/authoring.md): `test.json`에 메인·상세·검색 페이지를 함께 등록하고 `pnpm inspect <호스트>`로 확인하세요.
- [원인 규칙 찾기](docs/troubleshooting.md): `pnpm trace`로 요청 판정이나 규칙의 원본 파일과 줄을 찾으세요.
- [변경 검증](docs/verification.md): `pnpm report`로 직전 빌드 대비 제품별 추가·삭제 규칙과 영향 사이트를 확인하세요.

[작업별 문서 찾기](AGENTS.md)
