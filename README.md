# korean-filters

광고 차단과 추적 방지를 위해 직접 작성한 규칙을 AdGuard, wBlock, uBlock Origin용 필터로 빌드합니다. 필터만으로 처리하기 어려운 사이트별 동작은 유저스크립트 하나로 묶습니다.

예를 들어 `news.test`에서 `cdn.test/track/view.gif`로 보내는 추적 픽셀 요청은 차단하고 같은 서버의 기사 이미지 `cdn.test/articles/cover.png`는 허용하도록 [규칙과 검사 사례를 작성합니다](docs/authoring.md#3-좁은-필터부터-적용하기).

## 처음 시작하기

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

- [페이지·제품별 검사 등록](docs/authoring.md): `test.json`에 메인·상세·검색 페이지를 함께 등록하고 `pnpm inspect <호스트>`로 확인하세요.
- [원인 규칙 찾기](docs/troubleshooting.md): `pnpm trace`로 요청 판정이나 규칙의 원본 파일과 줄을 찾으세요.
- [변경 검증](docs/verification.md): `pnpm report`로 직전 빌드 대비 제품별 추가·삭제 규칙과 영향 사이트를 확인하세요.

[작업별 문서 찾기](AGENTS.md)
