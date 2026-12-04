import { IGatewayPort } from '../../../../domain/ports/IGatewayPort.js';
import { ISeparacaoRepository } from '../../../../domain/ports/ISeparacaoRepository.js';
import { CONFERENCIA_CLIENT_EVENTS } from '../shared/clientEvents.js';
import { getLiveOperationsService } from '../../../../infrastructure/websocket/LiveOperationsService.js';

export interface IniciarConferenciaInput {
  nuNota: number;
  codUsu?: number;
  nomeUsu?: string;
  mgeSession?: string;
  iniciarRecontagem?: boolean;
}

export interface IniciarConferenciaOutput {
  numConf: string;
  numNota: string;
  tipMov: string;
  isRecontagem: string;
  tipoContagem: string;
  vendedor: string;
  parceiro: string;
  statusSeparacao?: 'SEPARADO' | 'PARCIAL' | 'AGUARDANDO_REABASTECIMENTO' | 'EM_ANDAMENTO' | 'PENDENTE' | null;
  obsPedido?: string | null;
  configuracoes: {
    mostrarProdPed: string;
    autoFeedback: string;
    mostrarProdConf: string;
    mostrarQtdPed: string;
    mostrarQtdConf: string;
    mostrarProdDiver: string;
    mostrarAlertaSonoroDivergencia: string;
    formacaoVolumes: string;
    ignorarComponenteKit: string;
    fatAoConcluir: string;
    mostrarCodBarrasPed: string;
    registrarPeso: string;
    exigeIdentif: string;
    produtosForaPedido: string;
  };
}

/**
 * Use Case: Iniciar conferência de saída
 * Cria registro TGFCON2 e retorna configurações da tela
 */
export class IniciarConferenciaUseCase {
  constructor(
    private readonly gateway: IGatewayPort,
    private readonly separacaoRepo?: ISeparacaoRepository,
  ) {}

