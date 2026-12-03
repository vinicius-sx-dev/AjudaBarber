# API do AjudaBarber

Base `/api/v1`. Envie JSON e `Authorization: Bearer ACCESS_TOKEN` após login. Respostas retornam `{"data": ...}` ou `{"error":{"code":"...","message":"..."}}`. Em listas, `page` inicia em 1, `limit` tem padrão 30 e máximo 100. Duração é minuto inteiro, preço é centavo inteiro, datas do mural são locais em `America/Sao_Paulo` e instantes usam ISO 8601 com fuso. Chaves de idempotência são isoladas por ator e operação por sete dias.

## Conta

| Método e caminho | Dados |
|---|---|
| POST /auth/register | `name,email,phone,password,installationId?`. Retorna sessão e perfil |
| POST /auth/login | `email,password,installationId?`. Retorna sessão e perfil |
| POST /auth/refresh | `refreshToken`. Rotaciona a sessão |
| POST /auth/logout | Revoga sessão autenticada e push da instalação |
| POST /auth/forgot-password | `email`. Resposta genérica |
| POST /auth/reset-password | `token,password` |
| GET /me e PATCH /me | Perfil próprio. Atualização parcial de `name,email,phone` |
| POST /me/change-password | `currentPassword,password`. Revoga sessões |
| DELETE /me | `password,confirm:true`. Cliente titular |
| GET /me/return-estimate | `estimate` e total `noShows` |

## Catálogo e disponibilidade

| Método e caminho | Dados |
|---|---|
| GET /services | Catálogo ativo. Administrador pode usar `?all=true` |
| POST /admin/services | `name,description?,durationMinutes,priceCents,category,isHaircut,active?` |
| PATCH /admin/services/:id | Campos de serviço a atualizar |
| GET /admin/agenda/settings | Funcionamento semanal |
| PATCH /admin/agenda/settings | `slotMinutes,bookingHorizonDays,weekly`. Semana começa na segunda e tem sete listas de pares `["09:00","12:00"]` |
| GET, POST /admin/agenda/exceptions | POST recebe `date,windows`. Lista vazia fecha o dia |
| DELETE /admin/agenda/exceptions/:date | Remove exceção |
| POST /agenda/quote | `composition` e retorno `quoteHash,totalDurationMinutes,totalPriceCents,composition` |
| GET /agenda/board | `?date=2026-12-08&durationMinutes=30`. Para reagendar, informe também `rescheduleId` próprio. Blocos alheios só têm início, fim e ocupação |
| GET /agenda/availability | Mesmos parâmetros do mural. Retorna `available` |

## Reservas

Exemplo de corpo para `POST /agenda/quote`. Substitua o UUID pelo `id` retornado em `GET /services`.

```json
{"composition":[{"isOwner":true,"serviceIds":["725156f4-6884-42d5-92c3-06d4b28f2c52"]}]}
```

`POST /appointments` recebe a composição original, `startAt` escolhido no mural e `quoteHash` recebido da cotação. Admin envia `ownerId` de cliente existente e `manualApproval:true` quando houver três faltas. Resultado contém `kind` (`appointment` ou `request`) e `item`.

| Método e caminho | Dados |
|---|---|
| GET /appointments | Histórico paginado. `upcoming=true` para próximos horários. Admin pode filtrar por `ownerId` |
| GET /appointments/:id | Detalhe com `version`, `canChange` e `changeDeadlineAt` |
| PATCH /appointments/:id/reschedule | Cliente titular. `expectedVersion,startAt` |
| POST /appointments/:id/cancel | Cliente titular. `expectedVersion` |
| POST /admin/appointments/:id/complete | `expectedVersion,attendedPositions?`. Índices iniciam em zero |
| POST /admin/appointments/:id/no-show | `expectedVersion`. Somente a partir do fim |
| POST /admin/appointments/:id/correct-attendance | `expectedVersion,target,reason,attendedPositions?` |
| GET /booking-requests e /booking-requests/:id | Lista própria ou admin. `pending=true` para pedidos pendentes |
| POST /booking-requests/:id/withdraw | Titular retira pedido |
| POST /admin/booking-requests/:id/approve ou /reject | `reason?`. Decisão repetida devolve o registro original |
| GET, POST /templates | Corpo de criação `name,composition` |
| GET, PATCH, DELETE /templates/:id | Apenas o cliente dono |
| GET /admin/customers e /admin/customers/:id | Lista com `search` opcional e detalhe com faltas |

Envie `Idempotency-Key` nas mutações de `appointments`, incluindo comparecimento administrativo. Use a mesma chave ao reenviar a mesma operação. Use outra chave após alterar o corpo. Em `SLOT_TAKEN` recarregue o mural. Em `QUOTE_CHANGED`, faça nova cotação e exiba o total para confirmação. Em `STALE_VERSION`, releia o atendimento. O prazo de quatro horas usa o relógio do servidor e vale para a origem e o destino do reagendamento.

## Avisos

| Método e caminho | Dados |
|---|---|
| GET, PATCH /me/notification-preferences | Atualização parcial de `transactionPush,reminders24h,reminders3h,reminders1h,returnOptIn,preferredReturnDays` |
| POST /me/push-devices | `installationId,platform,token` |
| DELETE /me/push-devices/:id | Revoga dispositivo próprio |
| GET /notifications e /notifications/:id | Avisos disponíveis da própria conta |
| POST /notifications/:id/read e /notifications/read-all | Marca como lido |
| GET /health | Verifica banco |

401 indica autenticação inválida, 403 papel proibido, 404 recurso inexistente ou privado, 409 conflito de estado e 429 limite temporário.
