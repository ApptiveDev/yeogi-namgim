# 회원 쪽지 작성·내 쪽지 조회 API

관련 이슈: [#55](https://github.com/ApptiveDev/yeogi-namgim/issues/55). 공통 규칙은 [백엔드 계약](BACKEND_API_CONTRACT.md), 인증 설정은 [이메일 인증](EMAIL_AUTH_API.md), 재발급은 [토큰 세션](TOKEN_SESSION_API.md)을 따른다.

## 2026-10-31 회의 반영: 회원 전용 · 150m

- 비회원 기능은 종료했다. 쪽지 작성·지도·열람은 활성 회원 Access Token으로만 요청한다. 기존 비회원 토큰은 `401 UNAUTHORIZED`다.
- 비회원 세션 발급, 현재 위치 저장, 주변 알림, 푸시 토큰 등록·변경 API는 제거되어 `404`를 반환한다. 비회원 예약 푸시도 제거했다. 회원 알림·푸시로 자동 전환하지 않는다.
- 타인의 미저장 쪽지 열람은 **150m 이하**에서 허용한다. 본인·접근 권한이 있는 저장 쪽지의 거리 예외는 유지한다. 지도 마커 조회 범위는 화면 영역 기준이다. **출시 버전에서는 상세 열람의 150m 확인을 앱이 맡고 서버는 공개 범위만 확인한다.** 아래 4절을 따른다.
- 기존 비회원 DB 기록·외래 키와 적용된 Flyway 이력은 보존한다. 회원 귀속이나 데이터 삭제는 하지 않는다.
- 회원 인증 설정(`AUTH_ENABLED=true`, JWT·메일 설정)이 필요하다. 인증 기능을 끄더라도 비회원 접근으로 전환하지 않는다.

## 구현 범위

회원 쪽지 작성, 내 쪽지 최신순 조회, 내 쪽지 거리 예외 열람을 제공한다. 성공은 `success/data/meta`, 오류는 `success/error/meta`이며, 작성·내 쪽지·상세 응답에는 `Cache-Control: no-store`를 적용한다.

회원 지도 필터·공개 범위·타인 쪽지 거리 판정은 [회원 지도 API](MEMBER_MAP_API.md), 친구 관계는 [친구 API](FRIEND_API.md)에 구현했다. GET /api/v1/notes는 회원 JWT만 허용한다. 저장·읽음 쓰기와 보관함도 PR #95·#96·#97로 `main`에 연결됐다. 기존 비회원 데이터는 회원 지도·열람에서 제외한다.

## 1. 쪽지 작성

`POST /api/v1/notes`에 `Authorization: Bearer <회원 accessToken>`을 전달한다.

```json
{
  "content": "오늘 이곳에서 좋은 일이 있었다.",
  "latitude": 35.2314,
  "longitude": 129.0846,
  "visibility": "PRIVATE",
  "tag": "CAFE",
  "color": "#FFCC3D",
  "placeName": "부산대학교 정문",
  "neighborhood": "장전동"
}
```

| 필드 | 규칙 |
| --- | --- |
| `content` | 필수, 공백만 입력 불가, 최대 500자, 앞뒤 공백 제거 |
| `latitude` / `longitude` | 필수, 위도 -90~90 / 경도 -180~180 |
| `visibility` | 회원 필수, `PUBLIC` / `FRIENDS` / `PRIVATE`, 기본 공개로 대체하지 않음 |
| `tag` | 신규 회원 쪽지 필수, `RESTAURANT` / `CAFE` / `MEMORY` / `WORRY` / `TOUCHED` / `DAILY` 중 하나. 누락·알 수 없는 코드는 400 |
| `color` | 선택, `#RRGGBB` 또는 영문자로 시작하는 1~32자 색상 식별자(영문·숫자·밑줄·하이픈). 누락 시 null |
| `placeName` | 선택, 최대 200자, 상세 장소·주소 표시 문자열 |
| `neighborhood` | 선택, 최대 100자, 동네 표시 문자열 |

장소 문자열은 앞뒤 공백을 제거하고 빈 문자열은 null로 저장한다. 색상 팔레트는 아직 정해지지 않았으며 서버가 임의의 기본색을 선택하지 않는다. 프론트 디자인 확정 후 선택값을 맞춘다. 예시의 색상은 허용 형식을 보여 주기 위한 값이다.

작성자는 회원 인증의 `CurrentUserProvider.requireUserId()`에서 결정한다. 요청에 `authorUserId`, `guestAuthorId`, `createdAt`을 추가해도 작성자나 서버 시각을 바꿀 수 없다. 이 필드들은 입력 DTO에 없으므로 무시한다.

`201 Created` 응답의 `data`는 기존과 같다.

```json
{
  "noteId": "11111111-1111-4111-8111-111111111111",
  "createdAt": "2026-10-26T01:00:00Z"
}
```

비회원 작성은 종료했다. 기존 비회원 토큰을 보내면 `401 UNAUTHORIZED`를 반환한다.

태그 저장은 [#161](https://github.com/ApptiveDev/yeogi-namgim/pull/161)에서 구현했다. Flyway V15의 `tag` 컬럼은 기존 회원·비회원 쪽지를 보존하기 위해 null을 허용한다. 새 쪽지는 공개 범위와 관계없이 태그 하나가 필요하다.

### 작성 화면의 태그 선택

작성 화면의 [태그 선택 행](../frontend/src/components/notes/NoteTagPicker.tsx)은 공개 범위와 용지 사이에 있다. 기본 선택은 없으며 다른 태그를 누르면 기존 선택을 바꾼다. [프론트 연동 #168](https://github.com/ApptiveDev/yeogi-namgim/issues/168)에서는 아래 코드 하나를 `tag`로 보낸다. 공개 지도 조회용 복수 필드 `tags`와 구분한다.

| 화면 | 작성 요청 |
| --- | --- |
| # 일상 | `DAILY` |
| # 맛집 | `RESTAURANT` |
| # 카페 | `CAFE` |
| # 추억 | `MEMORY` |
| # 고민 | `WORRY` |
| # 감동 | `TOUCHED` |

본문을 입력하고 태그를 선택한 뒤 위치가 확인되면 남길 수 있다. 저장 중에는 태그를 바꿀 수 없다. 저장 실패나 작성 창을 닫았다가 다시 열 때는 본문과 태그를 유지한다. 저장에 성공하면 본문과 태그를 비우고 공개 범위는 유지한다.

## 2. 기존 지도·주소 조회와 연결

작성 화면은 [useNoteCompose](../frontend/src/hooks/use-note-compose.ts)에서 `Location.reverseGeocodeAsync(coords)`로 작성 좌표의 주소를 조회한다. [작성 요청](../frontend/src/utils/note-compose.ts)에 아래 필드를 담아 회원 Access Token으로 전송한다.

| 기존 조회 결과 | 작성 API |
| --- | --- |
| 작성 시 확정한 `coords.latitude/longitude` | `latitude/longitude` |
| 표시용 주소·선택 장소 이름 | `placeName` |
| 결과의 `district`, 없으면 `subregion` 또는 `city` | `neighborhood` |

이 매핑은 프론트 연동 기준이다. 주소 조회 실패·빈 결과 때는 장소 필드를 생략하고 확정한 좌표로 작성한다. 기존 화면도 주소 조회 실패 시 좌표를 사용할 수 있게 처리한다. `현재 위치`, `위치 확인 중` 등의 UI 안내 문구를 실제 장소명으로 저장하지 않는다. 좌표가 없으면 작성할 수 없다. 저장한 장소 정보는 표시용 문자열이며 인증이나 150m 거리 판정에는 사용하지 않는다.

## 3. 내 쪽지 목록

`GET /api/v1/users/me/notes?page=0&size=20`에 회원 access token을 전달한다.

- 기본 `page=0`, `size=20`, 허용 범위 `page=0~10000`, `size=1~100`.
- `createdAt DESC, noteId DESC`로 정렬하고 `size+1` 조회로 다음 페이지 유무를 구한다.
- 공개 범위와 관계없이 요청 회원이 작성한 쪽지만 반환한다. 기존 비회원 기록은 자동 이전하지 않는다.
- 보관함 담당은 `NoteRepository.findByAuthorUserId(UUID, Pageable)`의 작성자 조건을 재사용한다. 내 쪽지를 저장 테이블에 중복 삽입하지 않는다.

```json
{
  "notes": [
    {
      "noteId": "11111111-1111-4111-8111-111111111111",
      "content": "오늘 이곳에서 좋은 일이 있었다.",
      "latitude": 35.2314,
      "longitude": 129.0846,
      "visibility": "PRIVATE",
      "color": "#FFCC3D",
      "placeName": "부산대학교 정문",
      "neighborhood": "장전동",
      "createdAt": "2026-10-26T01:00:00Z",
      "isMine": true
    }
  ],
  "page": 0,
  "size": 20,
  "hasNext": false
}
```

위 예시는 `data` 부분이다. 오프셋 방식이므로 페이지 사이에 새 쪽지가 작성되면 경계가 이동할 수 있다. 날짜·공개 범위 필터와 달력은 보관함 구현에서 추가한다.

## 4. 내 쪽지 열람·담당 경계

`POST /api/v1/notes/{noteId}/open`에 회원 토큰을 전달한다. 요청 본문은 없으며 현재 위치를 받지 않는다. 이전 앱이 본문에 좌표를 보내도 읽거나 검증하지 않는다. 서버는 공개 범위와 현재 친구 관계만 확인하고, 타인의 미저장 쪽지에 대한 150m 확인은 앱이 맡는다. 따라서 API를 직접 호출하면 거리 제한을 우회할 수 있으며, 이는 현재 위치를 서버로 보내지 않기로 한 출시 기준에 따른 한계다.

기존 `noteId/content/isMine/createdAt`에 `visibility/color/placeName/neighborhood/isSaved/isRead/authorCategory/authorNickname`을 추가한 `data`를 반환한다. `authorCategory`는 `MINE/FRIEND/ANONYMOUS`이며, 현재 친구가 작성한 `FRIENDS` 쪽지에만 `authorNickname`을 제공한다. `PUBLIC` 쪽지는 작성자가 현재 친구여도 `ANONYMOUS`와 `authorNickname: null`을 반환한다. 작성자 UUID·이메일은 포함하지 않는다.

- 작성·조회 담당: `NoteService`, `Note`, `NoteRepository`, 작성·목록 DTO.
- 열람 담당: `NoteOpenService`에서 공개 범위 확인과 읽음 기록을 처리한다.
- 타인 PUBLIC과 현재 친구의 FRIENDS는 열람할 수 있다. 타인 PRIVATE과 비친구 FRIENDS는 존재 여부를 구분하지 않고 404다.
- 비회원 토큰은 `401 UNAUTHORIZED`이며, 비회원이 작성한 기존 쪽지는 회원 열람에서 404다.
- 열람 요청은 회원당 분당 60회로 제한하며 기존 단일 서버 메모리 제한기를 사용한다.

## 5. 마이그레이션·인계 검증

이번 번호는 **V8**이다. V1~V7은 수정하지 않는다. 다음 DB 변경은 병합된 최신 버전을 확인하고 V9 친구·V10 지도 인덱스를 사용했으므로 후속은 최신 병합 번호를 확인하고 V11부터 할당한다.

`guest_author_id`와 `author_user_id` 중 정확히 하나만 존재하도록 CHECK를 추가한다. 회원 UUID는 `app.users` 외래 키이며, 기존 비회원 작성자와 데이터는 보존한다. 회원 탈퇴 시 쪽지 삭제·보존 정책이 미정이므로 회원 작성자 FK에 자동 삭제를 설정하지 않았다.

테스트 회원은 [이메일 인증 API](EMAIL_AUTH_API.md)의 이메일 인증 요청 → 확인 → 가입 → 로그인 순서로 만든다. 본인 이메일을 사용하고, 계정을 두 개 준비하면 목록 격리와 타인 열람 404를 확인할 수 있다. 실제 SMTP 준비 전 자동화 테스트는 메일 발송 대역과 임시 회원·세션을 사용하며 테스트 계정이나 인증 우회 경로를 운영 코드에 추가하지 않는다.

PostgreSQL·PostGIS DB와 환경변수를 준비한 `backend/`에서 실행한다.

```bash
./gradlew test --tests 'com.yeoginamgim.note.*'
./gradlew build
```

회원 작성자·서버 시각, 전체 공개 범위, 선택 장소 정보, 잘못된 입력·토큰·로그아웃, 내 쪽지 격리·페이지 정렬, 위치 없는 내 쪽지 열람, 비회원 지도·열람·알림·푸시 노출 차단과 DB 작성자 제약을 검증한다. 실제 모바일 지도에서의 주소 조회·회원 토큰 연결은 프론트 통합 검증 때 확인한다.

## 6. 3차 세미나의 작성·삭제 정책

- `POST /api/v1/notes`는 고정 태그 6개 중 하나를 받는다. 기존 쪽지는 임의로 분류하지 않는다.
- 작성자 전용 `DELETE /api/v1/notes/{noteId}`는 성공 시 삭제한 `noteId`와 `deleted: true`를 반환한다. 타인 쪽지와 존재하지 않는 쪽지는 모두 `404 RESOURCE_NOT_FOUND`로 처리한다.
- 프론트는 상세의 `isMine`이 `true`인 경우에만 삭제하기 버튼을 표시한다. 확인 팝업에서 삭제를 확정한 경우에만 API를 요청하며, 성공 후 상세를 닫고 지도 및 보관함을 갱신한다. 요청 실패 시 상세와 확인 팝업을 유지한다.
- 삭제 시 저장·읽음 관계는 외래 키로 연쇄 정리한다. 작성자 보관함과 모든 사용자의 관련 조회에서도 원본이 사라진다.
- 상세의 그날/지도 이동 분류는 기존 `isMine/isSaved/visibility/createdAt`을 재사용하며 신규 백엔드 API를 만들지 않는다.
