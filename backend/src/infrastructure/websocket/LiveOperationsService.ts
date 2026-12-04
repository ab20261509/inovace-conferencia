import { WebSocketService } from './WebSocketService.js';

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
  ultimoInicioEm?: string;
  pausadoEm?: string;
  tempoAcumuladoMs?: number;
  tempoAtivoTotalMs?: number;
  tempoDecorridoMin: number;
  ritmoItensPorMin: number;
  previsaoTermino?: string;
  status: 'EM_ANDAMENTO' | 'PAUSADA' | 'CONCLUIDA' | 'CANCELADA';
}

export class LiveOperationsService {
  private static instance: LiveOperationsService;
  private operacoes: Map<string, OperacaoAtiva> = new Map();
  private readonly TIMEOUT_OCIOSIDADE_MS = 5 * 60 * 1000; // 5 minutos sem bipar pausa automaticamente

  private constructor() {
    // Verificação a cada 30 segundos para pausar operações ociosas (ex: tela aberta parada, queda de Wi-Fi ou app fechado)
    setInterval(() => {
      this.verificarOperacoesOciosas();
    }, 30 * 1000);

    // Limpeza periódica a cada 2 minutos para remover operações antigas finalizadas
    setInterval(() => {
      this.limparOperacoesAntigas();
    }, 2 * 60 * 1000);
  }

  public static getInstance(): LiveOperationsService {
    if (!LiveOperationsService.instance) {
      LiveOperationsService.instance = new LiveOperationsService();
    }
    return LiveOperationsService.instance;
  }

  /**
   * Registra ou recupera uma operação em andamento
   */
  public iniciarOperacao(dados: {
    id: string;
    modulo: 'SEPARACAO' | 'CONFERENCIA' | 'SAIDA';
    documento: string;
    operador: string;
    codusu?: number;
    totalItens: number;
    itensBipados?: number;
    iniciadoEm?: Date | string;
  }): OperacaoAtiva {
    const agora = new Date();
    const dataInicio = dados.iniciadoEm ? new Date(dados.iniciadoEm) : agora;
    const bipados = Math.max(0, dados.itensBipados || 0);
    const total = Math.max(1, dados.totalItens || 1);
    const percentual = Math.min(100, Math.round((bipados / total) * 100));

    let existente = this.operacoes.get(dados.id);

    if (existente) {
      // Se outro operador assumiu a operação já iniciada
      if (dados.operador && dados.operador.trim() !== '' && dados.operador !== existente.operador) {
        existente.iniciadoPor = existente.iniciadoPor || existente.operador;
        existente.operador = dados.operador;
        if (dados.codusu) existente.codusu = dados.codusu;
      }

      // Se estava pausada, retoma a contagem
      const eraPausada = existente.status === 'PAUSADA';
      existente.status = 'EM_ANDAMENTO';
      existente.pausadoEm = undefined;
      existente.ultimoInicioEm = agora.toISOString();
      existente.atualizadoEm = agora.toISOString();
      existente.totalItens = total;
      existente.itensBipados = bipados;
      existente.percentual = percentual;

      this.calcularMetricasTempo(existente);
      this.operacoes.set(existente.id, existente);

      this.notificarGestores(eraPausada ? 'OPERACAO_INICIADA' : 'OPERACAO_PROGRESSO', existente);
      return existente;
    }

    const op: OperacaoAtiva = {
      id: dados.id,
      modulo: dados.modulo,
      documento: dados.documento,
      operador: dados.operador || 'Operador',
      codusu: dados.codusu,
      totalItens: total,
      itensBipados: bipados,
      percentual,
      iniciadoEm: dataInicio.toISOString(),
      atualizadoEm: agora.toISOString(),
      ultimoInicioEm: agora.toISOString(),
      tempoAcumuladoMs: 0,
      tempoDecorridoMin: 0,
      ritmoItensPorMin: 0,
      status: 'EM_ANDAMENTO',
    };

    this.calcularMetricasTempo(op);
    this.operacoes.set(op.id, op);

    this.notificarGestores('OPERACAO_INICIADA', op);
    return op;
  }

  /**
   * Busca uma operação pelo ID exato ou por alias/prefixos alternativos (ex: "74533", "conferencia-saida-74533", "SAI-74533")
   */
  public buscarOperacaoPorId(id: string): { key: string; op: OperacaoAtiva } | null {
    if (!id) return null;

    if (this.operacoes.has(id)) {
      return { key: id, op: this.operacoes.get(id)! };
    }

    // Extrair apenas o número do documento/conferência/carga
    const apenasDigitos = id.replace(/\D/g, '');

    for (const [key, op] of this.operacoes.entries()) {
      if (key === id) {
        return { key, op };
      }
      if (apenasDigitos && (key === `SAI-${apenasDigitos}` || key === `SEP-${apenasDigitos}` || key === `ENT-${apenasDigitos}`)) {
        return { key, op };
      }
      if (apenasDigitos && key.endsWith(`-${apenasDigitos}`)) {
        return { key, op };
      }
      if (id.toLowerCase().includes(key.toLowerCase()) || key.toLowerCase().includes(id.toLowerCase())) {
        return { key, op };
      }
    }

    return null;
  }

