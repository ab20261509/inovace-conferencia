# Especificação Arquitetural e Operacional: Distribuição e Atualização In-App do Aplicativo Android (ConferCheck)

> **Status da Diretriz:** MANDATÓRIA (Regra 10)  
> **Escopo:** Frontend Web (Painel de Gestão), App Android Nativo (Capacitor/Java) e Backend BFF (Node.js/libSQL)  
> **Ambiente:** 100% On-Premise / Intranet Fechada (sem dependência de nuvem externa ou Google Play Store)

---

## 📑 Sumário Executivo
Este documento estabelece o padrão oficial de governança, arquitetura técnica e fluxo operacional para a distribuição e atualização contínua do aplicativo Android (`com.sankhya.confercheck`) nos coletores de dados e tablets de armazém.

---

## 🚨 Regras Mandatórias Absolutas (Para Desenvolvedores e Agentes)

1. **A Versão Reside no Binário Compilado (`versionCode`), NUNCA Apenas no Nome do Arquivo:**
   - O Package Manager do sistema operacional Android compara exclusivamente o inteiro numérico `versionCode` carimbado dentro do arquivo `.apk` no momento da compilação pelo Gradle (`pInfo.getLongVersionCode()`).
   - **PROIBIDO** renomear um arquivo APK achando que isso altera a versão interna dele. Se o binário tiver `versionCode: 2`, o Android registrará versão 2, independentemente do nome do arquivo.
2. **Compilação de Novos APKs Automatizada pelo Servidor:**
   - O servidor BFF disponibiliza a rotina de compilação automatizada via Gradle Wrapper em [`ApkBuildService.ts`](../../backend/src/infrastructure/services/ApkBuildService.ts), atualizando o `build.gradle` antes de compilar.
3. **Isolamento de Alertas e Blindagem Contra Loops de Reconexão:**
   - Alertas do subtipo `VERSAO_APP_ATUALIZADA` **NUNCA** devem ser armazenados no histórico de replay do WebSocket (`WebSocketService.ts`).
   - O serviço nativo em segundo plano ([`ConferCheckForegroundService.java`](../../frontend/android/app/src/main/java/com/sankhya/confercheck/services/ConferCheckForegroundService.java)) valida se o aparelho já possui o `versionCode` igual ou superior ao remoto antes de emitir qualquer aviso, cancelando imediatamente a notificação da cortina (`NOTIF_ID_ATUALIZACAO_APP = 99999`).
4. **Comportamento Retrátil por Padrão no Painel Web:**
   - A seção de atualização do app na tela de Parâmetros mantém o padrão minimalista dos outros cards, permanecendo **oculta por padrão** e expandindo somente ao clicar em `[ ℹ️ Ver detalhes e instruções ▼ ]`.

---

## 👨‍💼 1. Guia Operacional Passo a Passo (Para Gestores e Administradores)

### 1.1. Onde Localizar a Rotina no Painel
1. No menu lateral, acesse **Gestão de Acessos** (requer perfil `admin`, `supervisor` ou permissão `gerenciar_acessos`).
2. Clique na aba superior **Parâmetros Globais do Sistema**.
3. Localize o card **📱 Atualização do Aplicativo Android**.

### 1.2. Como Expandir e Recolher o Painel
- Por padrão, o card fica recolhido para manter a tela limpa.
- Clique no botão **`[ ℹ️ Ver detalhes e instruções ▼ ]`** para expandir a área de trabalho completa (botões de compilação, importação e tabela de APKs disponíveis).
- Para recolher novamente, clique em **`[ ▲ Ocultar detalhes da rotina ]`**.

