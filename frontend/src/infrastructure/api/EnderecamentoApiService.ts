import { httpClient } from './httpClient';

export type TipoAcaoEnderecamento =
  | 'VINCULAR'
  | 'MOVER'
  | 'RETIRAR'
  | 'DEFINIR_PICKING'
  | 'CADASTRAR'
  | 'LANCAR_ESTOQUE'
  | 'AJUSTAR_ESTOQUE'
  | 'SEPARAR_ESTOQUE'
  | 'DEVOLVER_SEPARACAO'
  | 'BAIXAR_SEPARADO';

export type TipoOperacaoEstoqueEndereco =
  | 'LANCAR_ESTOQUE'
  | 'AJUSTAR_ESTOQUE'
  | 'SEPARAR_ESTOQUE'
  | 'DEVOLVER_SEPARACAO'
  | 'BAIXAR_SEPARADO';

export type TipoEnderecoWMS = 'PICKING' | 'PULMAO';

export interface CadastrarProdutoEnderecoParams {
  codigoEndereco: string;
  termoProduto: string;
  controle?: string;
  confirmarSubstituicaoPicking?: boolean;
  motivo?: string;
}

export interface CadastrarProdutoEnderecoResponse {
  status: 'SUCESSO' | 'JA_CADASTRADO' | 'EXIGE_CONFIRMACAO_PICKING';
  mensagem: string;
  produto: {
    codprod: number;
    descrprod: string;
    codbarra?: string | null;
    codvol: string;
    controle: string;
  };
  endereco: {
    codend: number;
    endereco: string;
    descrend?: string | null;
    tipo: TipoEnderecoWMS;
  };
  pickingAnterior?: {
    codend: number;
    endereco: string;
  } | null;
}

export interface EnderecoVinculado {
  codend: number;
  endereco: string;
  descrend?: string | null;
  tipo: TipoEnderecoWMS;
  controle: string;
  ativo: boolean;
  dtInicio?: string | null;
  dtFim?: string | null;
  estoqueEndereco?: number;
  separadoEndereco?: number;
  disponivelEndereco?: number;
}

export interface ProdutoEnderecamentoDetalhe {
  codprod: number;
  descrprod: string;
  referencia?: string | null;
  codbarra?: string | null;
  codvol: string;
  tipconrest?: string | null;
  estoqueTotal: number;
  estoqueErpFisico?: number;
  estoqueErpDisponivel?: number;
  totalNosEnderecos?: number;
  totalSeparadoEnderecos?: number;
  divergenciaEstoque?: number;
  temDivergencia?: boolean;
  picking: EnderecoVinculado | null;
  pulmoes: EnderecoVinculado[];
}

export interface DivergenciaEstoqueItem {
  codprod: number;
  descrprod: string;
  referencia?: string | null;
  codvol: string;
  estoqueErpFisico: number;
  estoqueErpDisponivel: number;
  totalNosEnderecos: number;
  totalSeparadoEnderecos: number;
  divergenciaEstoque: number;
}

export interface EnderecoAnaliticoItem {
  codend: number;
  endereco: string;
  descrend?: string | null;
  tipo: TipoEnderecoWMS;
  ativo: boolean;
  totalProdutos: number;
}

export interface EnderecoOcupacaoDetalhe {
  codend: number;
  endereco: string;
  descrend?: string | null;
  tipo: TipoEnderecoWMS;
  ativo: boolean;
  produtos: {
    codprod: number;
    descrprod: string;
    referencia?: string | null;
    codbarra?: string | null;
    controle: string;
    codvol: string;
    dtInicio?: string | null;
  }[];
}

export interface RegistroHistoricoEnderecamento {
  id: string;
  codprod: number;
  descrprod?: string | null;
  controle: string;
  tipoAcao: TipoAcaoEnderecamento;
  codendOrigem?: number | null;
  enderecoOrigem?: string | null;
  tipoOrigem?: TipoEnderecoWMS | null;
  codendDestino?: number | null;
  enderecoDestino?: string | null;
  tipoDestino?: TipoEnderecoWMS | null;
  motivo?: string | null;
  usuario: string;
  criadoEm: string;
}

