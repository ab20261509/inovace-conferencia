# Especificação Arquitetural e Regras Mandatórias: Mecanismo de Alertas em Tempo Real & Notificações Android (Intranet On-Premise)

Este documento estabelece as diretrizes arquiteturais, o protocolo de comunicação, o ciclo de vida e os padrões nativos do **Mecanismo de Alertas em Tempo Real e Notificações do ConferCheck** para tablets, coletores e navegadores operando em **rede interna fechada (Intranet/On-Premise)**, sem dependência de serviços de nuvem externa (como Firebase/Google Cloud).

---

## 📌 1. Visão Geral e Contexto de Rede Fechada (Intranet)

Em centros de distribuição e armazéns logísticos, os coletores e tablets operam em redes Wi-Fi locais restritas (intranets industriais), frequentemente sem saída para a internet pública. Serviços push convencionais baseados em nuvem (FCM / OneSignal) tornam-se inoperantes nesse cenário.

Para garantir que operadores de empilhadeira, separadores e supervisores recebam avisos sonoros e visuais em tempo real — inclusive com a **tela apagada**, **aplicativo minimizado** ou **completamente fechado** —, o sistema utiliza uma arquitetura híbrida com **WebSocket no Backend BFF** integrado a um **Foreground Service Nativo em Java** no Android.

```mermaid
flowchart TD
    subgraph Backend ["Backend Node.js / Express (Porta 3001)"]
        WS["Servidor WebSocket (/ws-alertas)"]
        EventosReabastecimento["Eventos: Solicitação, Cobrança, Conclusão"]
        EventosReabastecimento --> Dispatcher["Distribuidor Inteligente (Perfis + Usuários)"]
        Dispatcher --> WS
    end

    subgraph Wi-Fi ["Rede Wi-Fi Interna do Armazém"]
        WS <== "Heartbeat + Eventos JSON" ==> Client
    end

    subgraph Android_App ["Dispositivo Android (Tablet / Coletor)"]
        Client{"Estado do App?"}
        
        Client -->|App Fechado / Tela Apagada| NativeService["ConferCheckForegroundService (Java/OkHttp)"]
        NativeService --> NotifFixa["Notificação Fixa Discreta (IMPORTANCE_LOW)"]
        NativeService --> AlertaNativo["Notificação Nativa (Som + Vibração + Heads-up)"]
        AlertaNativo -->|Toque| LaunchActivity["Abre MainActivity direto na rota (ex: /reabastecimento)"]
        
        Client -->|App Aberto em Primeiro Plano| WebClient["NotificacaoService.ts (JavaScript/React)"]
        WebClient --> InAppBanner["Banner Flutuante no Topo (BannerNotificacao.tsx)"]
        WebClient --> BipSintetizado["Bipe Sintetizado + Vibração Háptica"]
        WebClient --> IndicadorHeader["Indicador Minimalista no Cabeçalho (🟢 Bolinha Pulsante)"]
    end
```

---

## 🔄 2. Ciclo de Vida do Alerta nos Três Estados do Aplicativo

O mecanismo adapta seu comportamento de entrega de acordo com a situação do dispositivo:

