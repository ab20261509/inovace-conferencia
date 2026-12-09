import { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { IConfiguracaoSistemaRepository } from '../../../domain/ports/IConfiguracaoSistemaRepository.js';
import { IGatewayPort } from '../../../domain/ports/IGatewayPort.js';

export class ConfiguracaoSistemaController {
  constructor(
    private readonly configSistemaRepo: IConfiguracaoSistemaRepository,
    private readonly gateway?: IGatewayPort,
  ) {}

  /**
   * GET /api/configuracoes/sistema
   * Retorna os parâmetros globais do sistema
   */
  async listar(req: Request, res: Response): Promise<void> {
    try {
      const parametros = await this.configSistemaRepo.listarParametros();
      res.status(200).json(parametros);
    } catch (err: any) {
      console.error('❌ Erro em /api/configuracoes/sistema:', err);
      res.status(500).json({ error: err.message || 'Erro ao listar parâmetros do sistema' });
    }
  }

  /**
   * PUT /api/configuracoes/sistema/:chave
   * Atualiza o valor de um parâmetro do sistema
   */
  async salvar(req: Request, res: Response): Promise<void> {
    try {
      const chave = String(req.params.chave || '').trim();
      const { valor, descricao } = req.body;

      if (!chave || valor === undefined) {
        res.status(400).json({ error: 'Chave e valor são obrigatórios.' });
        return;
      }

      await this.configSistemaRepo.salvarParametro(chave, String(valor), descricao);
      res.status(200).json({ success: true, chave, valor: String(valor) });
    } catch (err: any) {
      console.error('❌ Erro em PUT /api/configuracoes/sistema/:chave:', err);
      res.status(500).json({ error: err.message || 'Erro ao salvar parâmetro do sistema' });
    }
  }

  /**
   * GET /api/configuracoes/sistema/naturezas?termo=...&codigos=...
   * Busca naturezas (TGFNAT) no Sankhya por código, descrição ou lista de códigos
   */
  async listarNaturezas(req: Request, res: Response): Promise<void> {
    try {
      if (!this.gateway) {
        res.status(500).json({ error: 'Gateway Sankhya não disponível.' });
        return;
      }

      const termo = String(req.query.termo || '').trim().toUpperCase().replace(/'/g, "''");
      const codigosRaw = String(req.query.codigos || '').trim();
      const codigosArr = codigosRaw
        ? codigosRaw
            .split(',')
            .map((c) => Number(c.trim()))
            .filter((n) => !Number.isNaN(n) && n > 0)
        : [];

      let where = "NVL(NAT.ATIVA, 'S') = 'S'";
      if (codigosArr.length > 0) {
        where = `NAT.CODNAT IN (${codigosArr.join(',')})`;
      } else if (termo) {
        if (/^\d+$/.test(termo)) {
          where += ` AND (TO_CHAR(NAT.CODNAT) LIKE '${termo}%' OR UPPER(NAT.DESCRNAT) LIKE '%${termo}%')`;
        } else {
          where += ` AND UPPER(NAT.DESCRNAT) LIKE '%${termo}%'`;
        }
      }

      const sql = `
SELECT * FROM (
  SELECT NAT.CODNAT, TRIM(NAT.DESCRNAT) AS DESCRNAT
  FROM TGFNAT NAT
  WHERE ${where}
  ORDER BY NAT.CODNAT ASC
)
WHERE ROWNUM <= ${codigosArr.length > 0 ? Math.max(50, codigosArr.length) : 30}
      `.trim();

      const response = await this.gateway.serviceCall<any>(
        'DbExplorerSP.executeQuery',
        { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql } },
        randomUUID(),
      );

      const rows: any[] = response?.responseBody?.rows || [];
      const naturezas = rows.map((r) => ({
        codnat: Number(r[0]),
        descrnat: String(r[1] || '').trim(),
      }));

      res.status(200).json({ naturezas });
    } catch (err: any) {
      console.error('❌ Erro em GET /api/configuracoes/sistema/naturezas:', err);
      res.status(500).json({ error: err.message || 'Erro ao buscar naturezas na TGFNAT.' });
    }
  }
}