  async execute(input: IniciarConferenciaInput, correlationId?: string): Promise<IniciarConferenciaOutput> {
    // 1. Criar a conferência
    const response = await this.gateway.serviceCall<any>(
      'ConferenciaSP.salvarCabecalhoConferencia',
      {
        serviceName: 'ConferenciaSP.salvarCabecalhoConferencia',
        requestBody: {
          params: {
            nuNota: input.nuNota,
            iniciarRecontagem: input.iniciarRecontagem || false,
          },
          ...CONFERENCIA_CLIENT_EVENTS,
        },
      },
      correlationId,
      'mgecom',
    );

    const body = response.responseBody;

    // 2. Atualizar conferente na TGFCAB via DatasetSP.save
    if (input.nomeUsu) {
      try {
        await this.gateway.serviceCall(
          'DatasetSP.save',
          {
            serviceName: 'DatasetSP.save',
            requestBody: {
              entityName: 'CabecalhoNota',
              standAlone: false,
              fields: ['AD_USUARIOCONF'],
              records: [
                {
                  pk: { NUNOTA: input.nuNota },
                  values: { '0': input.nomeUsu },
                },
              ],
            },
          },
          correlationId,
        );
      } catch (err) {
        console.warn('[IniciarConferencia] Falha ao atualizar AD_USUARIOCONF:', (err as Error).message);
      }
    }

    // 3. Consultar status de separação e observação da ordem de carga / pedido
    let statusSeparacao: 'SEPARADO' | 'PARCIAL' | 'AGUARDANDO_REABASTECIMENTO' | 'EM_ANDAMENTO' | 'PENDENTE' | null = null;
    let obsPedido: string | null = null;
    try {
      const sqlSep = `
        SELECT ORD.AD_STATUSSEP, CAB.ORDEMCARGA, CAB.OBSERVACAO
        FROM TGFCAB CAB
        LEFT JOIN TGFORD ORD ON ORD.ORDEMCARGA = CAB.ORDEMCARGA AND ORD.CODEMP = CAB.CODEMP
        WHERE CAB.NUNOTA = ${Number(input.nuNota)}
      `;
      const resSep = await this.gateway.serviceCall<any>(
        'DbExplorerSP.executeQuery',
        { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sqlSep } },
        correlationId,
      );
      const rowSep = resSep?.responseBody?.rows?.[0];
      const erpStatusSep = rowSep?.[0] ? String(rowSep[0]).trim().toUpperCase() : null;
      const oc = rowSep?.[1] ? Number(rowSep[1]) : null;
      obsPedido = rowSep?.[2] ? String(rowSep[2]).trim() : null;

      let localStatus: string | null = null;
      if (oc && this.separacaoRepo) {
        const localSep = await this.separacaoRepo.buscarPorOrdemCarga(oc);
        if (localSep) {
          localStatus = localSep.status;
          const itens = await this.separacaoRepo.listarItens(localSep.id);
          const itensPedido = itens.filter(
            (i) => Number(i.nunota) === Number(input.nuNota) && i.statusItem !== 'REMOVIDO_ERP',
          );
          if (itensPedido.length > 0) {
            const itensAtivos = itensPedido.filter((i) => i.statusItem !== 'CORTADO_DEFINITIVO');
            const todosSeparados =
              itensAtivos.length > 0 &&
              itensAtivos.every((i) => i.statusItem === 'SEPARADO' || Number(i.qtdSeparada || 0) >= Number(i.qtdEsperada || 0));
            const algumAguardandoReab =
              itensAtivos.some((i) => String(i.statusItem) === 'AGUARDANDO_REABASTECIMENTO') ||
              (localStatus === 'AGUARDANDO_REABASTECIMENTO' && !todosSeparados);
            const algumSeparado = itensAtivos.some((i) => Number(i.qtdSeparada || 0) > 0);

            if (todosSeparados) statusSeparacao = 'SEPARADO';
            else if (algumAguardandoReab) statusSeparacao = 'AGUARDANDO_REABASTECIMENTO';
            else if (algumSeparado) statusSeparacao = 'PARCIAL';
          }
        }
      }

      if (!statusSeparacao) {
        if (erpStatusSep === 'F' || localStatus === 'FINALIZADA') {
          statusSeparacao = 'SEPARADO';
        } else if (localStatus === 'AGUARDANDO_REABASTECIMENTO') {
          statusSeparacao = 'AGUARDANDO_REABASTECIMENTO';
        } else if (erpStatusSep === 'E' || localStatus === 'EM_ANDAMENTO') {
          statusSeparacao = 'EM_ANDAMENTO';
        } else if (oc != null && oc > 0) {
          statusSeparacao = 'PENDENTE';
        }
      }
    } catch (err: any) {
      console.warn('[IniciarConferencia] Aviso ao consultar status de separação:', err.message);
    }

    // Notificar início de conferência de saída em tempo real aos gestores
    try {
      getLiveOperationsService().iniciarOperacao({
        id: `SAI-${body.numConf}`,
        modulo: 'SAIDA',
        documento: `Saída: Conf #${body.numConf} (Nota #${body.numNota || input.nuNota})`,
        operador: input.nomeUsu || 'Operador',
        codusu: input.codUsu,
        totalItens: 1,
        itensBipados: 0,
      });
    } catch (err: any) {
      console.warn('[Saída] Aviso ao registrar live op:', err.message);
    }

    return {
      numConf: body.numConf,
      numNota: body.numNota,
      tipMov: body.tipMov,
      isRecontagem: body.isRecontagem,
      tipoContagem: body.tipoContagem,
      vendedor: body.vendedor?.$ || '',
      parceiro: body.parceiro?.$ || '',
      statusSeparacao,
      obsPedido,
      configuracoes: {
        mostrarProdPed: body.mostrarProdPed,
        autoFeedback: body.autoFeedback,
        mostrarProdConf: body.mostrarProdConf,
        mostrarQtdPed: body.mostrarQtdPed,
        mostrarQtdConf: body.mostrarQtdConf,
        mostrarProdDiver: body.mostrarProdDiver,
        mostrarAlertaSonoroDivergencia: body.mostrarAlertaSonoroDivergencia,
        formacaoVolumes: body.formacaoVolumes,
        ignorarComponenteKit: body.ignorarComponenteKit,
        fatAoConcluir: body.fatAoConcluir,
        mostrarCodBarrasPed: body.mostrarCodBarrasPed,
        registrarPeso: body.registrarPeso,
        exigeIdentif: body.exigeIdentif,
        produtosForaPedido: body.produtosForaPedido,
      },
    };
  }
}
