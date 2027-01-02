# 쪽지 신고·사용자 차단 API

모든 요청은 회원 Access Token이 필요하며 응답은 `Cache-Control: no-store`다. 인증과 응답 형식은 [공통 API 계약](BACKEND_API_CONTRACT.md)을 따른다.

신고와 차단은 쪽지 상세 화면의 더보기 메뉴에서 사용한다. 대상은 지금 볼 수 있거나 **전에 열어 본** 타인의 쪽지다. 화면을 열어 둔 사이 친구 해제 등으로 볼 수 없게 됐어도 신고·차단할 수 있다. 내 쪽지는 `400 INVALID_REQUEST`, 볼 수 없고 연 적도 없거나 존재하지 않는 쪽지는 `404 RESOURCE_NOT_FOUND`다. 단, 이미 신고한 쪽지나 이미 차단한 사용자의 쪽지면 지금 볼 수 없고 연 적이 없어도 기존 결과를 `200`으로 반환한다.

## 쪽지 신고

`POST /api/v1/notes/{noteId}/reports`

```json
{"reason": "ABUSE", "description": "선택 입력"}
```

| `reason` | 화면 문구 |
| --- | --- |
| `ABUSE` | 욕설·혐오 표현 |
| `SEXUAL` | 음란·선정적인 내용 |
| `PRIVACY` | 개인정보 노출 |
| `SPAM` | 광고·스팸 |
| `OTHER` | 기타 |

- `reason`은 필수, `description`은 선택이며 최대 500자다. 잘못된 값은 `400 INVALID_REQUEST`다.
- 최초 신고는 `201`, 같은 쪽지를 다시 신고하면 처음 신고를 유지하고 `200`을 반환한다. 응답 데이터는 `reportId`, `status`다. 접수 상태는 `RECEIVED`다.
- 회원당 분당 10회까지 요청할 수 있으며 초과하면 `429 TOO_MANY_REQUESTS`다.
- 신고해도 쪽지는 자동으로 숨기지 않는다. 신고 사실은 작성자에게 알리지 않는다.
- 신고한 회원이 탈퇴하면 신고는 신고자 정보 없이 남는다. 원본 쪽지를 삭제하면 신고도 함께 삭제된다.

### 접수된 신고 확인

관리자 화면은 없다. 운영자가 DB에서 확인하고, 조치가 끝나면 `status`를 `RESOLVED`로 바꾼다.

```sql
SELECT r.id, r.reason, r.description, r.created_at, n.id AS note_id, n.content
FROM app.note_reports r JOIN app.notes n ON n.id = r.note_id
WHERE r.status = 'RECEIVED' ORDER BY r.created_at;
```

## 사용자 차단

전체 공개 쪽지의 작성자는 익명이므로 작성자의 회원 ID를 앱에 제공하지 않는다. 그래서 회원 ID 대신 **쪽지 ID로 차단**하고, 해제할 때는 `blockId`를 사용한다.

| 기능 | 요청 | 응답 데이터 |
| --- | --- | --- |
| 차단 | `POST /api/v1/users/me/blocks`, 본문 `{"noteId": "..."}` | `blockId`, `displayName`, `blockedAt` |
| 차단 목록 | `GET /api/v1/users/me/blocks?page=0&size=20` | `blocks`, `page`, `size`, `hasNext` |
| 차단 해제 | `DELETE /api/v1/users/me/blocks/{blockId}` | `unblocked: true` |

- 최초 차단은 `201`, 이미 차단한 사용자면 기존 차단을 `200`으로 반환한다. 해제는 차단이 없어도 `200`이며, 다른 회원의 차단은 해제되지 않는다. 차단은 회원당 분당 30회까지 요청할 수 있다.
- 목록은 최근 차단순이다. `page`는 0~10000, `size`는 1~100이며 기본값은 각각 0, 20이다.
- `displayName`은 친구 공개 쪽지로 차단했으면 당시 닉네임, 전체 공개 쪽지로 차단했으면 `익명 #4821` 형식이다. 숫자는 구분을 돕는 임의의 값이며 겹칠 수 있다.

### 차단하면 달라지는 것

- 누가 차단했든 **서로의 쪽지가 보이지 않는다.** 지도, 클러스터, 상세 열람, 저장, 저장 목록, 보관함, 발견 목록, 저장 수에 모두 적용한다. 각자 자기 쪽지는 그대로 볼 수 있다.
- 친구였다면 친구 관계를 해제하므로 친구 목록과 친구 소식에서도 사라진다. 서로의 친구 초대는 확인·수락할 수 없으며, 차단 사실이 드러나지 않도록 만료된 초대와 같은 `400 FRIEND_INVITATION_INVALID`를 반환한다.
- 차단을 해제하면 쪽지와 기존 저장·읽음 기록이 다시 보인다. 친구 관계는 복구하지 않는다.
- 상대가 탈퇴해 쪽지가 익명으로 남아도 차단은 유지한다. 이때 목록의 이름은 `익명 #숫자`로 바뀐다.

## 알려진 한계

익명인 전체 공개 쪽지로 차단했는데 작성자가 친구였다면, 친구 목록에서 그 친구가 사라져 작성자를 짐작할 수 있다. 차단 확인 화면의 "준호님을 차단할까요?" 문구는 작성자 이름이 보이는 친구 공개 쪽지에서만 쓸 수 있다.