### 1.3. Como Gerar um Novo APK em 1 Clique (Recomendado)
1. Com o painel expandido, clique no botão verde **`🔨 Compilar Novo APK no Servidor`**.
2. Um modal será exibido sugerindo automaticamente o próximo código e nome (ex: `versionCode: 5`, `versionName: 2.4`).
3. Clique em **`🚀 Iniciar Compilação no Servidor`**.
4. Acompanhe o progresso em 4 etapas visuais automáticas (~40 segundos):
   - ⚡ **Etapa 1:** Compilação do frontend web de produção (`npm run build`).
   - ⚡ **Etapa 2:** Sincronização dos assets com o projeto Android (`npx cap sync android`).
   - ⚡ **Etapa 3:** Gravação da nova versão no `build.gradle` e compilação do APK pelo Gradle Wrapper (`gradlew assembleDebug`).
   - ⚡ **Etapa 4:** Cópia e disponibilização do binário padronizado na pasta do servidor (`confercheck-v{versaoNome}-b{versaoCodigo}.apk`).
5. Ao concluir, o novo APK aparece automaticamente na tabela de arquivos.

### 1.4. Como Liberar a Nova Versão para os Coletores
1. Na tabela de arquivos, localize a linha da versão que deseja distribuir.
2. Certifique-se de que a caixa **`☑️ Sim (Bloqueia)`** está marcada caso a atualização deva impedir o operador de trabalhar sem atualizar.
3. Clique no botão **`🚀 Ativar e Liberar`**.
4. **Instantaneamente**, todos os coletores e tablets conectados receberão o sinal via rede local e exibirão o diálogo de atualização na tela.

### 1.5. Como Baixar o Arquivo APK para o Computador
- Na coluna **Ação** de qualquer arquivo da tabela, clique no botão compacto **`[ ⬇️ ]`**.
- O navegador iniciará o download direto do binário `.apk` físico.

### 1.6. Pausar Distribuição Temporariamente
- Para interromper avisos de atualização nos coletores sem excluir o arquivo, clique em **`⏸️ Pausar Distribuição`** no banner superior da tabela ou no botão vermelho do cabeçalho do card.

---

## 📱 2. Experiência e Ciclo de Vida no Coletor Android

### 2.1. Como o Dispositivo Detecta Atualizações
O coletor Android monitora novas versões através de 3 gatilhos complementares em [`VerificadorAtualizacaoApp.tsx`](../../frontend/src/presentation/components/ModalAtualizacaoApp/VerificadorAtualizacaoApp.tsx):
1. **Na Inicialização do App:** Checagem imediata via API `/api/app-version/latest` comparando `remota.versaoCodigo > local.versionCode`.
2. **Ao Voltar ao Foco:** Quando o operador destrava a tela do coletor ou alterna de aplicativo (`visibilitychange` e `focus`).
3. **Em Tempo Real via WebSocket:** No exato milissegundo em que o gestor clica em *Ativar e Liberar*, o servidor emite o evento `confercheck:versao_atualizada`, disparando o modal na tela do operador sem recarregar a página.

### 2.2. Modal de Atualização In-App ([`ModalAtualizacaoApp.tsx`](../../frontend/src/presentation/components/ModalAtualizacaoApp/ModalAtualizacaoApp.tsx))
- **Comparativo Claro:** Exibe `Sua Versão Atual: vX.X (Código A) ➔ Nova Versão Disponível: vY.Y (Código B)`.
- **Bloqueio Mandatório:** Se configurada como obrigatória, oculta o botão de fechar, impedindo a navegação em módulos de conferência/separação até que o coletor seja atualizado.
- **Download In-App com Barra de Progresso:**
  O download é processado via stream binário em background pelo plugin nativo Java ([`ConferCheckNativeBridgePlugin.java`](../../frontend/android/app/src/main/java/com/sankhya/confercheck/plugins/ConferCheckNativeBridgePlugin.java)) utilizando `OkHttpClient`, emitindo eventos de progresso percentual (`downloadProgresso`).
- **Instalação Nativa Transparente:**
  Ao atingir 100%, o plugin aciona o `FileProvider` do Android e dispara uma `Intent` do tipo `ACTION_VIEW` com MIME `application/vnd.android.package-archive`, abrindo a tela de atualização do Android preservando o login e todos os dados locais do operador.

