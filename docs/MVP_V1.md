# WORK — Aplicativo de Barbearia | MVP V1

**Documento de implementação integral a partir do zero**
**Idioma:** português brasileiro • **Moeda:** BRL • **Fuso:** America/Sao_Paulo
**Referência arquitetural:** WORK_AjudaPet_MVP_V3.md (última especificação do PETSOS/AjudaPet).

## 1. Missão e execução

Construa um aplicativo mobile funcional para uma única barbearia, com acesso de administrador (barbeiro) e de clientes, agenda visual por post-its, cadastro de serviços, cálculo automático de duração e preço, agendamentos individuais e conjuntos, registro de comparecimento e notificações reais. A agenda é a fonte central de verdade do sistema.

Implemente integralmente o MVP, incluindo API, banco de dados, interface mobile, migrações, testes unitários, integração com MySQL e testes de API. Priorize simplicidade, legibilidade, consistência e manutenção. Não entregue telas simuladas ou endpoints fictícios como concluídos. Trabalhe autonomamente, corrija erros e não solicite aprovações intermediárias. Não invente credenciais, resultados de testes ou repositórios.

Não foi indicado repositório de destino. Crie o projeto em uma pasta independente `Barbearia/`; se o usuário fornecer um repositório, inspecione a base, trabalhe em branch `feat/barbearia-mvp-v1`, faça commits e abra PR sem merge quando houver permissões. Não modifique o repositório AjudaPet, que é apenas referência. Sem repositório/permissão, entregue ZIP completo reproduzível. Não publique em lojas nem execute homologação comercial por conta própria.

## 2. Escopo e decisões de produto

- Uma barbearia, um barbeiro administrador e uma única capacidade de atendimento simultâneo. Não há marketplace, filiais, funcionários ou agendas paralelas neste MVP.
- Um aplicativo React Native, com navegação e funcionalidades específicas conforme o papel do usuário.
- O cliente pode criar horários próprios; o administrador pode criar novos horários em nome de um cliente cadastrado. Nenhum administrador pode alterar, mover, cancelar, excluir ou substituir um horário já confirmado, inclusive aqueles criados por ele. A restrição vale na API e no banco por meio das regras transacionais da aplicação, não apenas na interface.
- O cliente titular pode reagendar ou cancelar até quatro horas antes do início original. Adota-se cancelamento como parte do gerenciamento do próprio horário; após o limite não há exceção administrativa automática.
- Composição de serviços é permitida, mas, após confirmar, apenas data/hora ou cancelamento podem mudar. Para mudar serviços ou participantes, o titular cancela dentro do prazo e cria outro horário. Não há alteração silenciosa de preço.
- Atendimentos familiares/conjuntos usam uma única reserva com pessoas e serviços ordenados; cada pessoa é atendida sequencialmente pelo único barbeiro. Não significa dois serviços simultâneos por um mesmo profissional.
- Apenas preço dos serviços e total da reserva. Não implementar caixa, contas a pagar/receber, cobrança, pagamento, Pix integrado, descontos, gorjetas, comissões, faturamento, vendas de produtos, estoque, assinaturas, fidelidade, relatórios financeiros ou penalidades monetárias.
- Não adicionar chat, avaliações, geolocalização, IA, integração WhatsApp, lista de espera, agenda externa ou recursos não definidos.

As decisões acima tornam executável o que não foi explicitado no pedido original. Preços, tempos, horário de funcionamento e granularidade são configuráveis; exemplos não representam pesquisa de mercado. Não tornar essas suposições irreversíveis no código.

## 3. Stack obrigatória (mesma base do AjudaPet V3)

| Camada | Tecnologia |
|---|---|
| Mobile | React Native + Expo, JavaScript/JSX, Android e iOS |
| Navegação | React Navigation ou solução Expo compatível, sem complexidade desnecessária |
| Estado | useState/useContext; Redux Toolkit somente se justificado |
| API | Node.js LTS + Express, JavaScript, REST JSON |
| Banco | MySQL, inclusive nos testes de integração |
| ORM | Prisma, provider mysql |
| Autenticação | JWT com expiração, bcrypt, Expo SecureStore |
| Push | expo-notifications + Expo Push Service; SDK Node ou HTTP oficial |
| Tarefas temporizadas | worker Node simples + tabela persistente MySQL, sem infraestrutura de filas externa |
| Testes | Jest ou Vitest, Supertest, React Native Testing Library compatível |

Não usar TypeScript, PostgreSQL, SQLite como substituto do MySQL, Next.js, NestJS, Redis, microsserviços, DDD, Clean Architecture ou ferramentas adicionais de monorepo. Use dois projetos npm independentes. Docker Compose para MySQL local é permitido. Se a versão Prisma selecionada exigir adapter/configuração específica, adote somente o mínimo necessário em JavaScript. Use versões estáveis compatíveis entre Node, Expo, React, React Native, Prisma e dependências de teste; execute `npx expo install` para módulos nativos e `npx expo-doctor`. Registre as versões efetivas e lockfiles. Não use `--force`/`--legacy-peer-deps` para mascarar conflitos. Não copie dependências desnecessárias do petshop.

### 3.1 Estrutura sugerida

```text
Barbearia/
  README.md
  .gitignore
  compose.yaml
  backend/
    package.json
    package-lock.json
    .env.example
    prisma/
      schema.prisma
      migrations/
      seed.js
    src/
      app.js
      server.js
      config/prisma.js
      controllers/
      routes/
      services/
        agendaService.js
        atendimentoService.js
        recorrenciaService.js
        notificationService.js
      middlewares/
      utils/
      workers/notificationWorker.js
    tests/unit/
    tests/integration/
  mobile/
    package.json
    package-lock.json
    .env.example
    app.json
    App.js
    src/
      navigation/
      screens/auth/
      screens/admin/
      screens/client/
      components/agenda/
      components/common/
      services/api.js
      services/notifications.js
      hooks/
      utils/
      styles/
    tests/
  docs/
    MVP_V1.md
    API.md
    TESTES.md
    NOTIFICACOES.md
```

Rotas → controllers → services para regras de negócio → Prisma. CRUD simples pode acessar Prisma no controller. Não criar camadas pass-through. Centralizar validação de horário, disponibilidade, cálculo de preço, permissões, transições de status e notificações; evitar duplicação entre rotas administrativas e de cliente.

## 4. Autenticação, perfis e autorização

