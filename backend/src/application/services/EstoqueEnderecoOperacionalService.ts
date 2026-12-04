import { randomUUID } from 'node:crypto';
import { IGatewayPort } from '../../domain/ports/IGatewayPort.js';
import { IEnderecamentoRepository } from '../../domain/ports/IEnderecamentoRepository.js';
import { IConfiguracaoSistemaRepository } from '../../domain/ports/IConfiguracaoSistemaRepository.js';
import { TipoEnderecoWMS } from '../../domain/entities/Enderecamento.js';

export const PARAM_INTEGRAR_ESTOQUE_ENDERECAMENTO = 'enderecamento_integrar_separacao_saida';

export interface VerificarSeparacaoResultado {
  integracaoAtiva: boolean;
  sucesso: boolean;
  saldoInsuficiente?: boolean;
  exigeLote?: boolean;
  codendUtilizado?: number;
  enderecoUtilizado?: string;
  estoqueAtual?: number;
  separadoAtual?: number;
  disponivelAtual?: number;
  mensagemErro?: string;
}

export class EstoqueEnderecoOperacionalService {
  constructor(
    private readonly gateway: IGatewayPort,
    private readonly enderecamentoRepo: IEnderecamentoRepository,
    private readonly configSistemaRepo?: IConfiguracaoSistemaRepository,
  ) {}

  async isIntegracaoAtiva(): Promise<boolean> {
    if (!this.configSistemaRepo) return false;
    try {
      const val = await this.configSistemaRepo.obterParametro(PARAM_INTEGRAR_ESTOQUE_ENDERECAMENTO);
      return String(val || '').trim().toLowerCase() === 'true';
    } catch {
      return false;
    }
  }

  private normalizarControle(controle?: string | null): string {
    return controle && controle.trim() ? controle.trim().toUpperCase() : ' ';
  }

  private async localizarRegistroTgWexp(
    codprod: number,
    codend?: number | null,
    controle?: string | null,
    preferirPicking = true,
  ): Promise<{
    codend: number;
    endereco: string;
    tipo: TipoEnderecoWMS;
    controle: string;
    estoque: number;
    separado: number;
    descrprod: string;
    possuiLotesNoPicking: boolean;
  } | null> {
    const ctrl = this.normalizarControle(controle);
    const ctrlSql = ctrl.replace(/'/g, "''");

    const filtroEnd = codend ? `AND EXP.CODEND = ${codend}` : preferirPicking ? `AND NVL(END.PICKING, 'N') = 'S'` : '';

    // 1. Tenta localizar correspondência exata de (codend, codprod, controle)
    const sqlExato = `
SELECT
    EXP.CODEND,
    NVL(TRIM(END.ENDERECO), TO_CHAR(EXP.CODEND)) AS ENDERECO,
    NVL(END.PICKING, 'N') AS EH_PICKING,
    NVL(TRIM(EXP.CONTROLE), ' ') AS CONTROLE,
    NVL(EXP.AD_ESTOQUE, 0) AS AD_ESTOQUE,
    NVL(EXP.AD_SEPARADO, 0) AS AD_SEPARADO,
    PRO.DESCRPROD
FROM TGWEXP EXP
JOIN TGWEND END ON END.CODEND = EXP.CODEND
JOIN TGFPRO PRO ON PRO.CODPROD = EXP.CODPROD
WHERE EXP.CODPROD = ${codprod}
  AND EXP.ATIVO = 'S'
  ${filtroEnd}
  AND NVL(TRIM(EXP.CONTROLE), ' ') = '${ctrl === ' ' ? ' ' : ctrlSql}'
  AND ROWNUM = 1
    `.trim();

    const respExato = await this.gateway.serviceCall<any>(
      'DbExplorerSP.executeQuery',
      { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sqlExato } },
      randomUUID(),
    );

    const row = respExato?.responseBody?.rows?.[0];
    if (row) {
      return {
        codend: Number(row[0]),
        endereco: String(row[1] || row[0]).trim(),
        tipo: String(row[2] || 'N').toUpperCase() === 'S' ? 'PICKING' : 'PULMAO',
        controle: String(row[3] || ' ').trim() || ' ',
        estoque: Number(row[4] || 0),
        separado: Number(row[5] || 0),
        descrprod: String(row[6] || '').trim(),
        possuiLotesNoPicking: String(row[3] || '').trim().length > 0,
      };
    }

    // 2. Se não veio lote informado, verifica se o produto possui registros com lote no endereço
    if (ctrl === ' ') {
      const sqlComLote = `
SELECT
    EXP.CODEND,
    NVL(TRIM(END.ENDERECO), TO_CHAR(EXP.CODEND)) AS ENDERECO,
    NVL(END.PICKING, 'N') AS EH_PICKING,
    NVL(TRIM(EXP.CONTROLE), ' ') AS CONTROLE,
    NVL(EXP.AD_ESTOQUE, 0) AS AD_ESTOQUE,
    NVL(EXP.AD_SEPARADO, 0) AS AD_SEPARADO,
    PRO.DESCRPROD
FROM TGWEXP EXP
JOIN TGWEND END ON END.CODEND = EXP.CODEND
JOIN TGFPRO PRO ON PRO.CODPROD = EXP.CODPROD
WHERE EXP.CODPROD = ${codprod}
  AND EXP.ATIVO = 'S'
  ${filtroEnd}
  AND TRIM(NVL(EXP.CONTROLE, ' ')) IS NOT NULL
  AND ROWNUM = 1
      `.trim();

      const respLote = await this.gateway.serviceCall<any>(
        'DbExplorerSP.executeQuery',
        { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sqlComLote } },
        randomUUID(),
      );
      const rowLote = respLote?.responseBody?.rows?.[0];
      if (rowLote) {
        return {
          codend: Number(rowLote[0]),
          endereco: String(rowLote[1] || rowLote[0]).trim(),
          tipo: String(rowLote[2] || 'N').toUpperCase() === 'S' ? 'PICKING' : 'PULMAO',
          controle: String(rowLote[3] || ' ').trim() || ' ',
          estoque: Number(rowLote[4] || 0),
          separado: Number(rowLote[5] || 0),
          descrprod: String(rowLote[6] || '').trim(),
          possuiLotesNoPicking: true,
        };
      }
    }

