import { randomUUID } from 'node:crypto';
import { IGatewayPort } from '../../../domain/ports/IGatewayPort.js';
import { DivergenciaEstoqueItem } from '../../../domain/entities/Enderecamento.js';

export class ListarDivergenciasEstoqueUseCase {
  constructor(private readonly gateway: IGatewayPort) {}

  async execute(limite = 100): Promise<DivergenciaEstoqueItem[]> {
    const lim = Math.min(Math.max(1, Number(limite) || 100), 300);

    const sql = `
SELECT * FROM (
  SELECT
      PRO.CODPROD,
      PRO.DESCRPROD,
      PRO.REFERENCIA,
      NVL(PRO.CODVOL, 'UN') AS CODVOL,
      NVL(ERP.ESTOQUE_FISICO, 0) AS ESTOQUE_ERP_FISICO,
      NVL(ERP.SALDO_DISPONIVEL, 0) AS ESTOQUE_ERP_DISPONIVEL,
      NVL(WMS.TOTAL_ENDERECO, 0) AS TOTAL_NOS_ENDERECOS,
      NVL(WMS.TOTAL_SEPARADO, 0) AS TOTAL_SEPARADO_ENDERECOS,
      (NVL(WMS.TOTAL_ENDERECO, 0) - NVL(ERP.ESTOQUE_FISICO, 0)) AS DIVERGENCIA
  FROM TGFPRO PRO
  JOIN (
      SELECT
          EXP.CODPROD,
          SUM(NVL(EXP.AD_ESTOQUE, 0)) AS TOTAL_ENDERECO,
          SUM(NVL(EXP.AD_SEPARADO, 0)) AS TOTAL_SEPARADO
      FROM TGWEXP EXP
      WHERE EXP.ATIVO = 'S'
      GROUP BY EXP.CODPROD
  ) WMS ON WMS.CODPROD = PRO.CODPROD
  LEFT JOIN (
      SELECT
          EST.CODPROD,
          SUM(NVL(EST.ESTOQUE, 0)) AS ESTOQUE_FISICO,
          SUM(NVL(EST.ESTOQUE, 0) - NVL(EST.RESERVADO, 0)) AS SALDO_DISPONIVEL
      FROM TGFEST EST
      WHERE NVL(EST.TIPO, 'P') = 'P'
      GROUP BY EST.CODPROD
  ) ERP ON ERP.CODPROD = PRO.CODPROD
  WHERE PRO.ATIVO = 'S'
    AND ABS(NVL(WMS.TOTAL_ENDERECO, 0) - NVL(ERP.ESTOQUE_FISICO, 0)) > 0.0001
  ORDER BY ABS(NVL(WMS.TOTAL_ENDERECO, 0) - NVL(ERP.ESTOQUE_FISICO, 0)) DESC, PRO.CODPROD ASC
)
WHERE ROWNUM <= ${lim}
    `.trim();

    const resp = await this.gateway.serviceCall<any>(
      'DbExplorerSP.executeQuery',
      { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql } },
      randomUUID(),
    );

    const rows: any[] = resp?.responseBody?.rows || [];
    return rows.map((r) => ({
      codprod: Number(r[0]),
      descrprod: String(r[1] || '').trim(),
      referencia: r[2] ? String(r[2]).trim() : null,
      codvol: String(r[3] || 'UN').trim(),
      estoqueErpFisico: Number(r[4] || 0),
      estoqueErpDisponivel: Number(r[5] || 0),
      totalNosEnderecos: Number(r[6] || 0),
      totalSeparadoEnderecos: Number(r[7] || 0),
      divergenciaEstoque: Number(r[8] || 0),
    }));
  }
}