### 4.1 Cadastro e sessão

Cadastro público apenas para CLIENT: nome, e-mail único normalizado, telefone, senha e confirmação de senha na interface. Senha mínima de 8 caracteres, permitir senhas longas sem truncamento silencioso (respeitar limite de bytes do bcrypt), armazenamento exclusivo do hash. Login por e-mail e senha, logout, sessão persistente com SecureStore, recuperação de senha por link/token temporário de uso único enviado por e-mail via SMTP configurável. Respostas de recuperação genéricas para não enumerar contas. Tokens aleatórios de recuperação e refresh armazenados como hash, nunca em texto puro. Access token curto (sugestão 15 min), refresh rotativo revogável (sugestão 30 dias); invalidar sessões após troca de senha. Não armazenar JWT em AsyncStorage ou logs. Logout revoga sessão e desassocia push do dispositivo correspondente.

ADMIN criado exclusivamente por seed/bootstrap seguro com variáveis de ambiente, sem senha fixa ou cadastro público administrativo. Não aceitar role enviado pelo usuário em cadastro/edição. Não criar credenciais em produção automaticamente com valores de demonstração.

### 4.2 Matriz de permissões

| Operação | Cliente | Administrador |
|---|---|---|
| Visualizar disponibilidade | Sim, sem dados de terceiros | Sim, agenda detalhada |
| Criar novo agendamento | Próprio | Para cliente existente, respeitando bloqueios |
| Reagendar/cancelar confirmado | Próprio, até 4h antes | Nunca |
| Alterar serviços de reserva existente | Não | Não |
| Finalizar / registrar falta | Não | Sim, no momento permitido |
| Criar/editar catálogo e disponibilidade | Não | Sim, sem afetar reservas existentes |
| Gerenciar modelos personalizados | Apenas os próprios | Não editar modelos alheios |
| Visualizar histórico | Apenas o próprio | Clientes e agenda |
| Analisar pedido de cliente com 3 faltas | Não | Aprovar/recusar |
| Ver/alterar preferências de notificação | Próprias | Próprias |

A API deve validar role e titularidade a cada operação, inclusive IDs arbitrários, notificações, modelos, pessoas e dispositivos. Expor apenas dados necessários. Não retornar nomes, telefone, serviço, preço ou observações dos outros clientes no mural público; apenas disponibilidade/ocupação. Retornar 401 para sessão inválida, 403 para operação proibida e 404 para recurso alheio quando necessário evitar enumeração.

## 5. Catálogo de serviços

Administrador cadastra/edita/desativa serviços com nome, descrição opcional, duração em minutos inteiros positivos, valor em centavos não negativo, categoria visual e indicador `isHaircut` (se conta para lembrete de corte). Serviço inativo não é selecionável para nova reserva, mas permanece no histórico. O sistema não calcula tempo a partir de um algoritmo de IA: soma os tempos parametrizados pelo barbeiro. Preço é exclusivamente a soma dos serviços selecionados.

Catálogo de exemplo para seed **de desenvolvimento**, a ser substituído/configurado pelo barbeiro antes de uso comercial:

| Serviço | Minutos | Valor ilustrativo | Conta como corte |
|---|---:|---:|---|
| Corte social | 30 | R$ 35,00 | Sim |
| Degradê | 40 | R$ 45,00 | Sim |
| Barba | 20 | R$ 25,00 | Não |
| Pigmentação | 25 | R$ 30,00 | Não |
| Acabamento/pezinho | 10 | R$ 15,00 | Não |
| Sobrancelha | 10 | R$ 10,00 | Não |

Não tornar catálogo fixo em código. Configuração inicial de produção exige serviços válidos definidos pelo administrador. Validar que duração total cabe dentro de um intervalo contínuo disponível. Mostrar valores com formatação pt-BR, cálculos apenas com inteiros em centavos, nunca float monetário. Persistir snapshots do nome, duração, preço, classificação de corte e ordem dos serviços em cada reserva. Alteração de catálogo só afeta novas reservas/modelos reaplicados; não altera reservas confirmadas.

## 6. Agenda e mural de post-its

### 6.1 Disponibilidade

Configuração semanal de horários de funcionamento, um ou mais intervalos por dia (ex.: 09:00–12:00 e 13:00–19:00); exceções por data para feriados, pausas e indisponibilidades. Configuração inicial demonstrativa: segunda a sábado, 09:00–12:00 e 13:00–19:00, domingo fechado, intervalos de início de 5 minutos. Não aceitar reservas antes do horário corrente nem em datas fora do horizonte configurável (padrão 60 dias). Não atravessar pausa ou fechamento. Para manter simplicidade, janelas de funcionamento não atravessam meia-noite; se necessário, usar dois dias. O administrador só pode alterar disponibilidade futura se não bloquear reservas confirmadas; caso haja colisão, rejeitar toda a mudança e indicar o conflito na interface admin. Bloqueio de agenda não pode ser usado para cancelar um atendimento.

Persistir instantes em UTC; interpretar horários de funcionamento na zona IANA America/Sao_Paulo e devolver ISO 8601 com offset ou UTC. Não depender do fuso do dispositivo/servidor. Validar datas reais e usar biblioteca de data com suporte a timezone. Trabalhar com intervalos semiabertos `[início, fim)`, permitindo que um atendimento comece exatamente quando o anterior termina.

### 6.2 Fluxo de reserva

1. Cliente toca em Novo horário, escolhe para si ou atendimento conjunto; seleciona serviços por pessoa, ordem e vê total de duração e valor.
2. API devolve cotação e horários disponíveis nos quais **todo** o intervalo calculado cabe. Cotação não reserva vaga. A interface atualiza a prévia quando composição muda.
3. O post-it provisório pode ser arrastado para um horário livre no mural do dia; oferecer alternativa acessível por toque/seleção de horário e botão Confirmar. Drag and drop precisa funcionar por toque com rolagem, sem depender de mouse.
4. Mostrar confirmação com data/hora, duração, participantes, serviços, total e regra de 4 horas. Backend recalcula a partir do catálogo; não confiar em total ou fim enviado pelo cliente. Se cotação estiver desatualizada, devolver erro `QUOTE_CHANGED` e exigir confirmação do novo total.
5. Criar reserva atomicamente. Se houver conflito com outra operação, retornar 409 `SLOT_TAKEN`, manter dados do rascunho e atualizar disponibilidade. Não criar duplo agendamento. Reserva normal entra diretamente em AGENDADO.
6. Se houver três ou mais não comparecimentos válidos, aplicar o fluxo de autorização da seção 8 antes de confirmar.

