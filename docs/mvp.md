# 個人用 Todo アプリの初版

## 目的

自分の Google アカウントでログインし、自然な日本語で依頼した Todo を一覧で確認できる Web アプリを作る。利用者は本人1人。

## 初版の利用フロー

1. ブラウザで Google ログインする。
2. Todo 一覧を表示し、チャットを開く。
3. 「牛乳を買うを追加して」と送る。
4. チャットに保存結果が表示され、一覧の「Todo」グループにタスクが1件増える。
5. ページを再読み込みしても、追加した Todo が1件だけ残る。

会話履歴、複数件の一括追加、チャットからの検索・更新・削除、意味検索、MCP は後続の候補とする。

## 画面

Linear の Issues 一覧と起票の流れを参考に、Ticket Desk の青緑系の配色で、短い一覧行とステータス別のグループを設ける。空のグループは表示を切り替えられる。一覧はタイトルと説明で検索でき、行からチケット詳細を開ける。

「新規チケット」または `C` で起票フォームを開く。タイトル、任意の説明、[ステータス](domain-model.md#ステータス)を入力して保存する。グループの追加ボタンから開くと、そのステータスが選ばれた状態で始まる。作成通知の「開く」から詳細を確認できる。

右側のアシスタントからも起票できる。作成したチケットは一覧に表示される。詳細は一覧の上に開くので、内容を確認しながらチャットを続けられる。[Linear の起票ガイド](https://linear.app/docs/creating-issues)

## 構成

現在の開発は Void の Node.js ターゲットとローカル SQLite で行う。Better Auth を直接使い、Google OAuth を設定する前は開発専用ユーザーで試せる。[ローカル起動手順](../README.md)

- Void の Hono ベースの標準サーバールートを使う。Cloudflare Workers への対応は後続で検討する。
- 認証は Better Auth の Google OAuth を使う。利用できる Google アカウントは本人のアカウントに限定する。
- チケットの保存先は SQLite の `tickets` テーブル。Cloudflare に対応する際は D1 を候補とする。
- サーバーから OpenAI Agents SDK を使って OpenAI Responses API を直接呼び出す。ローカルでは `.env` から `OPENAI_API_KEY` を読む。
- サーバーがツールを実行し、返答と操作結果を SSE でブラウザに返す。一覧は保存結果を受けて更新する。

## 参考実装と最初の検証

- 開発時は `agt-todo-sample-app` の `create_todo`、ツール結果の配信、送信 ID による重複対策を参考にした。
- Google OAuth、セッション検証、保護画面の導線は `auth-template` を参考にした。
- Cloudflare 対応時は、Workers 上でツール呼び出し、D1 保存、SSE 配信を一続きで確かめる。[Agents SDK の対応環境](https://openai.github.io/openai-agents-js/guides/troubleshooting/)

データと操作のルールは [初版のドメインモデル](domain-model.md) に記載する。