  /**
   * Atualiza a quantidade de itens bipados de uma operação
   */
  public atualizarProgresso(
    id: string,
    itensBipados: number,
    totalItens?: number,
    operador?: string,
  ): OperacaoAtiva | null {
    const encontrado = this.buscarOperacaoPorId(id);
    if (!encontrado) {
      return null;
    }
    const { key, op } = encontrado;

    // Se outro operador estiver bipando
    if (operador && operador.trim() !== '' && operador !== op.operador) {
      op.iniciadoPor = op.iniciadoPor || op.operador;
      op.operador = operador;
    }

    // Se estava pausada e bipou, retoma
    if (op.status === 'PAUSADA') {
      op.status = 'EM_ANDAMENTO';
      op.pausadoEm = undefined;
      op.ultimoInicioEm = new Date().toISOString();
    }

    if (totalItens != null && totalItens > 0) {
      op.totalItens = totalItens;
    }

    op.itensBipados = Math.max(0, itensBipados);
    op.percentual = Math.min(100, Math.round((op.itensBipados / Math.max(1, op.totalItens)) * 100));
    op.atualizadoEm = new Date().toISOString();
    op.status = 'EM_ANDAMENTO';

    this.calcularMetricasTempo(op);
    this.operacoes.set(key, op);

    this.notificarGestores('OPERACAO_PROGRESSO', op);
    return op;
  }

  /**
   * Pausa uma operação em andamento (conferente saiu da lista de itens)
   */
  public pausarOperacao(id: string, operador?: string): OperacaoAtiva | null {
    const encontrado = this.buscarOperacaoPorId(id);
    if (!encontrado) {
      console.warn(`[LiveOperationsService] pausarOperacao: operação não encontrada para id="${id}"`);
      return null;
    }
    const { key, op } = encontrado;
    if (op.status !== 'EM_ANDAMENTO') {
      return op;
    }

    const agora = Date.now();
    const ultimoInicio = op.ultimoInicioEm ? new Date(op.ultimoInicioEm).getTime() : new Date(op.iniciadoEm).getTime();
    const ativoAtual = Math.max(0, agora - ultimoInicio);
    op.tempoAcumuladoMs = (op.tempoAcumuladoMs || 0) + ativoAtual;

    op.status = 'PAUSADA';
    op.pausadoEm = new Date().toISOString();
    op.atualizadoEm = new Date().toISOString();
    if (operador && operador.trim() !== '') {
      op.operador = operador;
    }

    this.calcularMetricasTempo(op);
    this.operacoes.set(key, op);

    console.log(`[LiveOperationsService] Operação ${op.id} (${op.documento}) pausada com sucesso.`);
    this.notificarGestores('OPERACAO_PAUSADA', op);
    return op;
  }

  /**
   * Retoma uma operação pausada (conferente retornou à tela / desbloqueou o aparelho)
   */
  public retomarOperacao(id: string, operador?: string): OperacaoAtiva | null {
    const encontrado = this.buscarOperacaoPorId(id);
    if (!encontrado) return null;
    const { key, op } = encontrado;

    if (op.status !== 'PAUSADA') {
      return op;
    }

    const agoraIso = new Date().toISOString();
    if (operador && operador.trim() !== '' && operador !== op.operador) {
      op.iniciadoPor = op.iniciadoPor || op.operador;
      op.operador = operador;
    }

    op.status = 'EM_ANDAMENTO';
    op.pausadoEm = undefined;
    op.ultimoInicioEm = agoraIso;
    op.atualizadoEm = agoraIso;

    this.calcularMetricasTempo(op);
    this.operacoes.set(key, op);

    console.log(`[LiveOperationsService] Operação ${op.id} (${op.documento}) retomada por ${op.operador}.`);
    this.notificarGestores('OPERACAO_PROGRESSO', op);
    return op;
  }

  /**
   * Finaliza uma operação (Sucesso ou Cancelada)
   */
  public concluirOperacao(id: string, status: 'CONCLUIDA' | 'CANCELADA' = 'CONCLUIDA'): OperacaoAtiva | null {
    const encontrado = this.buscarOperacaoPorId(id);
    if (!encontrado) return null;
    const { key, op } = encontrado;

    if (op.status === 'EM_ANDAMENTO') {
      const agora = Date.now();
      const ultimoInicio = op.ultimoInicioEm ? new Date(op.ultimoInicioEm).getTime() : new Date(op.iniciadoEm).getTime();
      op.tempoAcumuladoMs = (op.tempoAcumuladoMs || 0) + Math.max(0, agora - ultimoInicio);
    }

    op.status = status;
    op.atualizadoEm = new Date().toISOString();
    if (status === 'CONCLUIDA') {
      op.itensBipados = op.totalItens;
      op.percentual = 100;
    }

    this.calcularMetricasTempo(op);
    this.notificarGestores('OPERACAO_CONCLUIDA', op);

    // Remove da memória após 5 minutos para liberar recursos
    setTimeout(() => {
      this.operacoes.delete(key);
    }, 5 * 60 * 1000);

    return op;
  }