export class EnderecamentoApiService {
  async listarAnalitico(filtros?: {
    termo?: string;
    deposito?: string;
    rua?: string;
    torre?: string;
    nivel?: string;
    pos?: string;
    tipo?: 'TODOS' | 'PICKING' | 'PULMAO';
    ocupacao?: 'TODOS' | 'LIVRES' | 'OCUPADOS';
    limite?: number;
  }): Promise<EnderecoAnaliticoItem[]> {
    const res = await httpClient.get<any>('/api/enderecamento/analitico', {
      params: filtros,
    });
    return res.data.enderecos || [];
  }

  async buscarPorProduto(termo: string, limite = 20): Promise<ProdutoEnderecamentoDetalhe[]> {
    const res = await httpClient.get<any>('/api/enderecamento/por-produto', {
      params: { termo, limite },
    });
    return res.data.produtos || [];
  }

  async buscarPorCodprods(codprods: number[]): Promise<ProdutoEnderecamentoDetalhe[]> {
    if (!codprods || codprods.length === 0) return [];
    const res = await httpClient.get<any>('/api/enderecamento/por-produto', {
      params: { codprods: codprods.join(','), limite: codprods.length },
    });
    return res.data.produtos || [];
  }

  async buscarPorEndereco(termo: string): Promise<EnderecoOcupacaoDetalhe> {
    const res = await httpClient.get<any>('/api/enderecamento/por-endereco', {
      params: { termo },
    });
    return res.data.endereco;
  }

  async cadastrar(dados: CadastrarProdutoEnderecoParams): Promise<CadastrarProdutoEnderecoResponse> {
    const res = await httpClient.post<CadastrarProdutoEnderecoResponse>('/api/enderecamento/cadastrar', dados);
    return res.data;
  }

  async vincular(dados: {
    codprod: number;
    codigoEndereco: string;
    controle?: string;
    tipoEndereco?: TipoEnderecoWMS;
    motivo?: string;
  }): Promise<{ sucesso: boolean; mensagem: string; codend: number; endereco: string; tipo: TipoEnderecoWMS }> {
    const res = await httpClient.post<any>('/api/enderecamento/vincular', dados);
    return res.data;
  }

  async movimentar(dados: {
    codprod: number;
    codendOrigem: number;
    codigoEnderecoDestino: string;
    controle?: string;
    motivo?: string;
  }): Promise<{ sucesso: boolean; mensagem: string; enderecoOrigem: string; enderecoDestino: string }> {
    const res = await httpClient.post<any>('/api/enderecamento/movimentar', dados);
    return res.data;
  }

  async desenderecar(dados: {
    codprod: number;
    codend: number;
    controle?: string;
    motivo?: string;
  }): Promise<{ sucesso: boolean; mensagem: string; endereco: string }> {
    const res = await httpClient.post<any>('/api/enderecamento/desenderecar', dados);
    return res.data;
  }

  async listarHistorico(filtros?: {
    codprod?: number;
    codend?: number;
    tipoAcao?: string;
    usuario?: string;
    dataInicio?: string;
    dataFim?: string;
    limite?: number;
  }): Promise<RegistroHistoricoEnderecamento[]> {
    const res = await httpClient.get<any>('/api/enderecamento/historico', { params: filtros });
    return res.data.historico || [];
  }

  async atualizarEndereco(
    codend: number,
    dados: { ativo: boolean; picking: boolean }
  ): Promise<{ sucesso: boolean; mensagem: string; codend: number; ativo: boolean; picking: boolean }> {
    const res = await httpClient.patch<any>(`/api/enderecamento/endereco/${codend}`, dados);
    return res.data;
  }

  async movimentarEstoque(dados: {
    codend: number;
    codprod: number;
    controle?: string;
    tipoOperacao: TipoOperacaoEstoqueEndereco;
    quantidade: number;
    motivo?: string;
  }): Promise<{
    sucesso: boolean;
    mensagem: string;
    estoqueAtual: number;
    separadoAtual: number;
    disponivelAtual: number;
  }> {
    const res = await httpClient.post<any>('/api/enderecamento/estoque', dados);
    return res.data;
  }

  async listarDivergencias(limite = 100): Promise<DivergenciaEstoqueItem[]> {
    const res = await httpClient.get<any>('/api/enderecamento/divergencias', { params: { limite } });
    return res.data.divergencias || [];
  }
}

export const enderecamentoApiService = new EnderecamentoApiService();
