# Testes

## Reprodução

Use MySQL 8.4 com um banco isolado chamado, por exemplo, `ajudabarber_test`. As fixtures removem dados das tabelas do banco de teste. O teste HTTP recusa URL de produção, protocolo diferente de MySQL ou nome sem sufixo `_test`.

```powershell
Set-Location backend
npm ci
npx prisma generate
$env:TEST_DATABASE_URL = 'mysql://USUARIO:SENHA@127.0.0.1:3306/ajudabarber_test'
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npx prisma migrate deploy
Remove-Item Env:DATABASE_URL
npm run test:unit
npm run test:integration
npm run test:coverage
```

Sem `TEST_DATABASE_URL`, `npm test` roda a parte unitária; a integração aparece explicitamente como ignorada. Use credenciais exclusivas para o banco de testes. Os casos usam relógio injetado e dados sintéticos.

```powershell
Set-Location mobile
npm ci
npm test
npm run test:coverage
npx expo-doctor
npx expo export --platform all --max-workers 2
```

## Verificações executadas

Ambiente Node.js 24.22.3, npm 11.19.1, MySQL 8.4.9 e Prisma 6.19.3. O mobile usa Expo 55.0.32, React Native 0.83.10 e React 19.2.0.

- Migração inicial aplicada em MySQL real.
- 17 testes backend aprovados, sendo 9 unitários e 8 cenários Supertest/MySQL.
- Os testes incluem 20 requisições concorrentes em dois pools MySQL. O resultado esperado e obtido foi uma reserva e 19 respostas `SLOT_TAKEN`. Foram testadas também corridas com reagendamento, fechamento de data e aprovação.
- Cobertura V8 do backend de 86,84% das linhas e 67,51% dos branches. Em agenda.js, 92,68% das linhas e 80% dos branches. A cobertura do worker, adapter externo e interface ainda é menor.
- 3 testes mobile aprovados, com seleção acessível, composição e detalhe de presença. O resultado do gesto físico de arraste depende de teste no aparelho.
- Expo Doctor com 20 verificações aprovadas. Bundles Android e iOS exportados.

A bateria valida papéis, cotação, snapshots, privacidade do mural, prazo, concorrência, idempotência, comparecimento, pedido, retorno, central e corrida de workers. SMTP e Expo usam adaptadores de teste nas chamadas externas. Não houve ensaio em aparelho, envio real de recuperação ou verificação de recebimento real de push. Cobertura automatizada parcial de telas e caminhos de falha de rede.