  /**
   * Remove imediatamente uma operação concluída dispensada pelo usuário
   */
  public dispensarOperacao(id: string): boolean {
    const encontrado = this.buscarOperacaoPorId(id);
    if (encontrado) {
      this.operacoes.delete(encontrado.key);
      this.notificarGestores('OPERACAO_DISPENSADA', { id: encontrado.op.id, key: encontrado.key });
      return true;
    }
    return false;
  }

  /**
   * Retorna a lista de todas as operações ativas em andamento ou pausadas
   */
  public obterOperacoesAtivas(): OperacaoAtiva[] {
    const ativas: OperacaoAtiva[] = [];
    for (const op of this.operacoes.values()) {
      if (op.status === 'EM_ANDAMENTO' || op.status === 'PAUSADA') {
        this.calcularMetricasTempo(op);
        ativas.push({ ...op });
      }
    }
    // Ordena pelas mais recentes
    return ativas.sort((a, b) => new Date(b.atualizadoEm).getTime() - new Date(a.atualizadoEm).getTime());
  }

  /**
   * Calcula o tempo decorrido ativo, velocidade (itens/min) e previsão de término
   */
  private calcularMetricasTempo(op: OperacaoAtiva): void {
    const agora = Date.now();
    let totalAtivoMs = op.tempoAcumuladoMs || 0;

    if (op.status === 'EM_ANDAMENTO') {
      const ultimoInicio = op.ultimoInicioEm ? new Date(op.ultimoInicioEm).getTime() : new Date(op.iniciadoEm).getTime();
      totalAtivoMs += Math.max(0, agora - ultimoInicio);
    }

    op.tempoAtivoTotalMs = totalAtivoMs;
    const minutos = Math.max(1, Math.round(totalAtivoMs / 60000));
    op.tempoDecorridoMin = minutos;

    if (op.itensBipados > 0 && minutos > 0 && op.status === 'EM_ANDAMENTO') {
      const ritmo = Number((op.itensBipados / minutos).toFixed(1));
      op.ritmoItensPorMin = ritmo;

      const itensRestantes = Math.max(0, op.totalItens - op.itensBipados);
      if (itensRestantes > 0 && ritmo > 0) {
        const minutosRestantes = Math.round(itensRestantes / ritmo);
        const dataPrevisao = new Date(agora + minutosRestantes * 60000);
        const hh = String(dataPrevisao.getHours()).padStart(2, '0');
        const mm = String(dataPrevisao.getMinutes()).padStart(2, '0');
        op.previsaoTermino = `${hh}:${mm}`;
      } else {
        op.previsaoTermino = undefined;
      }
    } else if (op.status === 'PAUSADA') {
      // Quando pausada, mantém o ritmo histórico mas suspende previsão dinâmica
      op.previsaoTermino = undefined;
    } else {
      op.ritmoItensPorMin = 0;
      op.previsaoTermino = undefined;
    }
  }

  private notificarGestores(
    type: 'OPERACAO_INICIADA' | 'OPERACAO_PROGRESSO' | 'OPERACAO_PAUSADA' | 'OPERACAO_CONCLUIDA' | 'OPERACAO_DISPENSADA',
    operacao: OperacaoAtiva | { id: string; key?: string },
  ): void {
    try {
      const ws = WebSocketService.getInstance();
      ws.broadcastParaGestores({
        type,
        operacao,
        id: (operacao as any).id,
        timestamp: Date.now(),
      });
    } catch (err: any) {
      console.warn('[LiveOperationsService] Falha ao notificar gestores:', err.message);
    }
  }

  /**
   * Pausa automaticamente qualquer operação em andamento sem bipes/atividade por mais de 5 minutos
   */
  private verificarOperacoesOciosas(): void {
    const agora = Date.now();
    for (const [key, op] of this.operacoes.entries()) {
      if (op.status === 'EM_ANDAMENTO') {
        const ultimaAtividade = new Date(op.atualizadoEm || op.ultimoInicioEm || op.iniciadoEm).getTime();
        if (agora - ultimaAtividade >= this.TIMEOUT_OCIOSIDADE_MS) {
          console.log(`[LiveOperationsService] Pausa automática por ociosidade (5 min sem bipar): ${op.id} (${op.documento})`);
          this.pausarOperacao(key);
        }
      }
    }
  }

  private limparOperacoesAntigas(): void {
    const agora = Date.now();
    for (const [id, op] of this.operacoes.entries()) {
      const atualizado = new Date(op.atualizadoEm).getTime();
      if (op.status === 'CONCLUIDA' || op.status === 'CANCELADA') {
        if (agora - atualizado > 10 * 60 * 1000) {
          this.operacoes.delete(id);
        }
      } else if (op.status === 'PAUSADA') {
        // Mantém operações pausadas por até 12h (turno completo) para preservar tempoAcumuladoMs no retorno
        if (agora - atualizado > 12 * 60 * 60 * 1000) {
          this.operacoes.delete(id);
        }
      }
    }
  }
}

export function getLiveOperationsService(): LiveOperationsService {
  return LiveOperationsService.getInstance();
}
