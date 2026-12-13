# Ticket Desk

Google でログインし、チャットからチケットを操作する個人用 Web アプリ。[エージェントの機能](docs/agent.md)、[アーキテクチャ](docs/architecture.md)、初版の [要件](docs/mvp.md)、[ドメインモデル](docs/domain-model.md) は `docs/` にまとめている。

## ローカルで試す

Node.js の推奨バージョンは `.nvmrc` に記載。

```sh
nvm install
nvm use
npm ci
npx void db migrate
npm run dev:local
```

[http://127.0.0.1:5173](http://127.0.0.1:5173) を開く。開発専用のユーザーでチケットを操作できる。`.env` に `OPENAI_API_KEY` があれば、チャットから起票できる。モデルは既定で `gpt-6-luna` を使い、`OPENAI_MODEL` で変更できる。

Google ログインと開発専用ユーザーは同じローカル D1 を使い、チケットは作成者ごとに表示される。以前の `.data/*.sqlite` のデータを引き継ぐ場合は別途インポートが必要。

## Google ログインで試す

Google Cloud で種類が「ウェブ アプリケーション」の OAuth クライアントを用意し、承認済みリダイレクト URI に `http://127.0.0.1:5173/api/auth/callback/google` を登録する。同意画面がテスト中なら、自分のアカウントをテストユーザーに追加する。[Google OAuth の設定](https://developers.google.com/identity/protocols/oauth2/web-server)

プロジェクト直下の `.env` に次の項目を設定する。ファイルがなければ作成する。

```dotenv
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_ALLOWED_EMAIL=
BETTER_AUTH_SECRET=
```

`GOOGLE_ALLOWED_EMAIL` はログインを許可する自分の Google アカウント。認証用シークレットには32文字以上のランダムな値を使う。生成する場合は `openssl rand -hex 32`。設定したら `npm run dev` で起動する。

## 確認

```sh
npm run check
npm run build
```

Cloudflare に公開する場合は [デプロイ手順](docs/cloudflare-deployment.md) を参照。
