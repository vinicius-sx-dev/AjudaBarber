# Migração mobile para Expo SDK 58

Data: 04/12/2026. Implementação enviada para revisão; aceite nativo e visual ainda pendente.

## Origem e escopo

- Base: `feat/barbearia-mvp-v1`, commit `e6569d33dffb1e8ef491c896e5385e1291151736` (Implementa o MVP do AjudaBarber). A `main` continha somente o commit inicial; esta era a única branch com o MVP. A condição funcional em dispositivo não foi revalidada neste ambiente.
- Destino: `chore/upgrade-expo-sdk-58`; PR para a branch de origem, sem merge.
- Expo instalado: 55.0.32 → 56.0.24 → 57.0.34 → 58.1.1.
- npm preservado; ambiente Node 24.22.3 e npm 11.19.1. Lock v3.
- Arquivos alterados: `mobile/package.json`, `mobile/package-lock.json`, `README.md` e este relatório.
- Nenhum código de telas, estilos, navegação, autenticação, gestos ou contratos foi alterado. Backend, Prisma, migrations, worker, Docker Compose e banco permanecem sem alterações.

## Diagnóstico

Aplicação JavaScript com entrada `index.js`, sem TypeScript, Expo Router, AsyncStorage, Reanimated ou Gesture Handler. Navegação por React Navigation native-stack; post-its por PanResponder do React Native. Módulos Expo: Constants, Crypto, Notifications, SecureStore e Dev Client. Não há Metro/Babel personalizados, diretórios nativos versionados ou módulos nativos próprios. `app.json` e `eas.json` foram preservados; plugins nativos foram exercitados pelo prebuild. Não se aplicam verificações TypeScript ou hidratação web/SSR.

## Versões exatas do lock

| Dependência | Origem | Final |
| --- | --- | --- |
| `@react-navigation/native` | 7.5.2 | 7.5.2 |
| `@react-navigation/native-stack` | 7.21.1 | 7.21.1 |
| `expo` | 55.0.32 | 58.1.1 |
| `expo-constants` | 55.0.17 | 58.0.16 |
| `expo-crypto` | 55.0.19 | 58.0.9 |
| `expo-dev-client` | 55.0.41 | 58.0.22 |
| `expo-notifications` | 55.0.27 | 58.1.11 |
| `expo-secure-store` | 55.0.18 | 58.0.3 |
| `react` | 19.2.0 | 19.3.0 |
| `react-native` | 0.83.10 | 0.88.1 |
| `react-native-safe-area-context` | 5.6.2 | 5.11.1 |
| `react-native-screens` | 4.23.0 | 4.30.1 |
| `@testing-library/react-native` | 13.3.3 | 13.3.3 |
| `jest` | 29.7.0 | 30.5.2 |
| `jest-expo` | 55.0.22 | 58.0.16 |
| `react-test-renderer` | 19.2.0 | 19.3.0 |

As versões foram obtidas de `expo/bundledNativeModules.json` e confirmadas por `expo install --fix` e `--check`. React Navigation e Testing Library não precisaram mudar. O renderer de testes acompanha exatamente o React. O SDK 58 exige atualização do Jest para 30.5.2.

## Incompatibilidades e soluções

- SDK 56: Doctor apontou regressão conhecida de memória do Hermes V1. Resolvida seguindo para SDK 57; não se adicionou workaround ao aplicativo.
- Atualizações 56→57 e 57→58: npm tentou conciliar `@react-native/jest-preset` antigo com as versões novas de RN/jest-expo e retornou ERESOLVE. Manifesto alinhado em conjunto e lock recriado sem a árvore antiga; instalação final limpa e `npm ls --all` aprovados. Nenhum `--force`, `--legacy-peer-deps`, override ou exclusão de verificações foi utilizado.
- Não foram necessárias mudanças de APIs ou configurações do aplicativo após inspeção das notas oficiais e compilação dos bundles. O novo fetch global do SDK 56 será utilizado sem alterar os contratos da API; integração real ainda precisa ser testada.
- npm emitiu avisos de pacotes transitivos depreciados e aviso do ambiente para o script opcional de `@parcel/watcher`; os comandos de validação/exportação concluíram. Não foram feitas correções alheias ao escopo.

## Resultados efetivos

