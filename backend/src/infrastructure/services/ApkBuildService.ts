import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { apkStorageService } from './ApkStorageService.js';

export interface StatusCompilacaoApk {
  emAndamento: boolean;
  etapaAtual: number; // 0 = Ocioso, 1..4 = Etapas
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

export class ApkBuildService {
  private static instance: ApkBuildService;
  private statusAtual: StatusCompilacaoApk = {
    emAndamento: false,
    etapaAtual: 0,
    totalEtapas: 4,
    descricaoEtapa: 'Nenhuma compilação em andamento.',
    erro: null,
    sucesso: false,
  };

  private constructor() {}

  public static getInstance(): ApkBuildService {
    if (!ApkBuildService.instance) {
      ApkBuildService.instance = new ApkBuildService();
    }
    return ApkBuildService.instance;
  }

  public getStatus(): StatusCompilacaoApk {
    return { ...this.statusAtual };
  }

  public async iniciarCompilacao(versaoNome: string, versaoCodigo: number): Promise<void> {
    if (this.statusAtual.emAndamento) {
      throw new Error('Já existe uma compilação de APK em andamento. Aguarde a finalização.');
    }

    const vNomeLimpo = (versaoNome || '1.0').trim().replace(/[^a-zA-Z0-9._-]/g, '_');
    const vCodigoLimpo = Math.max(1, Math.floor(Number(versaoCodigo) || 1));

    this.statusAtual = {
      emAndamento: true,
      etapaAtual: 1,
      totalEtapas: 4,
      descricaoEtapa: '1/4: Gerando build de produção do frontend (Vite)...',
      detalheLog: 'Compilando TypeScript e empacotando assets...',
      erro: null,
      sucesso: false,
      versaoNome: vNomeLimpo,
      versaoCodigo: vCodigoLimpo,
      iniciadoEm: new Date().toISOString(),
    };

    // Executa o pipeline de build em background
    this.executarPipeline(vNomeLimpo, vCodigoLimpo).catch((err) => {
      console.error('[ApkBuildService] Falha crítica na compilação:', err);
      this.statusAtual = {
        ...this.statusAtual,
        emAndamento: false,
        erro: err.message || 'Erro desconhecido durante a compilação do APK.',
        sucesso: false,
        concluidoEm: new Date().toISOString(),
      };
    });
  }

  private async executarPipeline(versaoNome: string, versaoCodigo: number): Promise<void> {
    const rootDir = process.cwd();
    const frontendDir = fs.existsSync(path.resolve(rootDir, 'frontend'))
      ? path.resolve(rootDir, 'frontend')
      : path.resolve(rootDir, '../frontend');

    if (!fs.existsSync(frontendDir)) {
      throw new Error(
        'Compilação nativa de APK indisponível neste servidor (ambiente Docker sem pasta frontend/Android SDK). Compile o APK na máquina de desenvolvimento e utilize o botão "Importar APK" (ou adicione o arquivo em backend/uploads/apks/).',
      );
    }

    const androidAppDir = path.join(frontendDir, 'android', 'app');
    const buildGradlePath = path.join(androidAppDir, 'build.gradle');
    const androidDir = path.join(frontendDir, 'android');
    const gradlewCmd = process.platform === 'win32' ? '.\\gradlew.bat' : './gradlew';

    // ── ETAPA 1: BUILD DO FRONTEND (VITE) ──────────────────────────
    this.atualizarStatus(1, '1/4: Gerando build de produção do frontend (Vite)...');
    await this.executarComando('npm run build', frontendDir, {
      NODE_OPTIONS: '--max-old-space-size=4096',
    });

    // ── ETAPA 2: CAPACITOR SYNC ──────────────────────────────────
    this.atualizarStatus(2, '2/4: Sincronizando arquivos com projeto Android (Capacitor Sync)...');
    await this.executarComando('npx cap sync android', frontendDir);

    // ── ETAPA 3: ATUALIZAR BUILD.GRADLE E COMPILAR COM GRADLE ─────
    this.atualizarStatus(3, `3/4: Gravando versão (v${versaoNome} - b${versaoCodigo}) e compilando APK nativo com Gradle...`);
    
    if (!fs.existsSync(buildGradlePath)) {
      throw new Error(`Arquivo build.gradle não localizado em: ${buildGradlePath}`);
    }

    let buildGradleContent = fs.readFileSync(buildGradlePath, 'utf8');
    buildGradleContent = buildGradleContent.replace(/versionCode\s+\d+/, `versionCode ${versaoCodigo}`);
    buildGradleContent = buildGradleContent.replace(/versionName\s+"[^"]+"/, `versionName "${versaoNome}"`);
    fs.writeFileSync(buildGradlePath, buildGradleContent, 'utf8');

    // Executa gradlew assembleDebug
    await this.executarComando(`${gradlewCmd} assembleDebug`, androidDir);

    // ── ETAPA 4: LOCALIZAR E COPIAR APK PARA PASTA DO SERVIDOR ────
    this.atualizarStatus(4, '4/4: Padronizando arquivo e registrando na pasta do servidor...');
    const apkGeradoPath = path.join(androidAppDir, 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    if (!fs.existsSync(apkGeradoPath)) {
      throw new Error('Compilação finalizou, mas o arquivo app-debug.apk não foi encontrado na pasta de saída.');
    }

    const uploadsDir = apkStorageService.getUploadsDirectory();
    const nomeFinal = `confercheck-v${versaoNome}-b${versaoCodigo}.apk`;
    const destinoFinal = path.join(uploadsDir, nomeFinal);

    if (fs.existsSync(destinoFinal)) {
      try {
        fs.unlinkSync(destinoFinal);
      } catch {}
    }

    fs.copyFileSync(apkGeradoPath, destinoFinal);
    const agora = new Date();
    try {
      fs.utimesSync(destinoFinal, agora, agora);
    } catch {}

    this.statusAtual = {
      ...this.statusAtual,
      emAndamento: false,
      etapaAtual: 4,
      descricaoEtapa: `✓ APK compilado e disponibilizado com sucesso: ${nomeFinal}`,
      detalheLog: 'O arquivo já está disponível na lista de APKs do servidor. Você pode ativá-lo e liberá-lo quando desejar.',
      sucesso: true,
      arquivoGerado: nomeFinal,
      concluidoEm: new Date().toISOString(),
    };
  }

  private atualizarStatus(etapa: number, descricao: string, detalheLog?: string): void {
    this.statusAtual = {
      ...this.statusAtual,
      etapaAtual: etapa,
      descricaoEtapa: descricao,
      detalheLog: detalheLog || this.statusAtual.detalheLog,
    };
  }

  private executarComando(
    comando: string,
    cwd: string,
    envExtra?: Record<string, string>
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const mergedEnv = {
        ...process.env,
        ...(envExtra || {}),
      };

      exec(comando, { cwd, env: mergedEnv, maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (error) {
          const msgErro = stderr ? `${error.message}\nStderr: ${stderr}` : error.message;
          return reject(new Error(`Falha ao executar [${comando}]: ${msgErro}`));
        }
        resolve(stdout);
      });
    });
  }
}

export const apkBuildService = ApkBuildService.getInstance();
