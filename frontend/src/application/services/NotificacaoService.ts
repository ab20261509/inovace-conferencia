import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { getServerBaseUrl } from '../../infrastructure/api/httpClient';

interface NativeBridgePlugin {
  sincronizarConfiguracao(options: {
    serverUrl: string;
    codUsu: number;
    nomeUsu: string;
    perfis: string[];
  }): Promise<{ sucesso: boolean }>;
  notificarOperacaoAtiva(options: {
    operacao: OperacaoAtiva;
    isConclusao?: boolean;
    isInicio?: boolean;
  }): Promise<{ sucesso: boolean }>;
  pausarNotificacaoOperacao(options: { id: string }): Promise<{ sucesso: boolean }>;
}

const NativeBridge = registerPlugin<NativeBridgePlugin>('ConferCheckNativeBridge');

export interface AlertaOperacional {
  id: string;
  modulo: 'REABASTECIMENTO' | 'SEPARACAO' | 'CONFERENCIA' | 'ENDERECAMENTO' | 'SISTEMA';
  subtipo: string;
  titulo: string;
  mensagem: string;
  prioridade?: 'NORMAL' | 'ALTA';
  dados?: Record<string, any>;
  criadoEm: string;
}

export interface OperacaoAtiva {
  id: string;
  modulo: 'SEPARACAO' | 'CONFERENCIA' | 'SAIDA';
  documento: string;
  operador: string;
  iniciadoPor?: string;
  codusu?: number;
  totalItens: number;
  itensBipados: number;
  percentual: number;
  iniciadoEm: string;
  atualizadoEm: string;
  tempoAcumuladoMs?: number;
  tempoAtivoTotalMs?: number;
  tempoDecorridoMin: number;
  ritmoItensPorMin: number;
  previsaoTermino?: string;
  status: 'EM_ANDAMENTO' | 'PAUSADA' | 'CONCLUIDA' | 'CANCELADA';
}

export type StatusConexaoListener = (conectado: boolean, reconectando: boolean) => void;
export type AlertaListener = (alerta: AlertaOperacional) => void;
export type OperacoesAtivasListener = (operacoes: OperacaoAtiva[]) => void;

class NotificacaoService {
  private static instance: NotificacaoService;
  private ws: WebSocket | null = null;
  private statusListeners: Set<StatusConexaoListener> = new Set();
  private alertaListeners: Set<AlertaListener> = new Set();
  private operacoesAtivas: Map<string, OperacaoAtiva> = new Map();
  private operacoesListeners: Set<OperacoesAtivasListener> = new Set();
  private canalCriado = false;
  private heartbeatTimer: any = null;
  private reconexaoTimer: any = null;
  private tentativasReconexao = 0;
  private conectado = false;
  private dadosUsuario: { codusu?: number; nome?: string; perfis?: string[] } = {};
  private audioCtx: AudioContext | null = null;

  private constructor() {
    this.inicializarCanalNativo();
  }

  public static getInstance(): NotificacaoService {
    if (!NotificacaoService.instance) {
      NotificacaoService.instance = new NotificacaoService();
    }
    return NotificacaoService.instance;
  }