---

## 🏗️ 3. Arquitetura Técnica e Implementação

### 3.1. Estrutura do Banco de Dados Local (`confercheck.db`)
Tabela gerenciada via libSQL / Turso em [`schema.ts`](../../backend/src/infrastructure/database/schema.ts):
```sql
CREATE TABLE IF NOT EXISTS app_version_config (
  id TEXT PRIMARY KEY,               -- 'latest'
  versao_nome TEXT NOT NULL,         -- Ex: '2.4'
  versao_codigo INTEGER NOT NULL,    -- Ex: 5
  url_download TEXT NOT NULL,        -- Ex: '/api/app-version/download/confercheck-v2.4-b5.apk'
  obrigatoria INTEGER NOT NULL,      -- 1 = Bloqueia uso, 0 = Opcional
  liberada INTEGER NOT NULL,         -- 1 = Distribuindo, 0 = Pausada
  notas TEXT,                        -- O que há de novo / Notas da versão
  atualizado_em TEXT NOT NULL,       -- ISO Timestamp
  atualizado_por TEXT NOT NULL       -- Nome do gestor que liberou
);
```

### 3.2. Endpoints do BFF (`index.ts`)
| Método | Endpoint | Proteção | Descrição |
|---|---|---|---|
| `GET` | `/api/app-version/latest` | Pública | Retorna a configuração vigente para os coletores compararem. |
| `GET` | `/api/app-version/download/:nomeArquivo` | Pública | Stream de download do binário `.apk` físico. |
| `PUT` | `/api/app-version` | Auth (Admin) | Atualiza a versão vigente e emite alerta WebSocket em tempo real. |
| `GET` | `/api/app-version/arquivos` | Auth (Admin) | Lista todos os APKs importados na pasta com tamanho, data e versão detectada. |
| `POST` | `/api/app-version/compilar` | Auth (Admin) | Dispara o pipeline de build Gradle assíncrono. |
| `GET` | `/api/app-version/compilar/status` | Auth (Admin) | Retorna o status e a etapa da compilação em andamento. |
| `DELETE` | `/api/app-version/arquivos/:nomeArquivo` | Auth (Admin) | Exclui um arquivo `.apk` antigo do servidor. |

### 3.3. Prevenção de Loops e Mecanismo de Alertas ([`WebSocketService.ts`](../../backend/src/infrastructure/websocket/WebSocketService.ts))
- **Regra do Replay:** Apenas alertas operacionais físicos (separação, reabastecimento) são mantidos em `historicoAlertas`. Alertas de versão (`VERSAO_APP_ATUALIZADA`) **NUNCA** entram no histórico de reconexão.
- **Cancelamento Automático de Notificações:**
  - ID Fixo: `NOTIF_ID_ATUALIZACAO_APP = 99999`.
  - Ao inicializar o app ou restabelecer conexão, o `ConferCheckForegroundService.java` e a `MainActivity.java` chamam `notificationManager.cancel(99999)` caso o aparelho já esteja na versão correta, garantindo que notificações pendentes não fiquem presas na cortina do Android.

---

## 🧪 4. Checklist de Verificação e Homologação

Ao realizar qualquer alteração neste módulo:
- [ ] Executar `npm run build` na pasta `backend` (**exit code 0**).
- [ ] Executar `npm run build` na pasta `frontend` (**exit code 0**).
- [ ] Validar compilação Android: `cd frontend/android && ./gradlew compileDebugSources` (**BUILD SUCCESSFUL**).
- [ ] Confirmar que o card de atualização na tela de Parâmetros inicia recolhido.
- [ ] Validar que o botão `[ ⬇️ ]` inicia o download do arquivo `.apk` correto no computador.
- [ ] Validar que o clique em `🚀 Ativar e Liberar` atualiza o coletor sem loops de notificação.