    return null;
  }

  private async salvarSaldosTgWexp(
    codend: number,
    codprod: number,
    controle: string,
    novoEstoque: number,
    novoSeparado: number,
  ): Promise<void> {
    const ctrl = this.normalizarControle(controle);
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
              '3': String(Number(novoEstoque.toFixed(4))),
              '4': String(Number(novoSeparado.toFixed(4))),
            },
          },
        ],
      },
    };
    await this.gateway.serviceCall<any>('DatasetSP.save', payload, randomUUID());
  }

  /**
   * Valida lote e saldo disponível no Picking e registra AD_SEPARADO += quantidade.
   * Só atua se a chave enderecamento_integrar_separacao_saida estiver ativa.
   */
  async verificarERegistrarSeparacao(params: {
    codend?: number | null;
    codprod: number;
    controle?: string | null;
    controlePedido?: string | null;
    quantidade: number;
    usuario: string;
    ordemCarga: number;
  }): Promise<VerificarSeparacaoResultado> {
    const ativa = await this.isIntegracaoAtiva();
    if (!ativa) {
      return { integracaoAtiva: false, sucesso: true };
    }

    const { codend, codprod, controle, controlePedido, quantidade, usuario, ordemCarga } = params;
    const ctrlInformado = this.normalizarControle(controle);
    const ctrlPedido = this.normalizarControle(controlePedido);

    // Checagem de lote do pedido
    if (ctrlPedido !== ' ' && ctrlInformado !== ' ' && ctrlPedido !== ctrlInformado) {
      return {
        integracaoAtiva: true,
        sucesso: false,
        mensagemErro: `Lote divergente! O pedido exige o lote '${ctrlPedido}', mas foi informado '${ctrlInformado}'.`,
      };
    }

    const ctrlBusca = ctrlInformado !== ' ' ? ctrlInformado : ctrlPedido;
    const reg = await this.localizarRegistroTgWexp(codprod, codend, ctrlBusca, true);

    if (!reg) {
      return {
        integracaoAtiva: true,
        sucesso: false,
        saldoInsuficiente: true,
        disponivelAtual: 0,
        mensagemErro:
          ctrlBusca !== ' '
            ? `Produto ${codprod} (Lote ${ctrlBusca}) sem saldo/vínculo ativo no Picking.`
            : `Produto ${codprod} sem vínculo ativo de Picking cadastrado na TGWEXP.`,
      };
    }

    // Se o picking controla lote e o operador não informou o lote
    if (reg.possuiLotesNoPicking && ctrlBusca === ' ') {
      return {
        integracaoAtiva: true,
        sucesso: false,
        exigeLote: true,
        mensagemErro: `Este produto controla lote no Picking (${reg.endereco}). Informe ou escaneie o lote para separar.`,
      };
    }

    const disponivel = Number(Math.max(0, reg.estoque - reg.separado).toFixed(4));
    if (quantidade > disponivel + 0.0001) {
      return {
        integracaoAtiva: true,
        sucesso: false,
        saldoInsuficiente: true,
        codendUtilizado: reg.codend,
        enderecoUtilizado: reg.endereco,
        estoqueAtual: reg.estoque,
        separadoAtual: reg.separado,
        disponivelAtual: disponivel,
        mensagemErro: `Saldo disponível insuficiente no Picking ${reg.endereco} (Disponível: ${disponivel}, Solicitado: ${quantidade}). Solicitação de reabastecimento enviada automaticamente para a empilhadeira.`,
      };
    }

    const novoSeparado = Number((reg.separado + quantidade).toFixed(4));
    await this.salvarSaldosTgWexp(reg.codend, codprod, reg.controle, reg.estoque, novoSeparado);

    await this.enderecamentoRepo.salvarHistorico({
      id: randomUUID(),
      codprod,
      descrprod: reg.descrprod,
      controle: reg.controle,
      tipoAcao: 'SEPARAR_ESTOQUE',
      codendDestino: reg.codend,
      enderecoDestino: reg.endereco,
      tipoDestino: reg.tipo,
      motivo: `Separação OC ${ordemCarga} (Est: ${reg.estoque} | Sep: ${reg.separado}→${novoSeparado})`,
      usuario,
      criadoEm: new Date().toISOString(),
    });

    return {
      integracaoAtiva: true,
      sucesso: true,
      codendUtilizado: reg.codend,
      enderecoUtilizado: reg.endereco,
      estoqueAtual: reg.estoque,
      separadoAtual: novoSeparado,
      disponivelAtual: Number(Math.max(0, reg.estoque - novoSeparado).toFixed(4)),
    };
  }

  /**
   * Estorna AD_SEPARADO ao anular/devolver bipagem na Separação.
   */
  async estornarSeparacao(params: {
    codend?: number | null;
    codprod: number;
    controle?: string | null;
    quantidade: number;
    usuario: string;
    ordemCarga?: number;
  }): Promise<void> {
    if (!(await this.isIntegracaoAtiva())) return;
    const { codend, codprod, controle, quantidade, usuario, ordemCarga } = params;
    const reg = await this.localizarRegistroTgWexp(codprod, codend, controle, true);
    if (!reg) return;

    const novoSeparado = Number(Math.max(0, reg.separado - quantidade).toFixed(4));
    await this.salvarSaldosTgWexp(reg.codend, codprod, reg.controle, reg.estoque, novoSeparado);

    await this.enderecamentoRepo.salvarHistorico({
      id: randomUUID(),
      codprod,
      descrprod: reg.descrprod,
      controle: reg.controle,
      tipoAcao: 'DEVOLVER_SEPARACAO',
      codendDestino: reg.codend,
      enderecoDestino: reg.endereco,
      tipoDestino: reg.tipo,
      motivo: `Estorno Separação${ordemCarga ? ` OC ${ordemCarga}` : ''} (Sep: ${reg.separado}→${novoSeparado})`,
      usuario,
      criadoEm: new Date().toISOString(),
    });
  }

  /**
   * Transfere AD_ESTOQUE do Pulmão para o Picking ao concluir tarefa de Reabastecimento.
   */
  async transferirPulmaoParaPicking(params: {
    codendPulmao?: number | null;
    codendPicking?: number | null;
    codprod: number;
    controle?: string | null;
    quantidade: number;
    usuario: string;
    ordemCarga?: number | null;
  }): Promise<void> {
    if (!(await this.isIntegracaoAtiva())) return;
    const { codendPulmao, codendPicking, codprod, controle, quantidade, usuario, ordemCarga } = params;
    if (!quantidade || quantidade <= 0) return;

    // 1. Abater do Pulmão (se informado)
    if (codendPulmao) {
      const regPulmao = await this.localizarRegistroTgWexp(codprod, codendPulmao, controle, false);
      if (regPulmao) {
        const novoEstPulmao = Number(Math.max(0, regPulmao.estoque - quantidade).toFixed(4));
        await this.salvarSaldosTgWexp(regPulmao.codend, codprod, regPulmao.controle, novoEstPulmao, regPulmao.separado);
        await this.enderecamentoRepo.salvarHistorico({
          id: randomUUID(),
          codprod,
          descrprod: regPulmao.descrprod,
          controle: regPulmao.controle,
          tipoAcao: 'AJUSTAR_ESTOQUE',
          codendOrigem: regPulmao.codend,
          enderecoOrigem: regPulmao.endereco,
          tipoOrigem: 'PULMAO',
          motivo: `Saída Reabastecimento${ordemCarga ? ` OC ${ordemCarga}` : ''} (Est: ${regPulmao.estoque}→${novoEstPulmao})`,
          usuario,
          criadoEm: new Date().toISOString(),
        });
      }
    }

    // 2. Somar no Picking
    const regPicking = await this.localizarRegistroTgWexp(codprod, codendPicking, controle, true);
    if (regPicking) {
      const novoEstPicking = Number((regPicking.estoque + quantidade).toFixed(4));
      await this.salvarSaldosTgWexp(regPicking.codend, codprod, regPicking.controle, novoEstPicking, regPicking.separado);
      await this.enderecamentoRepo.salvarHistorico({
        id: randomUUID(),
        codprod,
        descrprod: regPicking.descrprod,
        controle: regPicking.controle,
        tipoAcao: 'LANCAR_ESTOQUE',
        codendDestino: regPicking.codend,
        enderecoDestino: regPicking.endereco,
        tipoDestino: 'PICKING',
        motivo: `Entrada Reabastecimento${ordemCarga ? ` OC ${ordemCarga}` : ''} (Est: ${regPicking.estoque}→${novoEstPicking})`,
        usuario,
        criadoEm: new Date().toISOString(),
      });
    }
  }

  /**
   * Baixa definitiva (AD_ESTOQUE -= qtdConf, AD_SEPARADO -= qtdConf) ao finalizar Conferência de Saída (TGFCOI2).
   */
  async baixarPorConferenciaSaida(params: { nuConf: string; usuario?: string }): Promise<void> {
    if (!(await this.isIntegracaoAtiva())) return;
    const { nuConf, usuario = 'Sistema' } = params;
    const nuConfNum = Number(nuConf);
    if (!nuConfNum || Number.isNaN(nuConfNum)) return;

    const sqlItens = `
SELECT
    COI.CODPROD,
    NVL(TRIM(COI.CONTROLE), ' ') AS CONTROLE,
    SUM(NVL(COI.QTDCONF, 0)) AS QTD_CONFERIDA
FROM TGFCOI2 COI
WHERE COI.NUCONF = ${nuConfNum}
  AND NVL(COI.QTDCONF, 0) > 0
GROUP BY COI.CODPROD, NVL(TRIM(COI.CONTROLE), ' ')
    `.trim();

    const resp = await this.gateway.serviceCall<any>(
      'DbExplorerSP.executeQuery',
      { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sqlItens } },
      randomUUID(),
    );

    const rows: any[] = resp?.responseBody?.rows || [];
    for (const r of rows) {
      const codprod = Number(r[0]);
      const controle = String(r[1] || ' ').trim() || ' ';
      const qtdConf = Number(r[2] || 0);
      if (qtdConf <= 0) continue;

      const reg = await this.localizarRegistroTgWexp(codprod, null, controle, true);
      if (!reg) continue;

      const novoEstoque = Number(Math.max(0, reg.estoque - qtdConf).toFixed(4));
      const novoSeparado = Number(Math.max(0, reg.separado - qtdConf).toFixed(4));
      await this.salvarSaldosTgWexp(reg.codend, codprod, reg.controle, novoEstoque, novoSeparado);

      await this.enderecamentoRepo.salvarHistorico({
        id: randomUUID(),
        codprod,
        descrprod: reg.descrprod,
        controle: reg.controle,
        tipoAcao: 'BAIXAR_SEPARADO',
        codendOrigem: reg.codend,
        enderecoOrigem: reg.endereco,
        tipoOrigem: reg.tipo,
        motivo: `Baixa Conferência Saída #${nuConfNum} (Est: ${reg.estoque}→${novoEstoque} | Sep: ${reg.separado}→${novoSeparado})`,
        usuario,
        criadoEm: new Date().toISOString(),
      });
    }
  }
}
