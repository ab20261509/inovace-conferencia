import { TarefaReabastecimento } from '../../../domain/entities/Reabastecimento.js';
import { IReabastecimentoRepository } from '../../../domain/ports/IReabastecimentoRepository.js';
import { ISeparacaoRepository } from '../../../domain/ports/ISeparacaoRepository.js';
import { getWebSocketService } from '../../../infrastructure/websocket/WebSocketService.js';
import { EstoqueEnderecoOperacionalService } from '../../services/EstoqueEnderecoOperacionalService.js';

export interface ConcluirTarefaReabastecimentoInput {
  tarefaId: string;
  usuario: string;
  quantidadeAtendida?: number;
  observacao?: string;
}

export class ConcluirTarefaReabastecimentoUseCase {
  constructor(
    private readonly reabastecimentoRepo: IReabastecimentoRepository,
    private readonly separacaoRepo?: ISeparacaoRepository,
    private readonly estoqueEnderecoService?: EstoqueEnderecoOperacionalService,
  ) {}

  async execute(input: ConcluirTarefaReabastecimentoInput): Promise<{
    sucesso: boolean;
    mensagem: string;
    tarefa: TarefaReabastecimento;
  }> {
    const { tarefaId, usuario, quantidadeAtendida, observacao } = input;

    const tarefa = await this.reabastecimentoRepo.buscarPorId(tarefaId);
    if (!tarefa) {
      throw new Error(`Tarefa de reabastecimento '${tarefaId}' não encontrada.`);
    }

    if (tarefa.status === 'CONCLUIDO') {
      throw new Error(`Esta tarefa já foi concluída em ${tarefa.concluidoEm} por ${tarefa.concluidoPor}.`);
    }

    const agora = new Date().toISOString();
    const qtdFinal = quantidadeAtendida != null && quantidadeAtendida > 0 ? quantidadeAtendida : tarefa.quantidadeSolicitada;

    const obsFinal = observacao || (
      tarefa.status === 'FALTA_PULMAO'
        ? `${tarefa.observacao ? `${tarefa.observacao} | ` : ''}✓ Produto localizado e abastecido no picking por ${usuario} em ${new Date().toLocaleTimeString('pt-BR')}`
        : tarefa.observacao
    );

    await this.reabastecimentoRepo.atualizar(tarefaId, {
      status: 'CONCLUIDO',
      quantidadeAtendida: qtdFinal,
      concluidoEm: agora,
      concluidoPor: usuario,
      observacao: obsFinal,
    });

    // Transferir AD_ESTOQUE do Pulmão para o Picking (se chave ativa)
    if (this.estoqueEnderecoService && qtdFinal > 0) {
      try {
        await this.estoqueEnderecoService.transferirPulmaoParaPicking({
          codendPulmao: tarefa.codendPulmao,
          codendPicking: tarefa.codendPicking,
          codprod: tarefa.codprod,
          controle: null,
          quantidade: qtdFinal,
          usuario,
          ordemCarga: tarefa.ordemCarga,
        });
      } catch (errEst: any) {
        console.warn('[ConcluirTarefaReabastecimento] Aviso ao transferir AD_ESTOQUE:', errEst.message);
      }
    }

    // Se estiver associada a uma separação, atualizar os itens e o status da carga
    if (this.separacaoRepo && (tarefa.separacaoId || tarefa.ordemCarga)) {
      try {
        let separacao = tarefa.separacaoId ? await this.separacaoRepo.buscarPorId(tarefa.separacaoId) : null;
        if (!separacao && tarefa.ordemCarga) {
          separacao = await this.separacaoRepo.buscarPorOrdemCarga(tarefa.ordemCarga);
        }

        if (separacao && separacao.status !== 'FINALIZADA') {
          const itens = await this.separacaoRepo.listarItens(separacao.id);
          const itensProd = itens.filter(
            (i) => i.codprod === tarefa.codprod && i.statusItem !== 'SEPARADO' && i.statusItem !== 'REMOVIDO_ERP' && i.statusItem !== 'CORTADO_DEFINITIVO'
          );

          for (const item of itensProd) {
            await this.separacaoRepo.atualizarItem(item.id, {
              statusItem: 'REABASTECIDO',
              motivoFalta: null,
              atualizadoEm: agora,
            });
          }

          // Checar se todas as tarefas da carga foram resolvidas
          const todasTarefas = await this.reabastecimentoRepo.listar({ ordemCarga: separacao.ordemCarga });
          const tarefasPendentes = todasTarefas.filter((t) =>
            ['PENDENTE', 'VERIFICAR_ESTOQUE', 'EM_ANDAMENTO', 'FALTA_PULMAO'].includes(t.status)
          );

          if (tarefasPendentes.length === 0) {
            await this.separacaoRepo.atualizarSeparacao(separacao.id, {
              status: 'REABASTECIDO',
              observacoes: `Picking reabastecido pela empilhadeira em ${new Date().toLocaleTimeString('pt-BR')}. Pronto para finalizar separação.`,
            });

            // Alerta geral de carga 100% reabastecida
            try {
              getWebSocketService().emitirAlerta(
                {
                  modulo: 'REABASTECIMENTO',
                  subtipo: 'CARGA_REABASTECIDA',
                  titulo: `⚡ Carga ${separacao.ordemCarga} 100% Reabastecida!`,
                  mensagem: `Todos os produtos foram repostos no picking por ${usuario}. Separação liberada no topo.`,
                  prioridade: 'ALTA',
                  dados: {
                    separacaoId: separacao.id,
                    ordemCarga: separacao.ordemCarga,
                    reabastecidoPor: usuario,
                  },
                },
                {
                  perfis: ['separador', 'separacao', 'admin'],
                },
              );
            } catch (errAlerta: any) {
              console.warn(`[ConcluirReabastecimento] Falha ao emitir alerta de carga reabastecida: ${errAlerta.message}`);
            }
          } else {
            // Alerta de produto específico reabastecido
            try {
              getWebSocketService().emitirAlerta(
                {
                  modulo: 'REABASTECIMENTO',
                  subtipo: 'PICKING_REABASTECIDO',
                  titulo: `📦 Picking Reabastecido (Carga ${tarefa.ordemCarga || ''})`,
                  mensagem: `Produto ${tarefa.codprod} (${qtdFinal} UN) abastecido no picking ${tarefa.enderecoPicking || ''}.`,
                  prioridade: 'NORMAL',
                  dados: {
                    tarefaId: tarefa.id,
                    codprod: tarefa.codprod,
                    ordemCarga: tarefa.ordemCarga,
                    reabastecidoPor: usuario,
                  },
                },
                {
                  perfis: ['separador', 'separacao', 'admin'],
                },
              );
            } catch (errAlerta: any) {
              console.warn(`[ConcluirReabastecimento] Falha ao emitir alerta de item reabastecido: ${errAlerta.message}`);
            }
          }
        }
      } catch (err: any) {
        console.warn(`[ConcluirReabastecimento] Aviso ao sincronizar com separação: ${err.message}`);
      }
    }

    const tarefaAtualizada = await this.reabastecimentoRepo.buscarPorId(tarefaId);

    return {
      sucesso: true,
      mensagem: `Reabastecimento de ${qtdFinal} UN do produto ${tarefa.codprod} confirmado no Picking com sucesso!`,
      tarefa: tarefaAtualizada!,
    };
  }
}
