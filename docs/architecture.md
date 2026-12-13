# Ticket Desk のアーキテクチャ

## 全体構成

```mermaid
flowchart LR
    browser["ブラウザ · React<br/>チケット一覧・チャット・履歴"]
    google["Google OAuth<br/>Google アカウントで本人確認"]
    worker["Cloudflare Worker · Void / Hono<br/>画面の配信・API・ログイン確認・ツール実行"]
    d1[("Cloudflare D1<br/>ユーザー・セッション・チケット<br/>会話 ID・所有者・更新日時")]
    openai["OpenAI<br/>Responses API で返答を生成<br/>Conversations API で会話本文を保存・取得"]

    browser <-->|"HTTPS · チャットの返答は SSE"| worker
    browser <-->|"ログイン画面へ移動・アプリへ戻る"| google
    worker <-->|"Google の認証結果を確認"| google
    worker <-->|"読み書き"| d1
    worker <-->|"OpenAI API を直接呼び出す"| openai
```

- **ブラウザ**は画面を表示し、同じサイトの API を呼ぶ。
- **Worker** はクラウドで動くサーバー。Void が画面の配信や認証を扱い、Hono ベースの API がチケットの起票や会話の読み出しを処理する。
- **D1** はアプリのデータベース。チケットの内容と作成者、ログイン情報、会話を探すための ID・所有者・更新日時を保存する。
- **OpenAI** はチャットの返答を生成し、発言やツールの実行結果を会話として保持する。OpenAI API キーは Worker が使う。

## 使用技術

| 技術 | 概要 | Ticket Desk での役割 |
| --- | --- | --- |
| TypeScript・TSX | 型付きの JavaScript と、画面の構造を記述する構文 | 画面とサーバーのコードを書き、チケットや API のデータ型を共有する |
| React・React DOM | UI を部品に分けて描画・更新するライブラリ | 一覧、詳細、起票フォーム、チャットを表示する |
| CSS・Lucide React | 見た目を指定する言語とアイコンライブラリ | レイアウト、配色、ステータスや操作のアイコン |
| Void・`@void/react` | フルスタックフレームワークと React 用アダプター | ページと API を配信し、初期 HTML の生成とブラウザ上での引き継ぎを行う。認証・DB 接続・環境変数も統合する |
| Hono | HTTP リクエストをルートに振り分ける Web フレームワーク | Void の内部で `/api/tickets` などの API ルートを処理する |
| Cloudflare Workers | サーバーのコードをクラウドで実行する基盤 | 本番でページや API を公開し、D1 や OpenAI と通信する |
| Cloudflare D1（SQLite） | SQLite ベースのマネージドデータベース | ユーザー、セッション、チケット、会話 ID と所有者を保存する |
| Drizzle ORM | TypeScript で SQL のテーブルやクエリを書くライブラリ | Void の `void/db` と `void/schema-d1` を経由してテーブル定義とデータの読み書きに使う |
| Google OAuth・Better Auth | Google での本人確認と、アプリのセッションを管理する仕組み | Google でログインし、Void Auth 経由で Cookie と D1 のセッションを管理する |
| OpenAI Responses API・Agents SDK | モデルの返答とツール呼び出しを扱う API と SDK | モデルが提案した `create_todo` を Worker の処理につなぎ、返答を生成する |
| OpenAI Conversations API・OpenAI SDK | 会話を維持する API と、OpenAI API を呼ぶクライアントライブラリ | 会話本文やツール結果を保存し、履歴を開く際に取得する |
| Fetch・JSON・SSE | Web のリクエスト API、データ形式、サーバーから順次イベントを送る方式 | 通常の API は JSON を返す。チャットは SSE で保存通知と返答を送り、ブラウザで `eventsource-parser` が解析する |
| Zod | データの型や条件を実行時に検証するライブラリ | チケットの入力、API の返答、チャットのイベントを検証する |
| Node.js・npm・Vite・Void CLI | 開発時の実行環境、依存管理、ビルド、プロジェクト操作のツール | ローカル起動、Workers 向けビルド、D1 マイグレーション、デプロイに使う |
| Git・GitHub | 変更履歴の管理とリポジトリの共有 | アプリのコード、SQL マイグレーション、ドキュメントの履歴を管理する |

## ブラウザを開いたときの通信

```mermaid
sequenceDiagram
    participant B as ブラウザ
    participant C as Cloudflare の同じサイト
    participant D as D1

    B->>C: GET /
    C-->>B: 初期 HTML（読み込み中…）
    B->>C: GET /assets/…（JavaScript・CSS）
    C-->>B: React のコードとスタイル
    Note over B: React がブラウザで動き始める
    B->>C: GET /api/session（セッション Cookie 付き）
    C->>D: ログイン状態を確認
    C-->>B: ユーザー情報または viewer が null の JSON
    alt ログイン済み
        B->>C: GET /api/tickets
        C->>D: 本人が作成したチケットを取得
        C-->>B: チケット一覧を JSON で返す
        Note over B: React が一覧を描画
    else 未ログイン
        Note over B: Google ログイン画面を表示
    end
```

