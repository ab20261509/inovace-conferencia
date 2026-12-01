import { Capacitor, registerPlugin } from '@capacitor/core';
import { getServerBaseUrl } from '../../infrastructure/api/httpClient';

const TOKEN_KEY = 'conferencia_token';
function getAuthToken(): string | null {
  return (
    localStorage.getItem(TOKEN_KEY) ||
    localStorage.getItem('sankhya_token') ||
    sessionStorage.getItem('sankhya_token') ||
    null
  );
}

export interface StatusCompilacaoApk {
  emAndamento: boolean;
  etapaAtual: number;
  totalEtapas: number;
  descricaoEtapa: string;
  detalheLog?: string;
  erro: string | null;
  sucesso: boolean;
  arquivoGerado?: string;
  versaoNome?: string;
  versaoCodigo?: number;
  iniciadoEm?: string;
  concluidoEm?: string;
}

export interface ArquivoApkItem {
  nomeArquivo: string;
  tamanhoBytes: number;
  tamanhoFormatado: string;
  dataImportacao: string;
  urlDownload: string;
  ativo: boolean;
  versaoNomeDetectada?: string;
  versaoCodigoDetectado?: number;
}

export interface VersaoAppRemota {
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

export interface VersaoAppLocal {
  versionCode: number;
  versionName: string;
}

export interface InfoAtualizacaoApp {
  temAtualizacao: boolean;
  versaoNome: string;
  versaoCodigo: number;
  urlDownload: string;
  obrigatoria: boolean;
  notas: string;
  versaoLocalNome: string;
  versaoLocalCodigo: number;
}

export type ChecagemAtualizacaoResultado = InfoAtualizacaoApp;

interface NativeBridgeUpdatePlugin {
  obterVersaoApp(): Promise<{ versionCode: number; versionName: string }>;
  baixarEInstalarApk(options: { url: string }): Promise<{ sucesso: boolean }>;
  limparNotificacaoAtualizacao(): Promise<void>;
  addListener(
    eventName: 'downloadProgresso',
    listenerFunc: (info: { percentual: number; bytesLidos: number; totalBytes: number }) => void,
  ): Promise<any>;
}

export const NativeBridgeUpdate = registerPlugin<NativeBridgeUpdatePlugin>('ConferCheckNativeBridge');

class AppUpdateService {
  private static instance: AppUpdateService;

  public static getInstance(): AppUpdateService {
    if (!AppUpdateService.instance) {
      AppUpdateService.instance = new AppUpdateService();
    }
    return AppUpdateService.instance;
  }

  /**
   * Obtém os dados da versão atualmente instalada no dispositivo (Android nativo ou web)
   */
  public async obterVersaoLocal(): Promise<VersaoAppLocal> {
    if (Capacitor.isNativePlatform()) {
      try {
        return await NativeBridgeUpdate.obterVersaoApp();
      } catch (err) {
        console.warn('[AppUpdateService] Erro ao obter versão nativa do app:', err);
      }
    }
    return { versionCode: 1, versionName: '1.0' };
  }

  /**
   * Obtém as configurações atuais de versão cadastradas no servidor
   */
  public async obterConfiguracaoVersao(): Promise<VersaoAppRemota> {
    const apiBase = getServerBaseUrl() || '';
    const res = await fetch(`${apiBase}/api/app-version/latest`);
    if (!res.ok) {
      throw new Error('Falha ao obter versão no servidor.');
    }
    return res.json();
  }

  /**
   * Salva configurações de versão no servidor (requer permissão de admin / gerenciar_acessos)
   */
  public async salvarConfiguracaoVersao(dados: Partial<VersaoAppRemota>): Promise<VersaoAppRemota> {
    const apiBase = getServerBaseUrl() || '';
    const token = getAuthToken();

    const res = await fetch(`${apiBase}/api/app-version`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(dados),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Falha ao salvar configuração de versão.');
    }

    return res.json();
  }

  /**
   * Lista os arquivos APKs importados na pasta do servidor
   */
  public async listarArquivosServidor(): Promise<ArquivoApkItem[]> {
    const apiBase = getServerBaseUrl() || '';
    const token = getAuthToken();

    const res = await fetch(`${apiBase}/api/app-version/arquivos`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (!res.ok) {
      throw new Error('Falha ao listar arquivos APK no servidor.');
    }

    return res.json();
  }

  /**
   * Escaneia uma pasta local ou link do Google Drive para localizar e importar arquivos APK
   */
  public async escanearPasta(caminhoOuUrl: string): Promise<{
    sucesso: boolean;
    mensagem: string;
    importados: ArquivoApkItem[];
    arquivos: ArquivoApkItem[];
  }> {
    const apiBase = getServerBaseUrl() || '';
    const token = getAuthToken();

    const res = await fetch(`${apiBase}/api/app-version/escanear-pasta`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ caminhoOuUrl }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Falha ao escanear a pasta informada.');
    }

    return data;
  }

