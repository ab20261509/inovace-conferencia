import { randomUUID } from 'node:crypto';
import { IGatewayPort } from '../../../domain/ports/IGatewayPort.js';
import { IEnderecamentoRepository } from '../../../domain/ports/IEnderecamentoRepository.js';

export interface AtualizarEnderecoWmsInput {
  codend: number;
  ativo: boolean;
  picking: boolean;
  usuario: string;
}

export interface AtualizarEnderecoWmsOutput {
  sucesso: boolean;
  mensagem: string;
  codend: number;
  ativo: boolean;
  picking: boolean;
}

export class AtualizarEnderecoWmsUseCase {
  constructor(
    private readonly gateway: IGatewayPort,
    private readonly enderecamentoRepo: IEnderecamentoRepository,
  ) {}

  async execute(input: AtualizarEnderecoWmsInput): Promise<AtualizarEnderecoWmsOutput> {
    const { codend, ativo, picking, usuario } = input;
    if (!codend) throw new Error('Código do endereço (CODEND) é obrigatório.');

    const payload = {
      requestBody: {
        entityName: 'EnderecoArmazenagem',
        standAlone: false,
        fields: ['ATIVO', 'PICKING'],
        records: [
          {
            pk: { CODEND: String(codend) },
            values: {
              '0': ativo ? 'S' : 'N',
              '1': picking ? 'S' : 'N',
            },
          },
        ],
      },
    };

    await this.gateway.serviceCall<any>('DatasetSP.save', payload, randomUUID());

    await this.enderecamentoRepo.salvarHistorico({
      id: randomUUID(),
      codprod: 0,
      descrprod: `Endereço ${codend} (Ativo: ${ativo ? 'Sim' : 'Não'} | Picking: ${picking ? 'Sim' : 'Não'})`,
      tipoAcao: 'VINCULO' as any,
      codendDestino: codend,
      enderecoDestino: String(codend),
      tipoDestino: picking ? 'PICKING' : 'PULMAO',
      controle: '',
      usuario,
      criadoEm: new Date().toISOString(),
    });

    return {
      sucesso: true,
      mensagem: `Endereço ${codend} atualizado com sucesso.`,
      codend,
      ativo,
      picking,
    };
  }
}
