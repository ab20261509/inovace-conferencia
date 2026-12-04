import fs from 'fs';
import path from 'path';

export interface InfoArquivoApk {
  nomeArquivo: string;
  tamanhoBytes: number;
  tamanhoFormatado: string;
  dataImportacao: string;
  urlDownload: string;
  ativo: boolean;
  versaoNomeDetectada?: string;
  versaoCodigoDetectado?: number;
}

export class ApkStorageService {
  private static instance: ApkStorageService;
  private uploadsDir: string;

  private constructor() {
    const rootLocalPath = path.resolve(process.cwd(), 'backend', 'uploads', 'apks');
    const directPath = path.resolve(process.cwd(), 'uploads', 'apks');
    if (fs.existsSync(path.resolve(process.cwd(), 'backend'))) {
      this.uploadsDir = rootLocalPath;
    } else {
      this.uploadsDir = directPath;
    }
    if (!fs.existsSync(this.uploadsDir)) {
      fs.mkdirSync(this.uploadsDir, { recursive: true });
    }
  }

  public static getInstance(): ApkStorageService {
    if (!ApkStorageService.instance) {
      ApkStorageService.instance = new ApkStorageService();
    }
    return ApkStorageService.instance;
  }

  public getUploadsDirectory(): string {
    return this.uploadsDir;
  }

  public listarApks(urlAtiva?: string): InfoArquivoApk[] {
    if (!fs.existsSync(this.uploadsDir)) {
      return [];
    }

    const arquivos = fs.readdirSync(this.uploadsDir);
    const lista: InfoArquivoApk[] = [];

    for (const nome of arquivos) {
      if (!nome.toLowerCase().endsWith('.apk')) {
        continue;
      }

      const caminhoCompleto = path.join(this.uploadsDir, nome);
      try {
        const stats = fs.statSync(caminhoCompleto);
        const urlRelativa = `/api/app-version/download/${encodeURIComponent(nome)}`;
        const ativo = !!(urlAtiva && urlAtiva.includes(encodeURIComponent(nome)));

        let vNomeDet: string | undefined;
        let vCodDet: number | undefined;

        const matchV = nome.match(/v?(\d+\.\d+(\.\d+)?)/i);
        if (matchV) vNomeDet = matchV[1];

        const matchB = nome.match(/[-_]b(\d+)/i) || nome.match(/code[_-]?(\d+)/i);
        if (matchB) {
          const num = parseInt(matchB[1], 10);
          if (!isNaN(num) && num > 0) vCodDet = num;
        }

        lista.push({
          nomeArquivo: nome,
          tamanhoBytes: stats.size,
          tamanhoFormatado: this.formatarTamanho(stats.size),
          dataImportacao: stats.mtime.toISOString(),
          urlDownload: urlRelativa,
          ativo,
          versaoNomeDetectada: vNomeDet,
          versaoCodigoDetectado: vCodDet,
        });
      } catch (err) {
        console.warn(`[ApkStorageService] Erro ao ler stats do arquivo ${nome}:`, err);
      }
    }

    // Ordena do mais recente para o mais antigo
    return lista.sort((a, b) => new Date(b.dataImportacao).getTime() - new Date(a.dataImportacao).getTime());
  }

  public getCaminhoArquivo(nomeArquivo: string): string | null {
    const nomeLimpo = path.basename(nomeArquivo);
    const caminho = path.join(this.uploadsDir, nomeLimpo);
    if (fs.existsSync(caminho) && fs.statSync(caminho).isFile()) {
      return caminho;
    }

    // Fallback de contingência: se o arquivo exato não for encontrado (ex: renomeado ou alias antigo),
    // busca o APK mais recente disponível na pasta para evitar erro 404 no coletor.
    if (fs.existsSync(this.uploadsDir)) {
      try {
        const apks = fs
          .readdirSync(this.uploadsDir)
          .filter((f) => f.toLowerCase().endsWith('.apk'))
          .map((f) => {
            const p = path.join(this.uploadsDir, f);
            return { nome: f, caminho: p, mtime: fs.statSync(p).mtime.getTime() };
          })
          .sort((a, b) => b.mtime - a.mtime);

        if (apks.length > 0) {
          console.warn(
            `[ApkStorageService] Arquivo "${nomeLimpo}" não localizado diretamente. Utilizando APK mais recente como contingência: "${apks[0].nome}"`
          );
          return apks[0].caminho;
        }
      } catch (err) {
        console.error('[ApkStorageService] Erro ao buscar fallback de APK:', err);
      }
    }

    return null;
  }

  public excluirApk(nomeArquivo: string): boolean {
    const caminho = this.getCaminhoArquivo(nomeArquivo);
    if (caminho) {
      fs.unlinkSync(caminho);
      return true;
    }
    return false;
  }