| Estado do Dispositivo | Componente Responsável | Comportamento Sensorial e Visual | Ação ao Interagir |
| :--- | :--- | :--- | :--- |
| **1. Primeiro Plano (App aberto na tela)** | `NotificacaoService.ts` + `BannerNotificacao.tsx` | Banner animado no topo da tela com ícone, título e mensagem; bipe sonoro sintetizado suave e vibração háptica. Não interrompe nem bloqueia a operação em andamento. | Botão `[ Ver ]` navega imediatamente para o módulo correspondente. Auto-dispensa em 7s. |
| **2. Segundo Plano (Minimizado)** | `@capacitor/local-notifications` + Foreground Service | Notificação na barra de status do Android com som padrão e vibração do sistema operacional. | Tocar na notificação restaura o app e abre diretamente a tela do módulo. |
| **3. Completamente Fechado / Repouso (Doze Mode)** | `ConferCheckForegroundService.java` (Nativo) | O Foreground Service nativo mantém a conexão via `OkHttp` e `WakeLock` suave. Emite notificação nativa de alta prioridade (`IMPORTANCE_HIGH`) com som e vibração do sistema, acendendo a tela (*heads-up*). | Tocar na notificação inicia a `MainActivity` e injeta a rota desejada (`/reabastecimento`), navegando sem cliques adicionais. |
| **4. Reinicialização do Tablet (`BOOT_COMPLETED`)** | `BootReceiver.java` (Nativo) | O serviço nativo sobe automaticamente em segundo plano ao ligar o aparelho no início do turno, sem exigir que o operador abra o app manualmente. | Mantém o monitoramento ininterrupto. |

---

## 📡 3. Protocolo WebSocket (`/ws-alertas`)

O servidor WebSocket roda **na mesma porta HTTP do BFF** (padrão `3001`), evitando abertura de portas adicionais no firewall da rede do armazém.

### Mensagens do Protocolo (JSON):

1. **Boas-Vindas do Servidor (Conexão Estabelecida):**
   ```json
   {
     "type": "CONEXAO_ESTABELECIDA",
     "clientId": "f5938c83-8286-4762-8b98-e54827c6c5a6",
     "timestamp": 1795457168927
   }
   ```

2. **Autenticação do Cliente (`AUTH`):**
   Enviada pelo app (web ou nativo) após conectar:
   ```json
   {
     "type": "AUTH",
     "codusu": 1,
     "nome": "SUP",
     "perfis": ["reabastecimento", "reabastecimento_confirmar", "gerenciar_acessos", "admin", "supervisor"]
   }
   ```

3. **Confirmação de Autenticação (`AUTH_OK`):**
   ```json
   {
     "type": "AUTH_OK",
     "clientId": "f5938c83-8286-4762-8b98-e54827c6c5a6",
     "codusu": 1,
     "nome": "SUP"
   }
   ```

4. **Heartbeat (Manutenção de Conexão Ativa):**
   - Cliente envia a cada 20s: `{"type": "PING"}`
   - Servidor responde: `{"type": "PONG", "timestamp": 1795457180000}`
   - O servidor verifica conexões mortas a cada 25s, liberando recursos inativos.

5. **Disparo de Alerta Operacional (`ALERTA`):**
   ```json
   {
     "type": "ALERTA",
     "alerta": {
       "id": "uuid-v4",
       "modulo": "REABASTECIMENTO",
       "subtipo": "SOLICITACAO_CRIADA",
       "titulo": "🚜 Nova Solicitação de Pulmão (Carga #41205)",
       "mensagem": "2 produto(s) solicitado(s) por antony. Picking aguardando reposição.",
       "prioridade": "ALTA",
       "dados": {
         "separacaoId": "sep-123",
         "ordemCarga": 41205,
         "totalTarefas": 2,
         "solicitadoPor": "antony"
       },
       "criadoEm": "2026-11-23T15:00:00.000Z"
     },
     "isReplay": false
   }
   ```

---

## 🎯 4. Regras de Roteamento e Destinatários

Para garantir que os operadores certos sejam avisados sem poluição desnecessária:

1. **Supervisores e Administradores (Recepção Garantida):**
   - Usuários com `gerenciar_acessos: true`, perfil `admin`, `supervisor` ou cadastrados em `ADMINS_PADRAO` (`SUP`, `ANTONY`, `ANTONY.B`) **sempre recebem todos os alertas operacionais** de qualquer módulo.

2. **Match Flexível por Módulo/Perfil:**
   - Usuários com qualquer permissão ligada a reabastecimento (`reabastecimento`, `reabastecimento_confirmar`, `reabastecimento_cancelar`, `reabastecimento_finalizar_falta`) recebem os alertas do módulo `REABASTECIMENTO`.
   - Usuários com permissões de separação (`separacao`, `separacao_bipar`, etc.) recebem alertas de picking reabastecido.

