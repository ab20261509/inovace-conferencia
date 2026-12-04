import { Client } from '@libsql/client';
import { getLibsqlClient } from '../database/libsqlClient.js';

export interface AppVersionConfig {
  id: string;
  versaoNome: string;
  versaoCodigo: number;
  urlDownload: string;
  obrigatoria: boolean;
  liberada: boolean;
  notas: string;
  atualizadoEm: string;
  atualizadoPor: string;
}

export class LibsqlAppVersionRepository {
  private client: Client;

  constructor(client?: Client) {
    this.client = client || getLibsqlClient();
  }

  async obterVersao(): Promise<AppVersionConfig> {
    const res = await this.client.execute(`
      SELECT * FROM app_version_config WHERE id = 'latest' LIMIT 1;
    `);

    if (res.rows.length === 0) {
      return {
        id: 'latest',
        versaoNome: '1.0',
        versaoCodigo: 1,
        urlDownload: '',
        obrigatoria: false,
        liberada: false,
        notas: '',
        atualizadoEm: new Date().toISOString(),
        atualizadoPor: 'SISTEMA',
      };
    }

    const row = res.rows[0];
    return {
      id: String(row.id),
      versaoNome: String(row.versao_nome || '1.0'),
      versaoCodigo: Number(row.versao_codigo || 1),
      urlDownload: String(row.url_download || ''),
      obrigatoria: Number(row.obrigatoria) === 1,
      liberada: Number(row.liberada) === 1,
      notas: String(row.notas || ''),
      atualizadoEm: String(row.atualizado_em || ''),
      atualizadoPor: String(row.atualizado_por || ''),
    };
  }

  async salvarVersao(dados: Partial<AppVersionConfig>, usuario: string): Promise<AppVersionConfig> {
    const atual = await this.obterVersao();

    const novo: AppVersionConfig = {
      ...atual,
      ...dados,
      atualizadoEm: new Date().toISOString(),
      atualizadoPor: usuario || atual.atualizadoPor || 'SISTEMA',
    };

    await this.client.execute({
      sql: `
        INSERT INTO app_version_config (id, versao_nome, versao_codigo, url_download, obrigatoria, liberada, notas, atualizado_em, atualizado_por)
        VALUES ('latest', ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          versao_nome = excluded.versao_nome,
          versao_codigo = excluded.versao_codigo,
          url_download = excluded.url_download,
          obrigatoria = excluded.obrigatoria,
          liberada = excluded.liberada,
          notas = excluded.notas,
          atualizado_em = excluded.atualizado_em,
          atualizado_por = excluded.atualizado_por;
      `,
      args: [
        novo.versaoNome,
        novo.versaoCodigo,
        novo.urlDownload,
        novo.obrigatoria ? 1 : 0,
        novo.liberada ? 1 : 0,
        novo.notas,
        novo.atualizadoEm,
        novo.atualizadoPor,
      ],
    });

    return novo;
  }
}
