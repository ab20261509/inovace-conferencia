import { useState, useEffect, useMemo, ReactNode } from 'react';
import { useAuth } from '../../application/contexts/AuthContext';
import { AcessosApiService } from '../../infrastructure/api/AcessosApiService';
import { ConfiguracaoTelasApiService } from '../../infrastructure/api/ConfiguracaoTelasApiService';
import { ConfiguracaoSistemaApiService } from '../../infrastructure/api/ConfiguracaoSistemaApiService';
import { appUpdateService, ArquivoApkItem, StatusCompilacaoApk } from '../../application/services/AppUpdateService';
import { UsuarioAcessoInfo, ModulosUsuario } from '../../domain/models/Auth';
import { CatalogoTela, CamposSensiveisConfig } from '../../domain/models/ConfiguracaoTela';
import { AppLayout, AppHeader, Campo, Container } from '../components';
import { Loading } from '../components/Loading/Loading';
import './GestaoAcessos.css';

const acessosService = new AcessosApiService();
const configTelasService = new ConfiguracaoTelasApiService();
const configSistemaService = new ConfiguracaoSistemaApiService();

function formatarAcesso(isoDate?: string): string {
  if (!isoDate) return 'Aguardando 1º login';
  try {
    const data = new Date(isoDate);
    const agora = new Date();
    const ehHoje = data.toDateString() === agora.toDateString();
    const hora = data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    if (ehHoje) {
      return `Hoje às ${hora}`;
    }
    const dia = data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    return `${dia} às ${hora}`;
  } catch {
    return isoDate;
  }
}

