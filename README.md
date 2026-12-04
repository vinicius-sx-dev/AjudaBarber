# AjudaBarber

Agenda de uma barbearia com um profissional e uma vaga simultânea. O cliente gerencia seus horários e modelos, e o barbeiro configura o catálogo, a disponibilidade e o comparecimento.

## Pré-requisitos

- Node.js 24 LTS e npm 11
- MySQL 8.4 ou Docker Desktop com Compose
- Expo SDK 58 (Expo 58.1.1). Use um development build Android/iOS. O pacote `mobile/package-lock.json` registra as versões exatas.

## API local no Windows

Abra o PowerShell na raiz. Para usar o MySQL do Compose, preencha as três variáveis da cópia de `.env.example`. As senhas são escolhidas pelo operador.

```powershell
Copy-Item .env.example .env
docker compose up -d mysql
Set-Location backend
Copy-Item .env.example .env
npm ci
npx prisma generate
```

Antes da migração, preencha `backend/.env` com:

- `DATABASE_URL` no formato `mysql://USUARIO:SENHA@127.0.0.1:3306/ajudabarber`. Codifique caracteres especiais de usuário/senha na URL.
- `JWT_SECRET` com um valor aleatório. Gere com `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`.
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PHONE` e `ADMIN_PASSWORD` para o primeiro administrador.
- `SEED_DEMO=true` somente em desenvolvimento, se quiser catálogo ilustrativo e abertura inicial de segunda a sábado. Na configuração normal, adicione serviços e horários pelo app.

```powershell
npx prisma migrate deploy
npm run seed:admin
npm run dev
```

Em outro terminal, dentro de `backend`, execute `npm run worker:notifications`. O worker expira pedidos, gera avisos de retorno e processa exclusões. O endpoint `GET /api/v1/health` verifica a conexão com o banco.

## App no aparelho

```powershell
Set-Location mobile
Copy-Item .env.example .env
npm ci
npx expo-doctor
```

Edite `EXPO_PUBLIC_API_URL` para `http://IP_DO_PC:4000/api/v1`. Use o IPv4 da rede local mostrado por `ipconfig`, com computador e celular na mesma rede. No emulador Android, o endereço do host normalmente é `10.0.2.2`. Permita a porta TCP 4000 apenas nas redes locais necessárias e mantenha `BIND_HOST=0.0.0.0` durante esse teste.

Após atualizar do SDK 55, crie e instale um novo development build SDK 58; o cliente nativo anterior precisa ser substituído. Para Android com SDK local, execute `npx expo run:android`. Para iOS local use `npx expo run:ios` em macOS com Xcode. Com EAS, vincule seu projeto pelo comando `npx eas-cli init` e execute `npx eas-cli build --profile development --platform android` ou `--platform ios`. Para carregar o JavaScript durante desenvolvimento, execute `npm start` no mobile e abra o projeto no development build. Em um aparelho que bloqueie HTTP, use endpoint HTTPS alcançável ou configure cleartext especificamente no build local de desenvolvimento.

## Operação

Em produção mantenha API e worker sob supervisão, banco com credenciais de acesso mínimo e backups, e proxy HTTPS. Configure `TRUST_PROXY_HOPS` apenas quando a topologia de proxy for conhecida. Separe o usuário de migração, que precisa de DDL, do usuário de execução. Cadastre horários e serviços pelo papel administrativo. O cadastro público gera conta de cliente.

- [Contrato da API](docs/API.md)
- [Testes e resultados](docs/TESTES.md)
- [Push e SMTP](docs/NOTIFICACOES.md)
- [Operação e privacidade](docs/OPERACAO.md)
- [Especificação](docs/MVP_V1.md)

- [Relatório da migração Expo SDK 58](docs/MIGRACAO_EXPO_SDK_58.md)