Exemplo: pai: corte social (30 min, R$ 35) + barba (20 min, R$ 25); filho: corte degradê (40 min, R$ 45). Resultado: 90 min e R$ 105. Se início 14:00, ocupação contínua até 15:30, com subintervalos 14:00–14:30, 14:30–14:50 e 14:50–15:30. O mural usa um post-it único, com subdivisões opcionais no detalhe, e não permite sobreposição parcial.

### 6.3 Concorrência e integridade (obrigatório)

Disponibilidade exibida não é garantia de reserva. O servidor deve impedir conflito inclusive entre dois celulares, dois processos da API, reagendamento e criação, aprovação de pedido e criação, e mudança de disponibilidade e criação. Não usar apenas consulta `findFirst` seguida de `create`, mutex em memória ou bloqueio exclusivamente visual.

Implementação recomendada: tabela `AgendaLock` com linha singleton para a única agenda, criada por migration/seed idempotente. Todas as operações que afetam agenda devem abrir transação interativa Prisma, executar como primeira leitura de regra `SELECT ... FOR UPDATE` parametrizado na linha existente, revalidar tempo atual, perfil, versão, catálogo relevante, funcionamento, bloqueios e conflito, gravar reserva/evento/notificação e finalizar transação. Use isolamento compatível (ex.: ReadCommitted, com lock explícito); não fazer consulta de disponibilidade anterior ao lock como prova definitiva. A linha de lock deve ser garantida, sem criação preguiçosa concorrente. Se necessário, operações de catálogo que alterem cotações também utilizam o lock. Ações de comparecimento e avaliação de faltas/pedidos usam a mesma ordem de lock para consistência. Não realizar chamadas de rede dentro da transação. Tratar deadlock/timeout com retry limitado e resposta clara. Use índices para status + início/fim e cliente + data. Documente a estratégia efetiva e prove com testes concorrentes MySQL.

Condição de sobreposição: `existing.startAt < requested.endAt && existing.endAt > requested.startAt`. Ignorar apenas a própria reserva em reagendamento e reservas canceladas/pedidos não confirmados. Registros históricos FINALIZADO e NÃO_COMPARECEU não podem ser reocupados retroativamente; se um status for lançado antes do fim previsto, conservar a ocupação planejada até o fim. Não liberar automaticamente horário por ausência presumida.

### 6.4 Reagendamento e cancelamento

Regra exata: `agora <= inicioOriginal - 4 horas`; medir em tempo real no servidor, dentro da transação. Exatamente 4h é permitido; 3h59min59s não. Reagendamento só para horário futuro cuja antecedência também seja de pelo menos 4h, evitando burlar o limite. Preservar serviços, participantes, valor e duração. Cliente seleciona novo slot; o slot anterior só é liberado se o novo for confirmado com sucesso. Conflito/erro mantém integralmente a reserva original. Adotar campo `version` ou equivalente, idempotency key para criação e controle de edição concorrente. Repetir a mesma requisição não deve gerar outra reserva ou alertas duplicados.

Cancelamento no prazo libera a vaga imediatamente, preserva histórico, invalida lembretes e gera alerta administrativo. Não gera falta. Não há taxa. Proibir edição/cancelamento após o prazo e de registros concluídos. Não criar operação DELETE de reservas confirmadas; não disponibilizar override admin. O administrador vê detalhes, mas não pode arrastar cartões confirmados nem alterar seu conteúdo. Alterações feitas pelo próprio cliente geram evento com data anterior/nova, horários liberados e data da alteração, registrado em central de notificações admin. Para pedidos ainda não aprovados, titular pode retirar ou criar nova solicitação, sem penalidade; não são reservas.

## 7. Estados e comparecimento

Estados de atendimento efetivo:

| Estado | Significado | Transição |
|---|---|---|
| AGENDADO | Reserva confirmada e ocupando agenda | Criação normal ou aprovação |
| FINALIZADO | Atendimento realizado | Admin a partir do início |
| NAO_COMPARECEU | Nenhum participante compareceu | Admin a partir do fim previsto |
| CANCELADO | Registro técnico/histórico de cancelamento pelo titular no prazo | Somente a partir de AGENDADO |

Os três primeiros são os estados operacionais principais pedidos; CANCELADO é necessário para não apagar histórico. Não introduzir status pendente automático por hora. Separar solicitações de autorização dos agendamentos (seção 8). Não há marcação automática de falta; atrasos são avaliados pelo barbeiro. Após início, destacar visualmente atendimentos que exigem ação sem alterar estado. Finalização pode ser feita quando o serviço realmente terminou, sem encurtar a ocupação prevista. Registro de falta após o fim impede penalização prematura. Não registrar falta por clique acidental sem confirmação. Transições finais imutáveis por API comum; se houver erro de marcação, oferecer correção restrita de comparecimento, auditada, com justificativa obrigatória, sem mudar data, serviço, cliente ou preço. Correção é uma decisão operacional proposta para evitar penalidade indevida: permitir apenas FINALIZADO ↔ NAO_COMPARECEU após o fim previsto, mediante confirmação, preservando evento anterior. Não permitir cancelar/reabrir agenda nem remover faltas por botão direto.

Em reserva conjunta, admin marca quais participantes receberam os serviços; padrão na finalização: todos compareceram. Se ao menos um compareceu, estado FINALIZADO e os presentes contam para histórico individual de corte; se nenhum compareceu, estado NAO_COMPARECEU e conta **uma** falta para o titular, não uma por pessoa/serviço. Ausência parcial não penaliza automaticamente neste MVP. O preço contratado permanece snapshot, sem recalcular dívida ou registrar cobrança. Não coletar dados de crianças além de apelido/nome opcional informado pelo responsável e serviços; não criar contas de dependentes automaticamente.

## 8. Três não comparecimentos e autorização manual

Contagem de reservas NAO_COMPARECEU do cliente titular, cumulativa por histórico, sem reset automático. Não contar cancelamentos, pedidos recusados ou ausências parciais. Recalcular a partir da fonte de verdade ou manter cache transacional reconciliável. Ao cruzar de 2 para 3, criar alerta interno para cliente e admin (uma vez por cruzamento válido). Cliente vê aviso respeitoso: “Você possui 3 registros de não comparecimento. Novos horários precisam da confirmação do barbeiro.” Não expor indicador a outros clientes.