3. **Direcionamento por Operador (`CODUSU`):**
   - Quando um alerta for atribuído a um operador específico (ex: tarefa assumida), apenas o operador designado e os supervisores recebem o aviso.

4. **Lembrete e Cobrança de Solicitações Recorrentes:**
   - Quando um separador clica em `Solicitar Reabastecimento` e a carga já possui tarefas ativas em andamento, o sistema **não descarta o clique**: emite o alerta `⏰ Cobrança de Reabastecimento (Carga #X)` reforçando para a equipe de empilhadeira a urgência da carga retida.

5. **Replay Inteligente pós-Sombra de Wi-Fi:**
   - O servidor mantém uma fila circular em memória com os últimos **50 alertas** (válidos por até 2 horas). Quando um coletor transita por um corredor sem sinal e reconecta ao Wi-Fi, o servidor reenvia automaticamente os alertas pertinentes pendentes (`isReplay: true`).

---

## 📱 5. Estrutura e Classes Nativas Android

O aplicativo Android do ConferCheck (`com.sankhya.confercheck`) conta com a seguinte arquitetura nativa:

```
frontend/android/app/src/main/
├── AndroidManifest.xml (Permissões de Foreground Service, Boot, WakeLock e Notificações)
└── java/com/sankhya/confercheck/
    ├── MainActivity.java (Tratamento de rota de notificação e permissões em runtime)
    ├── services/
    │   └── ConferCheckForegroundService.java (Serviço nativo com OkHttp WebSocket)
    ├── receivers/
    │   └── BootReceiver.java (Inicialização automática pós-reinicialização)
    └── plugins/
        └── ConferCheckNativeBridgePlugin.java (Ponte Capacitor para SharedPreferences)
```

### Detalhes dos Componentes:

- **`ConferCheckForegroundService.java`:**
  - Registrado com `android:foregroundServiceType="dataSync"`.
  - Exibe a notificação fixa obrigatória pelo Android no canal `confercheck_service_channel` com `IMPORTANCE_LOW` (discreta e silenciosa).
  - Mantém o cliente `okhttp3.WebSocket` conectado com ping a cada 20s.
  - Constrói o `NotificationCompat.Builder` no canal `confercheck_alertas` (`IMPORTANCE_HIGH`) com som e padrão de vibração `[0, 300, 200, 300]`.
  - Configura `PendingIntent` com extra `extra_rota = "/reabastecimento"`.

- **`BootReceiver.java`:**
  - Ouve `Intent.ACTION_BOOT_COMPLETED` e inicia o `ConferCheckForegroundService` caso o servidor já esteja configurado em `SharedPreferences`.

- **`ConferCheckNativeBridgePlugin.java`:**
  - Plugin Capacitor exposto ao JavaScript como `ConferCheckNativeBridge`.
  - Método `sincronizarConfiguracao({ serverUrl, codUsu, nomeUsu, perfis })`: salva os dados do operador no `SharedPreferences` nativo e inicia o serviço.

- **`MainActivity.java`:**
  - Trata `verificarRotaIntent(intent)`: ao ser aberta pelo clique da notificação nativa, aguarda a WebView carregar e executa:
    ```javascript
    window.history.pushState({}, '', rota);
    window.dispatchEvent(new PopStateEvent('popstate'));
    ```
    navegando diretamente para a tela da tarefa.

---

## 🎨 6. Padrão Visual e Sensorial da Interface

