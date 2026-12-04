import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { randomUUID } from 'crypto';
import { getLiveOperationsService } from './LiveOperationsService.js';

export interface AlertaPayload {
  id: string;
  modulo: 'REABASTECIMENTO' | 'SEPARACAO' | 'CONFERENCIA' | 'ENDERECAMENTO' | 'SISTEMA';
  subtipo: string;
  titulo: string;
  mensagem: string;
  prioridade?: 'NORMAL' | 'ALTA';
  dados?: Record<string, any>;
  criadoEm: string;
}

export interface DestinatarioFiltro {
  perfis?: string[];
  codusu?: number;
}

interface ClienteConectado {
  id: string;
  ws: WebSocket;
  codusu?: number;
  nome?: string;
  perfis: string[];
  isAlive: boolean;
  conectadoEm: Date;
}

export class WebSocketService {
  private static instance: WebSocketService;
  private wss: WebSocketServer | null = null;
  private clientes: Map<string, ClienteConectado> = new Map();
  private historicoAlertas: AlertaPayload[] = [];
  private readonly MAX_HISTORICO = 50;
  private heartbeatInterval: NodeJS.Timeout | null = null;

  private constructor() {}

  public static getInstance(): WebSocketService {
    if (!WebSocketService.instance) {
      WebSocketService.instance = new WebSocketService();
    }
    return WebSocketService.instance;
  }

  public init(server: HttpServer): void {
    if (this.wss) {
      console.warn('[WebSocketService] WebSocketServer já inicializado.');
      return;
    }

    this.wss = new WebSocketServer({ server, path: '/ws-alertas' });

    this.wss.on('connection', (ws: WebSocket, req) => {
      const clientId = randomUUID();
      const ip = req.socket.remoteAddress;

      const cliente: ClienteConectado = {
        id: clientId,
        ws,
        perfis: [],
        isAlive: true,
        conectadoEm: new Date(),
      };

      this.clientes.set(clientId, cliente);
      console.log(`[WebSocketService] Cliente conectado: ${clientId} (${ip}). Total conectados: ${this.clientes.size}`);

      // Enviar mensagem de boas-vindas
      this.enviarParaCliente(cliente, {
        type: 'CONEXAO_ESTABELECIDA',
        clientId,
        timestamp: Date.now(),
      });

      ws.on('pong', () => {
        cliente.isAlive = true;
      });

      ws.on('message', (data: Buffer | string) => {
        try {
          const mensagem = JSON.parse(data.toString());
          this.tratarMensagemCliente(cliente, mensagem);
        } catch (err: any) {
          console.warn(`[WebSocketService] Mensagem inválida recebida de ${clientId}:`, err.message);
        }
      });

      ws.on('close', () => {
        this.clientes.delete(clientId);
        console.log(`[WebSocketService] Cliente desconectado: ${clientId}. Total restantes: ${this.clientes.size}`);
      });

      ws.on('error', (err) => {
        console.error(`[WebSocketService] Erro no cliente ${clientId}:`, err.message);
        this.clientes.delete(clientId);
      });
    });

    // Iniciar rotina de Ping/Pong (Heartbeat) a cada 25 segundos
    this.heartbeatInterval = setInterval(() => {
      this.verificarConexoesVivas();
    }, 25000);

    console.log('[WebSocketService] Servidor WebSocket montado em /ws-alertas');
  }

  private tratarMensagemCliente(cliente: ClienteConectado, mensagem: any): void {
    if (!mensagem || !mensagem.type) return;

    switch (mensagem.type) {
      case 'AUTH': {
        cliente.codusu = mensagem.codusu ? Number(mensagem.codusu) : undefined;
        cliente.nome = mensagem.nome || undefined;
        cliente.perfis = Array.isArray(mensagem.perfis) ? mensagem.perfis : [];

        this.enviarParaCliente(cliente, {
          type: 'AUTH_OK',
          clientId: cliente.id,
          codusu: cliente.codusu,
          nome: cliente.nome,
        });

        // Enviar os alertas recentes que atendem ao perfil ou ao usuário
        this.sincronizarAlertasRecentes(cliente);

        // Se for gestor, sincronizar também a lista de operações ativas em andamento
        if (this.isGestor(cliente)) {
          this.sincronizarOperacoesAtivas(cliente);
        }
        break;
      }

      case 'OBTER_OPERACOES_ATIVAS': {
        if (this.isGestor(cliente)) {
          this.sincronizarOperacoesAtivas(cliente);
        }
        break;
      }

      case 'PAUSAR_OPERACAO': {
        if (mensagem && mensagem.id) {
          getLiveOperationsService().pausarOperacao(mensagem.id, mensagem.operador || cliente.nome);
        }
        break;
      }

      case 'RETOMAR_OPERACAO': {
        if (mensagem && mensagem.id) {
          getLiveOperationsService().retomarOperacao(mensagem.id, mensagem.operador || cliente.nome);
        }
        break;
      }

      case 'CONCLUIR_OPERACAO': {
        if (mensagem && mensagem.id) {
          getLiveOperationsService().concluirOperacao(mensagem.id, 'CONCLUIDA');
        }
        break;
      }

      case 'DISPENSAR_OPERACAO': {
        if (mensagem && mensagem.id) {
          getLiveOperationsService().dispensarOperacao(mensagem.id);
        }
        break;
      }

      case 'PING': {
        cliente.isAlive = true;
        this.enviarParaCliente(cliente, {
          type: 'PONG',
          timestamp: Date.now(),
        });
        break;
      }

      default:
        break;
    }
  }

