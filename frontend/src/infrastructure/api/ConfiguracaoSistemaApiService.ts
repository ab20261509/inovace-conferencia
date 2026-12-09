import { httpClient } from './httpClient';

export interface ParametroSistema {
  chave: string;
  valor: string;
  descricao?: string;
  atualizadoEm?: string;
}

export interface NaturezaSankhya {
  codnat: number;
  descrnat: string;
}

export class ConfiguracaoSistemaApiService {
  async listarParametros(): Promise<Record<string, ParametroSistema>> {
    const response = await httpClient.get<Record<string, ParametroSistema>>('/api/configuracoes/sistema');
    return response.data;
  }

  async salvarParametro(chave: string, valor: string, descricao?: string): Promise<void> {
    await httpClient.put(`/api/configuracoes/sistema/${chave}`, { valor, descricao });
  }

  async listarNaturezas(params?: { termo?: string; codigos?: number[] }): Promise<NaturezaSankhya[]> {
    const query: Record<string, string> = {};
    if (params?.termo) query.termo = params.termo;
    if (params?.codigos && params.codigos.length > 0) query.codigos = params.codigos.join(',');
    const response = await httpClient.get<{ naturezas: NaturezaSankhya[] }>('/api/configuracoes/sistema/naturezas', {
      params: query,
    });
    return response.data.naturezas || [];
  }
}