### Banner Flutuante In-App (`BannerNotificacao.tsx` & `.css`):
- Fixado no topo da tela (`top: 14px; left: 14px; right: 14px; z-index: 999999`).
- Fundo escuro elegante (`#0f172a`), cantos arredondados (`16px`), borda suave em destaque laranja (`#f97316`) e sombra profunda.
- Ícone do módulo (`🚜` para Reabastecimento, `📦` para Separação, `📋` para Conferência, `📍` para Endereçamento).
- Botão `[ Ver ]` com cor primária laranja e botão `✕` para dispensar.

### Indicador de Conexão no Cabeçalho (`IndicadorConexaoAlertas`):
- Integrado ao componente global `AppHeader.tsx`.
- **Padrão Estritamente Minimalista (Sem Textos):** Exibe exclusivamente uma pílula compacta de 24x24px com um ponto central de 9x9px dotado de animação pulsante sutil (`pulse-dot`). Os textos estáticos como `"Alertas OK"` foram totalmente removidos para preservar espaço no cabeçalho em telas menores de coletores.
- **Estados Visuais:**
  - 🟢 **Verde Pulsante (`#10b981`)**: Conectado e monitorando alertas em tempo real.
  - 🟡 **Amarelo Pulsante (`#f59e0b`)**: Em processo de reconexão automática com o servidor.
  - 🔴 **Vermelho / Cinza (`#ef4444`)**: Desconectado / servidor indisponível.
- **Acessibilidade:** Tooltip descritivo acessível via atributo `title` ao passar o mouse ou segurar o toque sobre o indicador.

---

## 📱 7. Particularidades do Android 10 (API 29) e Dispositivos Samsung Galaxy Tab

Em ambientes operacionais com tablets industriais ou comerciais rodando **Android 10 (API 29)**, como o Samsung Galaxy Tab A, aplicam-se regras técnicas específicas para garantir que o serviço de segundo plano não seja suspenso pelo sistema:

### 1. Ausência de Permissão de Runtime para Notificações:
- A caixa de diálogo nativa de permissão de notificação (`Manifest.permission.POST_NOTIFICATIONS`) **foi criada apenas no Android 13 (API 33)**.
- No Android 10, as notificações do aplicativo são concedidas automaticamente no momento da instalação.
- A `MainActivity.java` monitora o status via `NotificationManagerCompat.from(this).areNotificationsEnabled()`. Caso as notificações tenham sido desativadas pelo operador no sistema, o app direciona automaticamente para `Settings.ACTION_APP_NOTIFICATION_SETTINGS`.

### 2. Isenção Obrigatória de Otimização de Bateria (Samsung Doze Mode):
- O subsistema de gerenciamento de bateria da Samsung ("Device Care" / Modo Doze) coloca processos em segundo plano em suspensão profunda, cortando a transmissão de pacotes dos sockets Wi-Fi com a tela apagada.
- Para evitar a suspensão do WebSocket nativo, a `MainActivity.java` solicita proativamente a dispensa de otimização de energia via `Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, com permissão declarada no `AndroidManifest.xml`.

### 3. Chamada `startForeground` com Tipo de Serviço (API 29+):
- No Android 10 e superiores, a chamada `startForeground` deve receber o tipo explicitamente quando declarado no manifesto:
  ```java
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
  } else {
      startForeground(SERVICE_NOTIFICATION_ID, notification);
  }
  ```

### 4. Inicialização Imediata no `onStart()` da `MainActivity`:
- O `ConferCheckForegroundService` é acionado logo no `onStart()` da `MainActivity.java`, garantindo a prontidão do serviço em segundo plano mesmo antes do carregamento da tela de login na WebView.

### 5. Sincronização Dinâmica do IP do Servidor na Tela de Login:
- Ao configurar e salvar o IP do servidor no modal da tela de Login (`Login.tsx`), o frontend dispara imediatamente `NativeBridge.sincronizarConfiguracao()`, alimentando o `SharedPreferences` nativo (`KEY_SERVER_URL`) antes mesmo do login do usuário.
- O fallback para `https://localhost` foi estritamente neutralizado no Capacitor Android, impedindo que o coletor tente conectar o WebSocket na porta 3001 do próprio aparelho móvel.

