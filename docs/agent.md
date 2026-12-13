# Ticket Desk のエージェント

エージェントは日本語の依頼を受け、OpenAI Responses API で使うツールを選ぶ。Worker はログイン中のユーザーのチケットにだけツールを実行する。参考実装は `agt-todo-sample-app/src/server/` の `chat.ts`、`todo-tools.ts`、`todo-search.ts`、`meaning-search.ts`、`delete-approvals.ts`。

| ツール | 動作 | 依頼の例 |
| --- | --- | --- |
| `create_todo` | 明確な依頼ごとに1件作る。1メッセージで複数件を頼める。状態を省略すると Todo | 「牛乳を買うと、歯医者を予約するを追加して」 |
| `search_todos` | タイトル・詳細の部分一致やステータスで検索する。最大20件と全一致件数を返す | 「牛乳が入っているチケットは？」「未完了の一覧を見せて」 |
| `search_todos_by_meaning` | テーマや活動に該当するものを OpenAI Decisions API で判定する | 「本を読む系は？ 本を買うだけのものは除いて」 |
| `get_todo` | 指定された1件の最新の詳細を取得する | 「そのチケットの詳細を教えて」 |
| `update_todo` | 指定されたタイトル・詳細・ステータスだけを更新する | 「牛乳を買うを Done にして」 |
| `delete_todo` | 対象を1件表示し、画面上での削除確認を作る | 「牛乳を買うを削除して」 |

単一の更新や削除の候補が複数あれば、エージェントは候補を示して確認する。削除はカードの「削除する」を押した時点で実行される。確認は30分間有効で、確認中に更新されたチケットは最新内容を表示して再確認する。確認と削除は同じ D1 バッチで処理される。

## 意味検索

候補はログイン中のユーザーのチケットを対象とし、依頼にステータスがあれば先に絞る。100件以下ならタイトルと詳細の先頭300文字を OpenAI に渡し、関連確率が0.65以上の候補を関連順で最大20件返す。候補が多すぎるときや API が失敗したときは、エージェントが言い換えを使ってキーワード検索を試す。 [OpenAI Decisions API](https://developers.openai.com/api/docs/guides/decisions)

## 会話と再送

- チャット入力欄で推論レベルを選べる。モデルが返した推論の要約、実行したツール、検索結果や削除確認が会話に表示される。
- 履歴には最初の発言から作ったタイトルと更新日時を表示する。会話を開き直すと、OpenAI に保存した発言・ツール結果と D1 の最新の削除確認状態を取得する。
- D1 は送信 ID ごとに実行を1回に制限する。再送に対しては保存済みの会話と一覧を開き直す。同じ会話で同時に2件の依頼が走ることも防ぐ。複数起票では、作成者・送信 ID・送信内の連番でチケットを識別する。

## Langfuse で実行状況を確認する

`LANGFUSE_PUBLIC_KEY` と `LANGFUSE_SECRET_KEY` を設定すると、応答の所要時間、モデルの使用量、ツール名と成否を送信する。既定の送信先は Langfuse Cloud で、必要に応じて `LANGFUSE_BASE_URL` を設定する。送信内容はメタデータのみ。Decisions API を使った場合は、該当ツールの下に `openai.decisions` の使用量と標準料金による概算が表示される。 [Langfuse の OpenTelemetry 連携](https://langfuse.com/integrations/native/opentelemetry) · [Decisions API の料金](https://developers.openai.com/api/docs/guides/decisions#pricing-and-availability)

## ローカルで検証する

`npx void db migrate` を実行し、`npm run dev:local` を起動してから別のターミナルで `npm run test:agent` を実行する。実際の OpenAI API とローカル D1 を使い、複数起票、再送、候補の曖昧さ、詳細取得、更新、意味検索、古い内容での承認拒否を確認する。テスト用の会話とチケットの一部は開発専用ユーザーの履歴に残る。