  /**
   * Cria o canal de notificações padrão do Android com som e vibração
   */
  private async inicializarCanalNativo(): Promise<void> {
    if (this.canalCriado) return;
    try {
      if (Capacitor.isNativePlatform()) {
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display !== 'granted') {
          await LocalNotifications.requestPermissions();
        }

        await LocalNotifications.createChannel({
          id: 'confercheck_alertas',
          name: 'Alertas de Operação ConferCheck',
          description: 'Notificações de Reabastecimento, Separação e Conferência',
          importance: 5, // MAX / HIGH
          visibility: 1, // PUBLIC
          vibration: true,
        });

        console.log('[NotificacaoService] Canal nativo confercheck_alertas configurado.');
      }
      this.canalCriado = true;
    } catch (err: any) {
      console.warn('[NotificacaoService] Aviso ao inicializar canal nativo:', err.message);
    }
  }

  /**
   * Converte a URL da API em URL de WebSocket
   */
  private obterWsUrl(): string {
    const apiBase = getServerBaseUrl();
    if (apiBase) {
      // Como o backend opera em HTTP puro on-premise, o protocolo deve ser ws://
      const semProto = apiBase.replace(/^https?:\/\//i, '');
      return `ws://${semProto}/ws-alertas`;
    }

    const locProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${locProto}//${window.location.host}/ws-alertas`;
  }

  /**
   * Inicia ou atualiza a conexão WebSocket com as credenciais do usuário logado
   */
  public conectar(usuario?: { codusu?: number; nome?: string; perfis?: string[] }): void {
    if (usuario) {
      this.dadosUsuario = usuario;
    }

    // Sincronizar com o Foreground Service nativo do Android
    if (Capacitor.isNativePlatform()) {
      try {
        const urlServidor = getServerBaseUrl();
        NativeBridge.sincronizarConfiguracao({
          serverUrl: urlServidor || '',
          codUsu: this.dadosUsuario.codusu || 0,
          nomeUsu: this.dadosUsuario.nome || '',
          perfis: this.dadosUsuario.perfis || [],
        }).catch((err) => console.warn('[NotificacaoService] Aviso ao sincronizar serviço nativo:', err));
      } catch (e) {
        console.warn('[NotificacaoService] Ponte nativa indisponível:', e);
      }
    }

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      // Se já estiver conectado, apenas reenvia o AUTH para atualizar perfis/usuário
      if (this.ws.readyState === WebSocket.OPEN) {
        this.enviarAuth();
      }
      return;
    }

    this.iniciarConexao();
  }

  private iniciarConexao(): void {
    if (this.reconexaoTimer) {
      clearTimeout(this.reconexaoTimer);
      this.reconexaoTimer = null;
    }

    const wsUrl = this.obterWsUrl();
    console.log(`[NotificacaoService] Conectando ao WebSocket de alertas: ${wsUrl}`);

    try {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        console.log('[NotificacaoService] Conexão WebSocket estabelecida com sucesso.');
        this.conectado = true;
        this.tentativasReconexao = 0;
        this.notificarMudancaStatus(true, false);
        this.enviarAuth();
        this.iniciarHeartbeat();
      };

      this.ws.onmessage = (event) => {
        try {
          const dados = JSON.parse(event.data);
          this.processarMensagemRecebida(dados);
        } catch (err: any) {
          console.warn('[NotificacaoService] Erro ao processar mensagem WebSocket:', err.message);
        }
      };

      this.ws.onclose = () => {
        this.tratarDesconexao();
      };

      this.ws.onerror = (err) => {
        console.warn('[NotificacaoService] Erro na conexão WebSocket:', err);
        this.tratarDesconexao();
      };
    } catch (err: any) {
      console.warn('[NotificacaoService] Falha ao instanciar WebSocket:', err.message);
      this.tratarDesconexao();
    }
  }

  private enviarAuth(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'AUTH',
          codusu: this.dadosUsuario.codusu,
          nome: this.dadosUsuario.nome,
          perfis: this.dadosUsuario.perfis || [],
        }),
      );
    }
  }

  private iniciarHeartbeat(): void {
    this.pararHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'PING' }));
      }
    }, 20000);
  }

  private pararHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private tratarDesconexao(): void {
    const eraConectado = this.conectado;
    this.conectado = false;
    this.pararHeartbeat();

    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }

    this.notificarMudancaStatus(false, true);

    // Exponential backoff: 1s, 2s, 4s, 6s, max 10s
    this.tentativasReconexao++;
    const delay = Math.min(10000, 1000 * Math.pow(1.5, Math.min(this.tentativasReconexao, 6)));
    console.log(`[NotificacaoService] Tentando reconectar em ${Math.round(delay / 1000)}s... (tentativa ${this.tentativasReconexao})`);

    this.reconexaoTimer = setTimeout(() => {
      this.iniciarConexao();
    }, delay);
  }

  private async processarMensagemRecebida(msg: any): Promise<void> {
    if (!msg || !msg.type) return;

    if (msg.type === 'PONG') {
      return;
    }

    if (msg.type === 'LISTA_OPERACOES_ATIVAS' && Array.isArray(msg.operacoes)) {
      this.operacoesAtivas.clear();
      for (const op of msg.operacoes) {
        this.operacoesAtivas.set(op.id, op);
      }
      this.notificarMudancaOperacoes();

      // Sincronizar imediatamente com a barra de notificações nativa do Android
      if (Capacitor.isNativePlatform()) {
        for (const op of msg.operacoes) {
          if (op.status === 'EM_ANDAMENTO') {
            try {
              NativeBridge.notificarOperacaoAtiva({
                operacao: op,
                isInicio: false,
                isConclusao: false,
              }).catch((err) => console.warn('[NotificacaoService] Erro ao sincronizar notificação ativa:', err));
            } catch (e) {
              console.warn('[NotificacaoService] Ponte nativa indisponível:', e);
            }
          }
        }
      }
      return;
    }

    if ((msg.type === 'OPERACAO_INICIADA' || msg.type === 'OPERACAO_PROGRESSO') && msg.operacao) {
      const op: OperacaoAtiva = msg.operacao;
      const isInicio = msg.type === 'OPERACAO_INICIADA';
      this.operacoesAtivas.set(op.id, op);
      this.notificarMudancaOperacoes();

      // Sincronizar com a barra nativa do Android (RemoteViews estilo 99)
      if (Capacitor.isNativePlatform()) {
        try {
          NativeBridge.notificarOperacaoAtiva({
            operacao: op,
            isInicio,
            isConclusao: false,
          }).catch((err) => console.warn('[NotificacaoService] Erro ao atualizar notificação nativa:', err));
        } catch (e) {
          console.warn('[NotificacaoService] Ponte nativa indisponível:', e);
        }
      }
      return;
    }

    if (msg.type === 'OPERACAO_PAUSADA' && msg.operacao) {
      const op: OperacaoAtiva = msg.operacao;
      this.operacoesAtivas.set(op.id, op);
      this.notificarMudancaOperacoes();

      // No Android nativo, remove a notificação da cortina
      if (Capacitor.isNativePlatform()) {
        try {
          NativeBridge.pausarNotificacaoOperacao({ id: op.id })
            .catch((err) => console.warn('[NotificacaoService] Erro ao pausar notificação nativa:', err));
        } catch (e) {
          console.warn('[NotificacaoService] Ponte nativa indisponível:', e);
        }
      }
      return;
    }

    if (msg.type === 'OPERACAO_CONCLUIDA' && msg.operacao) {
      const op: OperacaoAtiva = msg.operacao;
      this.operacoesAtivas.set(op.id, op);
      this.notificarMudancaOperacoes();

      // Notificar conclusão na barra nativa do Android
      if (Capacitor.isNativePlatform()) {
        try {
          NativeBridge.notificarOperacaoAtiva({
            operacao: op,
            isInicio: false,
            isConclusao: true,
          }).catch((err) => console.warn('[NotificacaoService] Erro ao concluir notificação nativa:', err));
        } catch (e) {
          console.warn('[NotificacaoService] Ponte nativa indisponível:', e);
        }
      }
      return;
    }

    if (msg.type === 'OPERACAO_DISPENSADA') {
      const idRemover = msg.id || (msg.operacao && msg.operacao.id) || (msg.dados && msg.dados.id);
      if (idRemover) {
        let encontradoKey: string | null = null;
        for (const [key, op] of this.operacoesAtivas.entries()) {
          if (key === idRemover || op.id === idRemover) {
            encontradoKey = key;
            break;
          }
        }
        if (encontradoKey) {
          this.operacoesAtivas.delete(encontradoKey);
          this.notificarMudancaOperacoes();
        }
      }
      return;
    }

    if (msg.type === 'ALERTA' && msg.alerta) {
      const alerta: AlertaOperacional = msg.alerta;
      console.log(`[NotificacaoService] Alerta recebido: ${alerta.titulo}`);

      // Se for alerta de nova versão do aplicativo, notifica o verificador para abrir o modal na hora
      if (alerta.subtipo === 'VERSAO_APP_ATUALIZADA') {
        window.dispatchEvent(new CustomEvent('confercheck:versao_atualizada', { detail: alerta }));
        return; // Não gera banner in-app genérico nem duplica notificação na cortina do Android
      }

      // 1. Notificar ouvintes In-App (para exibir o Banner animado na tela)
      this.alertaListeners.forEach((listener) => {
        try {
          listener(alerta);
        } catch (e) {
          console.error(e);
        }
      });

      // 2. Feedback sonoro e vibração
      this.emitirSinalSonoroEVibracao();

      // 3. Se estiver no Android (Capacitor), disparar notificação nativa da barra do sistema
      if (Capacitor.isNativePlatform()) {
        try {
          await LocalNotifications.schedule({
            notifications: [
              {
                id: Math.floor(Math.random() * 1000000) + 1,
                title: alerta.titulo,
                body: alerta.mensagem,
                channelId: 'confercheck_alertas',
                extra: alerta.dados,
              },
            ],
          });
        } catch (e: any) {
          console.warn('[NotificacaoService] Erro ao agendar notificação nativa:', e.message);
        }
      }
    }
  }

  /**
   * Bipe padrão e vibração do dispositivo
   */
  private emitirSinalSonoroEVibracao(): void {
    // Vibração háptica
    if (navigator.vibrate) {
      navigator.vibrate([0, 250, 150, 250]);
    }

    // Bipe sonoro suave sintetizado via Web Audio API
    try {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtxClass) {
        if (!this.audioCtx) {
          this.audioCtx = new AudioCtxClass();
        }
        if (this.audioCtx.state === 'suspended') {
          this.audioCtx.resume();
        }
        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();
        osc.connect(gain);
        gain.connect(this.audioCtx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, this.audioCtx.currentTime); // Lá (A5)
        osc.frequency.exponentialRampToValueAtTime(1320, this.audioCtx.currentTime + 0.15); // Mi (E6)
        gain.gain.setValueAtTime(0.2, this.audioCtx.currentTime);
        gain.gain.linearRampToValueAtTime(0.01, this.audioCtx.currentTime + 0.25);
        osc.start(this.audioCtx.currentTime);
        osc.stop(this.audioCtx.currentTime + 0.25);
      }
    } catch {}
  }

  public desconectar(): void {
    this.pararHeartbeat();
    if (this.reconexaoTimer) {
      clearTimeout(this.reconexaoTimer);
      this.reconexaoTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.conectado = false;
    this.notificarMudancaStatus(false, false);
  }

  public onStatusChange(listener: StatusConexaoListener): () => void {
    this.statusListeners.add(listener);
    listener(this.conectado, false);
    return () => this.statusListeners.delete(listener);
  }

  public onAlerta(listener: AlertaListener): () => void {
    this.alertaListeners.add(listener);
    return () => this.alertaListeners.delete(listener);
  }

  public onOperacoesAtivasChange(listener: OperacoesAtivasListener): () => void {
    this.operacoesListeners.add(listener);
    listener(this.getOperacoesAtivas());
    return () => this.operacoesListeners.delete(listener);
  }

  public getOperacoesAtivas(): OperacaoAtiva[] {
    return Array.from(this.operacoesAtivas.values()).sort(
      (a, b) => new Date(b.iniciadoEm).getTime() - new Date(a.iniciadoEm).getTime(),
    );
  }

  public solicitarOperacoesAtivas(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'OBTER_OPERACOES_ATIVAS' }));
      } catch (err: any) {
        console.warn('[NotificacaoService] Falha ao solicitar operações ativas:', err.message);
      }
    }
  }

  public async pausarOperacao(id: string, operador?: string): Promise<void> {
    if (!id) return;

    // Localizar a operação no mapa local (por id direto ou dígitos)
    let opEncontrada: OperacaoAtiva | undefined = this.operacoesAtivas.get(id);
    let idCanonical = id;

    if (!opEncontrada) {
      const digitos = id.replace(/\D/g, '');
      for (const [key, op] of this.operacoesAtivas.entries()) {
        if (key === id || (digitos && (key === `SAI-${digitos}` || key === `SEP-${digitos}` || key === `ENT-${digitos}` || key.endsWith(`-${digitos}`)))) {
          opEncontrada = op;
          idCanonical = key;
          break;
        }
      }
    } else {
      idCanonical = opEncontrada.id;
    }

    // Não pausar operações já concluídas ou canceladas
    if (opEncontrada && (opEncontrada.status === 'CONCLUIDA' || opEncontrada.status === 'CANCELADA')) {
      return;
    }

    // 1. Enviar mensagem WebSocket se disponível
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({
          type: 'PAUSAR_OPERACAO',
          id: idCanonical,
          operador,
        }));
      } catch (e) {
        console.warn('[NotificacaoService] Erro ao enviar PAUSAR_OPERACAO via socket:', e);
      }
    }

    // 2. Notificar via REST com keepalive (garante entrega mesmo ao fechar aba/app)
    try {
      const apiBase = getServerBaseUrl() || '';
      const token = localStorage.getItem('conferencia_token') || localStorage.getItem('sankhya_token') || sessionStorage.getItem('sankhya_token');
      fetch(`${apiBase}/api/operacoes-ativas/${encodeURIComponent(idCanonical)}/pausar`, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ operador }),
      }).catch(() => {});
    } catch {}

    // 3. Atualizar mapa local imediatamente
    if (opEncontrada) {
      opEncontrada.status = 'PAUSADA';
      if (operador) opEncontrada.operador = operador;
      this.operacoesAtivas.set(idCanonical, opEncontrada);
      this.notificarMudancaOperacoes();
    }

    // 4. Cancelar na cortina do Android nativo
    if (Capacitor.isNativePlatform()) {
      try {
        NativeBridge.pausarNotificacaoOperacao({ id: idCanonical })
          .catch((err: any) => console.warn('[NotificacaoService] Erro ao pausar nativo:', err));
      } catch (e) {
        console.warn('[NotificacaoService] Ponte nativa indisponível:', e);
      }
    }
  }

  public async retomarOperacao(id: string, operador?: string): Promise<void> {
    if (!id) return;

    let opEncontrada: OperacaoAtiva | undefined = this.operacoesAtivas.get(id);
    let idCanonical = id;

    if (!opEncontrada) {
      const digitos = id.replace(/\D/g, '');
      for (const [key, op] of this.operacoesAtivas.entries()) {
        if (key === id || (digitos && (key === `SAI-${digitos}` || key === `SEP-${digitos}` || key === `ENT-${digitos}` || key.endsWith(`-${digitos}`)))) {
          opEncontrada = op;
          idCanonical = key;
          break;
        }
      }
    } else {
      idCanonical = opEncontrada.id;
    }

    if (opEncontrada && (opEncontrada.status === 'CONCLUIDA' || opEncontrada.status === 'CANCELADA')) {
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({
          type: 'RETOMAR_OPERACAO',
          id: idCanonical,
          operador,
        }));
      } catch (e) {
        console.warn('[NotificacaoService] Erro ao enviar RETOMAR_OPERACAO via socket:', e);
      }
    }

    try {
      const apiBase = getServerBaseUrl() || '';
      const token = localStorage.getItem('conferencia_token') || localStorage.getItem('sankhya_token') || sessionStorage.getItem('sankhya_token');
      fetch(`${apiBase}/api/operacoes-ativas/${encodeURIComponent(idCanonical)}/retomar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ operador }),
      }).catch(() => {});
    } catch {}
  }

  public async concluirOperacao(id: string): Promise<void> {
    if (!id) return;

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({
          type: 'CONCLUIR_OPERACAO',
          id,
        }));
      } catch (e) {
        console.warn('[NotificacaoService] Erro ao enviar CONCLUIR_OPERACAO via socket:', e);
      }
    }

    try {
      const apiBase = getServerBaseUrl() || '';
      const token = localStorage.getItem('conferencia_token') || localStorage.getItem('sankhya_token') || sessionStorage.getItem('sankhya_token');
      fetch(`${apiBase}/api/operacoes-ativas/${encodeURIComponent(id)}/concluir`, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      }).catch(() => {});
    } catch {}
  }

  public async dispensarOperacao(id: string): Promise<void> {
    if (!id) return;

    let encontradoKey: string = id;
    for (const [key, op] of this.operacoesAtivas.entries()) {
      if (key === id || op.id === id) {
        encontradoKey = key;
        break;
      }
    }

    this.operacoesAtivas.delete(encontradoKey);
    this.notificarMudancaOperacoes();

    // 1. Enviar mensagem WebSocket se disponível
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({
          type: 'DISPENSAR_OPERACAO',
          id: encontradoKey,
        }));
      } catch (e) {
        console.warn('[NotificacaoService] Erro ao enviar DISPENSAR_OPERACAO via socket:', e);
      }
    }

    // 2. Notificar via REST (fallback garantido)
    try {
      const apiBase = getServerBaseUrl() || '';
      const token = localStorage.getItem('conferencia_token') || localStorage.getItem('sankhya_token') || sessionStorage.getItem('sankhya_token');
      fetch(`${apiBase}/api/operacoes-ativas/${encodeURIComponent(encontradoKey)}/dispensar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      }).catch(() => {});
    } catch {}
  }

  private notificarMudancaOperacoes(): void {
    const lista = this.getOperacoesAtivas();
    this.operacoesListeners.forEach((l) => {
      try {
        l(lista);
      } catch (e) {
        console.error(e);
      }
    });
  }

  private notificarMudancaStatus(conectado: boolean, reconectando: boolean): void {
    this.statusListeners.forEach((l) => {
      try {
        l(conectado, reconectando);
      } catch (e) {
        console.error(e);
      }
    });
  }

  public isConectado(): boolean {
    return this.conectado;
  }
}

export const notificacaoService = NotificacaoService.getInstance();