A partir de 3 faltas, novas reservas solicitadas pelo cliente exigem autorização do barbeiro **por solicitação**, sem banimento automático e sem possibilidade de bypass por API direta. Reservas anteriormente confirmadas permanecem válidas; reagendamento dentro das regras de reserva existente continua permitido, sem nova autorização. O admin pode criar diretamente uma nova reserva para o cliente sinalizado, após confirmação explícita da decisão (equivalente à aprovação daquele horário), nunca remover o alerta global por essa ação.

`BookingRequest` separado, estados PENDENTE, APROVADO, RECUSADO, RETIRADO, EXPIRADO. Armazena proposta de data, duração, preço, participantes e serviços com snapshot confirmado pelo cliente; não ocupa agenda e não deve aparecer como vaga garantida. Informar claramente que outro cliente pode ocupar o horário. Impedir solicitações duplicadas e spam; permitir apenas um pedido pendente por cliente sinalizado, que pode retirá-lo. Aprovação deve ocorrer antes do início, revalidar disponibilidade/funcionamento, valor/duração originalmente aceitos, catálogo ativo e concorrência; se cotação/catálogo mudou de forma material ou horário ficou indisponível, não alterar proposta silenciosamente: devolver conflito, encerrar pedido como EXPIRADO com motivo ou permitir retirada e novo pedido pelo cliente. Nunca deslocar reserva de terceiro. Criar reserva e marcar pedido APROVADO na mesma transação; decisão idempotente e auditada. Recusa/expiração sem penalidade, notificar cliente. Pedidos vencidos são expirados por worker e também nas leituras/ações relevantes; não aprovar depois do início.

## 9. Atendimento personalizado reutilizável

Cliente pode criar, nomear, editar e excluir seus modelos (ex.: “Eu e meu filho”), contendo lista ordenada de participantes e lista ordenada de serviços por participante. Identificar opcionalmente o participante titular (`isOwner`); no máximo um titular por reserva, permitindo reserva apenas para familiares. Não duplicar conta de usuário para familiares. Não salvar dia/hora no modelo nem reservar automaticamente vagas. Permitir “Salvar como modelo” na montagem ou no histórico. Ao reutilizar, copiar composição para rascunho, buscar catálogo ativo e preço/duração atuais, destacar serviços desativados e exigir ajuste antes de prosseguir. Não alterar modelos ou reservas anteriores quando edição ocorrer. O cliente pode ajustar a cópia sem mudar o modelo salvo. Persistir snapshots de participantes/serviços no atendimento; cálculo da soma no backend. Limites razoáveis contra abuso (ex.: 6 participantes, 10 serviços por pessoa e duração que caiba em funcionamento), configuráveis/documentados.

## 10. Sistema de notificações

### 10.1 Tipos, frequência e preferências

| Evento | Destinatário | Momento |
|---|---|---|
| Confirmação de reserva | Cliente e admin | Após confirmação efetiva |
| Novo pedido de autorização | Admin | Após envio |
| Aprovação/recusa/expiração | Cliente | Após decisão |
| Reagendamento ou cancelamento pelo cliente | Admin | Imediatamente, incluir vaga liberada no detalhe autenticado |
| Confirmação de alteração | Cliente | Imediatamente |
| Lembrete de atendimento | Cliente | 24h, 3h e 1h antes |
| Terceira falta/estado de autorização | Cliente e admin | Após cruzar o limiar |
| Retorno para novo corte | Cliente | Quando atingir intervalo esperado, se elegível e opt-in |

Os avisos de 24h, 3h e 1h são transacionais e vinculados à reserva, não promoção. Por padrão disponibilizar os três, após o usuário autorizar push; oferecer controles separados por antecedência, tipo de evento e preferências de retorno. Não tornar push obrigatório para cadastrar, entrar ou reservar. Pedir permissão do SO no contexto adequado (após explicar a utilidade, preferencialmente após primeiro agendamento). Negativa não bloqueia funcionalidades nem dispara pedidos repetidos; disponibilizar preferências e instruções de ajuste do SO. Lembretes de retorno são reengajamento: opt-in explícito independente, desligado inicialmente, opt-out simples e persistido. Não enviar publicidade. Manter central in-app de alertas operacionais mesmo sem push; para reengajamento, respeitar opt-in inclusive na central.

Não gerar lembrete retroativo: se reserva criada com 2h de antecedência, enviar confirmação e apenas lembrete de 1h. Se criada exatamente no instante do lembrete, evitar duplicar confirmação e lembrete simultâneo. Reagendamento invalida todos os jobs da versão anterior, cria novos eventos futuros e avisa o admin. Cancelamento/finalização/falta invalida todos os lembretes ainda não enviados. Worker verifica estado, versão, destinatário, preferências, token e prazo imediatamente antes de envio. Não prometer que um push já aceito pelo provedor possa ser retirado; toque deve abrir estado atual. Aplicar janela de validade dos lembretes (ex.: até 10 min após horário previsto, nunca após início), não acumular notificações atrasadas. Não empilhar envios ao reiniciar serviço. Permitir controle de frequência e evitar notificações não pertinentes em horários inconvenientes; lembrete de retorno apenas entre 09:00 e 19:00 no fuso da barbearia. Lembretes operacionais preservam a antecedência escolhida, inclusive se cair fora da janela de retorno.

### 10.2 Frequência de corte e personalização

Pesquisa Real Time Big Data divulgada em 06/05/2022 indicou que 46% dos homens entrevistados cortavam o cabelo uma vez por mês. Isso não prova uma média aritmética nacional nem a frequência de todos os brasileiros. Use **30 dias (aproximadamente 1 corte/mês) como referência conservadora de produto**, não como alegação estatística exata. Fonte: https://noticias.r7.com/ (matéria específica: https://record.r7.com/fala-brasil/fala-brasileiro/nove-em-cada-dez-homens-nao-usam-cosmeticos-aponta-estudo-06052022/ ).

Algoritmo simples, determinístico e explicável, sem IA:

1. Usar data do último corte efetivamente realizado nesta barbearia pelo próprio titular, não a data de cadastro ou de reserva. Somente reservas FINALIZADO, participante titular presente, com pelo menos um serviço snapshot `isHaircut=true`. Unificar serviços múltiplos no mesmo atendimento e cortes no mesmo dia em uma observação. Não contar barba, sobrancelha, pigmentação isolada, corte de dependente, ausência ou cancelamento.
2. Com menos de três cortes em dias distintos: intervalo padrão 30 dias. Com três ou mais, usar mediana de até cinco intervalos recentes entre dias de corte, arredondada para dias inteiros e limitada a 7–90 dias para evitar extremos. Ex.: cortes em 01/01, 16/01 e 31/01: mediana 15 dias; retorno estimado 15/02. Permitir preferência explícita do cliente (ex.: 15, 21, 30, 45 dias ou desativado), que prevalece sobre histórico. Persistir opt-in separadamente.
3. Próximo retorno = data local do último corte + intervalo em dias de calendário. Avaliar diariamente ou em worker periódico, respeitando janela de horário e consentimento. Nunca notificar quem nunca cortou nesta barbearia. Texto neutro: “Já faz um tempo desde seu último corte registrado. Quer escolher um novo horário?” Não afirmar que não cortou em outro local.
4. Suprimir se existe reserva futura confirmada ou pedido pendente com corte para o titular; se for cancelado/recusado e ainda estiver no ciclo elegível, pode emitir um único lembrete. No máximo um envio de retorno por ciclo de último corte (incluindo reativação de opt-in), sem insistência semanal automática. Novo corte confirmado como realizado reinicia ciclo. Se não houver novo corte, permanecer sem repetir. Correções de comparecimento recalculam elegibilidade; não reenviar ciclo já registrado. Mostrar última visita/estimativa no perfil privado se houver dados suficientes, sem tratar previsão como compromisso.

### 10.3 Infraestrutura de entrega

Usar push remoto via backend e Expo Push Service, com `expo-notifications`, credenciais FCM/APNs e development build compatível. Não depender de app aberto, timers do mobile, Expo Go ou notificações locais como substituto do envio remoto. O backend precisa estar hospedado/ativo com acesso a MySQL e internet para funcionar em produção; worker reiniciável, comando independente `npm run worker:notifications` ou processo claramente gerenciado. Configurar `projectId`, permissões, canais Android, handler de foreground, listeners e navegação por toque para telas autenticadas. Não embutir credenciais FCM/APNs em código. Configurar por EAS/ambiente conforme documentação.

Persistir `PushDevice` por instalação/token e conta, com revogação na troca de usuário, login/logout e tokens inválidos. Tokens não aparecem em logs ou respostas públicas. Um cliente pode ter vários dispositivos; criar um evento lógico e uma entrega por dispositivo elegível; não duplicar por cadastro repetido. Autenticar registro/remoção de token e tratar mudança de conta no mesmo aparelho. Na tela bloqueada, mensagens genéricas sem telefone, nomes de terceiros, serviços familiares ou número de faltas; detalhes carregados após autenticação. Alertas admin indicam mudança de agenda e central mostra dados completos com autorização. Não incluir JWT, token de reset ou dado sensível no payload.

Implementar outbox/registro MySQL persistente: criação de reserva/alteração/status e eventos relevantes na mesma transação; `NotificationEvent`/`NotificationJob` com chave única estável (`appointmentId+version+type+recipient` ou `customerId+lastHaircutCycle+type`) e `NotificationDelivery` por dispositivo, estado, tentativas, horário programado, lease, push ticket e receipt. Worker com polling simples (ex.: 30s), claim atômico por lease em MySQL, sem chamadas de rede em transação, retry com backoff e jitter para falhas transitórias, limite de tentativas e expiração. Recuperar leases abandonados; preservar idempotência lógica inclusive com dois workers. Registrar receipts reais, invalidar `DeviceNotRegistered`, distinguir aceito pelo Expo, entregue ao provedor e entrega ao aparelho (não garantida). Em falha ambígua após envio externo, reconhecer que exatamente uma entrega não é garantível; minimizar duplicatas por política documentada, não alegar exactly-once. Monitorar falhas sem dados sensíveis. Revalidar opt-in, token, estado e versão imediatamente antes de enviar. Central in-app registra alertas operacionais e permite marcar como lido, sem depender de push.

Sem credenciais: testes com adaptador fake exclusivamente em testes, configuração de produção falha de forma explícita ou sinaliza push indisponível; nunca responder “enviado” para mock. Implementar integração real, documentar configuração e listar como não validada em aparelho se indisponível. Separar testes determinísticos e teste manual real em Android/iOS. SMTP de recuperação de senha segue princípio equivalente.

Referências oficiais para implementação e revisão:
- Expo setup: https://docs.expo.dev/push-notifications/push-notifications-setup/
- Expo entrega e receipts: https://docs.expo.dev/push-notifications/sending-notifications/
- Expo recebimento: https://docs.expo.dev/push-notifications/receiving-notifications/
- Apple App Review Guidelines, especialmente 4.5.4 e 5.1: https://developer.apple.com/app-store/review/guidelines/br/
- Google Play, uso de notificações do sistema: https://support.google.com/googleplay/android-developer/answer/9969861

## 11. Interface e navegação

Estilo visual de barbearia contemporânea: contraste alto, fundo claro neutro ou carvão discreto, tipografia legível, cores de status consistentes. Não adicionar elementos decorativos que prejudiquem a agenda. Adotar componentes compartilhados para botões, formulários, campos, loaders, mensagens, modal e post-it. Usar safe areas, contraste, rótulos acessíveis e alternativa ao gesto de arraste. Interface inteiramente em pt-BR, moeda e datas locais. Evitar telas com ações falsas.

### Admin

- Agenda (inicial): seletor de data, hoje, anterior/próximo, mural vertical por horários e filtros simples. Post-its mostram nome, serviços resumidos, hora inicial/final, duração, preço e estado; detalhes expandem participantes. Cartões confirmados não arrastáveis. Novo horário permite selecionar cliente existente e criar rascunho arrastável; finalização/falta apenas no detalhe, conforme prazo.
- Clientes: busca, histórico, total de faltas, alerta de 3+, detalhes de atendimentos, pedidos pendentes e ações de análise. Não incluir ranking, exposição pública ou blacklist automática.
- Serviços: CRUD e desativação, duração, valor e classificação de corte.
- Configurações: funcionamento, pausas, exceções, granularidade/horizonte, preferências de push, conta/logout.
- Notificações: eventos não lidos, alteração/cancelamento com vaga liberada, novos pedidos, alertas de faltas. Toque direciona para agenda ou detalhe válido. Mostrar badge de não lidos sem depender de push.