export function GestaoAcessosPage() {
  const { temPermissao, user, carregarPermissoes } = useAuth();
  const [abaAtiva, setAbaAtiva] = useState<'usuarios' | 'telas' | 'parametros'>('usuarios');

  // Estados Aba 1: Usuários
  const [usuarios, setUsuarios] = useState<UsuarioAcessoInfo[]>([]);
  const [loadingUsuarios, setLoadingUsuarios] = useState(true);
  const [salvandoId, setSalvandoId] = useState<number | null>(null);
  const [busca, setBusca] = useState('');
  const [usuarioDrawerId, setUsuarioDrawerId] = useState<number | null>(null);

  const usuarioDrawer = useMemo(() => {
    return usuarios.find((u) => u.codUsu === usuarioDrawerId) || null;
  }, [usuarios, usuarioDrawerId]);

  // Fechar gaveta lateral ao pressionar Escape
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && usuarioDrawerId !== null) {
        setUsuarioDrawerId(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [usuarioDrawerId]);

  // Estados Aba 2: Campos por Tela
  const [catalogoTelas, setCatalogoTelas] = useState<CatalogoTela[]>([]);
  const [configCampos, setConfigCampos] = useState<CamposSensiveisConfig>({});
  const [telaSelecionadaId, setTelaSelecionadaId] = useState<string>('conferencia_saida');
  const [loadingTelas, setLoadingTelas] = useState(false);
  const [salvandoTela, setSalvandoTela] = useState(false);

  // Estados Aba 3: Parâmetros Operacionais
  const [paramN1Ativo, setParamN1Ativo] = useState<boolean>(true);
  const [paramN2Ativo, setParamN2Ativo] = useState<boolean>(true);
  const [paramShelfLifeDias, setParamShelfLifeDias] = useState<number>(90);
  const [loadingParametros, setLoadingParametros] = useState<boolean>(false);
  const [paramIntegrarEnderecamentoSaida, setParamIntegrarEnderecamentoSaida] = useState<boolean>(false);
  const [naturezasPermitidas, setNaturezasPermitidas] = useState<Array<{ codnat: number; descrnat: string }>>([]);
  const [buscaNatureza, setBuscaNatureza] = useState<string>('');
  const [resultadosNatureza, setResultadosNatureza] = useState<Array<{ codnat: number; descrnat: string }>>([]);
  const [buscandoNatureza, setBuscandoNatureza] = useState<boolean>(false);
  const [naturezasConfigAberta, setNaturezasConfigAberta] = useState<boolean>(false);
  const [salvandoParametro, setSalvandoParametro] = useState<boolean>(false);
  const [salvandoShelfLife, setSalvandoShelfLife] = useState<boolean>(false);
  const [descricoesAbertas, setDescricoesAbertas] = useState<{ n1: boolean; n2: boolean; shelfLife: boolean; versaoApp: boolean }>({
    n1: false,
    n2: false,
    shelfLife: false,
    versaoApp: false,
  });

  // Parâmetros de Versão do App Android (Google Drive / Nuvem)
  const [configVersaoApp, setConfigVersaoApp] = useState<{
    versaoNome: string;
    versaoCodigo: number;
    urlDownload: string;
    obrigatoria: boolean;
    notas: string;
    liberada: boolean;
  }>({
    versaoNome: '1.0',
    versaoCodigo: 1,
    urlDownload: '',
    obrigatoria: false,
    notas: '',
    liberada: false,
  });

  // Guarda os dados da versão anterior / vigente salva no servidor como referência
  const [versaoSalvaServidor, setVersaoSalvaServidor] = useState<{
    versaoNome: string;
    versaoCodigo: number;
    urlDownload: string;
    liberada: boolean;
  }>({
    versaoNome: '1.0',
    versaoCodigo: 1,
    urlDownload: '',
    liberada: false,
  });
  const [salvandoVersaoApp, setSalvandoVersaoApp] = useState<boolean>(false);
  const [arquivosApk, setArquivosApk] = useState<ArquivoApkItem[]>([]);
  const [carregandoArquivosApk, setCarregandoArquivosApk] = useState<boolean>(false);
  const [uploadingApk, setUploadingApk] = useState<boolean>(false);
  const [progressoUpload, setProgressoUpload] = useState<number>(0);
  const [caminhoPastaBusca, setCaminhoPastaBusca] = useState<string>(() => {
    try {
      return localStorage.getItem('CONFERCHECK_LAST_APK_IMPORT_PATH') || '';
    } catch {
      return '';
    }
  });
  const [versoesPorArquivo, setVersoesPorArquivo] = useState<Record<string, {
    versaoNome: string;
    versaoCodigo: number;
    obrigatoria: boolean;
    notas: string;
  }>>({});
  const [mostrarNotasModal, setMostrarNotasModal] = useState<boolean>(false);
  const [escaneandoPasta, setEscaneandoPasta] = useState<boolean>(false);
  const [feedbackVersaoLocal, setFeedbackVersaoLocal] = useState<{ tipo: 'sucesso' | 'erro' | 'aviso'; texto: string } | null>(null);

  // Estados da Compilação de Novo APK
  const [modalCompilacaoAberto, setModalCompilacaoAberto] = useState<boolean>(false);
  const [compilacaoVersaoNome, setCompilacaoVersaoNome] = useState<string>('2.2');
  const [compilacaoVersaoCodigo, setCompilacaoVersaoCodigo] = useState<number>(3);
  const [statusCompilacao, setStatusCompilacao] = useState<StatusCompilacaoApk | null>(null);
  const [compilandoProcesso, setCompilandoProcesso] = useState<boolean>(false);

  const toggleDescricao = (nivel: 'n1' | 'n2' | 'shelfLife' | 'versaoApp') => {
    setDescricoesAbertas((prev) => ({
      ...prev,
      [nivel]: !prev[nivel],
    }));
  };

  const [feedback, setFeedback] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null);

  const podeAcessar = temPermissao('gerenciar_acessos');

  // Carregar dados de usuários
  useEffect(() => {
    if (!podeAcessar) return;

    let cancelado = false;
    async function carregarUsuarios() {
      setLoadingUsuarios(true);
      try {
        const dados = await acessosService.listarUsuarios();
        if (!cancelado) {
          setUsuarios(dados);
        }
      } catch (err: any) {
        if (!cancelado) {
          setFeedback({
            tipo: 'erro',
            texto: err.response?.data?.error || 'Erro ao carregar lista de usuários.',
          });
        }
      } finally {
        if (!cancelado) setLoadingUsuarios(false);
      }
    }

    carregarUsuarios();
    return () => {
      cancelado = true;
    };
  }, [podeAcessar]);

  // Carregar dados de catálogo de telas e campos sensíveis
  useEffect(() => {
    if (!podeAcessar) return;

    let cancelado = false;
    async function carregarConfigTelas() {
      setLoadingTelas(true);
      try {
        const resp = await configTelasService.listarConfiguracaoTelas();
        if (!cancelado) {
          setCatalogoTelas(resp.catalogo);
          setConfigCampos(resp.configuracao);
          if (resp.catalogo.length > 0 && !resp.catalogo.some((t) => t.idTela === telaSelecionadaId)) {
            setTelaSelecionadaId(resp.catalogo[0].idTela);
          }
        }
      } catch (err: any) {
        if (!cancelado) {
          setFeedback({
            tipo: 'erro',
            texto: err.response?.data?.error || 'Erro ao carregar catálogo de telas e campos.',
          });
        }
      } finally {
        if (!cancelado) setLoadingTelas(false);
      }
    }

    carregarConfigTelas();
    return () => {
      cancelado = true;
    };
  }, [podeAcessar]);

  // Carregar parâmetros do sistema
  useEffect(() => {
    if (!podeAcessar) return;

    let cancelado = false;
    async function carregarParametros() {
      setLoadingParametros(true);
      try {
        const params = await configSistemaService.listarParametros();
        if (!cancelado) {
          if (params['conferencia_entrada_nivel1_ativo']) {
            setParamN1Ativo(params['conferencia_entrada_nivel1_ativo'].valor !== 'false');
          }
          if (params['conferencia_entrada_nivel2_ativo']) {
            setParamN2Ativo(params['conferencia_entrada_nivel2_ativo'].valor !== 'false');
          }
          if (params['recebimento_shelf_life_dias_alerta']) {
            const n = parseInt(params['recebimento_shelf_life_dias_alerta'].valor, 10);
            if (!isNaN(n) && n > 0) {
              setParamShelfLifeDias(n);
            }
          }
          if (params['enderecamento_integrar_separacao_saida']) {
            setParamIntegrarEnderecamentoSaida(
              String(params['enderecamento_integrar_separacao_saida'].valor).toLowerCase() === 'true',
            );
          }
          if (params['recebimento_naturezas_permitidas']?.valor) {
            const cods = String(params['recebimento_naturezas_permitidas'].valor)
              .split(',')
              .map((c) => Number(c.trim()))
              .filter((n) => !Number.isNaN(n) && n > 0);
            if (cods.length > 0) {
              try {
                const nats = await configSistemaService.listarNaturezas({ codigos: cods });
                const mapaNat = new Map(nats.map((n) => [n.codnat, n.descrnat]));
                if (!cancelado) {
                  setNaturezasPermitidas(
                    cods.map((codnat) => ({ codnat, descrnat: mapaNat.get(codnat) || `Natureza ${codnat}` })),
                  );
                }
              } catch {
                if (!cancelado) {
                  setNaturezasPermitidas(cods.map((codnat) => ({ codnat, descrnat: `Natureza ${codnat}` })));
                }
              }
            }
          }

          // Carregar configuração de atualização do app Android
          try {
            const versaoConfig = await appUpdateService.obterConfiguracaoVersao();
            if (!cancelado && versaoConfig) {
              const dadosVersao = {
                versaoNome: versaoConfig.versaoNome || '1.0',
                versaoCodigo: versaoConfig.versaoCodigo || 1,
                urlDownload: versaoConfig.urlDownload || '',
                obrigatoria: !!versaoConfig.obrigatoria,
                notas: versaoConfig.notas || '',
                liberada: !!versaoConfig.liberada,
              };
              setConfigVersaoApp(dadosVersao);
              setVersaoSalvaServidor({
                versaoNome: dadosVersao.versaoNome,
                versaoCodigo: dadosVersao.versaoCodigo,
                urlDownload: dadosVersao.urlDownload,
                liberada: dadosVersao.liberada,
              });
            }
          } catch (errVersao) {
            console.warn('Erro ao carregar versão do app Android:', errVersao);
          }

          // Carregar lista de arquivos APKs importados
          try {
            const arquivos = await appUpdateService.listarArquivosServidor();
            if (!cancelado) {
              setArquivosApk(arquivos);
            }
          } catch (errArq) {
            console.warn('Erro ao carregar arquivos APK:', errArq);
          }
        }
      } catch (err: any) {
        console.error('Erro ao carregar parâmetros do sistema:', err);
      } finally {
        if (!cancelado) setLoadingParametros(false);
      }
    }

    carregarParametros();
    return () => {
      cancelado = true;
    };
  }, [podeAcessar]);

  async function handleToggleN1Param() {
    const novoValor = !paramN1Ativo;

    // Regra de segurança: não permitir desativar ambos N1 e N2
    if (!novoValor && !paramN2Ativo) {
      setFeedback({
        tipo: 'erro',
        texto: 'Atenção: Pelo menos um nível de conferência (N1 ou N2) deve permanecer ativo no sistema.',
      });
      return;
    }

    setParamN1Ativo(novoValor);
    setSalvandoParametro(true);
    setFeedback(null);

    try {
      await configSistemaService.salvarParametro(
        'conferencia_entrada_nivel1_ativo',
        novoValor ? 'true' : 'false',
        'Ativa a 1ª contagem cega simples no Recebimento de Mercadorias'
      );
      setFeedback({
        tipo: 'sucesso',
        texto: `Conferência de Entrada Nível 1 (N1) ${novoValor ? 'ativada' : 'inativada'} com sucesso!`,
      });
      setTimeout(() => {
        setFeedback((prev) => (prev?.tipo === 'sucesso' ? null : prev));
      }, 3500);
    } catch (err: any) {
      setParamN1Ativo(!novoValor);
      setFeedback({
        tipo: 'erro',
        texto: err.response?.data?.error || 'Erro ao salvar configuração do Nível 1.',
      });
    } finally {
      setSalvandoParametro(false);
    }
  }

  async function handleToggleN2Param() {
    const novoValor = !paramN2Ativo;

    // Regra de segurança: não permitir desativar ambos N1 e N2
    if (!novoValor && !paramN1Ativo) {
      setFeedback({
        tipo: 'erro',
        texto: 'Atenção: Pelo menos um nível de conferência (N1 ou N2) deve permanecer ativo no sistema.',
      });
      return;
    }

    setParamN2Ativo(novoValor);
    setSalvandoParametro(true);
    setFeedback(null);

    try {
      await configSistemaService.salvarParametro(
        'conferencia_entrada_nivel2_ativo',
        novoValor ? 'true' : 'false',
        'Ativa a 2ª contagem obrigatória (N2 com Lote e Validade) no Recebimento de Mercadorias'
      );
      setFeedback({
        tipo: 'sucesso',
        texto: `Conferência de Entrada Nível 2 (N2) ${novoValor ? 'ativada' : 'inativada'} com sucesso!`,
      });
      setTimeout(() => {
        setFeedback((prev) => (prev?.tipo === 'sucesso' ? null : prev));
      }, 3500);
    } catch (err: any) {
      setParamN2Ativo(!novoValor);
      setFeedback({
        tipo: 'erro',
        texto: err.response?.data?.error || 'Erro ao salvar configuração do Nível 2.',
      });
    } finally {
      setSalvandoParametro(false);
    }
  }

  async function handleSalvarShelfLife() {
    if (paramShelfLifeDias <= 0 || isNaN(paramShelfLifeDias)) {
      setFeedback({
        tipo: 'erro',
        texto: 'Por favor, informe uma quantidade válida de dias (número maior que zero).',
      });
      return;
    }

    setSalvandoShelfLife(true);
    setFeedback(null);

    try {
      await configSistemaService.salvarParametro(
        'recebimento_shelf_life_dias_alerta',
        String(paramShelfLifeDias),
        'Tolerância de shelf-life em dias para alerta de validade próxima no recebimento'
      );
      setFeedback({
        tipo: 'sucesso',
        texto: `Tolerância de Validade Próxima atualizada para ${paramShelfLifeDias} dias com sucesso!`,
      });
      setTimeout(() => {
        setFeedback((prev) => (prev?.tipo === 'sucesso' ? null : prev));
      }, 3500);
    } catch (err: any) {
      setFeedback({
        tipo: 'erro',
        texto: err.response?.data?.error || 'Erro ao salvar parâmetro de shelf-life.',
      });
    } finally {
      setSalvandoShelfLife(false);
    }
  }

  async function handleSalvarConfigVersao(novaLiberada?: boolean) {
    setSalvandoVersaoApp(true);
    setFeedback(null);
    setFeedbackVersaoLocal(null);

    try {
      const payload = {
        ...configVersaoApp,
        liberada: novaLiberada !== undefined ? novaLiberada : configVersaoApp.liberada,
      };

      await appUpdateService.salvarConfiguracaoVersao(payload);
      setConfigVersaoApp(payload);
      setVersaoSalvaServidor({
        versaoNome: payload.versaoNome || '1.0',
        versaoCodigo: payload.versaoCodigo || 1,
        urlDownload: payload.urlDownload || '',
        liberada: !!payload.liberada,
      });

      const msg = novaLiberada !== undefined
        ? (novaLiberada ? '🚀 Atualização do app Android LIBERADA com sucesso para os coletores!' : '⏸️ Atualização do app Android PAUSADA.')
        : '💾 Configurações de versão do aplicativo salvas com sucesso!';

      setFeedback({ tipo: 'sucesso', texto: msg });
      setFeedbackVersaoLocal({ tipo: 'sucesso', texto: msg });

      setTimeout(() => {
        setFeedback((prev) => (prev?.tipo === 'sucesso' ? null : prev));
        setFeedbackVersaoLocal((prev) => (prev?.tipo === 'sucesso' ? null : prev));
      }, 5000);
    } catch (err: any) {
      console.error('Erro ao salvar versão do app:', err);
      const msgErro = err?.response?.data?.error || err?.message || 'Erro ao salvar configuração da versão do app.';
      setFeedback({ tipo: 'erro', texto: msgErro });
      setFeedbackVersaoLocal({ tipo: 'erro', texto: msgErro });
    } finally {
      setSalvandoVersaoApp(false);
    }
  }

  async function handleBuscarEmPasta() {
    if (!caminhoPastaBusca.trim()) {
      setFeedbackVersaoLocal({
        tipo: 'erro',
        texto: 'Por favor, informe o caminho de uma pasta local (ex: C:\\...\\debug) ou link para buscar.',
      });
      return;
    }

    try {
      localStorage.setItem('CONFERCHECK_LAST_APK_IMPORT_PATH', caminhoPastaBusca.trim());
    } catch {}

    setEscaneandoPasta(true);
    setFeedbackVersaoLocal(null);

    try {
      const res = await appUpdateService.escanearPasta(caminhoPastaBusca.trim());
      setFeedbackVersaoLocal({
        tipo: 'sucesso',
        texto: `${res.mensagem} Revise o número da versão ao lado do arquivo e clique em "Ativar e Liberar".`,
      });
      setArquivosApk(res.arquivos || []);
    } catch (err: any) {
      console.error('Erro ao buscar arquivos na pasta:', err);
      setFeedbackVersaoLocal({
        tipo: 'erro',
        texto: err?.message || 'Falha ao buscar arquivos na pasta informada.',
      });
    } finally {
      setEscaneandoPasta(false);
    }
  }

  function getDadosLinha(arq: ArquivoApkItem) {
    if (versoesPorArquivo[arq.nomeArquivo]) {
      return versoesPorArquivo[arq.nomeArquivo];
    }

    const ehAtivo =
      configVersaoApp.urlDownload?.includes(encodeURIComponent(arq.nomeArquivo)) ||
      configVersaoApp.urlDownload?.endsWith(`/${arq.nomeArquivo}`);

    if (ehAtivo) {
      return {
        versaoNome: configVersaoApp.versaoNome || versaoSalvaServidor.versaoNome || '1.0',
        versaoCodigo: configVersaoApp.versaoCodigo || versaoSalvaServidor.versaoCodigo || 1,
        obrigatoria: configVersaoApp.obrigatoria !== false,
        notas: configVersaoApp.notas || '',
      };
    }

    let vNome = arq.versaoNomeDetectada || versaoSalvaServidor.versaoNome || '1.0';
    let vCod = arq.versaoCodigoDetectado || (versaoSalvaServidor.versaoCodigo || 1) + 1;

    if (!arq.versaoNomeDetectada) {
      const matchV = arq.nomeArquivo.match(/v?(\d+\.\d+(\.\d+)?)/i);
      if (matchV) vNome = matchV[1];
    }

    if (!arq.versaoCodigoDetectado) {
      const matchB = arq.nomeArquivo.match(/[-_]b(\d+)/i) || arq.nomeArquivo.match(/code[_-]?(\d+)/i);
      if (matchB) {
        const n = parseInt(matchB[1], 10);
        if (!isNaN(n) && n > 0) vCod = n;
      }
    }

    return {
      versaoNome: vNome,
      versaoCodigo: vCod,
      obrigatoria: true,
      notas: configVersaoApp.notas || '',
    };
  }

  function atualizarLinhaVersao(
    nomeArquivo: string,
    patch: Partial<{ versaoNome: string; versaoCodigo: number; obrigatoria: boolean; notas: string }>
  ) {
    setVersoesPorArquivo((prev) => {
      const atual =
        prev[nomeArquivo] ||
        getDadosLinha(
          arquivosApk.find((a) => a.nomeArquivo === nomeArquivo) || {
            nomeArquivo,
            urlDownload: '',
            tamanhoBytes: 0,
            tamanhoFormatado: '',
            dataImportacao: '',
            ativo: false,
          }
        );
      return {
        ...prev,
        [nomeArquivo]: { ...atual, ...patch },
      };
    });
  }

  async function handleAtivarESalvarLinha(arq: ArquivoApkItem) {
    const dados = getDadosLinha(arq);
    setSalvandoVersaoApp(true);
    setFeedback(null);
    setFeedbackVersaoLocal(null);

    try {
      const payload = {
        ...configVersaoApp,
        urlDownload: arq.urlDownload,
        versaoNome: (dados.versaoNome || '1.0').trim(),
        versaoCodigo: Number(dados.versaoCodigo) || 1,
        obrigatoria: dados.obrigatoria !== false,
        notas: dados.notas || '',
        liberada: true,
      };

      const salva = await appUpdateService.salvarConfiguracaoVersao(payload);
      setConfigVersaoApp(salva);
      setVersaoSalvaServidor({
        versaoNome: salva.versaoNome,
        versaoCodigo: salva.versaoCodigo,
        urlDownload: salva.urlDownload,
        liberada: !!salva.liberada,
      });

      const msg = `🚀 Arquivo "${arq.nomeArquivo}" ATIVADO com Versão ${salva.versaoNome} (Código ${salva.versaoCodigo}) e LIBERADO para os coletores Android!`;
      setFeedback({ tipo: 'sucesso', texto: msg });
      setFeedbackVersaoLocal({ tipo: 'sucesso', texto: msg });

      await recarregarArquivosApk();

      setTimeout(() => {
        setFeedback((prev) => (prev?.tipo === 'sucesso' ? null : prev));
        setFeedbackVersaoLocal((prev) => (prev?.tipo === 'sucesso' ? null : prev));
      }, 5000);
    } catch (err: any) {
      console.error('Erro ao ativar versão:', err);
      const msgErro = err?.response?.data?.error || err?.message || 'Falha ao ativar e salvar versão.';
      setFeedback({ tipo: 'erro', texto: msgErro });
      setFeedbackVersaoLocal({ tipo: 'erro', texto: msgErro });
    } finally {
      setSalvandoVersaoApp(false);
    }
  }

  async function recarregarArquivosApk() {
    setCarregandoArquivosApk(true);
    try {
      const lista = await appUpdateService.listarArquivosServidor();
      setArquivosApk(lista);
    } catch (err) {
      console.warn('Erro ao carregar lista de arquivos APK:', err);
    } finally {
      setCarregandoArquivosApk(false);
    }
  }

  async function handleUploadApk(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.apk')) {
      setFeedback({ tipo: 'erro', texto: 'Apenas arquivos com extensão .apk são aceitos.' });
      return;
    }

    setUploadingApk(true);
    setProgressoUpload(0);
    setFeedback(null);

    try {
      await appUpdateService.uploadApk(file, (p) => setProgressoUpload(p));
      setFeedback({
        tipo: 'sucesso',
        texto: `Arquivo "${file.name}" importado com sucesso na pasta do servidor! Clique em "Ativar esta Versão" na tabela abaixo quando desejar selecioná-lo.`,
      });
      await recarregarArquivosApk();
    } catch (err: any) {
      console.error('Erro no upload do APK:', err);
      setFeedback({
        tipo: 'erro',
        texto: err?.message || 'Falha ao enviar arquivo APK para o servidor.',
      });
    } finally {
      setUploadingApk(false);
      event.target.value = '';
      setTimeout(() => {
        setFeedback((prev) => (prev?.tipo === 'sucesso' ? null : prev));
      }, 7000);
    }
  }

  function abrirModalCompilacao() {
    let maiorCodigo = versaoSalvaServidor.versaoCodigo || 1;
    arquivosApk.forEach((a) => {
      const matchB = a.nomeArquivo.match(/[-_]b(\d+)/i) || a.nomeArquivo.match(/code[_-]?(\d+)/i);
      if (matchB) {
        const n = parseInt(matchB[1], 10);
        if (n > maiorCodigo) maiorCodigo = n;
      }
      if (a.versaoCodigoDetectado && a.versaoCodigoDetectado > maiorCodigo) {
        maiorCodigo = a.versaoCodigoDetectado;
      }
    });

    const proximoCodigo = maiorCodigo + 1;
    let proximoNome = versaoSalvaServidor.versaoNome || '2.1';
    const partesNome = proximoNome.split('.');
    if (partesNome.length >= 2 && !isNaN(Number(partesNome[partesNome.length - 1]))) {
      partesNome[partesNome.length - 1] = String(Number(partesNome[partesNome.length - 1]) + 1);
      proximoNome = partesNome.join('.');
    } else {
      proximoNome = `${proximoNome}.1`;
    }

    setCompilacaoVersaoCodigo(proximoCodigo);
    setCompilacaoVersaoNome(proximoNome);
    setStatusCompilacao(null);
    setCompilandoProcesso(false);
    setModalCompilacaoAberto(true);
  }

  async function handleIniciarCompilacao() {
    try {
      setCompilandoProcesso(true);
      await appUpdateService.iniciarCompilacaoApk(compilacaoVersaoNome, compilacaoVersaoCodigo);

      const timer = setInterval(async () => {
        try {
          const st = await appUpdateService.obterStatusCompilacaoApk();
          setStatusCompilacao(st);

          if (!st.emAndamento) {
            clearInterval(timer);
            setCompilandoProcesso(false);
            if (st.sucesso) {
              setFeedbackVersaoLocal({
                tipo: 'sucesso',
                texto: `Novo APK (${st.arquivoGerado}) compilado com sucesso com a versão carimbada! Já está disponível na tabela para ativação.`,
              });
              await recarregarArquivosApk();
            } else if (st.erro) {
              setFeedbackVersaoLocal({
                tipo: 'erro',
                texto: `Erro ao compilar APK: ${st.erro}`,
              });
            }
          }
        } catch (err) {
          console.warn('[CompilacaoApk] Erro ao consultar status:', err);
        }
      }, 1500);
    } catch (err: any) {
      setCompilandoProcesso(false);
      setFeedbackVersaoLocal({
        tipo: 'erro',
        texto: err.response?.data?.error || err.message || 'Erro ao iniciar compilação.',
      });
    }
  }

  function handleAtivarArquivo(item: ArquivoApkItem) {
    let versaoSugerida = configVersaoApp.versaoNome;
    let codigoSugerido = configVersaoApp.versaoCodigo;

    const matchVersao = item.nomeArquivo.match(/v?(\d+\.\d+(\.\d+)?)/i);
    if (matchVersao) {
      versaoSugerida = matchVersao[1];
    }
    const matchCodigo = item.nomeArquivo.match(/code[_-]?(\d+)|v?(\d+)\.apk/i);
    if (matchCodigo) {
      const num = parseInt(matchCodigo[1] || matchCodigo[2], 10);
      if (!isNaN(num) && num > 0) {
        codigoSugerido = num;
      }
    }

    setConfigVersaoApp((prev) => ({
      ...prev,
      urlDownload: item.urlDownload,
      versaoNome: versaoSugerida,
      versaoCodigo: codigoSugerido,
    }));

    setFeedback({
      tipo: 'sucesso',
      texto: `Arquivo "${item.nomeArquivo}" ativado no formulário! Revise a versão e clique em "Salvar" ou "Liberar Atualização".`,
    });

    setTimeout(() => {
      setFeedback((prev) => (prev?.tipo === 'sucesso' ? null : prev));
    }, 4500);
  }

  async function handleExcluirArquivo(item: ArquivoApkItem) {
    if (!window.confirm(`Deseja realmente remover o arquivo "${item.nomeArquivo}" do servidor?`)) {
      return;
    }

    try {
      await appUpdateService.excluirArquivo(item.nomeArquivo);
      setFeedback({
        tipo: 'sucesso',
        texto: `Arquivo "${item.nomeArquivo}" removido do servidor.`,
      });
      await recarregarArquivosApk();
    } catch (err: any) {
      setFeedback({
        tipo: 'erro',
        texto: err?.message || 'Falha ao remover arquivo.',
      });
    }
  }

  function handleDownloadApk(item: ArquivoApkItem) {
    const urlDownload = item.urlDownload.startsWith('http')
      ? item.urlDownload
      : `${window.location.origin}${item.urlDownload}`;

    const link = document.createElement('a');
    link.href = urlDownload;
    link.setAttribute('download', item.nomeArquivo);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  const usuariosFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return usuarios;
    return usuarios.filter(
      (u) =>
        u.nomeUsu.toLowerCase().includes(termo) ||
        String(u.codUsu).includes(termo),
    );
  }, [usuarios, busca]);

  const telaAtual = useMemo(() => {
    return catalogoTelas.find((t) => t.idTela === telaSelecionadaId) || catalogoTelas[0];
  }, [catalogoTelas, telaSelecionadaId]);

  async function handleToggleUsuario(usuario: UsuarioAcessoInfo, modulo: keyof ModulosUsuario) {
    const ehAdminPadrao = ['SUP', 'ANTONY', 'ANTONY.B'].includes(usuario.nomeUsu.toUpperCase());
    const ehAdmin = ehAdminPadrao || !!usuario.modulos.gerenciar_acessos;

    if (ehAdminPadrao && modulo === 'gerenciar_acessos') {
      setFeedback({
        tipo: 'erro',
        texto: 'Administrador nativo não pode ter o acesso de gestão revogado.',
      });
      return;
    }

    let valorAtual: boolean;
    if (modulo === 'conferencia_entrada_n1' || modulo === 'conferencia_entrada_n2' || modulo === 'conferencia_entrada_n3') {
      valorAtual = usuario.modulos[modulo] !== false;
    } else if (modulo === 'conferencia_entrada_divergente' || modulo === 'conferencia_entrada_conferido') {
      valorAtual = usuario.modulos[modulo] === true || (ehAdmin && usuario.modulos[modulo] !== false);
    } else {
      valorAtual = !!usuario.modulos[modulo];
    }

    const novoValor = !valorAtual;
    const novosModulos: ModulosUsuario = { ...usuario.modulos, [modulo]: novoValor };

    if (ehAdminPadrao) {
      novosModulos.gerenciar_acessos = true;
    }

    setUsuarios((atuais) =>
      atuais.map((u) => (u.codUsu === usuario.codUsu ? { ...u, modulos: novosModulos } : u)),
    );

    setSalvandoId(usuario.codUsu);
    setFeedback(null);

    try {
      await acessosService.salvarAcessos(usuario.codUsu, novosModulos);
      if (user && (usuario.codUsu === user.codUsu || usuario.nomeUsu.toUpperCase() === user.nomeUsu.toUpperCase())) {
        await carregarPermissoes();
      }
      setFeedback({
        tipo: 'sucesso',
        texto: `Permissão de ${usuario.nomeUsu} atualizada com sucesso!`,
      });
      setTimeout(() => {
        setFeedback((prev) => (prev?.tipo === 'sucesso' ? null : prev));
      }, 3000);
    } catch (err: any) {
      setUsuarios((atuais) =>
        atuais.map((u) => (u.codUsu === usuario.codUsu ? { ...u, modulos: usuario.modulos } : u)),
      );
      setFeedback({
        tipo: 'erro',
        texto: err.response?.data?.error || 'Erro ao salvar alterações de permissão.',
      });
    } finally {
      setSalvandoId(null);
    }
  }

  async function handleAplicarPerfil(
    usuario: UsuarioAcessoInfo,
    perfil: 'conferente' | 'gestor' | 'admin' | 'limpar'
  ) {
    const ehAdminPadrao = ['SUP', 'ANTONY', 'ANTONY.B'].includes(usuario.nomeUsu.toUpperCase());

    let novosModulos: ModulosUsuario;
    if (perfil === 'conferente') {
      novosModulos = {
        conferencia_saida: true,
        conferencia_entrada: true,
        separacao: true,
        separacao_ver_finalizadas: false,
        enderecamento: true,
        enderecamento_visualizar: true,
        enderecamento_cadastrar: true,
        gestao_recebimento: false,
        gestao_recebimento_aba_divergencias: false,
        gestao_recebimento_aba_envio_sankhya: false,
        gestao_recebimento_aba_ocorrencias: false,
        gestao_recebimento_backup: false,
        conferencia_entrada_n1: true,
        conferencia_entrada_n2: true,
        conferencia_entrada_n3: true,
        conferencia_entrada_divergente: false,
        conferencia_entrada_conferido: false,
        consulta_produtos: true,
        ver_campos_sensiveis: false,
        gerenciar_acessos: false,
        bipar_por_codprod: false,
      };
    } else if (perfil === 'gestor') {
      novosModulos = {
        conferencia_saida: true,
        conferencia_entrada: true,
        separacao: true,
        separacao_ver_finalizadas: true,
        enderecamento: true,
        enderecamento_visualizar: true,
        enderecamento_manipular: true,
        enderecamento_cadastrar: true,
        gestao_recebimento: true,
        gestao_recebimento_aba_divergencias: true,
        gestao_recebimento_aba_envio_sankhya: true,
        gestao_recebimento_aba_ocorrencias: true,
        gestao_recebimento_backup: true,
        conferencia_entrada_n1: true,
        conferencia_entrada_n2: true,
        conferencia_entrada_n3: true,
        conferencia_entrada_divergente: true,
        conferencia_entrada_conferido: true,
        consulta_produtos: true,
        ver_campos_sensiveis: true,
        gerenciar_acessos: false,
        bipar_por_codprod: false,
      };
    } else if (perfil === 'admin') {
      novosModulos = {
        conferencia_saida: true,
        conferencia_entrada: true,
        separacao: true,
        separacao_ver_finalizadas: true,
        enderecamento: true,
        enderecamento_visualizar: true,
        enderecamento_manipular: true,
        enderecamento_cadastrar: true,
        gestao_recebimento: true,
        gestao_recebimento_aba_divergencias: true,
        gestao_recebimento_aba_envio_sankhya: true,
        gestao_recebimento_aba_ocorrencias: true,
        gestao_recebimento_backup: true,
        conferencia_entrada_n1: true,
        conferencia_entrada_n2: true,
        conferencia_entrada_n3: true,
        conferencia_entrada_divergente: true,
        conferencia_entrada_conferido: true,
        consulta_produtos: true,
        ver_campos_sensiveis: true,
        gerenciar_acessos: true,
        bipar_por_codprod: true,
      };
    } else {
      novosModulos = {
        conferencia_saida: false,
        conferencia_entrada: false,
        separacao: false,
        separacao_ver_finalizadas: false,
        gestao_recebimento: false,
        gestao_recebimento_aba_divergencias: false,
        gestao_recebimento_aba_envio_sankhya: false,
        gestao_recebimento_aba_ocorrencias: false,
        gestao_recebimento_backup: false,
        conferencia_entrada_n1: false,
        conferencia_entrada_n2: false,
        conferencia_entrada_n3: false,
        conferencia_entrada_divergente: false,
        conferencia_entrada_conferido: false,
        consulta_produtos: false,
        ver_campos_sensiveis: false,
        gerenciar_acessos: false,
        bipar_por_codprod: false,
      };
    }

    if (ehAdminPadrao) {
      novosModulos.gerenciar_acessos = true;
    }

    setUsuarios((atuais) =>
      atuais.map((u) => (u.codUsu === usuario.codUsu ? { ...u, modulos: novosModulos } : u))
    );

    setSalvandoId(usuario.codUsu);
    setFeedback(null);

    try {
      await acessosService.salvarAcessos(usuario.codUsu, novosModulos);
      if (
        user &&
        (usuario.codUsu === user.codUsu || usuario.nomeUsu.toUpperCase() === user.nomeUsu.toUpperCase())
      ) {
        await carregarPermissoes();
      }
      setFeedback({
        tipo: 'sucesso',
        texto: `Perfil aplicado com sucesso para ${usuario.nomeUsu}!`,
      });
      setTimeout(() => {
        setFeedback((prev) => (prev?.tipo === 'sucesso' ? null : prev));
      }, 3000);
    } catch (err: any) {
      setUsuarios((atuais) =>
        atuais.map((u) => (u.codUsu === usuario.codUsu ? { ...u, modulos: usuario.modulos } : u))
      );
      setFeedback({
        tipo: 'erro',
        texto: err.response?.data?.error || 'Erro ao aplicar perfil no usuário.',
      });
    } finally {
      setSalvandoId(null);
    }
  }

  function renderBadgesUsuario(u: UsuarioAcessoInfo) {
    const ehAdminPadrao = ['SUP', 'ANTONY', 'ANTONY.B'].includes(u.nomeUsu.toUpperCase());
    const ehAdmin = ehAdminPadrao || !!u.modulos.gerenciar_acessos;
    const divAtivo =
      u.modulos.conferencia_entrada_divergente === true ||
      (ehAdmin && u.modulos.conferencia_entrada_divergente !== false);
    const confAtivo =
      u.modulos.conferencia_entrada_conferido === true ||
      (ehAdmin && u.modulos.conferencia_entrada_conferido !== false);

    const badges: ReactNode[] = [];

    if (ehAdmin) {
      badges.push(
        <span key="admin" className="badge-flag badge-admin" title="Administrador do Sistema">
          🛡️ Admin
        </span>
      );
    }
    if (u.modulos.conferencia_saida) {
      badges.push(
        <span key="saida" className="badge-flag badge-saida" title="Conferência de Saída">
          📦 Saída
        </span>
      );
    }
    if (u.modulos.conferencia_entrada) {
      badges.push(
        <span key="entrada" className="badge-flag badge-entrada" title="Conferência de Entrada (Bipagem)">
          📥 Entrada
        </span>
      );
    }
    if (u.modulos.gestao_recebimento) {
      const abasGestao: string[] = [];
      if (ehAdmin || u.modulos.gestao_recebimento_aba_divergencias) abasGestao.push('Div');
      if (ehAdmin || u.modulos.gestao_recebimento_aba_envio_sankhya) abasGestao.push('Envio');
      if (ehAdmin || u.modulos.gestao_recebimento_aba_ocorrencias) abasGestao.push('Ocorr');
      if (ehAdmin || u.modulos.gestao_recebimento_backup) abasGestao.push('Bkp');

      const detalheAbas = abasGestao.length > 0 ? ` (${abasGestao.join('·')})` : ' (Conf)';
      badges.push(
        <span
          key="gestao"
          className="badge-flag badge-gestao"
          title={`Gestão de Recebimento. Abas ativas: Conferências${abasGestao.length > 0 ? ', ' + abasGestao.join(', ') : ''}`}
        >
          📋 Gestão{detalheAbas}
        </span>
      );
    }
    if (u.modulos.consulta_produtos) {
      badges.push(
        <span key="prod" className="badge-flag badge-produtos" title="Consulta de Produtos">
          🔍 Produtos
        </span>
      );
    }
    if (u.modulos.ver_campos_sensiveis) {
      badges.push(
        <span key="sens" className="badge-flag badge-sensiveis" title="Visualiza Campos Sensíveis">
          👁️ Sensíveis
        </span>
      );
    }
    if (u.modulos.bipar_por_codprod) {
      badges.push(
        <span key="codprod" className="badge-flag" style={{ background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' }} title="Pode Bipar por Código do Produto (CODPROD)">
          🔢 CODPROD
        </span>
      );
    }

    if (u.modulos.conferencia_entrada || u.modulos.gestao_recebimento) {
      const niveis: string[] = [];
      if (u.modulos.conferencia_entrada_n1 !== false) niveis.push('N1');
      if (u.modulos.conferencia_entrada_n2 !== false) niveis.push('N2');
      if (u.modulos.conferencia_entrada_n3 !== false) niveis.push('N3');
      if (divAtivo) niveis.push('Div');
      if (confAtivo) niveis.push('Conf');

      if (niveis.length > 0) {
        badges.push(
          <span
            key="niveis"
            className="badge-flag badge-niveis-resumo"
            title={`Níveis e Visão: ${niveis.join(', ')}`}
          >
            {niveis.join(' · ')}
          </span>
        );
      }
    }

    if (badges.length === 0) {
      return <span className="badge-sem-flags">Nenhuma permissão ativa</span>;
    }

    return <div className="acessos-badges-list">{badges}</div>;
  }

  async function handleToggleCampoSensivel(idTela: string, chaveCampo: string) {
    const camposTelaAtual = configCampos[idTela] || {};
    const valorAtual = camposTelaAtual[chaveCampo] ?? true;
    const novoValor = !valorAtual;

    const novosCampos = {
      ...camposTelaAtual,
      [chaveCampo]: novoValor,
    };

    setConfigCampos((prev) => ({
      ...prev,
      [idTela]: novosCampos,
    }));

    setSalvandoTela(true);
    setFeedback(null);

    try {
      await configTelasService.salvarConfiguracaoTela(idTela, novosCampos);
      setFeedback({
        tipo: 'sucesso',
        texto: `Configuração do campo "${chaveCampo}" atualizada com sucesso!`,
      });
      setTimeout(() => {
        setFeedback((prev) => (prev?.tipo === 'sucesso' ? null : prev));
      }, 3500);
    } catch (err: any) {
      // Reverter
      setConfigCampos((prev) => ({
        ...prev,
        [idTela]: camposTelaAtual,
      }));
      setFeedback({
        tipo: 'erro',
        texto: err.response?.data?.error || 'Erro ao salvar configuração do campo.',
      });
    } finally {
      setSalvandoTela(false);
    }
  }

  if (!podeAcessar) {
    return (
      <AppLayout>
        {({ openDrawer, abrirConsultaProduto }) => (
          <div className="page-container">
            <AppHeader
              titulo="Gestão de Acessos"
              onOpenDrawer={openDrawer}
              onAbrirConsultaProduto={abrirConsultaProduto}
            />
            <Container variant="default" padding="lg">
              <div style={{ textAlign: 'center', padding: '40px 20px' }}>
                <span style={{ fontSize: '3rem' }}>🔒</span>
                <h2 style={{ marginTop: '16px', color: 'var(--slate-800)' }}>Acesso Restrito</h2>
                <p style={{ color: 'var(--slate-500)', marginTop: '8px' }}>
                  Seu usuário não possui permissão para gerenciar os acessos e módulos do sistema.
                </p>
              </div>
            </Container>
          </div>
        )}
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      {({ openDrawer, abrirConsultaProduto }) => (
        <div className="page-container">
          <AppHeader
            titulo="Gestão de Acessos"
            subtitulo="Configuração de módulos e visibilidade por usuário"
            onOpenDrawer={openDrawer}
            onAbrirConsultaProduto={abrirConsultaProduto}
          />

          <div className="acessos-container">
            {/* Feedback alert */}
            {feedback && (
              <div className={`acessos-feedback ${feedback.tipo}`}>
                {feedback.tipo === 'sucesso' ? '✓' : '⚠'} {feedback.texto}
              </div>
            )}

            {/* Navegação de Abas Principais */}
            <div className="gestao-abas-nav">
              <button
                type="button"
                className={`gestao-aba-btn ${abaAtiva === 'usuarios' ? 'ativa' : ''}`}
                onClick={() => setAbaAtiva('usuarios')}
              >
                <span className="gestao-aba-icone">👥</span>
                <span>Usuários & Módulos</span>
                <span className="gestao-aba-badge">{usuarios.length}</span>
              </button>
              <button
                type="button"
                className={`gestao-aba-btn ${abaAtiva === 'telas' ? 'ativa' : ''}`}
                onClick={() => setAbaAtiva('telas')}
              >
                <span className="gestao-aba-icone">🛡️</span>
                <span>Campos Sensíveis por Tela</span>
                <span className="gestao-aba-badge">{catalogoTelas.length} telas</span>
              </button>
              <button
                type="button"
                className={`gestao-aba-btn ${abaAtiva === 'parametros' ? 'ativa' : ''}`}
                onClick={() => setAbaAtiva('parametros')}
              >
                <span className="gestao-aba-icone">⚙️</span>
                <span>Parâmetros Operacionais</span>
                <span className="gestao-aba-badges-wrapper">
                  <span className={`gestao-aba-badge ${paramN1Ativo ? 'badge-n2-on' : 'badge-n2-off'}`}>
                    {paramN1Ativo ? 'N1 Ativo' : 'N1 Inativo'}
                  </span>
                  <span className={`gestao-aba-badge ${paramN2Ativo ? 'badge-n2-on' : 'badge-n2-off'}`}>
                    {paramN2Ativo ? 'N2 Ativo' : 'N2 Inativo'}
                  </span>
                </span>
              </button>
            </div>

            {/* ═══════════════════════════════════════════════════════
                ABA 1: USUÁRIOS & MÓDULOS
                ═══════════════════════════════════════════════════════ */}
            {abaAtiva === 'usuarios' && (
              <>
                {/* Barra de Ferramentas / Busca */}
                <Container variant="default" padding="sm" className="acessos-toolbar">
                  <div className="acessos-search">
                    <Campo
                      type="text"
                      placeholder="Buscar por nome do usuário ou CODUSU..."
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                    />
                  </div>
                  <div className="acessos-count">
                    {usuariosFiltrados.length} usuário(s) encontrado(s)
                  </div>
                </Container>

                {/* Loading state Usuários */}
                {loadingUsuarios ? (
                  <Loading mensagem="Carregando usuários do Sankhya..." />
                ) : (
                  <>
                    {/* Visualização Desktop: Tabela Compacta (> 1024px) */}
                    <div className="acessos-table-wrapper acessos-tabela-desktop">
                      <table className="acessos-table acessos-table-compacta">
                        <thead>
                          <tr>
                            <th style={{ width: '280px' }}>Usuário</th>
                            <th style={{ width: '200px' }} title="Último login e primeiro acesso no sistema">Acessos</th>
                            <th>Módulos & Flags Ativas</th>
                            <th style={{ width: '130px', textAlign: 'center' }}>Ação</th>
                          </tr>
                        </thead>
                        <tbody>
                          {usuariosFiltrados.map((u) => {
                            const ehAdminPadrao = ['SUP', 'ANTONY', 'ANTONY.B'].includes(u.nomeUsu.toUpperCase());
                            const ehUsuarioAtual = u.codUsu === user?.codUsu;
                            const isDrawerAbertoParaEsse = usuarioDrawerId === u.codUsu;

                            return (
                              <tr
                                key={u.codUsu}
                                className={`acessos-linha-clicavel ${isDrawerAbertoParaEsse ? 'linha-selecionada' : ''}`}
                                onClick={() => setUsuarioDrawerId(u.codUsu)}
                              >
                                <td>
                                  <div className="acessos-user-cell">
                                    <div className={`acessos-user-avatar ${ehAdminPadrao ? 'admin' : ''}`}>
                                      {u.nomeUsu.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="acessos-user-details">
                                      <span className="acessos-user-name">
                                        {u.nomeUsu} {ehUsuarioAtual && <span className="tag-voce">(Você)</span>}
                                      </span>
                                      <span className="acessos-user-meta">
                                        COD: {u.codUsu} {u.codGrupo ? `• Grupo: ${u.codGrupo}` : ''}
                                      </span>
                                    </div>
                                  </div>
                                </td>

                                {/* Acessos */}
                                <td className="acessos-data-cell">
                                  <div className="acessos-datas-col">
                                    <span className="badge-ultimo-acesso" title={`Último: ${u.ultimoAcessoEm || 'Nunca'}`}>
                                      Último: {formatarAcesso(u.ultimoAcessoEm)}
                                    </span>
                                    {u.primeiroAcessoEm && (
                                      <span className="badge-data-sub" title={`1º Acesso: ${u.primeiroAcessoEm}`}>
                                        1º: {formatarAcesso(u.primeiroAcessoEm)}
                                      </span>
                                    )}
                                  </div>
                                </td>

                                {/* Módulos Ativos */}
                                <td>
                                  {renderBadgesUsuario(u)}
                                </td>

                                {/* Ação de Gerenciar */}
                                <td style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    className={`btn-gerenciar-flags ${isDrawerAbertoParaEsse ? 'ativo' : ''}`}
                                    onClick={() => setUsuarioDrawerId(u.codUsu)}
                                    title="Abrir gaveta lateral de permissões"
                                  >
                                    <span className="btn-gerenciar-icone">⚙️</span>
                                    <span>Gerenciar</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}

                          {usuariosFiltrados.length === 0 && (
                            <tr>
                              <td colSpan={4} style={{ textAlign: 'center', padding: '30px', color: 'var(--slate-400)' }}>
                                Nenhum usuário encontrado com o termo informado.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Visualização Mobile / Tablet: Cards Compactos (<= 1024px) */}
                    <div className="acessos-cards-mobile">
                      {usuariosFiltrados.map((u) => {
                        const ehAdminPadrao = ['SUP', 'ANTONY', 'ANTONY.B'].includes(u.nomeUsu.toUpperCase());
                        const ehUsuarioAtual = u.codUsu === user?.codUsu;
                        const isDrawerAbertoParaEsse = usuarioDrawerId === u.codUsu;

                        return (
                          <div
                            key={`card-${u.codUsu}`}
                            className={`acesso-card-mobile-compacto ${isDrawerAbertoParaEsse ? 'card-selecionado' : ''}`}
                            onClick={() => setUsuarioDrawerId(u.codUsu)}
                          >
                            <div className="acesso-card-header">
                              <div className={`acessos-user-avatar ${ehAdminPadrao ? 'admin' : ''}`}>
                                {u.nomeUsu.charAt(0).toUpperCase()}
                              </div>
                              <div className="acesso-card-user-info">
                                <span className="acesso-card-user-name">
                                  {u.nomeUsu} {ehUsuarioAtual && <span className="tag-voce">(Você)</span>}
                                </span>
                                <span className="acesso-card-user-sub">
                                  COD: {u.codUsu} {u.codGrupo ? `• Grupo: ${u.codGrupo}` : ''}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="btn-gerenciar-flags btn-mobile"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setUsuarioDrawerId(u.codUsu);
                                }}
                              >
                                ⚙️ Editar
                              </button>
                            </div>

                            <div className="acesso-card-badges-wrapper">
                              {renderBadgesUsuario(u)}
                            </div>

                            <div className="acesso-card-footer-datas">
                              <span>Último login: {formatarAcesso(u.ultimoAcessoEm)}</span>
                            </div>
                          </div>
                        );
                      })}

                      {usuariosFiltrados.length === 0 && (
                        <div className="acessos-cards-vazio">
                          Nenhum usuário encontrado com o termo informado.
                        </div>
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            {/* ═══════════════════════════════════════════════════════
                ABA 2: CAMPOS SENSÍVEIS POR TELA
                ═══════════════════════════════════════════════════════ */}
            {abaAtiva === 'telas' && (
              <div className="gestao-telas-secao">
                {/* Seletor de Telas / Chips */}
                <div className="gestao-telas-selector">
                  {catalogoTelas.map((tela) => {
                    const isAtiva = tela.idTela === telaSelecionadaId;
                    const iconesPorTela: Record<string, string> = {
                      conferencia_saida: '📦',
                      conferencia_entrada: '📥',
                      consulta_produtos: '🔍',
                    };
                    const icone = iconesPorTela[tela.idTela] || '📄';
                    return (
                      <button
                        key={tela.idTela}
                        type="button"
                        className={`gestao-tela-chip ${isAtiva ? 'ativo' : ''}`}
                        onClick={() => setTelaSelecionadaId(tela.idTela)}
                      >
                        <span className="tela-chip-icone">{icone}</span>
                        <span className="tela-chip-nome">{tela.nomeTela}</span>
                        <span className="tela-chip-count">{tela.campos.length} campos</span>
                      </button>
                    );
                  })}
                </div>

                {/* Detalhes da Tela Selecionada */}
                {telaAtual && (
                  <div className="gestao-tela-detalhes">
                    <div className="gestao-tela-info-card">
                      <div className="gestao-tela-info-header">
                        <h3>{telaAtual.nomeTela}</h3>
                        <span className="badge-idtela">ID: {telaAtual.idTela}</span>
                      </div>
                      <p className="gestao-tela-info-desc">{telaAtual.descricao}</p>
                      <div className="gestao-tela-info-banner">
                        <span className="gestao-tela-banner-icone">ℹ️</span>
                        <div className="gestao-tela-banner-texto">
                          <strong>Regra Institucional de Proteção de Dados:</strong>
                          <span>
                            Campos ativados como <strong>Sensível</strong> nesta tela serão automaticamente mascarados e omitidos na origem para qualquer usuário que <u>NÃO</u> possua a permissão individual <em>&quot;Ver Sensíveis&quot;</em> configurada na aba de Usuários.
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Cards Responsivos dos Campos */}
                    {loadingTelas ? (
                      <Loading mensagem="Carregando catálogo de campos..." />
                    ) : (
                      <div className="gestao-campos-grid">
                        {telaAtual.campos.map((campo) => {
                          const ehSensivel = configCampos[telaAtual.idTela]?.[campo.chave] ?? campo.sensivelPadrao;

                          return (
                            <div
                              key={campo.chave}
                              className={`gestao-campo-card ${ehSensivel ? 'campo-sensivel-ativo' : ''}`}
                            >
                              <div className="gestao-campo-header">
                                <div className="gestao-campo-identificacao">
                                  <span className="gestao-campo-rotulo">{campo.rotulo}</span>
                                  <code className="gestao-campo-chave">{campo.chave}</code>
                                </div>
                                <div className="gestao-campo-status-badge">
                                  {ehSensivel ? (
                                    <span className="badge-sensivel">🔒 Sensível</span>
                                  ) : (
                                    <span className="badge-publico">👁️ Visível</span>
                                  )}
                                </div>
                              </div>

                              <p className="gestao-campo-descricao">{campo.descricao}</p>

                              <div className="gestao-campo-footer">
                                <span className="gestao-campo-toggle-label">
                                  {ehSensivel
                                    ? 'Oculto p/ usuários padrão'
                                    : 'Visível para todos os usuários'}
                                </span>
                                <label
                                  className="toggle-switch"
                                  title={`Definir "${campo.rotulo}" como sensível nesta tela`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={ehSensivel}
                                    disabled={salvandoTela}
                                    onChange={() => handleToggleCampoSensivel(telaAtual.idTela, campo.chave)}
                                  />
                                  <span className="toggle-slider toggle-sensivel" />
                                </label>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ═══════════════════════════════════════════════════════
                ABA 3: PARÂMETROS OPERACIONAIS
                ═══════════════════════════════════════════════════════ */}
            {abaAtiva === 'parametros' && (
              <div className="gestao-parametros-secao">
                <div className="gestao-tela-info-card">
                  <div className="gestao-tela-info-header">
                    <h3>Parâmetros Globais do Sistema</h3>
                    <span className="badge-idtela">Configurações Operacionais</span>
                  </div>
                  <p className="gestao-tela-info-desc">
                    Regras gerais de conferência, validação de níveis e fluxos de recebimento e expedição.
                  </p>
                </div>

                {loadingParametros ? (
                  <Loading mensagem="Carregando parâmetros operacionais..." />
                ) : (
                  <div className="gestao-parametros-lista">
                    {/* CARD: CRUZAMENTO ENDEREÇAMENTO x SEPARAÇÃO x SAÍDA */}
                    <div className="gestao-parametro-card">
                      <div className="gestao-parametro-header">
                        <div className="gestao-parametro-info">
                          <div className="gestao-parametro-titulo-row">
                            <span className="gestao-parametro-icone">📍</span>
                            <h4 className="gestao-parametro-titulo">
                              Integração de Estoque de Endereços (TGWEXP) na Separação, Reabastecimento e Saída
                            </h4>
                            <span className={`badge-parametro-status ${paramIntegrarEnderecamentoSaida ? 'ativo' : 'inativo'}`}>
                              {paramIntegrarEnderecamentoSaida ? '✓ Ativado' : '✕ Inativado'}
                            </span>
                          </div>
                          <p className="gestao-parametro-resumo-curto">
                            Quando ativado, valida lote e saldo no Picking na Separação (disparando reabastecimento automático se faltar), transfere Pulmão → Picking ao concluir reabastecimento e baixa AD_ESTOQUE/AD_SEPARADO ao finalizar a Conferência de Saída.
                          </p>
                        </div>
                        <div className="gestao-parametro-toggle-wrapper">
                          <label
                            className="toggle-switch toggle-switch-lg"
                            title="Ativar ou inativar cruzamento de estoque de endereços com Separação e Conferência de Saída"
                          >
                            <input
                              type="checkbox"
                              checked={paramIntegrarEnderecamentoSaida}
                              disabled={salvandoParametro}
                              onChange={async (e) => {
                                const novoValor = e.target.checked;
                                try {
                                  setSalvandoParametro(true);
                                  await configSistemaService.salvarParametro(
                                    'enderecamento_integrar_separacao_saida',
                                    String(novoValor),
                                    'Integração de estoque por endereço (TGWEXP) com Separação, Reabastecimento e Conferência de Saída',
                                  );
                                  setParamIntegrarEnderecamentoSaida(novoValor);
                                } catch (err: any) {
                                  alert(err?.response?.data?.error || err?.message || 'Erro ao salvar parâmetro.');
                                } finally {
                                  setSalvandoParametro(false);
                                }
                              }}
                            />
                            <span className="toggle-slider toggle-operacao" />
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* CARD: NATUREZAS PERMITIDAS NA CONFERÊNCIA DE ENTRADA */}
                    <div className="gestao-parametro-card">
                      <div className="gestao-parametro-header" style={{ alignItems: 'flex-start' }}>
                        <div className="gestao-parametro-info" style={{ width: '100%' }}>
                          <div className="gestao-parametro-titulo-row">
                            <span className="gestao-parametro-icone">🏷️</span>
                            <h4 className="gestao-parametro-titulo">
                              Naturezas Permitidas na Conferência de Entrada (CAB.CODNAT)
                            </h4>
                            <span className={`badge-parametro-status ${naturezasPermitidas.length > 0 ? 'ativo' : 'inativo'}`}>
                              {naturezasPermitidas.length > 0
                                ? `✓ ${naturezasPermitidas.length} selecionada(s)`
                                : 'Todas (sem filtro)'}
                            </span>
                          </div>
                          <p className="gestao-parametro-resumo-curto">
                            Restringe as notas de compras exibidas na Conferência de Entrada e na Gestão de Recebimento às naturezas (TGFNAT) selecionadas abaixo. Deixe vazio para listar todas as naturezas.
                          </p>
                          <button
                            type="button"
                            className="gestao-parametro-btn-toggle"
                            onClick={() => setNaturezasConfigAberta((prev) => !prev)}
                            title={naturezasConfigAberta ? 'Ocultar configuração' : 'Exibir configuração de naturezas'}
                          >
                            <span>
                              {naturezasConfigAberta ? '▲ Ocultar configuração' : 'ℹ️ Configurar naturezas ▼'}
                            </span>
                          </button>

                          {naturezasConfigAberta && (
                            <>
                              {/* Chips das naturezas selecionadas */}
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                            {naturezasPermitidas.length === 0 ? (
                              <span style={{ fontSize: 13, color: '#64748b', fontStyle: 'italic' }}>
                                Nenhuma natureza configurada — todas as notas de compra serão exibidas.
                              </span>
                            ) : (
                              naturezasPermitidas.map((nat) => (
                                <span
                                  key={nat.codnat}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    padding: '5px 10px',
                                    borderRadius: 999,
                                    background: '#eff6ff',
                                    border: '1px solid #bfdbfe',
                                    color: '#1d4ed8',
                                    fontSize: 13,
                                    fontWeight: 600,
                                  }}
                                >
                                  <strong>{nat.codnat}</strong> - {nat.descrnat}
                                  <button
                                    type="button"
                                    disabled={salvandoParametro}
                                    onClick={async () => {
                                      const novaLista = naturezasPermitidas.filter((n) => n.codnat !== nat.codnat);
                                      try {
                                        setSalvandoParametro(true);
                                        await configSistemaService.salvarParametro(
                                          'recebimento_naturezas_permitidas',
                                          novaLista.map((n) => n.codnat).join(','),
                                          'Naturezas (CAB.CODNAT) permitidas na fila de Conferência de Entrada e Gestão de Recebimento',
                                        );
                                        setNaturezasPermitidas(novaLista);
                                      } catch (err: any) {
                                        alert(err?.response?.data?.error || err?.message || 'Erro ao remover natureza.');
                                      } finally {
                                        setSalvandoParametro(false);
                                      }
                                    }}
                                    style={{
                                      border: 'none',
                                      background: 'transparent',
                                      color: '#1e40af',
                                      cursor: 'pointer',
                                      fontWeight: 800,
                                      padding: '0 2px',
                                      fontSize: 14,
                                    }}
                                    title="Remover natureza"
                                  >
                                    ✕
                                  </button>
                                </span>
                              ))
                            )}
                          </div>

                          {/* Busca na TGFNAT */}
                          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                            <input
                              type="text"
                              value={buscaNatureza}
                              onChange={(e) => setBuscaNatureza(e.target.value)}
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  try {
                                    setBuscandoNatureza(true);
                                    const lista = await configSistemaService.listarNaturezas({ termo: buscaNatureza.trim() });
                                    setResultadosNatureza(lista);
                                  } catch (err: any) {
                                    alert(err?.response?.data?.error || err?.message || 'Erro ao buscar naturezas.');
                                  } finally {
                                    setBuscandoNatureza(false);
                                  }
                                }
                              }}
                              placeholder="Buscar natureza na TGFNAT por código (ex: 101001) ou descrição..."
                              style={{
                                flex: '1 1 260px',
                                height: 40,
                                padding: '0 12px',
                                borderRadius: 8,
                                border: '1px solid #cbd5e1',
                                fontSize: 14,
                              }}
                            />
                            <button
                              type="button"
                              disabled={buscandoNatureza}
                              onClick={async () => {
                                try {
                                  setBuscandoNatureza(true);
                                  const lista = await configSistemaService.listarNaturezas({ termo: buscaNatureza.trim() });
                                  setResultadosNatureza(lista);
                                } catch (err: any) {
                                  alert(err?.response?.data?.error || err?.message || 'Erro ao buscar naturezas.');
                                } finally {
                                  setBuscandoNatureza(false);
                                }
                              }}
                              style={{
                                height: 40,
                                padding: '0 16px',
                                borderRadius: 8,
                                border: 'none',
                                background: '#0f172a',
                                color: '#ffffff',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {buscandoNatureza ? 'Buscando...' : '🔍 Buscar TGFNAT'}
                            </button>
                          </div>

                          {/* Resultados da busca para adicionar */}
                          {resultadosNatureza.length > 0 && (
                            <div
                              style={{
                                marginTop: 8,
                                maxHeight: 200,
                                overflowY: 'auto',
                                border: '1px solid #e2e8f0',
                                borderRadius: 8,
                                background: '#f8fafc',
                              }}
                            >
                              {resultadosNatureza.map((nat) => {
                                const jaAdicionada = naturezasPermitidas.some((n) => n.codnat === nat.codnat);
                                return (
                                  <div
                                    key={nat.codnat}
                                    style={{
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      padding: '8px 12px',
                                      borderBottom: '1px solid #e2e8f0',
                                      fontSize: 13,
                                    }}
                                  >
                                    <span>
                                      <strong>{nat.codnat}</strong> - {nat.descrnat}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={jaAdicionada || salvandoParametro}
                                      onClick={async () => {
                                        if (jaAdicionada) return;
                                        const novaLista = [...naturezasPermitidas, nat];
                                        try {
                                          setSalvandoParametro(true);
                                          await configSistemaService.salvarParametro(
                                            'recebimento_naturezas_permitidas',
                                            novaLista.map((n) => n.codnat).join(','),
                                            'Naturezas (CAB.CODNAT) permitidas na fila de Conferência de Entrada e Gestão de Recebimento',
                                          );
                                          setNaturezasPermitidas(novaLista);
                                        } catch (err: any) {
                                          alert(err?.response?.data?.error || err?.message || 'Erro ao adicionar natureza.');
                                        } finally {
                                          setSalvandoParametro(false);
                                        }
                                      }}
                                      style={{
                                        padding: '4px 10px',
                                        borderRadius: 6,
                                        border: 'none',
                                        background: jaAdicionada ? '#cbd5e1' : '#16a34a',
                                        color: '#ffffff',
                                        fontWeight: 700,
                                        fontSize: 12,
                                        cursor: jaAdicionada ? 'default' : 'pointer',
                                      }}
                                    >
                                      {jaAdicionada ? '✓ Adicionada' : '+ Adicionar'}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* CARD 1: NÍVEL 1 */}
                    <div className="gestao-parametro-card">
                      <div className="gestao-parametro-header">
                        <div className="gestao-parametro-info">
                          <div className="gestao-parametro-titulo-row">
                            <span className="gestao-parametro-icone">📦</span>
                            <h4 className="gestao-parametro-titulo">Conferência de Entrada - Nível 1 (1ª Contagem Cega)</h4>
                            <span className={`badge-parametro-status ${paramN1Ativo ? 'ativo' : 'inativo'}`}>
                              {paramN1Ativo ? '✓ Ativado' : '✕ Inativado'}
                            </span>
                          </div>
                          <p className="gestao-parametro-resumo-curto">
                            Primeira contagem física simples sem exibição prévia das quantidades faturadas da nota.
                          </p>
                          <button
                            type="button"
                            className="gestao-parametro-btn-toggle"
                            onClick={() => toggleDescricao('n1')}
                            title={descricoesAbertas.n1 ? 'Ocultar detalhes' : 'Exibir detalhes da rotina'}
                          >
                            <span>{descricoesAbertas.n1 ? '▲ Ocultar detalhes da rotina' : 'ℹ️ Ver detalhes da rotina ▼'}</span>
                          </button>
                        </div>
                        <div className="gestao-parametro-toggle-wrapper">
                          <label className="toggle-switch toggle-switch-lg" title="Ativar ou desativar Conferência de Entrada Nível 1">
                            <input
                              type="checkbox"
                              checked={paramN1Ativo}
                              disabled={salvandoParametro}
                              onChange={handleToggleN1Param}
                            />
                            <span className="toggle-slider toggle-operacao" />
                          </label>
                        </div>
                      </div>

                      {descricoesAbertas.n1 && (
                        <div className="gestao-parametro-detalhes-container">
                          <p className="gestao-parametro-detalhes">
                            Quando <strong>ativado</strong>, o sistema inicia novas conferências exigindo a 1ª contagem cega física (N1).<br />
                            Quando <strong>desativado</strong>, a 1ª contagem cega é dispensada, iniciando o fluxo de recebimento diretamente no Nível 2 (com coleta de Lote e Validade).
                          </p>

                          <div className="gestao-parametro-fluxo-explicacao">
                            <div className={`fluxo-modo-box ${paramN1Ativo ? 'modo-destaque' : ''}`}>
                              <div className="fluxo-modo-header">
                                <span className="fluxo-icone">🔒</span>
                                <strong>Fluxo com N1 Ativado (Padrão)</strong>
                              </div>
                              <ul>
                                <li><strong>Início no N1:</strong> Conferente faz a contagem cega inicial das mercadorias.</li>
                                <li><strong>Continuidade:</strong> Se N2 estiver ativo, avança para N2; se N2 estiver inativo, valida e finaliza diretamente contra a NF.</li>
                              </ul>
                            </div>

                            <div className={`fluxo-modo-box ${!paramN1Ativo ? 'modo-destaque' : ''}`}>
                              <div className="fluxo-modo-header">
                                <span className="fluxo-icone">⚡</span>
                                <strong>Fluxo com N1 Inativado (Início Direto em N2)</strong>
                              </div>
                              <ul>
                                <li><strong>Início no N2:</strong> Operadores pulam a contagem cega inicial e iniciam direto na conferência com Lote e Validade.</li>
                                <li><strong>Validação com a NF:</strong> O N2 valida as quantidades diretamente com a Nota Fiscal. Se bater, finaliza como <em>Conferido</em>. Se divergir, avança para N3.</li>
                              </ul>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* CARD 2: NÍVEL 2 */}
                    <div className="gestao-parametro-card">
                      <div className="gestao-parametro-header">
                        <div className="gestao-parametro-info">
                          <div className="gestao-parametro-titulo-row">
                            <span className="gestao-parametro-icone">🏷️</span>
                            <h4 className="gestao-parametro-titulo">Conferência de Entrada - Nível 2 (Dupla Conferência Cega)</h4>
                            <span className={`badge-parametro-status ${paramN2Ativo ? 'ativo' : 'inativo'}`}>
                              {paramN2Ativo ? '✓ Ativado' : '✕ Inativado'}
                            </span>
                          </div>
                          <p className="gestao-parametro-resumo-curto">
                            Segunda contagem física independente com exigência de Lote, Validade e Fabricação.
                          </p>
                          <button
                            type="button"
                            className="gestao-parametro-btn-toggle"
                            onClick={() => toggleDescricao('n2')}
                            title={descricoesAbertas.n2 ? 'Ocultar detalhes' : 'Exibir detalhes da rotina'}
                          >
                            <span>{descricoesAbertas.n2 ? '▲ Ocultar detalhes da rotina' : 'ℹ️ Ver detalhes da rotina ▼'}</span>
                          </button>
                        </div>
                        <div className="gestao-parametro-toggle-wrapper">
                          <label className="toggle-switch toggle-switch-lg" title="Ativar ou desativar Conferência de Entrada Nível 2">
                            <input
                              type="checkbox"
                              checked={paramN2Ativo}
                              disabled={salvandoParametro}
                              onChange={handleToggleN2Param}
                            />
                            <span className="toggle-slider toggle-operacao" />
                          </label>
                        </div>
                      </div>

                      {descricoesAbertas.n2 && (
                        <div className="gestao-parametro-detalhes-container">
                          <p className="gestao-parametro-detalhes">
                            Quando <strong>ativado</strong>, o sistema exige dupla contagem cega independente (Nível 1 por um conferente e Nível 2 por outro).
                            Se houver divergência entre as contagens N1 e N2, o processo avança para Nível 3 (Reconferência) ou decisão gerencial.<br />
                            Quando <strong>desativado</strong>, o Nível 2 é dispensado e a conferência valida a contagem do Nível 1 diretamente contra os itens faturados da Nota Fiscal.
                          </p>

                          <div className="gestao-parametro-fluxo-explicacao">
                            <div className={`fluxo-modo-box ${paramN2Ativo ? 'modo-destaque' : ''}`}>
                              <div className="fluxo-modo-header">
                                <span className="fluxo-icone">🔒</span>
                                <strong>Fluxo com N2 Ativado (Recomendado para Alto Risco / Dupla Validação)</strong>
                              </div>
                              <ul>
                                <li><strong>Nível 1:</strong> Conferente 1 faz contagem cega física sem ver as quantidades da nota.</li>
                                <li><strong>Nível 2:</strong> Outro conferente repete a contagem física independente com Lote e Validade.</li>
                                <li><strong>Convergência:</strong> Se N1 == N2 == Nota Fiscal, nota aprovada automaticamente.</li>
                                <li><strong>Divergência:</strong> Se N1 != N2 ou divergência com a NF, a nota vai para <em>Divergências</em> na Gestão de Recebimento.</li>
                              </ul>
                            </div>

                            <div className={`fluxo-modo-box ${!paramN2Ativo ? 'modo-destaque' : ''}`}>
                              <div className="fluxo-modo-header">
                                <span className="fluxo-icone">⚡</span>
                                <strong>Fluxo com N2 Inativado (Modo Ágil / Contagem Única)</strong>
                              </div>
                              <ul>
                                <li><strong>Nível 1:</strong> Conferente faz a contagem física cega.</li>
                                <li><strong>Finalização Direta:</strong> Se N1 coincidir exatamente com a NF, a conferência é finalizada com sucesso.</li>
                                <li><strong>Divergência com a NF:</strong> Caso falte ou sobre produto em relação à NF, a conferência é marcada como <em>Divergente</em> para o gestor.</li>
                              </ul>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* CARD 3: SHELF-LIFE (VALIDADE PRÓXIMA) NO RECEBIMENTO */}
                    <div className="gestao-parametro-card">
                      <div className="gestao-parametro-header">
                        <div className="gestao-parametro-info">
                          <div className="gestao-parametro-titulo-row">
                            <span className="gestao-parametro-icone">⏳</span>
                            <h4 className="gestao-parametro-titulo">
                              Tolerância de Validade Próxima (Shelf-Life) no Recebimento
                            </h4>
                            <span className="badge-parametro-status ativo">
                              {paramShelfLifeDias} dias configurados
                            </span>
                          </div>
                          <p className="gestao-parametro-resumo-curto">
                            Prazo mínimo em dias até o vencimento. Lotes que vencerem dentro desta margem abrem automaticamente ocorrência de Validade Próxima no coletor.
                          </p>
                          <button
                            type="button"
                            className="gestao-parametro-btn-toggle"
                            onClick={() => toggleDescricao('shelfLife')}
                            title={descricoesAbertas.shelfLife ? 'Ocultar detalhes' : 'Exibir detalhes da rotina'}
                          >
                            <span>{descricoesAbertas.shelfLife ? '▲ Ocultar detalhes da rotina' : 'ℹ️ Ver detalhes da rotina ▼'}</span>
                          </button>
                        </div>

                        {/* Campo de input e botão salvar */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '4px 8px' }}>
                            <input
                              type="number"
                              min="1"
                              max="9999"
                              value={paramShelfLifeDias}
                              onChange={(e) => setParamShelfLifeDias(Math.max(1, parseInt(e.target.value, 10) || 1))}
                              disabled={salvandoShelfLife}
                              style={{
                                width: '70px',
                                border: 'none',
                                background: 'transparent',
                                fontSize: '1rem',
                                fontWeight: 700,
                                textAlign: 'center',
                                outline: 'none',
                                color: '#0f172a',
                              }}
                            />
                            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#64748b' }}>dias</span>
                          </div>
                          <button
                            type="button"
                            onClick={handleSalvarShelfLife}
                            disabled={salvandoShelfLife}
                            style={{
                              padding: '8px 14px',
                              borderRadius: '8px',
                              background: '#10b981',
                              color: '#ffffff',
                              border: 'none',
                              fontSize: '0.85rem',
                              fontWeight: 700,
                              cursor: salvandoShelfLife ? 'wait' : 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              boxShadow: '0 1px 3px rgba(16, 185, 129, 0.3)',
                              transition: 'all 0.2s',
                            }}
                          >
                            {salvandoShelfLife ? '⏳ Salvando...' : '💾 Salvar Alteração'}
                          </button>
                        </div>
                      </div>

                      {descricoesAbertas.shelfLife && (
                        <div className="gestao-parametro-detalhes-container">
                          <p className="gestao-parametro-detalhes">
                            Ao conferir no Nível 2 ou Nível 3 (onde Lote e Validade são obrigatórios), o sistema calcula os dias restantes entre a data atual e o vencimento digitado pelo operador.<br />
                            Se o lote vencer em menos de <strong>{paramShelfLifeDias} dias</strong>, o sistema detecta shelf-life curto e abre automaticamente o modal de ocorrência com tipo <strong>Validade Próxima</strong>.
                          </p>

                          <div className="gestao-parametro-fluxo-explicacao">
                            <div className="fluxo-modo-box modo-destaque">
                              <div className="fluxo-modo-header">
                                <span className="fluxo-icone">📦</span>
                                <strong>Contabilização na Conferência Física</strong>
                              </div>
                              <ul>
                                <li>Ao confirmar a ocorrência, a quantidade <strong>contabiliza na conferência física</strong> da carga (não trava o conferente).</li>
                                <li>A ocorrência é gravada com status <em>Pendente</em> para o gestor atuar.</li>
                              </ul>
                            </div>

                            <div className="fluxo-modo-box modo-destaque">
                              <div className="fluxo-modo-header">
                                <span className="fluxo-icone">🏢</span>
                                <strong>Definição do Local de Estoque pelo Gestor</strong>
                              </div>
                              <ul>
                                <li>O coletor <strong>não define local</strong> no momento da conferência (permanece pendente).</li>
                                <li>O gestor define o local correto de armazenagem na <strong>Aba Ocorrências</strong> ou faz o desdobramento de linhas na <strong>Aba Divergências</strong> antes de enviar ao Sankhya.</li>
                              </ul>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* CARD 4: ATUALIZAÇÃO DO APLICATIVO ANDROID (GOOGLE DRIVE / NUVEM) */}
                    <div className="gestao-parametro-card">
                      <div className="gestao-parametro-header">
                        <div className="gestao-parametro-info">
                          <div className="gestao-parametro-titulo-row">
                            <span className="gestao-parametro-icone">📱</span>
                            <h4 className="gestao-parametro-titulo">
                              Atualização do Aplicativo Android (Google Drive / Nuvem)
                            </h4>
                            <span className={`badge-parametro-status ${configVersaoApp.liberada ? 'ativo' : 'inativo'}`}>
                              {configVersaoApp.liberada ? '✓ Atualização Liberada' : '⏸️ Atualização Pausada'}
                            </span>
                          </div>
                          <p className="gestao-parametro-resumo-curto">
                            Distribuição de novas versões para coletores e tablets Android via link do Google Drive com download e instalação in-app.
                          </p>
                          <button
                            type="button"
                            className="gestao-parametro-btn-toggle"
                            onClick={() => toggleDescricao('versaoApp')}
                            title={descricoesAbertas.versaoApp ? 'Ocultar detalhes' : 'Exibir detalhes da rotina'}
                          >
                            <span>{descricoesAbertas.versaoApp ? '▲ Ocultar detalhes da rotina' : 'ℹ️ Ver detalhes e instruções ▼'}</span>
                          </button>
                        </div>

                        {/* Botão de Liberação / Pausa em Destaque */}
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => handleSalvarConfigVersao(!configVersaoApp.liberada)}
                            disabled={salvandoVersaoApp || !configVersaoApp.urlDownload}
                            style={{
                              padding: '10px 18px',
                              borderRadius: '10px',
                              background: configVersaoApp.liberada ? '#ef4444' : '#10b981',
                              color: '#ffffff',
                              border: 'none',
                              fontSize: '0.9rem',
                              fontWeight: 700,
                              cursor: salvandoVersaoApp || !configVersaoApp.urlDownload ? 'not-allowed' : 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              boxShadow: configVersaoApp.liberada ? '0 2px 6px rgba(239, 68, 68, 0.3)' : '0 2px 6px rgba(16, 185, 129, 0.3)',
                              transition: 'all 0.2s',
                              opacity: !configVersaoApp.urlDownload ? 0.6 : 1,
                            }}
                            title={!configVersaoApp.urlDownload ? 'Informe a URL do arquivo APK antes de liberar' : ''}
                          >
                            {salvandoVersaoApp ? (
                              '⏳ Processando...'
                            ) : configVersaoApp.liberada ? (
                              '⏸️ Pausar Atualização'
                            ) : (
                              '🚀 Liberar Atualização para Usuários Android'
                            )}
                          </button>
                          <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                            {configVersaoApp.liberada ? 'Coletores receberão aviso ao abrir o app' : 'Nenhuma atualização será solicitada aos coletores'}
                          </span>
                        </div>
                      </div>

                      {/* Conteúdo Expansível: Detalhes, Compilação e Gestão de Arquivos APK */}
                      {descricoesAbertas.versaoApp && (
                        <div style={{ padding: '20px', background: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                          
                          {/* SEÇÃO 1: IMPORTAÇÃO DE ARQUIVO APK & BUSCA EM PASTA LOCAL */}
                        <div style={{ background: '#ffffff', borderRadius: '12px', padding: '16px 20px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                            <div>
                              <h5 style={{ margin: '0 0 4px 0', fontSize: '0.95rem', fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span>📤</span> Importar Arquivo de Atualização (.apk)
                              </h5>
                              <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                                Escolha o arquivo do seu computador ou informe a pasta onde o APK foi gerado no servidor.
                              </p>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                              {/* Botão de Compilação com Nova Versão */}
                              <button
                                type="button"
                                onClick={abrirModalCompilacao}
                                disabled={compilandoProcesso}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  padding: '10px 18px',
                                  background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                  color: '#ffffff',
                                  borderRadius: '8px',
                                  fontSize: '0.88rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  border: 'none',
                                  boxShadow: '0 2px 4px rgba(5, 150, 105, 0.25)',
                                  transition: 'all 0.2s',
                                }}
                              >
                                <span>🔨 Compilar Novo APK no Servidor</span>
                              </button>

                              {/* Botão de Selecionar Arquivo Direto */}
                              <label
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  padding: '10px 18px',
                                  background: '#2563eb',
                                  color: '#ffffff',
                                  borderRadius: '8px',
                                  fontSize: '0.88rem',
                                  fontWeight: 700,
                                  cursor: uploadingApk ? 'wait' : 'pointer',
                                  transition: 'all 0.2s',
                                  boxShadow: '0 2px 4px rgba(37, 99, 235, 0.2)',
                                  opacity: uploadingApk ? 0.7 : 1,
                                }}
                              >
                                <span>{uploadingApk ? '⏳ Enviando...' : '📁 Escolher Arquivo do Computador'}</span>
                                <input
                                  type="file"
                                  accept=".apk"
                                  onChange={handleUploadApk}
                                  disabled={uploadingApk}
                                  style={{ display: 'none' }}
                                />
                              </label>
                            </div>
                          </div>

                          {/* Campo de Busca em Pasta Local do Servidor */}
                          <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '8px', border: '1px solid #cbd5e1', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#334155', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span>🔍</span> Ou buscar diretamente em uma pasta do servidor / computador:
                            </label>
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <input
                                type="text"
                                value={caminhoPastaBusca}
                                onChange={(e) => setCaminhoPastaBusca(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleBuscarEmPasta();
                                }}
                                placeholder="Ex: C:\Users\inovace\Documents\Sankhya\frontend\android\app\build\outputs\apk\debug"
                                disabled={escaneandoPasta}
                                style={{
                                  flex: 1,
                                  minWidth: '260px',
                                  padding: '8px 12px',
                                  borderRadius: '6px',
                                  border: '1px solid #cbd5e1',
                                  fontSize: '0.85rem',
                                  background: '#ffffff',
                                }}
                              />
                              <button
                                type="button"
                                onClick={handleBuscarEmPasta}
                                disabled={escaneandoPasta || !caminhoPastaBusca.trim()}
                                style={{
                                  padding: '8px 16px',
                                  borderRadius: '6px',
                                  background: '#0f172a',
                                  color: '#ffffff',
                                  border: 'none',
                                  fontSize: '0.85rem',
                                  fontWeight: 700,
                                  cursor: escaneandoPasta || !caminhoPastaBusca.trim() ? 'not-allowed' : 'pointer',
                                  opacity: escaneandoPasta || !caminhoPastaBusca.trim() ? 0.6 : 1,
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                }}
                              >
                                {escaneandoPasta ? '⏳ Buscando...' : '🔍 Buscar / Importar'}
                              </button>
                            </div>
                            <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                              💡 Pode colar o caminho da pasta de compilação do Android ou o caminho direto de um arquivo .apk.
                            </span>
                          </div>

                          {/* Barra de Progresso durante o Upload */}
                          {uploadingApk && (
                            <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 600, color: '#2563eb' }}>
                                <span>Transferindo APK para o servidor...</span>
                                <span>{progressoUpload}%</span>
                              </div>
                              <div style={{ width: '100%', height: '8px', background: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
                                <div
                                  style={{
                                    height: '100%',
                                    width: `${progressoUpload}%`,
                                    background: 'linear-gradient(90deg, #3b82f6 0%, #10b981 100%)',
                                    transition: 'width 0.2s ease',
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        </div>

                        {/* SEÇÃO 2: TABELA DE ARQUIVOS NA PASTA DO SERVIDOR & CONFIGURAÇÃO DIRETA */}
                        <div style={{ background: '#ffffff', borderRadius: '12px', padding: '16px 20px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                          
                          {/* Banner da Versão Vigente Ativa no Servidor */}
                          <div
                            style={{
                              background: versaoSalvaServidor.liberada ? '#f0fdf4' : '#fefce8',
                              border: versaoSalvaServidor.liberada ? '1px solid #bbf7d0' : '1px solid #fef08a',
                              borderRadius: '10px',
                              padding: '12px 16px',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: '12px',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <span style={{ fontSize: '1.4rem' }}>{versaoSalvaServidor.liberada ? '🟢' : '⏸️'}</span>
                              <div>
                                <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                  Versão Vigente Distribuída para os Coletores:
                                </div>
                                <div style={{ fontSize: '1rem', fontWeight: 800, color: '#0f172a', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                  <span>Versão {versaoSalvaServidor.versaoNome}</span>
                                  <span style={{ color: '#2563eb' }}>(Código Numérico: {versaoSalvaServidor.versaoCodigo})</span>
                                  {configVersaoApp.obrigatoria !== false ? (
                                    <span style={{ fontSize: '0.74rem', background: '#fee2e2', color: '#991b1b', padding: '2px 8px', borderRadius: '12px', fontWeight: 700 }}>
                                      ⚠️ Obrigatória
                                    </span>
                                  ) : (
                                    <span style={{ fontSize: '0.74rem', background: '#f1f5f9', color: '#475569', padding: '2px 8px', borderRadius: '12px', fontWeight: 600 }}>
                                      ℹ️ Opcional
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                              <span
                                style={{
                                  fontSize: '0.78rem',
                                  padding: '4px 10px',
                                  borderRadius: '12px',
                                  fontWeight: 700,
                                  background: versaoSalvaServidor.liberada ? '#dcfce7' : '#fee2e2',
                                  color: versaoSalvaServidor.liberada ? '#166534' : '#991b1b',
                                }}
                              >
                                {versaoSalvaServidor.liberada ? '✓ Atualização Liberada para Coletores' : '⏸️ Atualização Pausada'}
                              </span>

                              <button
                                type="button"
                                onClick={() => handleSalvarConfigVersao(!versaoSalvaServidor.liberada)}
                                disabled={salvandoVersaoApp}
                                style={{
                                  padding: '6px 14px',
                                  borderRadius: '6px',
                                  background: versaoSalvaServidor.liberada ? '#ef4444' : '#10b981',
                                  color: '#ffffff',
                                  border: 'none',
                                  fontSize: '0.8rem',
                                  fontWeight: 700,
                                  cursor: salvandoVersaoApp ? 'wait' : 'pointer',
                                }}
                              >
                                {versaoSalvaServidor.liberada ? '⏸️ Pausar Distribuição' : '▶️ Liberar Atualização'}
                              </button>

                              <button
                                type="button"
                                onClick={() => setMostrarNotasModal(!mostrarNotasModal)}
                                style={{
                                  padding: '6px 12px',
                                  borderRadius: '6px',
                                  background: '#f1f5f9',
                                  color: '#334155',
                                  border: '1px solid #cbd5e1',
                                  fontSize: '0.8rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                📝 Notas da Versão {mostrarNotasModal ? '▲' : '▼'}
                              </button>
                            </div>
                          </div>

                          {/* Seção Retrátil de Notas da Versão e Obrigatoriedade */}
                          {mostrarNotasModal && (
                            <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '8px', border: '1px solid #cbd5e1', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <input
                                  type="checkbox"
                                  id="chkObrigatoriaInline"
                                  checked={configVersaoApp.obrigatoria}
                                  onChange={(e) => setConfigVersaoApp((prev) => ({ ...prev, obrigatoria: e.target.checked }))}
                                  style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                                />
                                <label htmlFor="chkObrigatoriaInline" style={{ fontSize: '0.85rem', fontWeight: 600, color: '#1e293b', cursor: 'pointer' }}>
                                  ⚠️ Atualização Obrigatória (bloqueia o uso do coletor até que o operador atualize)
                                </label>
                              </div>
                              <div>
                                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>
                                  📝 O que há de novo / Notas de Atualização (exibido no coletor):
                                </label>
                                <textarea
                                  rows={2}
                                  value={configVersaoApp.notas}
                                  onChange={(e) => setConfigVersaoApp((prev) => ({ ...prev, notas: e.target.value }))}
                                  placeholder="Ex: - Correções e melhorias gerais"
                                  style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', boxSizing: 'border-box' }}
                                />
                              </div>
                            </div>
                          )}

                          {/* Cabeçalho da Lista */}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginTop: '4px' }}>
                            <div>
                              <h5 style={{ margin: '0 0 2px 0', fontSize: '0.95rem', fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span>📁</span> Arquivos APK Importados no Servidor ({arquivosApk.length})
                              </h5>
                              <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                                Ajuste os campos de versão ao lado do arquivo desejado e clique em <strong>Ativar e Liberar</strong>.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={recarregarArquivosApk}
                              disabled={carregandoArquivosApk}
                              style={{
                                padding: '6px 12px',
                                background: '#f8fafc',
                                border: '1px solid #cbd5e1',
                                borderRadius: '6px',
                                fontSize: '0.8rem',
                                color: '#475569',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <span>{carregandoArquivosApk ? '⏳' : '🔄'}</span>
                              <span>Atualizar Lista</span>
                            </button>
                          </div>

                          {/* Tabela de Arquivos com Versão Direta */}
                          {arquivosApk.length === 0 ? (
                            <div style={{ padding: '24px', textAlign: 'center', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1', color: '#64748b', fontSize: '0.88rem' }}>
                              <span>📦 Nenhum arquivo APK importado no servidor ainda. Use o botão acima para enviar seu arquivo.</span>
                            </div>
                          ) : (
                            <div style={{ overflowX: 'auto' }}>
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                                <thead>
                                  <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#64748b', textAlign: 'left' }}>
                                    <th style={{ padding: '10px 12px' }}>Arquivo APK & Importação</th>
                                    <th style={{ padding: '10px 12px', width: '120px' }}>Nome da Versão</th>
                                    <th style={{ padding: '10px 12px', width: '140px' }}>Código Numérico</th>
                                    <th style={{ padding: '10px 12px', width: '140px', textAlign: 'center' }}>Obrigatória?</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Ação</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {arquivosApk.map((arq) => {
                                    const ehAtivo =
                                      configVersaoApp.urlDownload?.includes(encodeURIComponent(arq.nomeArquivo)) ||
                                      configVersaoApp.urlDownload?.endsWith(`/${arq.nomeArquivo}`);
                                    const dadosLinha = getDadosLinha(arq);
                                    const dataFormatada = new Date(arq.dataImportacao).toLocaleString('pt-BR', {
                                      day: '2-digit',
                                      month: '2-digit',
                                      year: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      second: '2-digit',
                                    });

                                    return (
                                      <tr
                                        key={arq.nomeArquivo}
                                        style={{
                                          borderBottom: '1px solid #f1f5f9',
                                          background: ehAtivo ? '#f0fdf4' : 'transparent',
                                          transition: 'background 0.15s',
                                        }}
                                      >
                                        {/* Coluna 1: Arquivo e Info */}
                                        <td style={{ padding: '12px', verticalAlign: 'middle' }}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <span style={{ fontSize: '1.4rem' }}>🤖</span>
                                            <div>
                                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                <span style={{ fontWeight: 700, color: '#0f172a' }}>{arq.nomeArquivo}</span>
                                                {ehAtivo && (
                                                  <span
                                                    style={{
                                                      fontSize: '0.72rem',
                                                      background: '#dcfce7',
                                                      color: '#166534',
                                                      padding: '2px 8px',
                                                      borderRadius: '12px',
                                                      fontWeight: 700,
                                                    }}
                                                  >
                                                    ✓ Ativo nos Coletores
                                                  </span>
                                                )}
                                                {arq.versaoCodigoDetectado && (
                                                  <span
                                                    style={{
                                                      fontSize: '0.70rem',
                                                      background: '#eff6ff',
                                                      color: '#1d4ed8',
                                                      padding: '2px 6px',
                                                      borderRadius: '8px',
                                                      border: '1px solid #bfdbfe',
                                                      fontWeight: 600,
                                                    }}
                                                    title="Versão identificada automaticamente dos metadados gerados pelo compilador Gradle (output-metadata.json)"
                                                  >
                                                    ⚙️ Gradle: v{arq.versaoNomeDetectada} (código {arq.versaoCodigoDetectado})
                                                  </span>
                                                )}
                                              </div>
                                              <div style={{ fontSize: '0.75rem', color: '#64748b', display: 'flex', gap: '12px', marginTop: '3px' }}>
                                                <span>📦 {arq.tamanhoFormatado}</span>
                                                <span>🕒 {dataFormatada}</span>
                                              </div>
                                            </div>
                                          </div>
                                        </td>

                                        {/* Coluna 2: Nome da Versão (versionName) */}
                                        <td style={{ padding: '12px', verticalAlign: 'middle' }}>
                                          <span
                                            style={{
                                              display: 'inline-block',
                                              padding: '4px 10px',
                                              background: '#f8fafc',
                                              border: '1px solid #cbd5e1',
                                              borderRadius: '6px',
                                              fontWeight: 700,
                                              fontSize: '0.88rem',
                                              color: '#0f172a',
                                            }}
                                            title="Nome da versão compilada no binário do APK"
                                          >
                                            {dadosLinha.versaoNome ? `v${dadosLinha.versaoNome}` : '—'}
                                          </span>
                                        </td>

                                        {/* Coluna 3: Código Numérico (versionCode) */}
                                        <td style={{ padding: '12px', verticalAlign: 'middle' }}>
                                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                              <span
                                                style={{
                                                  display: 'inline-flex',
                                                  alignItems: 'center',
                                                  justifyContent: 'center',
                                                  minWidth: '36px',
                                                  height: '28px',
                                                  padding: '0 8px',
                                                  borderRadius: '6px',
                                                  background:
                                                    dadosLinha.versaoCodigo > versaoSalvaServidor.versaoCodigo || ehAtivo
                                                      ? '#f0fdf4'
                                                      : '#fffbeb',
                                                  border: `2px solid ${
                                                    dadosLinha.versaoCodigo > versaoSalvaServidor.versaoCodigo || ehAtivo
                                                      ? '#10b981'
                                                      : '#f59e0b'
                                                  }`,
                                                  fontWeight: 800,
                                                  fontSize: '0.88rem',
                                                  color: '#0f172a',
                                                }}
                                                title={`Código numérico carimbado no binário do APK: ${dadosLinha.versaoCodigo}`}
                                              >
                                                {dadosLinha.versaoCodigo}
                                              </span>
                                            </div>
                                            {dadosLinha.versaoCodigo <= versaoSalvaServidor.versaoCodigo && !ehAtivo && (
                                              <span style={{ fontSize: '0.68rem', color: '#b45309', marginTop: '2px', maxWidth: '140px', lineHeight: '1.1' }}>
                                                ⚠️ Servidor está no {versaoSalvaServidor.versaoCodigo}
                                              </span>
                                            )}
                                          </div>
                                        </td>

                                        {/* Coluna 4: Checkbox Obrigatória */}
                                        <td style={{ padding: '12px', verticalAlign: 'middle', textAlign: 'center' }}>
                                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}>
                                            <input
                                              type="checkbox"
                                              checked={dadosLinha.obrigatoria !== false}
                                              onChange={(e) =>
                                                atualizarLinhaVersao(arq.nomeArquivo, {
                                                  obrigatoria: e.target.checked,
                                                })
                                              }
                                              disabled={salvandoVersaoApp}
                                              style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                                            />
                                            <span style={{ color: dadosLinha.obrigatoria !== false ? '#b91c1c' : '#64748b' }}>
                                              {dadosLinha.obrigatoria !== false ? 'Sim (Bloqueia)' : 'Opcional'}
                                            </span>
                                          </label>
                                        </td>

                                        {/* Coluna 5: Ações */}
                                        <td style={{ padding: '12px', textAlign: 'right', verticalAlign: 'middle' }}>
                                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                            {ehAtivo ? (
                                              <button
                                                type="button"
                                                onClick={() => handleAtivarESalvarLinha(arq)}
                                                disabled={salvandoVersaoApp}
                                                style={{
                                                  padding: '6px 14px',
                                                  borderRadius: '6px',
                                                  background: '#0f172a',
                                                  color: '#ffffff',
                                                  border: 'none',
                                                  fontSize: '0.8rem',
                                                  fontWeight: 700,
                                                  cursor: salvandoVersaoApp ? 'wait' : 'pointer',
                                                  display: 'flex',
                                                  alignItems: 'center',
                                                  gap: '4px',
                                                }}
                                                title="Salvar alterações na versão ativa"
                                              >
                                                {salvandoVersaoApp ? '⏳' : '💾'} Salvar
                                              </button>
                                            ) : (
                                              <button
                                                type="button"
                                                onClick={() => handleAtivarESalvarLinha(arq)}
                                                disabled={salvandoVersaoApp}
                                                style={{
                                                  padding: '6px 14px',
                                                  borderRadius: '6px',
                                                  background: '#16a34a',
                                                  color: '#ffffff',
                                                  border: 'none',
                                                  fontSize: '0.8rem',
                                                  fontWeight: 700,
                                                  cursor: salvandoVersaoApp ? 'wait' : 'pointer',
                                                  display: 'flex',
                                                  alignItems: 'center',
                                                  gap: '4px',
                                                  boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                                                }}
                                                title="Ativar este arquivo e liberar a atualização para os coletores"
                                              >
                                                🚀 Ativar e Liberar
                                              </button>
                                            )}

                                            <button
                                              type="button"
                                              onClick={() => handleDownloadApk(arq)}
                                              style={{
                                                padding: '6px 8px',
                                                borderRadius: '6px',
                                                background: '#eff6ff',
                                                color: '#1d4ed8',
                                                border: '1px solid #bfdbfe',
                                                fontSize: '0.85rem',
                                                cursor: 'pointer',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                transition: 'all 0.15s',
                                              }}
                                              title={`Baixar o arquivo ${arq.nomeArquivo} para o seu computador`}
                                            >
                                              ⬇️
                                            </button>

                                            <button
                                              type="button"
                                              onClick={() => handleExcluirArquivo(arq)}
                                              disabled={salvandoVersaoApp}
                                              style={{
                                                padding: '6px 8px',
                                                borderRadius: '6px',
                                                background: '#fee2e2',
                                                color: '#b91c1c',
                                                border: '1px solid #fecaca',
                                                fontSize: '0.8rem',
                                                cursor: 'pointer',
                                              }}
                                              title="Remover arquivo da pasta do servidor"
                                            >
                                              🗑️
                                            </button>
                                          </div>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {/* Feedback inline */}
                          {feedbackVersaoLocal && (
                            <div
                              style={{
                                padding: '10px 14px',
                                borderRadius: '8px',
                                background:
                                  feedbackVersaoLocal.tipo === 'sucesso'
                                    ? '#f0fdf4'
                                    : feedbackVersaoLocal.tipo === 'erro'
                                    ? '#fef2f2'
                                    : '#fffbeb',
                                border: `1px solid ${
                                  feedbackVersaoLocal.tipo === 'sucesso'
                                    ? '#bbf7d0'
                                    : feedbackVersaoLocal.tipo === 'erro'
                                    ? '#fecaca'
                                    : '#fef08a'
                                }`,
                                color:
                                  feedbackVersaoLocal.tipo === 'sucesso'
                                    ? '#166534'
                                    : feedbackVersaoLocal.tipo === 'erro'
                                    ? '#991b1b'
                                    : '#854d0e',
                                fontSize: '0.84rem',
                                fontWeight: 600,
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                              }}
                            >
                              <span>{feedbackVersaoLocal.tipo === 'sucesso' ? '✓' : '⚠️'}</span>
                              <span>{feedbackVersaoLocal.texto}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

            {/* ═══════════════════════════════════════════════════════
                GAVETA LATERAL (DRAWER DE PERMISSÕES DO USUÁRIO)
                ═══════════════════════════════════════════════════════ */}
            {usuarioDrawer && (
              <>
                <div
                  className="permissoes-drawer-backdrop open"
                  onClick={() => setUsuarioDrawerId(null)}
                  aria-hidden="false"
                />

                <aside className="permissoes-drawer open" aria-label="Gerenciador de Permissões">
                  {/* Header do Drawer */}
                  <div className="permissoes-drawer-header">
                    <div className="permissoes-drawer-header-topo">
                      <div className="permissoes-drawer-user-info">
                        <div
                          className={`permissoes-drawer-avatar ${
                            ['SUP', 'ANTONY', 'ANTONY.B'].includes(usuarioDrawer.nomeUsu.toUpperCase())
                              ? 'admin'
                              : ''
                          }`}
                        >
                          {usuarioDrawer.nomeUsu.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <h3 className="permissoes-drawer-username">
                            {usuarioDrawer.nomeUsu}{' '}
                            {usuarioDrawer.codUsu === user?.codUsu && (
                              <span className="tag-voce">(Você)</span>
                            )}
                          </h3>
                          <span className="permissoes-drawer-usermeta">
                            CODUSU: {usuarioDrawer.codUsu}{' '}
                            {usuarioDrawer.codGrupo ? `• Grupo: ${usuarioDrawer.codGrupo}` : ''}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="permissoes-drawer-close-btn"
                        onClick={() => setUsuarioDrawerId(null)}
                        title="Fechar (Esc)"
                      >
                        ✕
                      </button>
                    </div>

                    {/* Status de Salvamento */}
                    {salvandoId === usuarioDrawer.codUsu ? (
                      <div className="permissoes-drawer-status salvando">
                        <span className="drawer-status-spinner" /> Salvando alterações...
                      </div>
                    ) : (
                      <div className="permissoes-drawer-status pronto">
                        <span>✓</span> Alterações salvas instantaneamente
                      </div>
                    )}

                    {/* Barra de Perfis Rápidos */}
                    <div className="permissoes-drawer-perfis">
                      <span className="perfis-title">Atalhos de Perfil:</span>
                      <div className="perfis-botoes">
                        <button
                          type="button"
                          className="perfil-btn perfil-conferente"
                          onClick={() => handleAplicarPerfil(usuarioDrawer, 'conferente')}
                          disabled={salvandoId === usuarioDrawer.codUsu}
                          title="Ativa Saída, Entrada, N1/N2/N3 e Consulta de Produtos"
                        >
                          📦 Conferente
                        </button>
                        <button
                          type="button"
                          className="perfil-btn perfil-gestor"
                          onClick={() => handleAplicarPerfil(usuarioDrawer, 'gestor')}
                          disabled={salvandoId === usuarioDrawer.codUsu}
                          title="Ativa Gestão de Recebimento, Divergências, Campos Sensíveis e Módulos"
                        >
                          📋 Gestor
                        </button>
                        <button
                          type="button"
                          className="perfil-btn perfil-admin"
                          onClick={() => handleAplicarPerfil(usuarioDrawer, 'admin')}
                          disabled={salvandoId === usuarioDrawer.codUsu}
                          title="Acesso completo a todas as funções e administração"
                        >
                          🛡️ Admin
                        </button>
                        <button
                          type="button"
                          className="perfil-btn perfil-limpar"
                          onClick={() => handleAplicarPerfil(usuarioDrawer, 'limpar')}
                          disabled={salvandoId === usuarioDrawer.codUsu}
                          title="Desativa todas as permissões do usuário"
                        >
                          🚫 Bloquear
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Conteúdo do Drawer */}
                  <div className="permissoes-drawer-body">
                    {/* SEÇÃO 1: Módulos Operacionais */}
                    <div className="drawer-section">
                      <h4 className="drawer-section-title">
                        <span>📦</span> Módulos Operacionais
                      </h4>
                      <div className="drawer-items-list">
                        {/* Conferência de Saída */}
                        <div className="drawer-toggle-row">
                          <div className="drawer-toggle-desc">
                            <span className="drawer-toggle-label">Conferência de Saída</span>
                            <span className="drawer-toggle-sub">
                              Separação e conferência de pedidos de venda
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={usuarioDrawer.modulos.conferencia_saida}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onChange={() => handleToggleUsuario(usuarioDrawer, 'conferencia_saida')}
                            />
                            <span className="toggle-slider" />
                          </label>
                        </div>

                        {/* Separação de Cargas */}
                        <div className="drawer-toggle-row">
                          <div className="drawer-toggle-desc">
                            <span className="drawer-toggle-label">🚚 Separação de Cargas</span>
                            <span className="drawer-toggle-sub">
                              Separação por Ordem de Carga (ORDEMCARGA), detecção e sinalização de cortes/alterações no ERP
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={Boolean(usuarioDrawer.modulos.separacao)}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onChange={() => handleToggleUsuario(usuarioDrawer, 'separacao')}
                            />
                            <span className="toggle-slider" />
                          </label>
                        </div>

                        {/* Visualizar Separações Finalizadas */}
                        <div className="drawer-toggle-row">
                          <div className="drawer-toggle-desc">
                            <span className="drawer-toggle-label">👁️ Visualizar Separações Finalizadas</span>
                            <span className="drawer-toggle-sub">
                              Permite visualizar a aba de histórico e os detalhes de ordens de carga já finalizadas
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={Boolean(usuarioDrawer.modulos.separacao_ver_finalizadas)}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onChange={() => handleToggleUsuario(usuarioDrawer, 'separacao_ver_finalizadas')}
                            />
                            <span className="toggle-slider" />
                          </label>
                        </div>

                        {/* Reabastecimento de Pulmão (Empilhadeira) */}
                        <div className="drawer-toggle-row">
                          <div className="drawer-toggle-desc">
                            <span className="drawer-toggle-label">🚜 Reabastecimento de Pulmão</span>
                            <span className="drawer-toggle-sub">
                              Fila de tarefas de reabastecimento de picking pela empilhadeira
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={Boolean(usuarioDrawer.modulos.reabastecimento)}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onChange={() => handleToggleUsuario(usuarioDrawer, 'reabastecimento')}
                            />
                            <span className="toggle-slider" />
                          </label>
                        </div>

                        {/* Endereçamento WMS (Produto x Endereço & Movimentações) */}
                        <div className="drawer-toggle-row">
                          <div className="drawer-toggle-desc">
                            <span className="drawer-toggle-label">📍 Endereçamento WMS</span>
                            <span className="drawer-toggle-sub">
                              Gestão produto x endereços (Picking e Pulmões), transferências e desocupação
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={Boolean(usuarioDrawer.modulos.enderecamento)}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onChange={() => handleToggleUsuario(usuarioDrawer, 'enderecamento')}
                            />
                            <span className="toggle-slider" />
                          </label>
                        </div>

                        {/* Sub-painel de rotinas autorizadas no Endereçamento */}
                        {usuarioDrawer.modulos.enderecamento && (
                          <div className="drawer-subpainel-gestao" style={{ borderLeftColor: '#f59e0b' }}>
                            <div className="drawer-subpainel-header">
                              <span className="drawer-subpainel-titulo">Permissões de Endereçamento WMS</span>
                              <span className="drawer-subpainel-aviso">Armazenagem e Estoque</span>
                            </div>
                            <div className="drawer-subpainel-lista">
                              <div className="drawer-subtoggle-row">
                                <div className="drawer-toggle-desc">
                                  <span className="drawer-toggle-label">👁️ Consultar Endereços e Produtos</span>
                                  <span className="drawer-toggle-sub">
                                    Visualizar mapa de endereços, picking/pulmões e histórico de movimentações
                                  </span>
                                </div>
                                <label className="toggle-switch">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(usuarioDrawer.modulos.enderecamento_visualizar)}
                                    disabled={salvandoId === usuarioDrawer.codUsu}
                                    onChange={() =>
                                      handleToggleUsuario(usuarioDrawer, 'enderecamento_visualizar')
                                    }
                                  />
                                  <span className="toggle-slider" />
                                </label>
                              </div>

                              <div className="drawer-subtoggle-row">
                                <div className="drawer-toggle-desc">
                                  <span className="drawer-toggle-label">↔️ Manipular e Movimentar Endereços</span>
                                  <span className="drawer-toggle-sub">
                                    Mover entre endereços, vincular novos pulmões/pickings e desendereçar
                                  </span>
                                </div>
                                <label className="toggle-switch">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(usuarioDrawer.modulos.enderecamento_manipular)}
                                    disabled={salvandoId === usuarioDrawer.codUsu}
                                    onChange={() =>
                                      handleToggleUsuario(usuarioDrawer, 'enderecamento_manipular')
                                    }
                                  />
                                  <span className="toggle-slider" />
                                </label>
                              </div>

                              <div className="drawer-subtoggle-row">
                                <div className="drawer-toggle-desc">
                                  <span className="drawer-toggle-label">⚡ Cadastrar no Endereço (Modo Coletor)</span>
                                  <span className="drawer-toggle-sub">
                                    Acesso à rotina rápida de coletor para bipar endereços e associar produtos em massa
                                  </span>
                                </div>
                                <label className="toggle-switch">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(usuarioDrawer.modulos.enderecamento_cadastrar)}
                                    disabled={salvandoId === usuarioDrawer.codUsu}
                                    onChange={() =>
                                      handleToggleUsuario(usuarioDrawer, 'enderecamento_cadastrar')
                                    }
                                  />
                                  <span className="toggle-slider" />
                                </label>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Conferência de Entrada (Bipagem) */}
                        <div className="drawer-toggle-row">
                          <div className="drawer-toggle-desc">
                            <span className="drawer-toggle-label">Conferência de Entrada (Bipagem)</span>
                            <span className="drawer-toggle-sub">
                              Contagem cega, leitura de código de barras e N1/N2/N3
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={usuarioDrawer.modulos.conferencia_entrada}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onChange={() =>
                                handleToggleUsuario(usuarioDrawer, 'conferencia_entrada')
                              }
                            />
                            <span className="toggle-slider" />
                          </label>
                        </div>

                        {/* Gestão de Recebimento (NOVA FLAG) */}
                        <div className="drawer-toggle-row destaque-gestao">
                          <div className="drawer-toggle-desc">
                            <div className="drawer-toggle-label-with-badge">
                              <span className="drawer-toggle-label">Gestão de Recebimento</span>
                              <span className="badge-flag-nova">Nova Flag</span>
                            </div>
                            <span className="drawer-toggle-sub">
                              Acompanhamento geral, divergências, desmembramentos e envio Sankhya
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={!!usuarioDrawer.modulos.gestao_recebimento}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onChange={() =>
                                handleToggleUsuario(usuarioDrawer, 'gestao_recebimento')
                              }
                            />
                            <span className="toggle-slider toggle-roxo" />
                          </label>
                        </div>

                        {/* Sub-painel de abas autorizadas na Gestão de Recebimento */}
                        {usuarioDrawer.modulos.gestao_recebimento && (
                          <div className="drawer-subpainel-gestao">
                            <div className="drawer-subpainel-header">
                              <span className="drawer-subpainel-titulo">Abas Autorizadas na Gestão de Recebimento</span>
                              <span className="drawer-subpainel-aviso">Conferências é a visão base fixa</span>
                            </div>
                            <div className="drawer-subpainel-lista">
                              {/* Aba Divergências */}
                              <div className="drawer-subtoggle-row">
                                <div className="drawer-toggle-desc">
                                  <span className="drawer-toggle-label">⚠️ Aba Divergências</span>
                                  <span className="drawer-toggle-sub">
                                    Resolução de divergências, aprovação fiscal e desmembramentos
                                  </span>
                                </div>
                                <label className="toggle-switch">
                                  <input
                                    type="checkbox"
                                    checked={!!usuarioDrawer.modulos.gestao_recebimento_aba_divergencias}
                                    disabled={salvandoId === usuarioDrawer.codUsu}
                                    onChange={() =>
                                      handleToggleUsuario(usuarioDrawer, 'gestao_recebimento_aba_divergencias')
                                    }
                                  />
                                  <span className="toggle-slider" />
                                </label>
                              </div>

                              {/* Aba Envio Sankhya */}
                              <div className="drawer-subtoggle-row">
                                <div className="drawer-toggle-desc">
                                  <span className="drawer-toggle-label">🚀 Aba Envio Sankhya</span>
                                  <span className="drawer-toggle-sub">
                                    Aprovação final de conferências e integração de estoque ao ERP
                                  </span>
                                </div>
                                <label className="toggle-switch">
                                  <input
                                    type="checkbox"
                                    checked={!!usuarioDrawer.modulos.gestao_recebimento_aba_envio_sankhya}
                                    disabled={salvandoId === usuarioDrawer.codUsu}
                                    onChange={() =>
                                      handleToggleUsuario(usuarioDrawer, 'gestao_recebimento_aba_envio_sankhya')
                                    }
                                  />
                                  <span className="toggle-slider" />
                                </label>
                              </div>

                              {/* Aba Ocorrências */}
                              <div className="drawer-subtoggle-row">
                                <div className="drawer-toggle-desc">
                                  <span className="drawer-toggle-label">💥 Aba Ocorrências</span>
                                  <span className="drawer-toggle-sub">
                                    Gestão de avarias, lotes com validade próxima e produtos divergentes
                                  </span>
                                </div>
                                <label className="toggle-switch">
                                  <input
                                    type="checkbox"
                                    checked={!!usuarioDrawer.modulos.gestao_recebimento_aba_ocorrencias}
                                    disabled={salvandoId === usuarioDrawer.codUsu}
                                    onChange={() =>
                                      handleToggleUsuario(usuarioDrawer, 'gestao_recebimento_aba_ocorrencias')
                                    }
                                  />
                                  <span className="toggle-slider" />
                                </label>
                              </div>

                              {/* Rotina de Backup */}
                              <div className="drawer-subtoggle-row">
                                <div className="drawer-toggle-desc">
                                  <span className="drawer-toggle-label">📦 Rotina de Backup</span>
                                  <span className="drawer-toggle-sub">
                                    Visualização de contagens arquivadas e restauração de backups de conferência
                                  </span>
                                </div>
                                <label className="toggle-switch">
                                  <input
                                    type="checkbox"
                                    checked={!!usuarioDrawer.modulos.gestao_recebimento_backup}
                                    disabled={salvandoId === usuarioDrawer.codUsu}
                                    onChange={() =>
                                      handleToggleUsuario(usuarioDrawer, 'gestao_recebimento_backup')
                                    }
                                  />
                                  <span className="toggle-slider" />
                                </label>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Consulta de Produtos */}
                        <div className="drawer-toggle-row">
                          <div className="drawer-toggle-desc">
                            <span className="drawer-toggle-label">Consulta de Produtos</span>
                            <span className="drawer-toggle-sub">
                              Busca rápida de estoque, referências e código de barras
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={usuarioDrawer.modulos.consulta_produtos}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onChange={() =>
                                handleToggleUsuario(usuarioDrawer, 'consulta_produtos')
                              }
                            />
                            <span className="toggle-slider" />
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* SEÇÃO 2: Níveis e Status de Entrada */}
                    <div className="drawer-section">
                      <h4 className="drawer-section-title">
                        <span>🔢</span> Níveis e Visibilidade na Entrada
                      </h4>
                      <p className="drawer-section-sub">
                        Define quais contagens e quais status de notas fiscais o usuário pode visualizar.
                      </p>
                      <div className="drawer-chips-grid">
                        {/* N1 */}
                        <button
                          type="button"
                          className={`drawer-chip-card ${
                            usuarioDrawer.modulos.conferencia_entrada_n1 !== false ? 'ativo' : ''
                          }`}
                          disabled={salvandoId === usuarioDrawer.codUsu}
                          onClick={() =>
                            handleToggleUsuario(usuarioDrawer, 'conferencia_entrada_n1')
                          }
                        >
                          <div className="drawer-chip-card-header">
                            <span className="chip-code">N1</span>
                            <span className="chip-status-tag">
                              {usuarioDrawer.modulos.conferencia_entrada_n1 !== false
                                ? 'Ativo'
                                : 'Inativo'}
                            </span>
                          </div>
                          <span className="chip-card-title">1ª Contagem Cega</span>
                          <span className="chip-card-desc">Contagem inicial rápida de volumes</span>
                        </button>

                        {/* N2 */}
                        <button
                          type="button"
                          className={`drawer-chip-card ${
                            usuarioDrawer.modulos.conferencia_entrada_n2 !== false ? 'ativo' : ''
                          }`}
                          disabled={salvandoId === usuarioDrawer.codUsu}
                          onClick={() =>
                            handleToggleUsuario(usuarioDrawer, 'conferencia_entrada_n2')
                          }
                        >
                          <div className="drawer-chip-card-header">
                            <span className="chip-code">N2</span>
                            <span className="chip-status-tag">
                              {usuarioDrawer.modulos.conferencia_entrada_n2 !== false
                                ? 'Ativo'
                                : 'Inativo'}
                            </span>
                          </div>
                          <span className="chip-card-title">2ª Contagem Lote/Val</span>
                          <span className="chip-card-desc">Contagem com lote e validade</span>
                        </button>

                        {/* N3 */}
                        <button
                          type="button"
                          className={`drawer-chip-card ${
                            usuarioDrawer.modulos.conferencia_entrada_n3 !== false ? 'ativo' : ''
                          }`}
                          disabled={salvandoId === usuarioDrawer.codUsu}
                          onClick={() =>
                            handleToggleUsuario(usuarioDrawer, 'conferencia_entrada_n3')
                          }
                        >
                          <div className="drawer-chip-card-header">
                            <span className="chip-code">N3</span>
                            <span className="chip-status-tag">
                              {usuarioDrawer.modulos.conferencia_entrada_n3 !== false
                                ? 'Ativo'
                                : 'Inativo'}
                            </span>
                          </div>
                          <span className="chip-card-title">3ª Contagem Desempate</span>
                          <span className="chip-card-desc">Recontagem de divergências</span>
                        </button>

                        {/* Divergentes */}
                        {(() => {
                          const ehAdmin =
                            ['SUP', 'ANTONY', 'ANTONY.B'].includes(
                              usuarioDrawer.nomeUsu.toUpperCase()
                            ) || !!usuarioDrawer.modulos.gerenciar_acessos;
                          const divAtivo =
                            usuarioDrawer.modulos.conferencia_entrada_divergente === true ||
                            (ehAdmin &&
                              usuarioDrawer.modulos.conferencia_entrada_divergente !== false);
                          return (
                            <button
                              type="button"
                              className={`drawer-chip-card chip-card-divergente ${
                                divAtivo ? 'ativo' : ''
                              }`}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onClick={() =>
                                handleToggleUsuario(
                                  usuarioDrawer,
                                  'conferencia_entrada_divergente'
                                )
                              }
                            >
                              <div className="drawer-chip-card-header">
                                <span className="chip-code">DIV</span>
                                <span className="chip-status-tag">
                                  {divAtivo ? 'Visível' : 'Oculto'}
                                </span>
                              </div>
                              <span className="chip-card-title">Ver Divergentes</span>
                              <span className="chip-card-desc">Notas divergentes no painel</span>
                            </button>
                          );
                        })()}

                        {/* Conferidos */}
                        {(() => {
                          const ehAdmin =
                            ['SUP', 'ANTONY', 'ANTONY.B'].includes(
                              usuarioDrawer.nomeUsu.toUpperCase()
                            ) || !!usuarioDrawer.modulos.gerenciar_acessos;
                          const confAtivo =
                            usuarioDrawer.modulos.conferencia_entrada_conferido === true ||
                            (ehAdmin &&
                              usuarioDrawer.modulos.conferencia_entrada_conferido !== false);
                          return (
                            <button
                              type="button"
                              className={`drawer-chip-card chip-card-conferido ${
                                confAtivo ? 'ativo' : ''
                              }`}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onClick={() =>
                                handleToggleUsuario(
                                  usuarioDrawer,
                                  'conferencia_entrada_conferido'
                                )
                              }
                            >
                              <div className="drawer-chip-card-header">
                                <span className="chip-code">CONF</span>
                                <span className="chip-status-tag">
                                  {confAtivo ? 'Visível' : 'Oculto'}
                                </span>
                              </div>
                              <span className="chip-card-title">Ver Conferidos</span>
                              <span className="chip-card-desc">Notas concluídas no painel</span>
                            </button>
                          );
                        })()}
                      </div>
                    </div>

                    {/* SEÇÃO 3: Segurança & Administração */}
                    <div className="drawer-section">
                      <h4 className="drawer-section-title">
                        <span>🛡️</span> Segurança e Administração
                      </h4>
                      <div className="drawer-items-list">
                        {/* Ver Campos Sensíveis */}
                        <div className="drawer-toggle-row">
                          <div className="drawer-toggle-desc">
                            <span className="drawer-toggle-label">Visualizar Campos Sensíveis</span>
                            <span className="drawer-toggle-sub">
                              Exibe campos confidenciais configurados na aba 'Campos Sensíveis'
                              (ex: qtd esperada, código de barras)
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={usuarioDrawer.modulos.ver_campos_sensiveis}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onChange={() =>
                                handleToggleUsuario(usuarioDrawer, 'ver_campos_sensiveis')
                              }
                            />
                            <span className="toggle-slider" />
                          </label>
                        </div>

                        {/* Bipar por Código do Produto */}
                        <div className="drawer-toggle-row">
                          <div className="drawer-toggle-desc">
                            <span className="drawer-toggle-label">Bipar por Código do Produto (CODPROD)</span>
                            <span className="drawer-toggle-sub">
                              Permite buscar o item pelo código interno na TGFPRO/TGFITE. Quando desativado, bloqueia essa consulta e obriga o leitor no código de barras cadastrado.
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={Boolean(usuarioDrawer.modulos.bipar_por_codprod)}
                              disabled={salvandoId === usuarioDrawer.codUsu}
                              onChange={() =>
                                handleToggleUsuario(usuarioDrawer, 'bipar_por_codprod')
                              }
                            />
                            <span className="toggle-slider" />
                          </label>
                        </div>

                        {/* Monitorar Operações Ativas (Torre de Controle) */}
                        <div className="drawer-toggle-row">
                          <div className="drawer-toggle-desc">
                            <span className="drawer-toggle-label">Monitorar Operações Ativas (Torre de Controle)</span>
                            <span className="drawer-toggle-sub">
                              Recebe alertas e notificações contínuas com barra de progresso, tempo e ritmo das conferências e separações ativas no CD.
                            </span>
                          </div>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={Boolean(usuarioDrawer.modulos.monitorar_operacoes_ativas || usuarioDrawer.modulos.gerenciar_acessos)}
                              disabled={salvandoId === usuarioDrawer.codUsu || Boolean(usuarioDrawer.modulos.gerenciar_acessos)}
                              onChange={() =>
                                handleToggleUsuario(usuarioDrawer, 'monitorar_operacoes_ativas')
                              }
                            />
                            <span className="toggle-slider" />
                          </label>
                        </div>

                        {/* Administrador do Sistema */}
                        {(() => {
                          const ehAdminPadrao = ['SUP', 'ANTONY', 'ANTONY.B'].includes(
                            usuarioDrawer.nomeUsu.toUpperCase()
                          );
                          return (
                            <div
                              className={`drawer-toggle-row ${
                                ehAdminPadrao ? 'admin-padrao-row' : ''
                              }`}
                            >
                              <div className="drawer-toggle-desc">
                                <div className="drawer-toggle-label-with-badge">
                                  <span className="drawer-toggle-label">
                                    Administrador do Sistema
                                  </span>
                                  {ehAdminPadrao && (
                                    <span className="badge-admin-nativo">Admin Nativo</span>
                                  )}
                                </div>
                                <span className="drawer-toggle-sub">
                                  {ehAdminPadrao
                                    ? 'Administrador raiz protegido (permissão permanente para evitar bloqueio)'
                                    : 'Acesso total à gestão de usuários, parâmetros operacionais e configurações'}
                                </span>
                              </div>
                              <label className="toggle-switch">
                                <input
                                  type="checkbox"
                                  checked={
                                    usuarioDrawer.modulos.gerenciar_acessos || ehAdminPadrao
                                  }
                                  disabled={
                                    salvandoId === usuarioDrawer.codUsu || ehAdminPadrao
                                  }
                                  onChange={() =>
                                    handleToggleUsuario(usuarioDrawer, 'gerenciar_acessos')
                                  }
                                />
                                <span className="toggle-slider toggle-admin" />
                              </label>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Footer do Drawer */}
                  <div className="permissoes-drawer-footer">
                    <button
                      type="button"
                      className="drawer-btn-fechar"
                      onClick={() => setUsuarioDrawerId(null)}
                    >
                      Concluir e Fechar
                    </button>
                  </div>
                </aside>
              </>
            )}

            {/* Modal de Compilação de Novo APK no Servidor */}
            {modalCompilacaoAberto && (
              <div
                style={{
                  position: 'fixed',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  background: 'rgba(15, 23, 42, 0.65)',
                  backdropFilter: 'blur(4px)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 9999,
                  padding: '16px',
                }}
              >
                <div
                  style={{
                    background: '#ffffff',
                    borderRadius: '16px',
                    maxWidth: '540px',
                    width: '100%',
                    padding: '24px',
                    boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.25)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '16px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span>🔨</span> Compilar Novo APK no Servidor
                    </h4>
                    {!compilandoProcesso && (
                      <button
                        type="button"
                        onClick={() => setModalCompilacaoAberto(false)}
                        style={{ background: 'none', border: 'none', fontSize: '1.2rem', cursor: 'pointer', color: '#64748b' }}
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  <p style={{ margin: 0, fontSize: '0.85rem', color: '#475569', lineHeight: '1.4' }}>
                    O servidor atualizará o <code>build.gradle</code> com a versão especificada, gerará o build web, sincronizará com o Capacitor e compilará o APK nativo com o Gradle Wrapper.
                  </p>

                  {/* Formulário de Versão */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', background: '#f8fafc', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                        🏷️ Nome da Versão:
                      </label>
                      <input
                        type="text"
                        value={compilacaoVersaoNome}
                        onChange={(e) => setCompilacaoVersaoNome(e.target.value)}
                        disabled={compilandoProcesso}
                        placeholder="Ex: 2.2"
                        style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.9rem', fontWeight: 600, boxSizing: 'border-box' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                        🔢 Código Numérico:
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={compilacaoVersaoCodigo}
                        onChange={(e) => setCompilacaoVersaoCodigo(parseInt(e.target.value, 10) || 1)}
                        disabled={compilandoProcesso}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '2px solid #059669', fontSize: '0.9rem', fontWeight: 800, textAlign: 'center', boxSizing: 'border-box' }}
                      />
                      <span style={{ fontSize: '0.72rem', color: '#059669', display: 'block', marginTop: '2px', fontWeight: 600 }}>
                        ✓ Versão ativa atual: {versaoSalvaServidor.versaoCodigo}
                      </span>
                    </div>
                  </div>

                  {/* Indicador de 4 Etapas Visuais */}
                  {compilandoProcesso && statusCompilacao && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '16px', borderRadius: '10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#166534' }}>
                          ⏳ Compilando APK Nativo...
                        </span>
                        <span style={{ fontSize: '0.78rem', background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: '10px', fontWeight: 700 }}>
                          Etapa {statusCompilacao.etapaAtual} de {statusCompilacao.totalEtapas}
                        </span>
                      </div>

                      {/* Stepper de 4 Etapas */}
                      <div style={{ display: 'flex', gap: '6px' }}>
                        {[1, 2, 3, 4].map((step) => {
                          const ehConcluido = statusCompilacao.etapaAtual > step || (statusCompilacao.etapaAtual === 4 && statusCompilacao.sucesso);
                          const ehAtivo = statusCompilacao.etapaAtual === step && !statusCompilacao.sucesso;
                          return (
                            <div
                              key={step}
                              style={{
                                flex: 1,
                                height: '6px',
                                borderRadius: '3px',
                                background: ehConcluido ? '#10b981' : ehAtivo ? '#3b82f6' : '#e2e8f0',
                                transition: 'all 0.3s',
                              }}
                            />
                          );
                        })}
                      </div>

                      <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span>⚡</span>
                        <span>{statusCompilacao.descricaoEtapa}</span>
                      </div>
                      {statusCompilacao.detalheLog && (
                        <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                          {statusCompilacao.detalheLog}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Exibição de Sucesso ao Concluir */}
                  {!compilandoProcesso && statusCompilacao?.sucesso && (
                    <div style={{ background: '#f0fdf4', border: '1px solid #86efac', padding: '14px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '1.5rem' }}>🎉</span>
                      <div>
                        <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#15803d' }}>
                          APK compilado com sucesso!
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#166534', marginTop: '2px' }}>
                          Arquivo <strong>{statusCompilacao.arquivoGerado}</strong> já está na tabela. O código {compilacaoVersaoCodigo} foi carimbado dentro do app! Clique em <strong>Ativar e Liberar</strong> na linha do arquivo quando desejar distribuir.
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Exibição de Erro se Houver */}
                  {!compilandoProcesso && statusCompilacao?.erro && (
                    <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '14px', borderRadius: '10px', color: '#991b1b', fontSize: '0.82rem' }}>
                      <strong>Falha na compilação:</strong> {statusCompilacao.erro}
                    </div>
                  )}

                  {/* Ações do Modal */}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                    {!compilandoProcesso && (
                      <button
                        type="button"
                        onClick={() => setModalCompilacaoAberto(false)}
                        style={{ padding: '8px 16px', background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}
                      >
                        {statusCompilacao?.sucesso ? 'Fechar' : 'Cancelar'}
                      </button>
                    )}
                    {!compilandoProcesso && !statusCompilacao?.sucesso && (
                      <button
                        type="button"
                        onClick={handleIniciarCompilacao}
                        disabled={!compilacaoVersaoNome.trim() || compilacaoVersaoCodigo <= 0}
                        style={{
                          padding: '8px 20px',
                          background: '#059669',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '6px',
                          fontSize: '0.85rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          boxShadow: '0 2px 4px rgba(5, 150, 105, 0.2)',
                        }}
                      >
                        🚀 Iniciar Compilação no Servidor
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </AppLayout>
  );
}
