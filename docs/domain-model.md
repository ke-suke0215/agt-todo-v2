# 初版のドメインモデル

## モデル

```mermaid
erDiagram
    "ユーザー" ||--o{ Ticket : "起票する"
    "ユーザー" ||--o{ "チャット送信" : "送信する"
    "ユーザー" ||--o{ Conversation : "所有する"
    Conversation ||--o{ "チャット送信" : "含む"
    "チャット送信" |o..o{ Ticket : "作成のきっかけ"
    Conversation ||--o{ DeleteApproval : "削除確認を持つ"

    "ユーザー" {
        string id "Better Auth の user.id"
    }
    Conversation {
        string id PK "OpenAI の会話 ID"
        string userId FK "conversations.user_id → user.id"
        string title "最初の発言の先頭行"
        datetime updatedAt
    }
    Ticket {
        string id
        string createdByUserId FK "tickets.created_by_user_id → user.id"
        string title
        string details "任意"
        TicketStatus status "初期値は todo"
        datetime createdAt
        int revision "更新ごとに加算"
        int sourceIndex "送信内の連番"
    }
    "チャット送信" {
        string senderUserId "送信したユーザーの user.id"
        string requestId "同じ送信の再試行で再利用"
    }
    DeleteApproval {
        string id
        string conversationId FK
        string ticketId
        int shownRevision
        datetime expiresAt
        string state
    }
```

ユーザーは起票フォームまたはチャットからチケットを作成できる。明確な作成依頼が複数あれば、エージェントは1件ずつツールを呼ぶ。フォームから起票したチケットにチャット送信は紐づかない。

`createdByUserId` はチケットを起票したユーザーのアプリ内 ID。`tickets.created_by_user_id` が Better Auth の `user.id` を参照する。チャット経由の場合は依頼を送ったユーザーを作成者として記録する。チャット送信の `senderUserId` は `requestId` と組み合わせて再送を識別する。

## ステータス

| 一覧の表示順 | 表示名 | 保存値 |
| --- | --- | --- |
| 1 | Backlog | `backlog` |
| 2 | Todo | `todo` |
| 3 | In Progress | `in_progress` |
| 4 | In Review | `in_review` |
| 5 | Done | `done` |
| 6 | Canceled | `canceled` |

チャットの `create_todo` は指定されたステータスを保存する。指定がなければ `todo` を使う。起票フォームでは選択したステータスを保存する。

## チケット作成のルール

1. Worker はセッションを検証し、許可されたアカウントの `user.id` を作成者として使う。一覧には、ログイン中のユーザーが作成したチケットを表示する。
2. エージェントには `create_todo` を渡す。モデルが指定できる項目はタイトル、任意の詳細、ステータス。タイトルを特定できない場合はチャットで聞き返す。
3. Worker はタイトルの前後の空白を除き、空であれば作成を拒否する。チケット ID、作成者、作成時刻は Worker が決める。
4. 同じユーザーと送信 ID のチャットは1回だけ受け付ける。チケットは作成者・送信 ID・送信内の連番の組み合わせで一意にし、再送時の二重登録を防ぐ。フォームからの起票では連番は0。別の送信で同じタイトルを登録することはできる。
5. 保存が成功したら、保存済みのチケットをツール結果として返す。ブラウザはその結果を受けて一覧を更新する。保存後に通信が切れた場合も、一覧の再取得でチケットを確認できる。

## 保存範囲

D1 には認証データ、チケット、会話 ID と所有者・タイトル・最終更新日時、チャットの送信受付、削除確認を保存する。

ユーザーとアシスタントの発言、推論の要約、ツールの呼び出しと結果は OpenAI Conversations API の履歴から取得する。会話一覧は D1 から更新日時の新しい順で取得し、履歴取得とメッセージ送信の前に D1 で所有者を確認する。

初版の範囲と構成は [個人用 Todo アプリの初版](mvp.md) に記載する。