  /**
   * Envia um novo arquivo APK para a pasta de atualizações no servidor
   */
  public async uploadApk(
    file: File,
    onProgresso?: (percentual: number) => void
  ): Promise<{ sucesso: boolean; arquivo: ArquivoApkItem; mensagem: string }> {
    const apiBase = getServerBaseUrl() || '';
    const token = getAuthToken();

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${apiBase}/api/app-version/upload`);

      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgresso) {
          const percentual = Math.round((event.loaded / event.total) * 100);
          onProgresso(percentual);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const data = JSON.parse(xhr.responseText);
            resolve(data);
          } catch {
            resolve({ sucesso: true, arquivo: {} as any, mensagem: 'Upload concluído com sucesso!' });
          }
        } else {
          try {
            const err = JSON.parse(xhr.responseText);
            reject(new Error(err.error || 'Falha no upload do arquivo APK.'));
          } catch {
            reject(new Error(`Erro ${xhr.status} no upload do arquivo.`));
          }
        }
      };

      xhr.onerror = () => {
        reject(new Error('Erro de conexão ao enviar o arquivo APK para o servidor.'));
      };

      const formData = new FormData();
      formData.append('apk', file);
      xhr.send(formData);
    });
  }

  /**
   * Exclui um arquivo APK da pasta do servidor
   */
  public async excluirArquivo(nomeArquivo: string): Promise<void> {
    const apiBase = getServerBaseUrl() || '';
    const token = getAuthToken();

    const res = await fetch(`${apiBase}/api/app-version/arquivos/${encodeURIComponent(nomeArquivo)}`, {
      method: 'DELETE',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Falha ao excluir arquivo APK.');
    }
  }

  /**
   * Checa se o dispositivo Android possui versão desatualizada e se a atualização foi liberada
   */
  public async checarAtualizacao(): Promise<ChecagemAtualizacaoResultado | null> {
    if (!Capacitor.isNativePlatform()) {
      return null;
    }

    try {
      const local = await NativeBridgeUpdate.obterVersaoApp();
      const remota = await this.obterConfiguracaoVersao();

      // Só sinaliza atualização se estiver liberada pelo administrador
      if (remota.liberada && remota.versaoCodigo > local.versionCode) {
        return {
          temAtualizacao: true,
          versaoNome: remota.versaoNome,
          versaoCodigo: remota.versaoCodigo,
          urlDownload: remota.urlDownload,
          obrigatoria: remota.obrigatoria,
          notas: remota.notas,
          versaoLocalNome: local.versionName,
          versaoLocalCodigo: local.versionCode,
        };
      } else {
        // App está atualizado ou sem atualização liberada: limpa qualquer notificação residual na cortina do Android
        try {
          await NativeBridgeUpdate.limparNotificacaoAtualizacao();
        } catch {}
      }
    } catch (err: any) {
      console.warn('[AppUpdateService] Não foi possível checar atualização:', err.message);
    }

    return null;
  }

  /**
   * Inicia o download do APK com callback de progresso e dispara o instalador Android
   */
  public async baixarEInstalar(
    url: string,
    onProgress: (percent: number) => void,
  ): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      throw new Error('Atualização nativa suportada apenas em dispositivos Android.');
    }

    let removeListener: (() => void) | null = null;
    try {
      const listenerHandle = await NativeBridgeUpdate.addListener('downloadProgresso', (data) => {
        if (data && typeof data.percentual === 'number') {
          onProgress(data.percentual);
        }
      });
      removeListener = () => listenerHandle.remove();

      await NativeBridgeUpdate.baixarEInstalarApk({ url });
    } finally {
      if (removeListener) {
        removeListener();
      }
    }
  }

  /**
   * Dispara a compilação de um novo APK no servidor com incremento de versão
   */
  public async iniciarCompilacaoApk(versaoNome: string, versaoCodigo: number): Promise<{ sucesso: boolean; mensagem: string; status: StatusCompilacaoApk }> {
    const apiBase = getServerBaseUrl() || '';
    const token = getAuthToken();

    const res = await fetch(`${apiBase}/api/app-version/compilar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ versaoNome, versaoCodigo }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Falha ao iniciar compilação do APK.');
    }

    return res.json();
  }

  /**
   * Consulta o status atual da compilação do APK no servidor
   */
  public async obterStatusCompilacaoApk(): Promise<StatusCompilacaoApk> {
    const apiBase = getServerBaseUrl() || '';
    const token = getAuthToken();

    const res = await fetch(`${apiBase}/api/app-version/compilar/status`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (!res.ok) {
      throw new Error('Falha ao consultar status da compilação do APK.');
    }

    return res.json();
  }
}

export const appUpdateService = AppUpdateService.getInstance();