  public padronizarNomeComVersao(
    caminhoOuNomeArquivo: string,
    versaoNome: string,
    versaoCodigo: number
  ): { nomeArquivo: string; urlDownload: string } {
    const nomeLimpo = path.basename(caminhoOuNomeArquivo);
    let arquivoOrigem = path.join(this.uploadsDir, nomeLimpo);

    // Se o arquivo indicado não existe diretamente, tenta achar pelo fallback
    if (!fs.existsSync(arquivoOrigem)) {
      const fallback = this.getCaminhoArquivo(nomeLimpo);
      if (fallback && fs.existsSync(fallback)) {
        arquivoOrigem = fallback;
      }
    }

    if (!fs.existsSync(arquivoOrigem)) {
      return {
        nomeArquivo: nomeLimpo,
        urlDownload: `/api/app-version/download/${encodeURIComponent(nomeLimpo)}`,
      };
    }

    const vNome = (versaoNome || '1.0').trim().replace(/[^a-zA-Z0-9._-]/g, '_');
    const vCod = versaoCodigo || 1;
    const novoNome = `confercheck-v${vNome}-b${vCod}.apk`;
    const arquivoDestino = path.join(this.uploadsDir, novoNome);

    if (arquivoOrigem !== arquivoDestino) {
      // Se o destino já existir, remove antes de renomear
      if (fs.existsSync(arquivoDestino)) {
        try {
          fs.unlinkSync(arquivoDestino);
        } catch {}
      }
      // Renomeia o arquivo atual diretamente (atualizando o nome sem duplicar arquivos na pasta)
      fs.renameSync(arquivoOrigem, arquivoDestino);
      const agora = new Date();
      try {
        fs.utimesSync(arquivoDestino, agora, agora);
      } catch {}
    }

    return {
      nomeArquivo: novoNome,
      urlDownload: `/api/app-version/download/${encodeURIComponent(novoNome)}`,
    };
  }

  public escanearEImportarDePastaLocal(caminhoPasta: string): { importados: InfoArquivoApk[]; erros: string[] } {
    const pastaLimpa = caminhoPasta.trim().replace(/^["']|["']$/g, '');
    const pastaNormalizada = path.resolve(pastaLimpa);

    if (!fs.existsSync(pastaNormalizada)) {
      throw new Error(`O caminho informado não foi localizado no servidor: "${caminhoPasta}"`);
    }

    const stat = fs.statSync(pastaNormalizada);
    const arquivosParaProcessar: string[] = [];

    if (stat.isFile()) {
      if (pastaNormalizada.toLowerCase().endsWith('.apk')) {
        arquivosParaProcessar.push(pastaNormalizada);
      } else {
        throw new Error('O arquivo especificado não possui extensão .apk.');
      }
    } else if (stat.isDirectory()) {
      const itens = fs.readdirSync(pastaNormalizada);
      for (const item of itens) {
        if (item.toLowerCase().endsWith('.apk')) {
          arquivosParaProcessar.push(path.join(pastaNormalizada, item));
        }
      }
    }

    if (arquivosParaProcessar.length === 0) {
      throw new Error(`Nenhum arquivo com extensão .apk foi encontrado na pasta: "${caminhoPasta}"`);
    }

    // Tentar ler os metadados reais gerados pelo compilador Gradle (output-metadata.json)
    const pastaBase = stat.isDirectory() ? pastaNormalizada : path.dirname(pastaNormalizada);
    const metaPath = path.join(pastaBase, 'output-metadata.json');
    let metaVersaoNome: string | undefined;
    let metaVersaoCodigo: number | undefined;

    if (fs.existsSync(metaPath)) {
      try {
        const metaJson = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        const elem = metaJson?.elements?.[0];
        if (elem) {
          if (elem.versionName) metaVersaoNome = String(elem.versionName);
          if (elem.versionCode) metaVersaoCodigo = Number(elem.versionCode);
        }
      } catch (e) {
        console.warn('[ApkStorageService] Erro ao ler output-metadata.json:', e);
      }
    }

    const importados: InfoArquivoApk[] = [];
    const erros: string[] = [];

    for (const arqOrigem of arquivosParaProcessar) {
      try {
        const nomeBase = path.basename(arqOrigem);
        // Se detectou a versão real do Gradle no app-debug.apk, já padroniza o nome de saída
        const nomeFinal =
          metaVersaoNome && metaVersaoCodigo && nomeBase.toLowerCase() === 'app-debug.apk'
            ? `confercheck-v${metaVersaoNome}-b${metaVersaoCodigo}.apk`
            : nomeBase;

        const destino = path.join(this.uploadsDir, nomeFinal);

        // Copia o arquivo para a pasta uploads/apks do servidor e atualiza o timestamp para a data/hora atual
        fs.copyFileSync(arqOrigem, destino);
        const agora = new Date();
        try {
          fs.utimesSync(destino, agora, agora);
        } catch {}
        const statsDestino = fs.statSync(destino);

        importados.push({
          nomeArquivo: nomeFinal,
          tamanhoBytes: statsDestino.size,
          tamanhoFormatado: this.formatarTamanho(statsDestino.size),
          dataImportacao: statsDestino.mtime.toISOString(),
          urlDownload: `/api/app-version/download/${encodeURIComponent(nomeFinal)}`,
          ativo: false,
          versaoNomeDetectada: metaVersaoNome,
          versaoCodigoDetectado: metaVersaoCodigo,
        });
      } catch (e: any) {
        erros.push(`Falha ao copiar ${path.basename(arqOrigem)}: ${e.message}`);
      }
    }

    return { importados, erros };
  }

  private formatarTamanho(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }
}

export const apkStorageService = ApkStorageService.getInstance();
