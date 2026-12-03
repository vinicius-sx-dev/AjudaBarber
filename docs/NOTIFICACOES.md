# Notificações e recuperação de senha

## Expo

Vincule o projeto mobile à conta EAS do operador e gere development builds com credenciais FCM v1 no Android e APNs no iOS. Ative a permissão em **Perfil → Ativar push neste aparelho**. O token é associado à sessão da instalação atual e revogado no logout, na troca de conta, na desativação ou após resposta `DeviceNotRegistered`. O payload carrega o ID do aviso e texto genérico. O app consulta detalhes autenticados ao abrir.

No servidor, habilite `EXPO_PUSH_ENABLED=true` e configure `EXPO_ACCESS_TOKEN` se ativar a segurança adicional do Expo Push Service. Execute `npm run worker:notifications` regularmente como processo supervisionado. Com push desligado, a central e a manutenção continuam funcionando.

Eventos operacionais são gravados com as alterações de agenda na mesma transação. Lembretes futuros são versionados. O worker expande cada evento em entregas por dispositivo e usa leases renováveis por nova tentativa após expiração. O envio verifica versão, prazo, preferências, conta e token. Reinício recupera trabalhos sem lease válido. Um ticket indica aceitação pelo Expo. O receipt é consultado a partir de quinze minutos e indica aceitação pelo provedor. A confirmação efetiva no aparelho é um teste separado. Erros transitórios explícitos recebem backoff com jitter. Uma falha de rede ambígua é registrada como `AMBIGUOUS_SEND` para reduzir repetição. Se o processo cair entre o envio e a gravação do ticket, podem ocorrer duplicatas. Para acompanhar a operação, inspecione o total de registros `FAILED` e o campo `receipt` sem coletar tokens.

O retorno é gerado para o cliente que optou por recebê-lo, entre 09h e 19h da barbearia. Usa o último corte do titular presente e mediana de até cinco intervalos recentes, ou 30 dias com histórico insuficiente. A preferência explícita substitui a estimativa automática. Reserva ou solicitação futura de corte do titular suspende a geração.

## SMTP

Defina `SMTP_URL`, `SMTP_FROM` e `RESET_URL`. Um exemplo de destino é `ajudabarber://reset`. Caso use uma página HTTPS de sua operação, ela deve encaminhar o usuário ao app e evitar logar o token na URL. O e-mail inclui também código para colagem. O token é aleatório, vence em 30 minutos, é armazenado como hash e só pode ser utilizado uma vez. O reset invalida as sessões antigas. Mantenha credenciais externas em ambiente secreto. Use um endereço de remetente habilitado no provedor.

## Verificação em aparelhos

Em Android e iOS reais, instale development build com credenciais válidas. Autorize push, agende um horário de teste e verifique central, ticket, receipt e recebimento com o app fechado. Toque para abrir o detalhe autenticado. Repita com permissões negadas, logout e segundo aparelho. Valide SMTP com uma caixa de teste externa e o link de recuperação. Os testes automatizados substituem exclusivamente a fronteira do provedor e não comprovam entrega externa.

[Documentação de push do Expo](https://docs.expo.dev/push-notifications/sending-notifications/)