初回のページアクセスでは Void がサーバーで初期 HTML を作る。JavaScript と CSS は同じサイトの静的ファイルとして配信し、React はブラウザで起動する。ユーザーごとのチケットは初期 HTML に含めず、React が後から API を呼ぶ。相対 URL（`/api/tickets` など）へのリクエストには、ログイン済みなら同じサイトのセッション Cookie が自動で付く。

| 操作 | 通信 |
| --- | --- |
| チケットを検索する、詳細を開く | 取得済みの一覧データを React が使う。追加リクエストは発生しない |
| フォームで起票する | `POST /api/tickets` が保存したチケットを JSON で返す。React が一覧に加える |
| 履歴を開く、会話を選ぶ | クリックした時点で `GET /api/chat/conversations`、続いて `GET /api/chat/conversations/{id}` が必要なデータを JSON で返す |
| チャットを送信する | `POST /api/chat` の1回の HTTP レスポンスで、返答や保存通知が SSE で順次届く |

## 認証情報の保存先

Google OAuth で本人確認し、Void Auth（Better Auth）が Ticket Desk のログイン状態を管理する。Google から戻ったときに Worker が認証結果を受け取り、確認済みのメールアドレスが `GOOGLE_ALLOWED_EMAIL` と一致する場合に利用できる。

| 保存先 | 内容 |
| --- | --- |
| ブラウザ | Ticket Desk のセッション Cookie。本番では HTTPS で送られ、`HttpOnly` によりページの JavaScript からは読めない |
| D1 の `user` | アプリ内のユーザー ID、名前、メール、確認済みフラグ |
| D1 の `account` | アプリ内ユーザーと Google アカウントのひも付け。Google から返る OAuth トークンを保存する欄もある |
| D1 の `session` | セッショントークン、対応するユーザー ID、有効期限 |
| D1 の `verification` | 認証手続きで使う期限付きの一時データ |
| Worker の Secrets | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`GOOGLE_ALLOWED_EMAIL`、Cookie の署名に使う `BETTER_AUTH_SECRET` など |

保護された API では、送られた Cookie をもとに Worker がセッションを確認し、許可メールも照合する。アプリ内のユーザー ID を使って本人のチケットや会話を取得する。Google のパスワード入力は Google 側で行われる。

セッションは作成時に7日間有効。作成または前回の更新から24時間以上経過したあと、有効なセッションでリクエストすると、その時点から7日間に延びる。ログアウトすると、そのブラウザのセッションは終了する。[Better Auth のセッション有効期限](https://better-auth.com/docs/concepts/session-management#session-expiration)

## チャットでチケットができるまで

```mermaid
sequenceDiagram
    participant B as ブラウザ
    participant W as Worker
    participant D as D1
    participant O as OpenAI

    B->>W: 「牛乳を買うを追加して」を送る
    W->>D: ログインを確認する
    opt 新しい会話の最初の送信
        W->>O: 会話を作る
        O-->>W: 会話 ID を返す
        W->>D: 会話 ID と所有者を保存する
    end
    W->>O: 会話 ID とメッセージを渡す
    O-->>W: create_todo の呼び出しを提案する
    W->>D: ログイン中のユーザーを作成者にして保存する
    D-->>W: 保存済みのチケットを返す
    W-->>B: SSE でチケットを通知し、一覧に追加する
    W->>O: ツールの実行結果を渡す
    O-->>W: 「牛乳を買う」を追加しました
    W-->>B: SSE で返答を順次送る
```

SSE（Server-Sent Events）は、1回の送信に対してサーバーが結果を順次返す仕組み。画面はチケットの保存通知を受けた時点で一覧を更新し、アシスタントの文章を少しずつ表示する。

チケットを保存するのは Worker 上の `create_todo`。同じユーザーが同じ送信 ID（`requestId`）で再送したときは、保存済みの会話と一覧を読み直す。フォームからの起票も同じ保存処理を使う。[エージェントの機能](agent.md)

## 履歴を開くとき

1. Worker は D1 でログイン中のユーザーの会話一覧を取得する。
2. 会話が選ばれたら、D1 でその会話が本人のものか確認し、OpenAI から発言を取り出す。
3. 同じ会話に続きを送るときは、Worker がその会話 ID を OpenAI に渡す。

ローカル開発でも同じ Worker のコードを使い、D1 はローカルのエミュレーターに接続する。チャットを送ると OpenAI API を呼ぶ。[ローカル起動手順](../README.md)

テーブルの関係は [ドメインモデル](domain-model.md)、公開手順は [Cloudflare デプロイ手順](cloudflare-deployment.md) を参照。
