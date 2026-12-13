# AGENTS.md

Ticket Desk は、Google ログイン後にフォームや日本語のチャットからチケットを作る個人用アプリ。React の画面と Void/Hono の API を Cloudflare Workers で配信し、データを D1 と OpenAI Conversations に保存する。

## 作業の入口

- 画面と操作は [`pages/index.tsx`](pages/index.tsx) と [`src/styles.css`](src/styles.css)。チャットやショートカットを変えるときは、Enter で日本語 IME の変換を確定しても送信されないことを確認する。
- API や SSE の形式を変えるときは、[`src/contracts.ts`](src/contracts.ts) の共有 Zod スキーマを更新し、[`routes/api/`](routes/api/) の送信側と [`src/api.ts`](src/api.ts)・画面の受信側を揃える。
- 開発環境のセットアップは [README](README.md)、データと起票のルールは [ドメインモデル](docs/domain-model.md)、初版の要件とサービス構成は [MVP](docs/mvp.md) を参照する。

## 変更時に守ること

- 保護対象の API では [`getViewer`](server/viewer.ts) を使い、検証済みセッションの `user.id` でチケットと会話へのアクセスを絞る。Google の検証済みメールを許可アドレスと照合し、開発用ログインは開発モード・`TICKET_LOCAL_LOGIN=1`・`127.0.0.1` の組み合わせに限定する。
- フォームとチャットは [`createTicket`](server/database.ts) を共有する。チャットの送信受付は作成者と `requestId` で重複を防ぐ。`create_todo` の1回の呼び出しは1件を作成する。複数起票の各件は送信内の連番で区別し、保存済みの結果を SSE で通知する。
- チケットの更新ではリビジョンを進める。削除確認は会話にひも付け、表示したリビジョンと現在のリビジョンが一致した場合だけ同じ D1 バッチ内で承認と削除を行う。エージェントのツールからは確認を作成する。
- 会話本文とツール結果は OpenAI Conversations、会話 ID・所有者・更新日時は D1 に置く。既存の会話を読み出す前と続きを送る前に D1 で所有者を確認する。SSE を変更するときは、ブラウザ切断後も Worker が会話の保存を続けられることと、保存されたチケットを一覧の再取得で確認できることを保つ。
- サーバー設定は [`env.ts`](env.ts) で宣言して `void/env` から読む。OpenAI と OAuth の秘密値はサーバー内に留め、ログ・ブラウザ・差分へ出さない。
- DB を変えるときは [`db/schema.ts`](db/schema.ts) を起点に `npx void db generate` で差分を生成し、既存データを引き継げることを確認する。新しい SQL と対応する `db/migrations/meta/` の更新を含め、`npx void db migrate` でローカル D1 への適用を確認する。チケットのステータスを変えるときは、共有スキーマ・D1 の CHECK 制約・画面の表示を揃える。

## ローカルでの確認

- Node.js は [`.nvmrc`](.nvmrc) に合わせる。依存関係のセットアップは `npm ci`。コード変更の確認は `npm run check`、配信やランタイムに関わる変更は `npm run build` でも確認する。`.void/` は Void の生成物なので、元の設定やソースを修正する。
- 画面や起票を確認するときは `npx void db migrate` の後に `npm run dev:local` を起動し、`http://127.0.0.1:5173` で変更した経路を試す。起票処理を変えたら、再読み込み後の永続化と同じ `requestId` の再送で1件に留まることを確認する。チャットと履歴の実動作には OpenAI API キーが必要。
- デプロイや本番 D1・シークレットの変更は、依頼に含まれる場合に [Cloudflare デプロイ手順](docs/cloudflare-deployment.md) に沿って実施する。通常の動作確認はローカル D1 で行う。
