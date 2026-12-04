import { IGatewayPort } from '../../../../domain/ports/IGatewayPort.js';
import { CONFERENCIA_CLIENT_EVENTS } from '../shared/clientEvents.js';
import { getLiveOperationsService } from '../../../../infrastructure/websocket/LiveOperationsService.js';
import { EstoqueEnderecoOperacionalService } from '../../../services/EstoqueEnderecoOperacionalService.js';

export interface FinalizarConferenciaInput {
  nuConf: string;
  peso?: number;
  qtdVol?: number;
  usuario?: string;
}

export interface FinalizarConferenciaOutput {
  resultado: any;
}

/**
 * Use Case: Finalizar conferência
 */
export class FinalizarConferenciaUseCase {
  constructor(
    private readonly gateway: IGatewayPort,
    private readonly estoqueEnderecoService?: EstoqueEnderecoOperacionalService,
  ) {}

  async execute(input: FinalizarConferenciaInput, correlationId?: string): Promise<FinalizarConferenciaOutput> {
    const response = await this.gateway.serviceCall<any>(
      'ConferenciaSP.finalizarConferencia',
      {
        serviceName: 'ConferenciaSP.finalizarConferencia',
        requestBody: {
          params: {
            nuConf: input.nuConf,
            peso: input.peso || 0,
            qtdVol: input.qtdVol || 0,
          },
          ...CONFERENCIA_CLIENT_EVENTS,
        },
      },
      correlationId,
      'mgecom',
    );

    // Notificar conclusão da Conferência de Saída em tempo real para os gestores
    try {
      getLiveOperationsService().concluirOperacao(`SAI-${input.nuConf}`, 'CONCLUIDA');
    } catch (err: any) {
      console.warn('[Saída] Aviso ao concluir live op:', err.message);
    }

    // Baixa definitiva de AD_ESTOQUE e AD_SEPARADO na TGWEXP por (CODPROD, CONTROLE) da TGFCOI2 (se chave ativa)
    if (this.estoqueEnderecoService) {
      try {
        await this.estoqueEnderecoService.baixarPorConferenciaSaida({
          nuConf: input.nuConf,
          usuario: input.usuario || 'Conferência Saída',
        });
      } catch (errEst: any) {
        console.warn('[FinalizarConferencia] Aviso ao baixar estoque de endereços na saída:', errEst.message);
      }
    }

    return { resultado: response.responseBody };
  }
}
