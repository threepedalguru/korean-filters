# 처음 설치하기

저장소 루트에서 CI와 같은 Node.js `24.22.1`과 pnpm `12.31.0`을 사용하세요. 처음에는 잠금 파일에 고정된 의존성을 설치하세요.

```sh
pnpm install --frozen-lockfile
```

## 코드 검사와 정렬

`pnpm lint`는 필터 검사(`pnpm lint:filters`)와 Oxlint 코드 검사(`pnpm lint:code`)를 실행합니다. `pnpm format`은 `packages/`, `scripts/`, `sites/`의 TypeScript 파일을 Oxfmt로 정렬합니다. 파일을 고치지 않고 확인하려면 `pnpm format:check`를 쓰세요. 필터 원문과 `dist/`는 정렬하지 않습니다.

## 빌드만 할 때

```sh
pnpm build
```

Rust나 Chromium은 필요하지 않습니다. `global/`과 `sites/`의 소스에서 필터 목록 `dist/adguard.txt`, `dist/ubo.txt`, `dist/wblock.txt`와 유저스크립트 `dist/korean-filters.user.js`를 만듭니다. 빌드는 로컬 파일만 생성하며, 제품에 적용하거나 게시하지 않습니다.

루트 `pnpm build`는 네 결과물에 같은 버전을 기록합니다. `package.json`의 버전 뒤에 빌드 시작 시각(Unix 초)을 붙입니다. 예를 들어 `SOURCE_DATE_EPOCH=1700000000 pnpm build`로 같은 소스의 배포 버전을 재현할 수 있습니다. 같은 초에 빌드하면 버전도 같습니다.

빌드할 때 규칙별 원본 위치(`dist/rule-map.json`)와 직전 빌드 대비 변경 내역(`dist/changes.json`)도 저장합니다. 두 JSON 파일은 제품에 등록하지 않습니다. 수정 전 빌드 결과를 남겨 두고 수정 후 빌드 직후에 `pnpm report`를 실행하세요. [변경 내역 확인하기](verification.md#마지막-빌드의-변경-내역-확인하기)

## 처음부터 `pnpm check`까지 실행할 때

위 의존성 설치 후 다음 순서로 진행하세요. `pnpm check`에 빌드가 포함되므로 앞에서 따로 빌드할 필요는 없습니다.

1. Bash, `curl`, `tar`, Rust 안정판(`rustc`, `cargo`)과 시스템 링커를 준비하세요. macOS에서는 Xcode Command Line Tools, Ubuntu에서는 `build-essential`로 링커를 설치할 수 있습니다.
2. `pnpm setup:wbe`를 실행하세요. [설치 스크립트](../scripts/setup-wbe.sh)가 wBlock의 고정 리비전 `bc997b7d738569d7b92ad39cfd74b2455ce5d83d`에서 엔진 소스를 받아 `cargo build --locked`로 컴파일하고 `node_modules/.bin/wbe`에 설치합니다.
3. `pnpm setup:browser`로 Playwright용 Chromium 헤드리스 셸을 내려받으세요. Ubuntu에서 시스템 라이브러리도 필요하면 **이 명령 대신** 아래 CI 명령을 실행하세요. 시스템 패키지 설치에는 관리자 권한이 필요할 수 있습니다.

   ```sh
   pnpm --filter @korean-filters/tester exec playwright install --with-deps --only-shell chromium
   ```

4. `pnpm check`를 실행하세요. 제품별 요청 검사 건수가 0이면 해당 제품의 요청 차단 여부는 확인하지 못한 것입니다. 이때도 wBlock 목록을 컴파일하므로 `wbe`가 필요합니다. [요청 출처 추적](troubleshooting.md)에서 wBlock을 검사할 때도 `wbe`가 필요합니다.

설치 중 내려받는 것은 의존성과 검증 도구입니다. 외부 필터나 사이트 목록은 가져오지 않습니다.

[규칙 작성 안내](authoring.md)에 따라 `sites/<등록 도메인>/test.json`에 페이지 하나 또는 여러 페이지와 검사할 제품을 등록하세요. 실제 페이지의 `hide`와 `visible`은 `pnpm check`에 포함되지 않으므로 [검증 안내](verification.md)에 따라 `pnpm browser`로 따로 확인하세요.

## 자동 배포

`main`에 푸시하면 GitHub Actions가 `pnpm check`를 실행합니다. 검사를 통과한 최신 커밋의 필터 3개와 유저스크립트만 `dist` 브랜치에 배포합니다. 검사에 실패하면 이전 배포본을 유지합니다.
