import { randomUUID } from 'node:crypto';
import { IGatewayPort } from '../../../domain/ports/IGatewayPort.js';
import { IEnderecamentoRepository } from '../../../domain/ports/IEnderecamentoRepository.js';
import { TipoEnderecoWMS, TipoOperacaoEstoqueEndereco } from '../../../domain/entities/Enderecamento.js';

export interface MovimentarEstoqueEnderecoInput {
  codend: number;
  codprod: number;
  controle?: string | null;
  tipoOperacao: TipoOperacaoEstoqueEndereco;
  quantidade: number;
  motivo?: string;
  usuario: string;
}

export interface MovimentarEstoqueEnderecoOutput {
  sucesso: boolean;
  mensagem: string;
  codend: number;
  codprod: number;
  controle: string;
  estoqueAnterior: number;
  separadoAnterior: number;
  estoqueAtual: number;
  separadoAtual: number;
  disponivelAtual: number;
}

export class MovimentarEstoqueEnderecoUseCase {
  constructor(
    private readonly gateway: IGatewayPort,
    private readonly enderecamentoRepo: IEnderecamentoRepository,
  ) {}

  async execute(input: MovimentarEstoqueEnderecoInput): Promise<MovimentarEstoqueEnderecoOutput> {
    const { codend, codprod, controle, tipoOperacao, quantidade, motivo, usuario } = input;

    if (!codend) throw new Error('Endereço (CODEND) é obrigatório.');
    if (!codprod) throw new Error('Produto (CODPROD) é obrigatório.');
    if (!usuario) throw new Error('Usuário é obrigatório.');

    const qtd = Number(quantidade);
    if (Number.isNaN(qtd)) throw new Error('Quantidade inválida.');

    if (tipoOperacao === 'AJUSTAR_ESTOQUE') {
      if (qtd < 0) throw new Error('A quantidade de ajuste não pode ser negativa.');
      if (!motivo || !motivo.trim()) {
        throw new Error('Informe o motivo para realizar um ajuste manual de estoque.');
      }
    } else {
      if (qtd <= 0) throw new Error('A quantidade deve ser maior que zero.');
      if (tipoOperacao === 'DEVOLVER_SEPARACAO' && (!motivo || !motivo.trim())) {
        throw new Error('Informe o motivo da devolução da separação.');
      }
    }

    const ctrl = controle && controle.trim() ? controle.trim().toUpperCase() : ' ';
    const ctrlSql = ctrl.replace(/'/g, "''");

    // 1. Validar vínculo ativo na TGWEXP e obter saldos atuais
    const sqlAtual = `
SELECT
    NVL(EXP.AD_ESTOQUE, 0) AS AD_ESTOQUE,
    NVL(EXP.AD_SEPARADO, 0) AS AD_SEPARADO,
    NVL(TRIM(END.ENDERECO), TO_CHAR(EXP.CODEND)) AS ENDERECO,
    NVL(END.PICKING, 'N') AS EH_PICKING,
    PRO.DESCRPROD
FROM TGWEXP EXP
JOIN TGWEND END ON END.CODEND = EXP.CODEND
JOIN TGFPRO PRO ON PRO.CODPROD = EXP.CODPROD
WHERE EXP.CODEND = ${codend}
  AND EXP.CODPROD = ${codprod}
  AND NVL(TRIM(EXP.CONTROLE), ' ') = '${ctrl === ' ' ? ' ' : ctrlSql}'
  AND EXP.ATIVO = 'S'
  AND ROWNUM = 1
    `.trim();

    const respAtual = await this.gateway.serviceCall<any>(
      'DbExplorerSP.executeQuery',
      { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sqlAtual } },
      randomUUID(),
    );

    const row = respAtual?.responseBody?.rows?.[0];
    if (!row) {
      throw new Error(`Vínculo ativo não encontrado na TGWEXP para o produto ${codprod} no endereço ${codend}.`);
    }

    const estoqueAnterior = Number(row[0] || 0);
    const separadoAnterior = Number(row[1] || 0);
    const enderecoStr = String(row[2] || codend).trim();
    const tipoEnd: TipoEnderecoWMS = String(row[3] || 'N').toUpperCase() === 'S' ? 'PICKING' : 'PULMAO';
    const descrprod = String(row[4] || '').trim();
    const disponivelAnterior = Math.max(0, estoqueAnterior - separadoAnterior);

    let novoEstoque = estoqueAnterior;
    let novoSeparado = separadoAnterior;
    let labelOperacao = '';

    // Modelo A: AD_ESTOQUE = total físico no endereço; AD_SEPARADO = separado; Disponível = AD_ESTOQUE - AD_SEPARADO
    switch (tipoOperacao) {
      case 'LANCAR_ESTOQUE':
        novoEstoque = Number((estoqueAnterior + qtd).toFixed(4));
        labelOperacao = `Entrada de +${qtd} no endereço`;
        break;

      case 'AJUSTAR_ESTOQUE':
        if (qtd < separadoAnterior) {
          throw new Error(
            `Não é possível ajustar o estoque para ${qtd}, pois existem ${separadoAnterior} unidades separadas neste endereço.`,
          );
        }
        novoEstoque = Number(qtd.toFixed(4));
        labelOperacao = `Ajuste de estoque (${estoqueAnterior} → ${novoEstoque})`;
        break;

      case 'SEPARAR_ESTOQUE':
        if (qtd > disponivelAnterior) {
          throw new Error(
            `Saldo disponível insuficiente no endereço (${disponivelAnterior}). Não é possível separar ${qtd}.`,
          );
        }
        novoSeparado = Number((separadoAnterior + qtd).toFixed(4));
        labelOperacao = `Separação de ${qtd}`;
        break;

      case 'DEVOLVER_SEPARACAO':
        if (qtd > separadoAnterior) {
          throw new Error(
            `Quantidade de devolução (${qtd}) maior que o saldo separado no endereço (${separadoAnterior}).`,
          );
        }
        novoSeparado = Number((separadoAnterior - qtd).toFixed(4));
        labelOperacao = `Devolução de separação de ${qtd}`;
        break;

      case 'BAIXAR_SEPARADO':
        if (qtd > separadoAnterior) {
          throw new Error(
            `Quantidade de baixa (${qtd}) maior que o saldo separado no endereço (${separadoAnterior}).`,
          );
        }
        novoEstoque = Number(Math.max(0, estoqueAnterior - qtd).toFixed(4));
        novoSeparado = Number((separadoAnterior - qtd).toFixed(4));
        labelOperacao = `Baixa/Expedição de ${qtd} separado(s)`;
        break;

      default:
        throw new Error(`Operação de estoque inválida: ${tipoOperacao}`);
    }

    // 2. Persistir na TGWEXP via DatasetSP.save (ProdutoEndereco)
    const payload = {
      serviceName: 'DatasetSP.save',
      requestBody: {
        entityName: 'ProdutoEndereco',
        standAlone: false,
        fields: ['CODEND', 'CODPROD', 'CONTROLE', 'AD_ESTOQUE', 'AD_SEPARADO'],
        records: [
          {
            pk: {
              CODEND: String(codend),
              CODPROD: String(codprod),
              CONTROLE: ctrl,
            },
            values: {
              '0': String(codend),
              '1': String(codprod),
              '2': ctrl,
              '3': String(novoEstoque),
              '4': String(novoSeparado),
            },
          },
        ],
      },
    };

    await this.gateway.serviceCall<any>('DatasetSP.save', payload, randomUUID());

    // 3. Registrar auditoria no histórico local
    const resumoSaldos = `Est: ${estoqueAnterior}→${novoEstoque} | Sep: ${separadoAnterior}→${novoSeparado}`;
    const motivoFinal = motivo?.trim()
      ? `${labelOperacao} (${resumoSaldos}) — Motivo: ${motivo.trim()}`
      : `${labelOperacao} (${resumoSaldos})`;

    await this.enderecamentoRepo.salvarHistorico({
      id: randomUUID(),
      codprod,
      descrprod,
      controle: ctrl,
      tipoAcao: tipoOperacao,
      codendDestino: codend,
      enderecoDestino: enderecoStr,
      tipoDestino: tipoEnd,
      motivo: motivoFinal,
      usuario,
      criadoEm: new Date().toISOString(),
    });

    const disponivelAtual = Number(Math.max(0, novoEstoque - novoSeparado).toFixed(4));

    return {
      sucesso: true,
      mensagem: `${labelOperacao} registrado com sucesso em ${enderecoStr}.`,
      codend,
      codprod,
      controle: ctrl,
      estoqueAnterior,
      separadoAnterior,
      estoqueAtual: novoEstoque,
      separadoAtual: novoSeparado,
      disponivelAtual,
    };
  }
}