### Cliente

- Início: próximo agendamento confirmado, situação de pedido pendente, ação de agendar, aviso de prazo/alerta de faltas se aplicável, retorno estimado se disponível.
- Agenda/Novo horário: serviços, pessoas, cotação, mural por data, post-it provisório arrastável e seleção por toque. Horários alheios aparecem apenas como blocos “Ocupado” neutros; não expor fragmentação de serviços. Horários próprios identificáveis. Disponibilidade recalculada após seleção, mudança de data, retorno ao foreground e erro de conflito.
- Meus horários: próximos, histórico e solicitações. Detalhe com serviços, participantes, valor, status, data e regra de 4h. Apenas titular possui ações de reagendar/cancelar quando permitido. Mostrar motivo do bloqueio após limite, sem botão administrativo oculto. Pedidos não são confirmados e têm aparência distinta.
- Meus modelos: criar, editar, excluir, reutilizar e salvar a partir de atendimento.
- Perfil e notificações: dados, alterar senha, consentimento de retorno separado, preferências 24h/3h/1h, intervalo de corte, central de notificações, logout e exclusão de conta conforme seção 14.

### Mural

Usar layout com altura proporcional à duração (ex.: escala pixels/minuto adaptável), grade de horas e slots de início de 5 min. Horários fechados/pausas/bloqueios em cinza, agendados em azul, finalizados em verde, não compareceu em laranja/vermelho, cancelados apenas no histórico (não ocupam slots). Pedidos de autorização aparecem fora da grade confirmada, para não sugerir reserva. Não depender somente da cor; incluir texto/ícone. Scroll e drag devem coexistir, validar destino e dar feedback sem snap em horário inválido. Se arraste falhar, restaurar posição visual/rascunho, sem registrar mudança. Não reordenar cartões de outros clientes. Quando admin ou cliente abrir a agenda em paralelo, revalidar ao voltar para tela, pull-to-refresh, após mutação e polling moderado com tela ativa (ex.: 30s); não exigir WebSocket no MVP.

## 12. Modelo de dados mínimo

Nomes sugeridos; adaptar ao Prisma sem perder semântica, índices e integridade.

| Entidade | Dados essenciais |
|---|---|
| User | id, role, name, email único, phone, passwordHash, status, timestamps |
| Session / PasswordReset | userId, tokenHash, expiração, revogação/consumo |
| Service | name, description, durationMinutes, priceCents, isHaircut, active, version |
| AgendaSettings | timezone, slotMinutes, bookingHorizonDays, singleton |
| WorkingInterval / DateException | dia da semana/data local, janelas e bloqueios |
| AgendaLock | singleton usado para lock transacional |
| Appointment | id, ownerId, createdById, startAt, endAt, totalDurationMinutes, totalPriceCents, status, version, createdAt, updatedAt, cancelledAt |
| AppointmentParticipant | appointmentId, displayName, isOwner, position, attended (null antes de decisão) |
| AppointmentService | participantId, serviceId, nameSnapshot, durationSnapshot, priceSnapshot, isHaircutSnapshot, position |
| AppointmentEvent | appointmentId, actorId, type, before/after necessários, reason, occurredAt |
| BookingRequest + composição | ownerId, startAt, endAt, snapshots, state, decisionById, decisionAt, reason, appointmentId único opcional |
| BookingTemplate + participantes/serviços | ownerId, nome, lista ordenada de pessoas, referências ao catálogo |
| NotificationPreference | userId, transactionPush, reminders24h/3h/1h, returnOptIn, consent timestamps, preferredReturnDays |
| PushDevice | userId, installationId, token, platform, active, lastSeen |
| NotificationEvent/Job/Delivery | recipientId, kind, dedupeKey, scheduleAt, state, lease, attempts, receipt, readAt, refs/version |
| IdempotencyRecord | actorId, operation, key, requestHash, resultado/referência, expiry |

Normalizar relações principais e adicionar constraints (unicidade e FKs) e índices de consultas. Valores monetários inteiros. Deletar/desativar serviços sem quebrar histórico (preferir desativação). Manter timestamps consistentes. Não guardar senhas ou tokens em snapshots/eventos. Auditoria mínima para agendamentos e decisões, sem payloads pessoais excessivos.

## 13. Contrato REST sugerido

Prefixo `/api/v1`. Documentar payloads, autenticação, respostas, paginação, erros e exemplos reais em `docs/API.md` (OpenAPI opcional, sem gerar complexidade). Endpoints equivalentes são aceitáveis se mesmos comportamentos forem implementados.

| Método e rota | Finalidade |
|---|---|
| POST /auth/register, /auth/login, /auth/refresh, /auth/logout | Autenticação |
| POST /auth/forgot-password, /auth/reset-password | Recuperação |
| GET/PATCH /me; POST /me/change-password; DELETE /me | Perfil e conta |
| GET /services | Catálogo ativo (admin pode listar inativos) |
| POST/PATCH /admin/services[/:id] | Gestão catálogo |
| GET/PATCH /admin/agenda/settings | Configuração de agenda |
| GET/POST/DELETE /admin/agenda/exceptions[/:id] | Exceções, sem conflito confirmado |
| POST /agenda/quote | Cotação servidor (com versão/hash) |
| GET /agenda/availability?date=...&durationMinutes=... | Inícios livres para duração solicitada |
| GET /agenda/board?date=... | Mural por role, privacidade cliente |
| POST /appointments | Criar reserva ou pedido (discriminador explícito na resposta) |
| GET /appointments; GET /appointments/:id | Histórico/detalhe próprios ou admin |
| PATCH /appointments/:id/reschedule | Titular, regra 4h, versão esperada |
| POST /appointments/:id/cancel | Titular, regra 4h |
| POST /admin/appointments/:id/complete | Finalização e participantes atendidos |
| POST /admin/appointments/:id/no-show | Registro de falta |
| POST /admin/appointments/:id/correct-attendance | Correção justificada, auditada |
| GET /booking-requests; GET /booking-requests/:id | Próprios/admin |
| POST /booking-requests/:id/withdraw | Titular, pedido pendente |
| POST /admin/booking-requests/:id/approve; /reject | Decisão administrativa |
| GET/POST /templates; GET/PATCH/DELETE /templates/:id | Modelos próprios |
| GET /admin/customers; GET /admin/customers/:id | Clientes e faltas, paginação |
| GET /me/return-estimate | Intervalo e estimativa do próprio corte |
| GET/PATCH /me/notification-preferences | Preferências |
| POST/DELETE /me/push-devices[/:id] | Cadastro/revogação de dispositivo |
| GET /notifications; POST /notifications/:id/read; POST /notifications/read-all | Central própria |
| GET /health | Saúde sem segredos |