| Verificação | Resultado |
| --- | --- |
| Instalação original `npm ci` | Aprovada |
| Testes originais SDK 55 | 1 suíte, 3 testes aprovados |
| Dependências originais / Doctor | Alinhadas; 20/20 |
| SDK 56: testes / Doctor | 3 aprovados; 21/22, alerta Hermes descrito acima |
| SDK 57: testes / Doctor | 3 aprovados; 21/21 |
| SDK 58: `expo install --fix` e `--check` | Dependências alinhadas |
| SDK 58: instalação limpa `npm ci` | Aprovada após lock final |
| SDK 58: `npm ls --all` | Aprovado, sem dependências inválidas ou ausentes |
| SDK 58: testes após instalação limpa | 1 suíte, 3 testes aprovados |
| SDK 58: Expo Doctor após instalação limpa | 20/20 |
| `expo export --platform android --platform ios` | Aprovado: Android 909 módulos; iOS 912; dois bundles Hermes de aproximadamente 2,1 MB |
| Inicialização Metro com dev client | Iniciou e informou `Waiting on http://localhost:8081`; nenhum cliente conectado |
| `expo prebuild --no-install --platform all` | Aprovado para Android/iOS em cópia temporária, fora do repositório |
| Development build Android | Tentativa `expo run:android --no-install` bloqueada: Android SDK ausente e `spawn adb ENOENT` |
| Development build iOS | Não executado: ambiente Linux sem macOS/Xcode |
| `git diff --check` e inspeção do escopo | Aprovados; backend e fontes mobile idênticos à base |

Os três testes existentes verificam seleção de horário pela alternativa acessível ao gesto, composição/remoção de serviços com acompanhante e resumo com preço/status/presença. Não verificam gesto nativo de arraste nem equivalem a teste completo de agendamento. Não foram identificadas falhas preexistentes nos testes executados.

## Limitações e regressão pendente

Não há Android SDK/adb/emulador, dispositivo físico, macOS/Xcode, Docker/MySQL ou API original configurada neste ambiente. Não foi gerada uma development build executável. Não houve vinculação a conta EAS nem uso de credenciais de push. O prebuild e os bundles JavaScript não comprovam compilação nativa ou funcionamento completo.

Permanecem não executados: inicialização em dispositivo; navegação; cadastro/login e persistência após reabrir; permissões de administrador/cliente; comunicação com API real; agenda e gestos; criação/reagendamento e limite de quatro horas; status e alerta após três faltas; tratamento de erros em integração; permissões, entrega e abertura por push; inspeção visual de espaçamentos, fontes, áreas seguras, sobreposições e animações. Não se declara ausência de regressões visuais nem aprovação dessas funcionalidades. Executar esta matriz em uma nova development build SDK 58, com backend original em banco isolado, antes do aceite integral.

## Windows / PowerShell

Requisitos: Node 24 LTS, npm 11, Android Studio com SDK/Platform-Tools, emulador configurado ou aparelho com depuração USB. Configure ANDROID_HOME e PATH conforme a instalação do Android Studio. A API original deve estar rodando conforme o README, sem mudanças de backend por esta migração.

```powershell
git fetch origin
git switch chore/upgrade-expo-sdk-58
git pull --ff-only
Set-Location mobile
npm ci
# Copie somente se ainda não houver .env:
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Edite `EXPO_PUBLIC_API_URL` em `.env`: `http://10.0.2.2:4000/api/v1` no emulador Android ou `http://IP_DO_PC:4000/api/v1` no aparelho na mesma rede. Preserve as configurações originais de acesso à API. Push requer o projeto EAS e as credenciais originais configurados; não use tokens/credenciais de produção em testes.

```powershell
npx expo install --check
npx expo-doctor
npm test
npx expo export --platform android --platform ios
# Recompile e instale o cliente nativo; o development build SDK 55 não serve:
npx expo run:android
# Nas execuções seguintes:
npm start
```

Para build remota, em conta EAS autorizada e projeto vinculado: `npx eas-cli build --profile development --platform android` (ou `--platform ios`). Instale a build resultante e inicie `npm start`. Build iOS local exige macOS e Xcode compatível com SDK 58. Estes comandos de build são instruções, não resultados aprovados neste relatório.

## Referências oficiais consultadas

- https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/
- https://expo.dev/changelog/sdk-56
- https://expo.dev/changelog/sdk-57
- https://expo.dev/changelog/sdk-58
- https://docs.expo.dev/versions/v58.0.0/

A migração seguiu a recomendação incremental 55→56→57→58. A página de changelog 55 não foi recuperada pela consulta; a origem foi diagnosticada pelo pacote efetivamente instalado, testes e Doctor.