---

## 📊 8. Rotina de Acompanhamento de Operações em Andamento (Live Notifications / Torre de Controle)

A rotina de **Live Notifications** permite que gestores (administradores, supervisores e operadores com permissão `monitorar_operacoes_ativas`) acompanhem em tempo real o ritmo de conferência física e separação de cargas em andamento no centro de distribuição, tanto no aplicativo Android (notificações contínuas na cortina com barra de progresso nativa e cronômetro ao vivo) quanto no Desktop Web (painel retrátil estilo Torre de Controle).

```mermaid
flowchart TD
    subgraph Operacao ["Chão de Fábrica / Operador"]
        Sep["Separação de Cargas (Vendas)"]
        Ent["Conferência de Entrada (Recebimento)"]
        Sai["Conferência de Saída (Expedição)"]
    end

    subgraph Backend ["Backend BFF (Node.js/TypeScript)"]
        UseCases["Use Cases (Iniciar / Bipar / Finalizar)"]
        LiveOps["LiveOperationsService.ts\n• Métricas de Ritmo (itens/min)\n• Estimativa de Término\n• Memória Operacional"]
        WSServer["WebSocketService.ts\n• broadcastParaGestores()"]
        
        UseCases --> LiveOps
        LiveOps --> WSServer
    end

    subgraph DispositivosGestores ["Dispositivos dos Gestores"]
        WSServer -->|OPERACAO_INICIADA / PROGRESSO / CONCLUIDA| Android["Tablet / Coletor Android (Nativo)"]
        WSServer -->|LISTA_OPERACOES_ATIVAS no Login| Android
        WSServer -->|Eventos WebSocket| Desktop["Desktop Web (Navegador)"]
        
        Android --> NotifAndroid["Notificação Padrão Android\n• setProgress (Barra Nativa)\n• setUsesChronometer (Tempo Vivo)\n• BigTextStyle (Nome Operador Completo)"]
        Desktop --> TorreControle["Torre de Controle (AppHeader)\n• Botão [ 📊 Operações (X) ]\n• Drawer com Steps Segmentados"]
    end

    Sep --> UseCases
    Ent --> UseCases
    Sai --> UseCases
```

---

### 8.1 Gatilhos Integrados nos Casos de Uso

A rotina é acionada automaticamente nos três módulos operacionais centrais:

1. **Separação de Cargas (`modulo: 'SEPARACAO'`):**
   - **Início:** [`IniciarSeparacaoUseCase.ts`](file:///c:/Users/inovace/Documents/Sankhya/backend/src/application/use-cases/separacao/IniciarSeparacaoUseCase.ts) registra a carga (`Carga #12345`), o operador logado e o volume total de itens a separar.
   - **Progresso:** [`RegistrarBipagemSeparacaoUseCase.ts`](file:///c:/Users/inovace/Documents/Sankhya/backend/src/application/use-cases/separacao/RegistrarBipagemSeparacaoUseCase.ts) atualiza o contador de itens a cada bipe confirmado.
   - **Conclusão:** [`FinalizarSeparacaoUseCase.ts`](file:///c:/Users/inovace/Documents/Sankhya/backend/src/application/use-cases/separacao/FinalizarSeparacaoUseCase.ts) encerra a carga como `CONCLUIDA`, calculando o tempo total despendido.

2. **Conferência de Entrada (`modulo: 'CONFERENCIA'`):**
   - **Início:** [`IniciarConferenciaEntradaUseCase.ts`](file:///c:/Users/inovace/Documents/Sankhya/backend/src/application/use-cases/recebimento/IniciarConferenciaEntradaUseCase.ts) dispara no início do nível (N1, N2 cego ou N3 reconferência) com documento `Nota #XXXXX`.
   - **Progresso:** [`RegistrarBipagemEntradaUseCase.ts`](file:///c:/Users/inovace/Documents/Sankhya/backend/src/application/use-cases/recebimento/RegistrarBipagemEntradaUseCase.ts) avança o progresso dos volumes aferidos fisicamente.
   - **Conclusão:** [`FinalizarNivelEntradaUseCase.ts`](file:///c:/Users/inovace/Documents/Sankhya/backend/src/application/use-cases/recebimento/FinalizarNivelEntradaUseCase.ts) finaliza o nível com sucesso.

3. **Conferência de Saída (`modulo: 'SAIDA'`):**
   - **Início:** [`IniciarConferenciaUseCase.ts`](file:///c:/Users/inovace/Documents/Sankhya/backend/src/application/use-cases/conferencias/ciclo-vida/IniciarConferenciaUseCase.ts) inicializa o acompanhamento da expedição (`Conferência #XXXXX`).
   - **Progresso:** [`SalvarItemConferidoUseCase.ts`](file:///c:/Users/inovace/Documents/Sankhya/backend/src/application/use-cases/conferencias/operacao/SalvarItemConferidoUseCase.ts) sincroniza cada produto bipado.
   - **Conclusão:** [`FinalizarConferenciaUseCase.ts`](file:///c:/Users/inovace/Documents/Sankhya/backend/src/application/use-cases/conferencias/ciclo-vida/FinalizarConferenciaUseCase.ts) marca 100% dos volumes conferidos.

---

### 8.2 Métricas em Tempo Real e Payload JSON

O serviço [`LiveOperationsService.ts`](file:///c:/Users/inovace/Documents/Sankhya/backend/src/infrastructure/websocket/LiveOperationsService.ts) calcula e propaga a seguinte estrutura:

```typescript
export interface OperacaoAtiva {
  id: string;                       // Identificador único (ex: 'separacao-12345')
  modulo: 'SEPARACAO' | 'CONFERENCIA' | 'SAIDA';
  documento: string;                // Ex: 'Carga #12345' ou 'Nota #98765'
  operador: string;                 // Nome legível do operador atual (ex: 'MARCOS')
  iniciadoPor?: string;             // Operador original caso outro usuário assuma (ex: 'CARLOS')
  codusu?: number;                  // Código do usuário no ERP
  totalItens: number;               // Total físico esperado
  itensBipados: number;             // Quantidade já aferida
  percentual: number;               // 0 a 100%
  iniciadoEm: string;               // Timestamp ISO (UTC)
  atualizadoEm: string;             // Timestamp ISO da última alteração
  ultimoInicioEm?: string;          // Timestamp do último intervalo ativo
  pausadoEm?: string;               // Timestamp em que foi pausada
  tempoAcumuladoMs?: number;        // Tempo ativo acumulado em milissegundos
  tempoDecorridoMin: number;        // Minutos ativos decorridos
  ritmoItensPorMin: number;         // Velocidade média calculada (itens/minuto)
  previsaoTermino?: string;         // Estimativa no formato 'HH:mm'
  status: 'EM_ANDAMENTO' | 'PAUSADA' | 'CONCLUIDA' | 'CANCELADA';
}
```

- **Ritmo (`ritmoItensPorMin`):** `itensBipados / max(1, tempoDecorridoMin)`.
- **Previsão (`previsaoTermino`):** `agora + ((totalItens - itensBipados) / ritmo)`. Se o ritmo for 0 ou a conferência estiver concluída, o campo é omitido.

---

### 8.3 Roteamento e Controle de Acessos (`monitorar_operacoes_ativas`)

- **Público-Alvo:** As mensagens de operações ativas são transmitidas **estritamente para gestores**:
  - Usuários cadastrados como Administradores (`ADMINS_PADRAO`: `SUP`, `ANTONY`, `ANTONY.B`);
  - Usuários com perfil `admin` ou `supervisor`;
  - Usuários com a permissão individual `gerenciar_acessos` ou `monitorar_operacoes_ativas`.
- **Sincronização no Login e Reconexão:** Ao autenticar ou reconectar, o cliente recebe o evento `LISTA_OPERACOES_ATIVAS` contendo todas as operações ativas em memória, garantindo visualização imediata mesmo se o gestor abrir o app após o início dos trabalhos.

---

### 8.4 Padrão Nativo Android (`NotificationCompat.Builder`)

Para máxima compatibilidade com todas as versões do Android (incluindo Android 10 One UI da Samsung) e estabilidade contra rejeição de layouts remotos, a rotina adota o **layout nativo padrão do Android**:

```java
// Canal Dedicado: confercheck_live_ops_v2 (IMPORTANCE_HIGH, VISIBILITY_PUBLIC, Silencioso nos bipes)
NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_LIVE_OPS_ID)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle(iconeModulo + " " + documento + " • " + percentual + "%")
        .setContentText("👤 " + operador + " • " + itensBipados + "/" + totalItens + " itens")
        .setSubText(!previsaoTermino.isEmpty() ? "Est: ~" + previsaoTermino : null)
        .setStyle(new NotificationCompat.BigTextStyle()
                .bigText("👤 Operador: " + operador + "\n"
                        + "📦 Progresso: " + itensBipados + " de " + totalItens + " itens (" + percentual + "%)\n"
                        + (ritmoItensPorMin > 0 ? "⚡ Ritmo: " + ritmoItensPorMin + " itens/min\n" : "")
                        + (!previsaoTermino.isEmpty() ? "🎯 Previsão: ~" + previsaoTermino + "\n" : "")
                        + "🕒 Início: " + horaInicioStr + " (" + tempoDecorridoMin + " min atrás)"))
        .setProgress(Math.max(1, totalItens), itensBipados, false)
        .setWhen(horaInicioEpoch)
        .setShowWhen(true)
        .setUsesChronometer(true)
        .setOngoing(true)
        .setOnlyAlertOnce(!isInicio)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setContentIntent(pendingIntent);
```

#### Destaques do Comportamento no Android:
1. **Barra de Progresso Oficial:** `setProgress(...)` renderiza a barra horizontal nativa do Android logo abaixo do texto.
2. **Cronômetro ao Vivo:** `setUsesChronometer(true)` faz o Android incrementar os minutos e segundos dinamicamente no cabeçalho sem consumir bateria nem disparar novas mensagens de rede.
3. **Legibilidade do Conferente:** O `BigTextStyle` garante que o nome do operador nunca seja truncado, mesmo em aparelhos com fontes grandes ou telas compactas. Caso outro usuário assuma a conferência, exibe `👤 Operador: Marcos (Iniciado por: Carlos)`.
4. **Pausa Automática Inteligente (Saída, Tela Apagada, Fechamento ou Ociosidade):**
   - Ao clicar em "Voltar", trocar de rota, bloquear/apagar a tela, minimizar o app (`visibilitychange` ➔ `hidden`), fechar a aba/app (`pagehide` / `beforeunload` com `fetch keepalive: true`) ou ficar **5 minutos sem nenhum bipe** (`TIMEOUT_OCIOSIDADE_MS` no `LiveOperationsService.ts`), a operação entra automaticamente em `PAUSADA` e a notificação é **imediatamente removida da cortina do Android** (`NotificationManager.cancel`).
5. **Retomada Precisa e Troca de Usuário (`tempoAtivoTotalMs`):**
   - Ao desbloquear a tela / voltar para primeiro plano (`visibilitychange` ➔ `visible`), reabrir a conferência ou registrar novo bipe, a operação retoma automaticamente (`RETOMAR_OPERACAO` / `OPERACAO_PROGRESSO`).
   - O cronômetro nativo do Android utiliza `System.currentTimeMillis() - tempoAtivoTotalMs` como base (`setWhen`), descontando integralmente todo o período em que esteve pausada. Operações pausadas são preservadas em memória por até 12h (turno completo).
6. **Sem Poluição Sonora:** Bipes intermediários mantêm `setOnlyAlertOnce(true)`, atualizando o progresso silenciosamente. Apenas o início e a conclusão emitem alerta sonoro suave.
7. **Ação de Toque Direto:** Tocar na notificação abre a `MainActivity` navegando diretamente para a rota daquele módulo (`/separacao`, `/recebimento/gestao` ou `/conferencias`).
8. **Conclusão:** Ao finalizar, emite `✅ Concluída!`, atualiza para 100%, desativa `setOngoing` e programa a remoção automática da notificação após 30 segundos.

---

### 8.5 Torre de Controle no Desktop Web (`AppHeader.tsx`)

No navegador desktop, a rotina é representada pelo componente [`PainelOperacoesAtivas.tsx`](file:///c:/Users/inovace/Documents/Sankhya/frontend/src/presentation/components/PainelOperacoesAtivas/PainelOperacoesAtivas.tsx):

1. **Botão de Acesso Rápido:** No cabeçalho global, exibe `[ 📊 Operações (X) ]` com badge pulsante indicando quantas conferências estão ativas ou pausadas simultaneamente no CD.
2. **Gaveta Retrátil (Popover):** Lista cards individuais com barra de progresso segmentada (estilo delivery), dados do operador, tempo decorrido, ritmo e previsão.
3. **Card Pausado:** Quando a operação é interrompida, o card é mantido com badge destacado **`⏸️ Pausada`** (fundo âmbar) e botão **`[ Retomar ➔ ]`**, permitindo que o gestor saiba exatamente quais ordens foram pausadas no chão de fábrica.
4. **Navegação Imediata:** Cada card possui botão direto que leva o supervisor instantaneamente para a tela de monitoramento da operação.

---

## 🛠️ 9. Guia de Extensão para Novas Ondas

Para disparar alertas a partir de novos módulos do sistema, utilize a instância do singleton `getWebSocketService()` no backend:

```typescript
import { getWebSocketService } from '../../../infrastructure/websocket/WebSocketService.js';

// Exemplo: Disparo no módulo de Separação de Cargas
getWebSocketService().emitirAlerta(
  {
    modulo: 'SEPARACAO',
    subtipo: 'CORTE_CONFIRMADO',
    titulo: `✂️ Corte Confirmado (Carga #${ordemCarga})`,
    mensagem: `Item ${codprod} cortado definitivamente por ${supervisor}. Separação liberada.`,
    prioridade: 'ALTA',
    dados: { ordemCarga, codprod },
  },
  {
    perfis: ['separador', 'separacao', 'admin', 'supervisor'],
    // codusu: 123 // Opcional: direcionar para operador específico
  }
);
```

---

## 🚨 10. Solução de Problemas (Troubleshooting)

1. **Alerta não toca com app aberto:**
   - Verifique se o indicador no cabeçalho está com a bolinha verde pulsante (`🟢`). Se estiver amarelo ou cinza/vermelho, confirme se o backend está ativo na porta `3001` e se a URL do servidor está configurada com o IP da rede local no app.
2. **Alerta não chega no Android com app fechado:**
   - No Android 13+, confirme a concessão da permissão de notificações em tempo de execução (`POST_NOTIFICATIONS`).
   - No Android 10/11/12 (ex: Samsung Galaxy Tab), confirme se o diálogo de isenção de otimização de bateria foi aceito (`Não otimizar`).
   - Verifique se a notificação fixa *"ConferCheck Operação — Monitorando alertas"* está visível na cortina de notificações. Se não estiver, abra o aplicativo para inicializar o serviço nativo.
3. **Dispositivo não autoriza depuração USB via ADB:**
   - No tablet, acerte a data/hora e reconecte o cabo USB, marcando *"Sempre permitir a partir deste computador"* no popup de autorização RSA.