Respostas JSON consistentes (`data` e erro com `code`, `message`, detalhes seguros). Erros de validação 400/422, conflito 409, limite 429. Requisição idempotente com chave por ator/operação, mesma chave com payload diferente retorna conflito. Mutações críticas usam `expectedVersion` e transação. Não confiar em `ownerId`, preço, tempo, role, status, contagem de faltas ou data atual de cliente. Admin pode informar `ownerId` somente ao criar em nome de cliente existente; cliente titular é extraído de sessão. A API deve retornar ação permitida e `changeDeadlineAt` para UI, mas valida novamente cada operação.

## 14. Segurança e privacidade

- Validação server-side de tipos, limites, e-mail, telefones, IDs, datas e enum; Prisma parametrizado, sem concatenação SQL; Helmet, CORS restrito quando aplicável, HTTPS em produção, rate limit em login, cadastro, recuperação, criação de pedidos e reservas. Não confiar em cabeçalhos de proxy sem configuração. Limite de tamanho JSON e mensagens de erro sem stack em produção.
- Segredos em env; `.env.example` sem credenciais. Banco com usuário mínimo, backups e migrações versionadas. Não logar senha/JWT/token de push, nome/telefone ou dados completos de agendamento desnecessariamente. Testar role, IDOR, mass assignment e manipulação de preços/estados. Não criar acesso de admin por alteração do app mobile.
- Política de privacidade clara com finalidade de dados de contato, agenda, comparecimento e preferências; minimização, retenção definida pelo operador, exportação/acesso e correção dos próprios dados mediante fluxo simples documentado. Não adicionar analytics de terceiros nem coletar localização. Não exigir CPF, data de nascimento ou dados de familiares desnecessários.
- Oferecer solicitação/exclusão de conta dentro do app e documentar rota web de solicitação para publicação Google Play, sem inventar URL pública. Fluxo com reautenticação, confirmação, revogação de sessões/tokens e tratamento de reservas futuras: explicar prazo de cancelamento; não excluir silenciosamente reserva confirmada nem criar vaga indevida. Se houver reservas futuras fora da janela de 4h, preservar somente o mínimo operacional necessário sob política de retenção informada; permitir solicitar exclusão imediatamente, desativar conta e cessar notificações de reengajamento, mantendo a reserva até seu desfecho. Quando exclusão/anônimização for aplicável, remover PII e modelos/preferências, preservando integridade dos registros necessários sem reaproveitar dados para marketing. Documentar efeito sobre comparecimento e retenção, sem prometer conformidade jurídica automática. Não adicionar bloqueio por conta recriada baseado em identificação invasiva.
- Documentar configuração de política de privacidade, contato do operador, requisitos de lojas e dependências de publicação, sem declarar aprovação/homologação.

## 15. Testes obrigatórios

Criar testes unitários para todas as regras de negócio, validações e componentes críticos, testes de integração no MySQL real, testes HTTP com Supertest e testes mobile de interação. Separar banco exclusivo de testes (verificação defensiva do nome/URL), sem modificar banco de produção. Não trocar MySQL por SQLite/mocks nos testes de integração de concorrência. Usar relógio injetável/fake timers, datas fixas, fixture determinística e limpeza segura. Mocks só em fronteiras externas (SMTP/Expo) ou unitários. Cobertura sugerida >= 85% linhas/branches nas regras centrais; não usar número como substituto de casos. Relatar cobertura efetiva e lacunas, sem inventar.

| ID | Caso de aceite/teste |
|---|---|
| AUTH-01 | Cadastro, e-mail duplicado (inclusive concorrência), login inválido, hash, recuperação, refresh/rotação, logout, token expirado |
| AUTH-02 | Cliente não cria admin por payload, não lê agenda detalhada/histórico/modelos/notificações de terceiro; admin não altera/cancela reserva por qualquer rota |
| CAT-01 | Preço inteiro, duração positiva, desativação, atualização não afeta snapshots, cotação desatualizada exige confirmação |
| AG-01 | Reserva simples ocupa início/fim correto, borda adjacente permitida, sobreposição parcial/total rejeitada |
| AG-02 | Reserva que atravessa pausa/fechamento ou começa no passado/fora de grade/horizonte falha; exceções respeitadas |
| AG-03 | 20 requisições concorrentes para mesmo slot (MySQL, conexões independentes): exatamente uma reserva; demais 409 ou idempotência adequada, sem sobreposição |
| AG-04 | Criação x reagendamento, criação x aprovação, configuração x criação, dois reagendamentos do mesmo registro; consistência e versões preservadas |
| AG-05 | Limite 4h exatas permitido; 4h menos 1s proibido; novo horário com menos de 4h proibido; alteração falha preserva antigo |
| AG-06 | Cancelamento válido libera slot e não conta falta; admin e cliente fora do prazo proibidos; registro e evento preservados |
| AG-07 | Requisições repetidas não duplicam reserva, pedido, alteração ou alerta; chave reutilizada com payload diferente rejeitada |
| AG-08 | Conversões UTC/local, meia-noite, dia da semana, relógio do dispositivo errado; servidor prevalece |
| ST-01 | Finalizar antes do início proibido; falta antes do fim proibida; não há status automático; transição terminal auditada |
| ST-02 | Grupo com presença parcial, ausência total conta uma falta, sem recálculo financeiro; correção auditada não libera vaga |
| NS-01 | Primeira/segunda falta não exige aprovação; terceira gera alerta único; cancelamentos não contam; correção recalcula |
| NS-02 | Cliente sinalizado gera pedido, não reserva; admin decide; aprovação atômica; recusa/expiração não penalizam; conflito de aprovação não desloca outro |
| NS-03 | Cliente não burla exigência por payload/endpoint; pedido duplicado bloqueado; reservas antigas preservadas |
| TMP-01 | Pai+filho com valores e tempos corretos, ordem e snapshots; reutilização atualiza catálogo; serviço inativo impede confirmação |
| TMP-02 | Modelo privado, edição não modifica reservas antigas, atendimento sem titular não conta como corte próprio |
| NOT-01 | 24h/3h/1h em horários corretos, reserva tardia não dispara lembretes vencidos, preferência individual respeitada |
| NOT-02 | Reagendar invalida jobs anteriores, cancelar/finalizar/falta invalida pendentes; alertas admin registrados na mesma transação |
| NOT-03 | Reinício de worker, dois workers, retry/lease/receipts, tokens inválidos, logout, múltiplos dispositivos, opt-out; deduplicação lógica |
| NOT-04 | Sem permissão de push, app funciona; central operacional visível; payload não expõe dados privados |
| RET-01 | Sem histórico não notifica; 30 dias padrão; mediana e limites corretos; preferência explícita prevalece |
| RET-02 | Barba, corte de dependente, falta, cancelamento e ausência parcial do titular não reiniciam ciclo; corte próprio finalizado reinicia |
| RET-03 | Opt-in desligado suprime retorno; reserva/pedido futuro com corte do titular suprime; um evento por ciclo; horário local respeitado |
| UI-01 | Login por papel, mural por papel, post-it arrastável somente quando permitido, conflito com feedback, alternativa ao arraste |
| UI-02 | Formulário de composição, total formatado, modelos reutilizáveis, confirmação de alteração, preferências e estados loading/error/empty |
| SEC-01 | Rate limit, SQL parametrizado, autorização, manipulação de status/preço, desativação e fluxo de exclusão de conta |