  public isGestor(cliente: ClienteConectado): boolean {
    return cliente.perfis.some(
      (p) =>
        p === 'admin' ||
        p === 'supervisor' ||
        p === 'gerenciar_acessos' ||
        p === 'monitorar_operacoes_ativas',
    );
  }

  public broadcastParaGestores(payload: any): void {
    for (const cliente of this.clientes.values()) {
      if (this.isGestor(cliente)) {
        this.enviarParaCliente(cliente, payload);
      }
    }
  }

  private sincronizarOperacoesAtivas(cliente: ClienteConectado): void {
    try {
      const liveOps = getLiveOperationsService();
      const ativas = liveOps.obterOperacoesAtivas();
      this.enviarParaCliente(cliente, {
        type: 'LISTA_OPERACOES_ATIVAS',
        operacoes: ativas,
        timestamp: Date.now(),
      });
    } catch (err: any) {
      console.warn('[WebSocketService] Erro ao sincronizar operações ativas:', err.message);
    }
  }

  private sincronizarAlertasRecentes(cliente: ClienteConectado): void {
    const agora = Date.now();
    const duasHorasAtras = agora - 2 * 60 * 60 * 1000;

    const alertasValidos = this.historicoAlertas.filter((alerta) => {
      // Alertas de versão do app nunca devem sofrer replay automático (o app já checa sua versão ao iniciar)
      if (alerta.subtipo === 'VERSAO_APP_ATUALIZADA') return false;
      const dataCriacao = new Date(alerta.criadoEm).getTime();
      return dataCriacao >= duasHorasAtras;
    });

    for (const alerta of alertasValidos) {
      if (this.deveReceberAlerta(cliente, alerta)) {
        this.enviarParaCliente(cliente, {
          type: 'ALERTA',
          alerta,
          isReplay: true,
        });
      }
    }
  }

  private verificarConexoesVivas(): void {
    for (const [id, cliente] of this.clientes.entries()) {
      if (!cliente.isAlive) {
        console.log(`[WebSocketService] Encerrando conexão inativa: ${id}`);
        cliente.ws.terminate();
        this.clientes.delete(id);
        continue;
      }

      cliente.isAlive = false;
      cliente.ws.ping();
    }
  }

  private enviarParaCliente(cliente: ClienteConectado, payload: any): void {
    if (cliente.ws.readyState === WebSocket.OPEN) {
      try {
        cliente.ws.send(JSON.stringify(payload));
      } catch (err: any) {
        console.error(`[WebSocketService] Erro ao enviar mensagem para ${cliente.id}:`, err.message);
      }
    }
  }

  private deveReceberAlerta(cliente: ClienteConectado, alerta: AlertaPayload, filtro?: DestinatarioFiltro): boolean {
    // 1. Administradores e supervisores (gerenciar_acessos ou monitorar_operacoes_ativas) sempre recebem alertas operacionais
    if (this.isGestor(cliente)) {
      return true;
    }

    if (filtro) {
      // Se tiver CODUSU específico
      if (filtro.codusu != null) {
        if (cliente.codusu === filtro.codusu) return true;
        // Se foi especificado apenas para um usuário e não é este, descarta
        if (!filtro.perfis || filtro.perfis.length === 0) return false;
      }

      // Se tiver perfis
      if (filtro.perfis && filtro.perfis.length > 0) {
        // Match flexível: aceita 'reabastecimento', 'reabastecimento_confirmar', etc.
        const temPerfil = filtro.perfis.some((perfilFiltro) => {
          const pf = perfilFiltro.toLowerCase();
          return cliente.perfis.some((cp) => cp.toLowerCase().includes(pf) || pf.includes(cp.toLowerCase()));
        });
        if (temPerfil) return true;
        // Se foi especificado perfil e o usuário não tem, descarta
        return false;
      }
    }

    // Se nenhum filtro restritivo foi passado, entrega a todos os autenticados
    return true;
  }

  /**
   * Dispara um novo alerta para todos os dispositivos conectados compatíveis
   */
  public emitirAlerta(
    dadosAlerta: Omit<AlertaPayload, 'id' | 'criadoEm'>,
    filtro?: DestinatarioFiltro,
  ): AlertaPayload {
    const alerta: AlertaPayload = {
      ...dadosAlerta,
      id: randomUUID(),
      criadoEm: new Date().toISOString(),
    };

    // Armazenar no histórico para replay em caso de reconexão (exceto avisos de nova versão do app)
    if (alerta.subtipo !== 'VERSAO_APP_ATUALIZADA') {
      this.historicoAlertas.push(alerta);
      if (this.historicoAlertas.length > this.MAX_HISTORICO) {
        this.historicoAlertas.shift();
      }
    }

    let enviados = 0;
    for (const cliente of this.clientes.values()) {
      if (this.deveReceberAlerta(cliente, alerta, filtro)) {
        this.enviarParaCliente(cliente, {
          type: 'ALERTA',
          alerta,
          isReplay: false,
        });
        enviados++;
      }
    }

    console.log(
      `[WebSocketService] Alerta disparado [${alerta.modulo}:${alerta.subtipo}]. Enviado para ${enviados} de ${this.clientes.size} clientes conectados.`,
    );

    return alerta;
  }

  public getClientesConectados(): number {
    return this.clientes.size;
  }

  public limparHistoricoAlertas(): void {
    this.historicoAlertas = [];
    console.log('[WebSocketService] Histórico de alertas limpo.');
  }
}

export const getWebSocketService = () => WebSocketService.getInstance();
