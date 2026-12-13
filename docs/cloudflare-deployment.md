# Ticket Desk を Cloudflare Workers で動かす

Ticket Desk は Void の Cloudflare ターゲットを使う。初回は作成済みの D1 と `workers.dev` の URL で動作確認する。

```text
ブラウザ → Cloudflare Worker（Void・React・Hono）
             ├─ Better Auth → Google OAuth
             ├─ D1 → ユーザー、セッション、チケット
             └─ OpenAI Responses API → ツール実行 → SSE で返答
```

## 1. Cloudflare に D1 を用意する

Cloudflare ダッシュボードでデプロイするアカウントを選び、**Workers & Pages** で `workers.dev` サブドメインを確認する。**D1 SQL Database** で `agt-todo-v2-db` を作り、Database ID を控える。Worker 名は `agt-todo-v2` とする。既に同名のリソースがある場合は用途を確認してから選ぶ。

最初の公開 URL は `https://agt-todo-v2.<アカウントのサブドメイン>.workers.dev`。個人利用の初回デプロイなら、独自ドメインの取得と GitHub 連携は後で進められる。[workers.dev の設定](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) · [D1 のセットアップ](https://developers.cloudflare.com/d1/get-started/)

## 2. リポジトリを Workers 向けに変更する

作成済みの `agt-todo-v2-db` は `void.config.ts` に `DB` バインディングとして登録済み。Worker 名は `agt-todo-v2`。開発サーバーはローカルの D1 を使う。 [Void の Cloudflare 設定](https://void.cloud/integrations/cloudflare)

| ファイル | 役割 |
| --- | --- |
| `auth.ts` | Void Auth の設定を拡張し、Google OAuth に既存の環境変数を使う。認証済みのメールを本人のアドレスと照合する。 |
| `db/schema.ts`、`db/migrations/` | `void/schema-d1` と Void が生成する認証スキーマで定義し、`npx void db generate` で SQL を生成する。 |
| `server/database.ts` | `void/db` から D1 に接続し、チケットを作成者で絞り込む。書き込みは同じ作成者と送信 ID の組み合わせにつき1件に制限する。 |
| `routes/api/chat.ts`、`server/assistant.ts` | OpenAI に直接接続し、D1 保存後に `void/sse` でチケットを通知する。 |

### 設定値

`env.ts` でサーバー側の変数を宣言し、`void/env` から読む。初回は Worker を先に作ってシークレットを登録できるよう、未設定を許容する宣言にして、認証やチャットのルート内では不足時に処理を止める。Google の利用にはクライアントの設定と許可メールが必要。本番では公開 URL も指定する。

| 名前 | 本番に入れる値 |
| --- | --- |
| `BETTER_AUTH_URL` | デプロイ後の HTTPS オリジン。末尾に `/api/auth` などを付けない |
| `BETTER_AUTH_SECRET` | 初回デプロイ時に Void が自動生成する。設定済みであれば既存の値を使う |
| `GOOGLE_CLIENT_ID` | 本番 URL を登録した Google OAuth ウェブクライアントの ID |
| `GOOGLE_CLIENT_SECRET` | 同じ Google クライアントのシークレット |
| `GOOGLE_ALLOWED_EMAIL` | ログインを許可する本人の Google メールアドレス |
| `OPENAI_API_KEY` | Worker から OpenAI API を呼ぶキー |
| `OPENAI_MODEL` | 任意。現行の既定値は `gpt-6-luna` |

ローカルは現在の `.env` とローカル用の Google コールバックを使う。本番の値は Void CLI で Worker の Secret に登録する。 [Void の環境変数](https://void.cloud/guide/env-vars)

## 3. ローカルの Workers ランタイムで試す

既存のローカルサーバーを止め、リポジトリのルートで実行する。開発サーバーが読む DB はローカルの D1。チェックインした SQL を適用し、従来と同じ URL で Google ログイン、フォーム起票、チャット起票、再読み込み後の保存を確認する。

```sh
nvm use
npm ci
npx void prepare
npx void db migrate
npm run check
npm run build
npm run dev
```

Void が `.env` を読む。ローカルの URL は `http://127.0.0.1:5173` に揃える。Google を使わずに試す場合は `npm run dev:local` で開発専用ユーザーを使える。[Void の D1 ローカル開発](https://void.cloud/guide/database/d1) · [Void の DB コマンド](https://void.cloud/reference/cli/database)

## 4. 初回デプロイと Google OAuth の追加設定

1. `npx void connect --platform cloudflare` を実行する。ブラウザで Cloudflare にログインし、手順1で D1 を作ったアカウントを選ぶ。
2. マイグレーションを含む変更を確認したうえで、`npx void deploy --platform cloudflare` を実行する。Void がビルドし、設定した D1 にマイグレーションを適用する。出力された HTTPS URL を控える。
3. Google Cloud の **Google Auth Platform → クライアント → ウェブ アプリケーション** で、**承認済みのリダイレクト URI** に `https://<実際のWorkerホスト>/api/auth/callback/google` を追加する。末尾のスラッシュも含めてリダイレクト URI は厳密に一致させる。既存クライアントを使う場合はローカルの URI も残す。環境を分ける場合は本番用クライアントを作り、その ID とシークレットを使う。
4. 下のコマンドを実行し、プロンプトに本番値を入れる。

```sh
npx void secret put BETTER_AUTH_URL
npx void secret put GOOGLE_CLIENT_ID
npx void secret put GOOGLE_CLIENT_SECRET
npx void secret put GOOGLE_ALLOWED_EMAIL
npx void secret put OPENAI_API_KEY
npx void secret list
```

最初の手順は `openid`、`email`、`profile` の基本ログインを想定し、本人限定はアプリ側で判定する。Google の画面で同意設定が必要な場合は既存のテストユーザー設定を確認する。Void がリソース情報を書いた `void.lock.json` は、内容を確認したうえで構成・マイグレーションと一緒に Git に保存する。 [Void の直接デプロイ](https://void.cloud/guide/deployment) · [Secret CLI](https://void.cloud/reference/cli/secrets) · [Google OAuth の設定](https://developers.google.com/identity/protocols/oauth2/web-server) · [Google の公開状態と基本スコープ](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)

## 5. 本番で確認する

2026年12月13日、本番で Google ログイン後にチャットから「牛乳を買う」を起票し、Todo グループに1件表示されたことを確認した。「履歴」から同じ会話を開き、依頼とアシスタントの返答が復元されることも確認した。

同日のエージェント更新では、本番 D1 に新しいマイグレーションを適用した。既存のチケットをキーワード検索と意味検索で取得し、再読み込み後に履歴から両方の結果を開けることを確認した。Void の再デプロイでは、実際の公開設定と同じ `workers_dev`、`preview_urls`、`routes` を `void.config.ts` に明示する。

1. シークレット登録後、本番 URL を開き、Google でログインする。再読み込みしてもセッションが維持されることを確認する。
2. フォームから1件作成する。続けてチャットで「牛乳を買うを追加して」と送り、返信が届き、チケットが Todo に表示されることを確認する。
3. 再読み込みして両方のチケットが残ることを確認する。同じ送信 ID を使う検証ではチケットが1件のままであることを確かめる。
4. ログアウト後、別ウィンドウなどの未ログイン状態で、`/api/tickets` にアクセスして `401` になることを確認する。許可メール以外の Google ログインも拒否されることを確認する。

OAuth の `redirect_uri_mismatch` は Google 側の登録 URI と `BETTER_AUTH_URL` を確認。チャットが通らない場合は `npx void project logs` で、OpenAI の認証、Workers の実行制限、ストリームのどこで失敗したかを見分ける。最初は Workers Free で動作を確認し、CPU 制限に実際に当たる場合は処理の見直しやプラン変更を検討する。 [Void のログとロールバック](https://void.cloud/reference/cli/project) · [Workers の上限](https://developers.cloudflare.com/workers/platform/limits/)

## ローカルのチケットを持ち込む場合

本番で一度 Google ログインして D1 側のユーザーを作ってから、ローカル D1 や移行前の SQLite から必要な `tickets` 行だけを移す。本番とローカルでは同じ Google アカウントでも Better Auth の内部 `user.id` は別に採番されうるので、`created_by_user_id` を本番の ID に置き換える。セッションや OAuth トークンを含む認証テーブルは移さない。インポート後は件数と状態を照合する。
