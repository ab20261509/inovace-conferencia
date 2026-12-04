import { IGatewayPort } from '../../../../domain/ports/IGatewayPort.js';
import { ISeparacaoRepository } from '../../../../domain/ports/ISeparacaoRepository.js';

export interface ConferenciaSaidaRecord {
  nunota: number;
  codEmp: number;
  dtFaturamento: string | null;
  dtInicioConferencia: string | null;
  nuConf: number | null;
  usuarioConferente: string | null;
  nroUnico: number;
  statusConferencia: string;
  statusSeparacao?: 'SEPARADO' | 'PARCIAL' | 'AGUARDANDO_REABASTECIMENTO' | 'EM_ANDAMENTO' | 'PENDENTE' | null;
  rotaEntrega: string | null;
  transportadora: string | null;
  ordemCarga: number | null;
  numNota: number;
  parceiro: string | null;
  obsPedido: string | null;
  qtdVolumes: number | null;
  qtdProdutosDistintos: number;
}

export interface GetConferenciaSaidaOutput {
  records: ConferenciaSaidaRecord[];
  total: number;
  timeQuery: string;
}

/**
 * Use Case: Listar pedidos pendentes de conferência de saída
 * Usa DbExplorerSP.executeQuery para query SQL complexa com JOINs
 */
export class GetConferenciaSaidaUseCase {
  constructor(
    private readonly gateway: IGatewayPort,
    private readonly separacaoRepo?: ISeparacaoRepository,
  ) {}