Executar ainda bateria HTTP end-to-end com sequência: bootstrap admin → catálogo → cadastro clientes → cotação → reserva → tentativa de sobreposição → reagendamento → cancelamento → registros de falta em datas controladas → pedido e aprovação → finalização conjunta → estimativa de retorno → notificações e receipts simulados nos testes. Testar acesso por papéis, erros e persistência após restart. Não avançar relógio real nem criar faltas em usuários de produção. Registrar comandos, total de testes, aprovados/falhos, duração, cobertura e evidências. Rodar lint/checagem, build/bundle Expo e expo-doctor. Smoke test em aparelho/emulador quando disponível, especialmente drag & drop e navegação por push. Validar push real com development build e credenciais apenas quando disponíveis; distinguir teste de adapter, aceitação do provedor e recebimento real.

## 16. Etapas de implementação

1. Inspecionar ferramentas/ambiente e eventual repositório; preparar dois projetos npm, MySQL e migrations, lockfiles, documentação inicial, .env.example e seeds seguros.
2. Implementar autenticação, papéis, sessões, perfil, recuperação e testes de segurança.
3. Implementar catálogo, agenda, funcionamento, exceções, cotação, lock MySQL, reservas, prazo e concorrência; testar antes de UI.
4. Implementar comparecimento, faltas, aprovação, auditoria, modelos personalizados e cálculos de retorno.
5. Implementar central de notificações, jobs persistentes, worker, Expo Push real e preferências; testar relógio/concorrência, recuperação e consentimento.
6. Implementar mobile completo admin/cliente, mural responsivo e acessível, integração real com API, formulários, estados de erro, notificações.
7. Executar testes integrais, corrigir defeitos, revisar escopo, dependências, segurança e documentação. Não encerrar com teste vermelho conhecido sem registrar o bloqueio real e o motivo.
8. Entregar projeto reproduzível, comandos de execução Windows/PowerShell, branch/PR se aplicável e relatório de resultados reais.

## 17. Execução local e entregáveis

Fornecer README com versões testadas, instalação, variáveis de ambiente, criação de banco e banco de teste, migrations, bootstrap de admin, seed de catálogo demonstrativo, configuração de SMTP e Expo, execução da API e worker, Expo development build Android/iOS e conexão do celular à API na rede local. Exemplos de comandos (adaptar aos scripts efetivamente implementados):

```powershell
# Raiz do projeto, MySQL local via Docker (opcional)
docker compose up -d mysql
cd backend
Copy-Item .env.example .env
npm ci
npx prisma generate
npx prisma migrate deploy
npm run seed:admin
npm run dev
# Outro terminal em backend
npm run worker:notifications
# Outro terminal em mobile
cd mobile
Copy-Item .env.example .env
npm ci
npx expo-doctor
npx expo start --dev-client
```

Documentar como criar development build, configurar `EXPO_PUBLIC_API_URL` com protocolo e endereço alcançável pelo aparelho (localhost do PC não é localhost do celular), bind da API e firewall local. Não expor ambiente de desenvolvimento à internet sem segurança. URL pública HTTPS e processos persistentes são necessários para uso real remoto. Incluir scripts `npm test`, `npm run test:unit`, `npm run test:integration`, `npm run test:coverage` e equivalentes mobile. Se seed/catalog/worker tiver nomes diferentes, README deve corresponder ao código.

Entregar:
- Código integral de backend e mobile, migrations, seeds, lockfiles, exemplos env, compose opcional, assets originais/permitidos, testes e documentação. Sem node_modules, caches, .env real, segredos, dados de clientes ou binários desnecessários.
- `docs/MVP_V1.md` com esta especificação, `docs/API.md`, `docs/TESTES.md`, `docs/NOTIFICACOES.md` e instruções de operação.
- Relatório final contendo implementação por módulo, decisões técnicas, comandos e resultados efetivos de testes, falhas/limitações, integração push/SMTP comprovada ou pendente de credenciais, dispositivos realmente testados e próximos passos estritamente necessários para execução real.
- Se Git disponível e autorizado, branch, SHA e link do PR (sem merge); caso contrário, ZIP/patch reproduzível.

## 18. Critério de conclusão

MVP concluído quando os dois perfis operam contra a API e MySQL reais; o catálogo calcula corretamente duração/valor; o mural permite reservar sem sobreposição mesmo em concorrência; o admin não consegue mover ou cancelar reservas; o titular respeita quatro horas; status e faltas funcionam e três faltas exigem decisão individual; modelos de atendimento conjunto são reutilizáveis; lembretes de reserva e retorno possuem infraestrutura real, preferências, persistência e testes; todos os casos críticos têm validação comprovada. Não incluir financeiro, cobrança ou módulos paralelos. A falta de credenciais externas ou de ambiente de aparelho deve ser explicitada, não substituída por falsa comprovação. O objetivo é código simples, seguro, reproduzível e mantível, não uma demonstração visual.