  async execute(correlationId?: string): Promise<GetConferenciaSaidaOutput> {
    const sql = `
SELECT
    CAB.NUNOTA,
    CAB.CODEMP,
    CAB.DTFATUR AS DT_FATURAMENTO,
    CON.DHINICONF AS DT_INICIO_CONFERENCIA,
    CON.NUCONF,
    CAB.AD_USUARIOCONF AS USUARIO_CONFERENTE,
    CAB.NUNOTA AS NRO_UNICO,
    DECODE(CON.STATUS||CON2.STATUS,'A','Em andamento',
                  'D','Finalizada Divergente',
                  'F', 'Finalizada OK',
                  'R', 'Aguardando recontagem',
                  'RR', 'Aguardando recontagem',
                  'AR', 'Recontagem em Andamento',
                  'FR', 'Recontagem Finalizada OK',
                  'Aguardando Conferência')
    AS STATUS_CONFERENCIA,
    ROT.DESCRROTA AS ROTA_ENTREGA,
    TRANS.RAZAOSOCIAL AS TRANSPORTADORA,
    CAB.ORDEMCARGA,
    CAB.NUMNOTA,
    PAR.RAZAOSOCIAL AS PARCEIRO,
    CAB.OBSERVACAO AS OBS_PEDIDO,
    CAB.QTDVOL AS QTD_VOLUMES,
    ITE.QTD_PRODUTOS_DISTINTOS,
    ORD.AD_STATUSSEP AS STATUS_SEPARACAO_ERP
FROM TGFCAB CAB
INNER JOIN TGFTOP TOP
        ON TOP.CODTIPOPER = CAB.CODTIPOPER
       AND TOP.DHALTER = CAB.DHTIPOPER
LEFT JOIN TGFCON2 CON
       ON CON.NUCONF = CAB.NUCONFATUAL
LEFT JOIN TGFCON2 CON2
       ON CON2.NUCONF = CON.NUCONFORIG
LEFT JOIN TGFPAR PAR
       ON PAR.CODPARC = CAB.CODPARC
LEFT JOIN TGFPAR TRANS
       ON TRANS.CODPARC = CAB.CODPARCTRANSP
LEFT JOIN TGFORD ORD
       ON ORD.ORDEMCARGA = CAB.ORDEMCARGA
      AND ORD.CODEMP = CAB.CODEMP
LEFT JOIN (
    SELECT RTP.CODPARC, MIN(ROT.DESCRROTA) AS DESCRROTA
    FROM TGFRTP RTP
    INNER JOIN TGFROT ROT ON ROT.CODROTA = RTP.CODROTA
    GROUP BY RTP.CODPARC
) ROT ON ROT.CODPARC = CAB.CODPARC
INNER JOIN (
    SELECT I.NUNOTA, COUNT(DISTINCT I.CODPROD) AS QTD_PRODUTOS_DISTINTOS
    FROM TGFITE I
    GROUP BY I.NUNOTA
) ITE ON ITE.NUNOTA = CAB.NUNOTA
WHERE CAB.TIPMOV = 'P'
    AND CAB.PENDENTE = 'S'
    AND CAB.STATUSNOTA = 'L'
    AND NOT EXISTS (
        SELECT 1 FROM TGFVAR WHERE NUNOTAORIG = CAB.NUNOTA
    )
    
    AND NVL(TOP.NUCCO,0) > 0
    AND CAB.CODVEND NOT IN (43)
    AND NVL(CON.STATUS,'S') IN ('A','R','S')
    `.trim();

    const response = await this.gateway.serviceCall<any>(
      'DbExplorerSP.executeQuery',
      {
        serviceName: 'DbExplorerSP.executeQuery',
        requestBody: { sql },
      },
      correlationId,
    );

    const body = response.responseBody;
    const timeQuery = body?.timeQuery || '';
    if (timeQuery) {
      console.log(`[GetConferenciaSaida] Query Sankhya: ${timeQuery}`);
    }

    const rows: any[] = body?.rows || [];
    const metadata: { name: string }[] = body?.fieldsMetadata || [];

    // Mapear status de sessões locais de separação (e itens por nunota) para conferência cruzada
    const mapaSeparacaoLocal = new Map<number, { status: string; itens: any[] }>();
    if (this.separacaoRepo) {
      const ordensCargaUnicas = [
        ...new Set(
          rows
            .map((r) => {
              const idx = metadata.findIndex((m) => m.name === 'ORDEMCARGA');
              return idx >= 0 && r[idx] != null ? Number(r[idx]) : null;
            })
            .filter((oc): oc is number => oc != null && !isNaN(oc) && oc > 0),
        ),
      ];

      await Promise.all(
        ordensCargaUnicas.map(async (oc) => {
          try {
            const sep = await this.separacaoRepo!.buscarPorOrdemCarga(oc);
            if (sep) {
              const itens = await this.separacaoRepo!.listarItens(sep.id);
              mapaSeparacaoLocal.set(oc, { status: sep.status, itens });
            }
          } catch {
            // Silencioso para não travar a lista de conferências
          }
        }),
      );
    }

    const records: ConferenciaSaidaRecord[] = rows.map((row) => {
      const obj: Record<string, any> = {};
      metadata.forEach((field, index) => {
        obj[field.name] = row[index];
      });

      const oc = obj.ORDEMCARGA != null ? Number(obj.ORDEMCARGA) : null;
      const nunotaNum = Number(obj.NUNOTA);
      const localData = oc ? mapaSeparacaoLocal.get(oc) : null;
      const localStatus = localData?.status || null;
      const erpStatusSep = obj.STATUS_SEPARACAO_ERP ? String(obj.STATUS_SEPARACAO_ERP).trim().toUpperCase() : null;

      let statusSeparacao: 'SEPARADO' | 'PARCIAL' | 'AGUARDANDO_REABASTECIMENTO' | 'EM_ANDAMENTO' | 'PENDENTE' | null = null;

      if (localData && localData.itens.length > 0) {
        const itensPedido = localData.itens.filter(
          (i) => Number(i.nunota) === nunotaNum && i.statusItem !== 'REMOVIDO_ERP',
        );
        if (itensPedido.length > 0) {
          const itensAtivos = itensPedido.filter((i) => i.statusItem !== 'CORTADO_DEFINITIVO');
          const todosSeparados =
            itensAtivos.length > 0 &&
            itensAtivos.every((i) => i.statusItem === 'SEPARADO' || Number(i.qtdSeparada || 0) >= Number(i.qtdEsperada || 0));
          const algumAguardandoReab =
            itensAtivos.some((i) => i.statusItem === 'AGUARDANDO_REABASTECIMENTO') ||
            (localStatus === 'AGUARDANDO_REABASTECIMENTO' && !todosSeparados);
          const algumSeparado = itensAtivos.some((i) => Number(i.qtdSeparada || 0) > 0);

          if (todosSeparados) {
            statusSeparacao = 'SEPARADO';
          } else if (algumAguardandoReab) {
            statusSeparacao = 'AGUARDANDO_REABASTECIMENTO';
          } else if (algumSeparado) {
            statusSeparacao = 'PARCIAL';
          } else if (localStatus === 'EM_ANDAMENTO' || localStatus === 'REABASTECIDO') {
            statusSeparacao = 'EM_ANDAMENTO';
          } else {
            statusSeparacao = 'PENDENTE';
          }
        }
      }

      if (!statusSeparacao) {
        if (localStatus === 'FINALIZADA' || (localStatus == null && erpStatusSep === 'F')) {
          statusSeparacao = 'SEPARADO';
        } else if (localStatus === 'AGUARDANDO_REABASTECIMENTO') {
          statusSeparacao = 'AGUARDANDO_REABASTECIMENTO';
        } else if (localStatus === 'EM_ANDAMENTO' || localStatus === 'REABASTECIDO') {
          statusSeparacao = 'EM_ANDAMENTO';
        } else if (oc != null && oc > 0) {
          statusSeparacao = 'PENDENTE';
        }
      }

      return {
        nunota: obj.NUNOTA,
        codEmp: obj.CODEMP,
        dtFaturamento: obj.DT_FATURAMENTO || null,
        dtInicioConferencia: obj.DT_INICIO_CONFERENCIA || null,
        nuConf: obj.NUCONF || null,
        usuarioConferente: obj.USUARIO_CONFERENTE || null,
        nroUnico: obj.NRO_UNICO,
        statusConferencia: obj.STATUS_CONFERENCIA,
        statusSeparacao,
        rotaEntrega: obj.ROTA_ENTREGA || null,
        transportadora: obj.TRANSPORTADORA || null,
        ordemCarga: obj.ORDEMCARGA || null,
        numNota: obj.NUMNOTA,
        parceiro: obj.PARCEIRO || null,
        obsPedido: obj.OBS_PEDIDO || null,
        qtdVolumes: obj.QTD_VOLUMES || null,
        qtdProdutosDistintos: obj.QTD_PRODUTOS_DISTINTOS || 0,
      };
    });

    // Priorizar pedidos com status SEPARADO (100% separados) no topo da fila
    const prioridadeStatus = (st?: string | null): number => {
      if (st === 'SEPARADO') return 0;
      if (st === 'PARCIAL') return 1;
      if (st === 'EM_ANDAMENTO') return 2;
      if (st === 'AGUARDANDO_REABASTECIMENTO') return 3;
      if (st === 'PENDENTE') return 4;
      return 5;
    };
    records.sort((a, b) => prioridadeStatus(a.statusSeparacao) - prioridadeStatus(b.statusSeparacao));

    return {
      records,
      total: records.length,
      timeQuery: body?.timeQuery || '',
    };
  }
}
