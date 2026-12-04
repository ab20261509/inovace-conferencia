import { Application, Request, Response } from 'express';
import { RequestHandler } from 'express';
import fs from 'fs';
import path from 'path';
import { createAuthRoutes } from './authRoutes.js';
import { createCrudRoutes } from './crudRoutes.js';
import { createApiRoutes } from './apiRoutes.js';
import { createConferenciasRoutes } from './conferenciasRoutes.js';
import { createProdutoRoutes } from './produtoRoutes.js';
import { createAcessosRoutes } from './acessosRoutes.js';
import { createConfiguracaoTelasRoutes } from './configuracaoTelasRoutes.js';
import { createConfiguracaoSistemaRoutes } from './configuracaoSistemaRoutes.js';
import { createConferenciaEntradaRoutes } from './conferenciaEntradaRoutes.js';
import { createSeparacaoRoutes } from './separacaoRoutes.js';
import { createReabastecimentoRoutes } from './reabastecimentoRoutes.js';
import { createEnderecamentoRoutes } from './enderecamentoRoutes.js';
import { createDatabaseRoutes } from './databaseRoutes.js';
import { AuthController } from '../controllers/AuthController.js';
import { CrudController } from '../controllers/CrudController.js';
import { ApiProxyController } from '../controllers/ApiProxyController.js';
import { ConferenciasController } from '../controllers/ConferenciasController.js';
import { ProdutoController } from '../controllers/ProdutoController.js';
import { AcessosController } from '../controllers/AcessosController.js';
import { ConfiguracaoTelasController } from '../controllers/ConfiguracaoTelasController.js';
import { ConfiguracaoSistemaController } from '../controllers/ConfiguracaoSistemaController.js';
import { ConferenciaEntradaController } from '../controllers/ConferenciaEntradaController.js';
import { DatabaseExplorerController } from '../controllers/DatabaseExplorerController.js';
import { OcorrenciasRecebimentoController } from '../controllers/OcorrenciasRecebimentoController.js';
import { SeparacaoController } from '../controllers/SeparacaoController.js';
import { ReabastecimentoController } from '../controllers/ReabastecimentoController.js';
import { EnderecamentoController } from '../controllers/EnderecamentoController.js';
import { getLiveOperationsService } from '../../../infrastructure/websocket/LiveOperationsService.js';
import { getWebSocketService } from '../../../infrastructure/websocket/WebSocketService.js';
import { LibsqlAppVersionRepository } from '../../../infrastructure/repositories/LibsqlAppVersionRepository.js';
import { apkStorageService } from '../../../infrastructure/services/ApkStorageService.js';
import { apkBuildService } from '../../../infrastructure/services/ApkBuildService.js';
import multer from 'multer';


export interface RouteControllers {
  authController: AuthController;
  crudController: CrudController;
  apiProxyController: ApiProxyController;
  conferenciasController: ConferenciasController;
  produtoController: ProdutoController;
  acessosController: AcessosController;
  configuracaoTelasController: ConfiguracaoTelasController;
  configuracaoSistemaController: ConfiguracaoSistemaController;
  conferenciaEntradaController: ConferenciaEntradaController;
  databaseExplorerController: DatabaseExplorerController;
  ocorrenciasRecebimentoController: OcorrenciasRecebimentoController;
  separacaoController: SeparacaoController;
  reabastecimentoController?: ReabastecimentoController;
  enderecamentoController?: EnderecamentoController;
}

import { IPermissoesRepository } from '../../../domain/ports/IPermissoesRepository.js';
import { createPermissionMiddleware } from '../middlewares/permissionMiddleware.js';

/**
 * Registra todas as rotas na aplicação
 */
export function registerRoutes(
  app: Application,
  controllers: RouteControllers,
  authMiddleware: RequestHandler,
  permissoesRepo: IPermissoesRepository
): void {
  // Rotas públicas
  app.use('/auth', createAuthRoutes(controllers.authController));

  // Pausa de Operação em Andamento (saída da tela de bipagem / minimizar / fechar aba / unmount)
  app.post('/api/operacoes-ativas/:id/pausar', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const operador = (req as any).user?.nome || (req as any).user?.nomeUsu || req.body?.operador;
      const op = getLiveOperationsService().pausarOperacao(id, operador);
      res.json({ sucesso: true, operacao: op });
    } catch (err: any) {
      res.status(500).json({ sucesso: false, erro: err.message });
    }
  });

  // Retomada de Operação Pausada (retorno do coletor para primeiro plano)
  app.post('/api/operacoes-ativas/:id/retomar', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const operador = (req as any).user?.nome || (req as any).user?.nomeUsu || req.body?.operador;
      const op = getLiveOperationsService().retomarOperacao(id, operador);
      res.json({ sucesso: true, operacao: op });
    } catch (err: any) {
      res.status(500).json({ sucesso: false, erro: err.message });
    }
  });

  // Conclusão manual de Operação (ex: conferência de saída concluída com corte/divergência)
  app.post('/api/operacoes-ativas/:id/concluir', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const op = getLiveOperationsService().concluirOperacao(id, 'CONCLUIDA');
      res.json({ sucesso: true, operacao: op });
    } catch (err: any) {
      res.status(500).json({ sucesso: false, erro: err.message });
    }
  });

  // Dispensar Operação Concluída
  app.post('/api/operacoes-ativas/:id/dispensar', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const dispensado = getLiveOperationsService().dispensarOperacao(id);
      res.json({ sucesso: true, dispensado });
    } catch (err: any) {
      res.status(500).json({ sucesso: false, erro: err.message });
    }
  });

  const appVersionRepo = new LibsqlAppVersionRepository();

  const apkStorage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, apkStorageService.getUploadsDirectory());
    },
    filename: (_req, file, cb) => {
      let nomeOriginal = file.originalname;
      try {
        nomeOriginal = Buffer.from(file.originalname, 'latin1').toString('utf8');
      } catch {
        nomeOriginal = file.originalname;
      }
      const ext = path.extname(nomeOriginal).toLowerCase() === '.apk' ? '.apk' : '.apk';
      const base = path.basename(nomeOriginal, path.extname(nomeOriginal)).replace(/[^a-zA-Z0-9._-]/g, '_');
      const timestamp = Date.now();
      const nomeFinal = fs.existsSync(path.join(apkStorageService.getUploadsDirectory(), `${base}${ext}`))
        ? `${base}_${timestamp}${ext}`
        : `${base}${ext}`;
      cb(null, nomeFinal);
    },
  });

  const uploadApk = multer({
    storage: apkStorage,
    limits: { fileSize: 300 * 1024 * 1024 }, // Limite de 300 MB
    fileFilter: (_req, file, cb) => {
      if (!file.originalname.toLowerCase().endsWith('.apk')) {
        return cb(new Error('Apenas arquivos com extensão .apk são aceitos.'));
      }
      cb(null, true);
    },
  });

  // Consulta pública da versão mais recente do aplicativo Android (chamada no início do app)
  app.get('/api/app-version/latest', async (req: Request, res: Response) => {
    try {
      const versao = await appVersionRepo.obterVersao();
      let urlDownload = versao.urlDownload;

      // Se a URL for um endpoint de download do próprio servidor, reconstrói dinamicamente com o Host da requisição
      // Isso assegura que coletores/tablets na rede Wi-Fi recebam o IP real do servidor (ex: 192.168.0.x:3001)
      // mesmo que o admin tenha salvo com "localhost" no computador.
      if (urlDownload && (urlDownload.includes('/api/app-version/download/') || urlDownload.startsWith('/'))) {
        const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
        const host = req.get('host') || 'localhost:3001';
        const nomeArquivo = path.basename(urlDownload);
        urlDownload = `${proto}://${host}/api/app-version/download/${encodeURIComponent(nomeArquivo)}`;
      }

      res.json({
        ...versao,
        urlDownload,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Atualização das configurações de versão do App Android (admin)
  app.put('/api/app-version', authMiddleware, async (req: Request, res: Response) => {
    try {
      const dados = { ...req.body };

      // Se for um arquivo armazenado no próprio servidor, renomeia padronizando com a versão
      if (dados.urlDownload && dados.urlDownload.includes('/api/app-version/download/')) {
        const resultadoPadronizacao = apkStorageService.padronizarNomeComVersao(
          dados.urlDownload,
          dados.versaoNome || '1.0',
          dados.versaoCodigo || 1
        );
        dados.urlDownload = resultadoPadronizacao.urlDownload;
      }

      const atualizada = await appVersionRepo.salvarVersao(
        dados,
        (req as any).user?.nomeUsu || (req as any).user?.username || 'ADMIN'
      );

      // Notificar em tempo real todos os dispositivos Android conectados via WebSocket
      if (atualizada.liberada) {
        try {
          getWebSocketService().emitirAlerta({
            modulo: 'SISTEMA',
            subtipo: 'VERSAO_APP_ATUALIZADA',
            titulo: 'Nova Versão do Aplicativo Disponível',
            mensagem: `A versão ${atualizada.versaoNome} (Código ${atualizada.versaoCodigo}) foi liberada pelo gestor.`,
            prioridade: 'ALTA',
            dados: {
              versaoNome: atualizada.versaoNome,
              versaoCodigo: atualizada.versaoCodigo,
              urlDownload: atualizada.urlDownload,
              obrigatoria: atualizada.obrigatoria,
            },
          });
        } catch (wsErr) {
          console.warn('[app-version] Erro ao emitir alerta no WebSocket:', wsErr);
        }
      }

      res.json(atualizada);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Listar arquivos APKs importados na pasta do servidor
  app.get('/api/app-version/arquivos', authMiddleware, async (_req: Request, res: Response) => {
    try {
      const versao = await appVersionRepo.obterVersao();
      const arquivos = apkStorageService.listarApks(versao?.urlDownload);
      res.json(arquivos);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Upload de novo arquivo APK para o servidor
  app.post('/api/app-version/upload', authMiddleware, uploadApk.single('apk'), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Nenhum arquivo APK foi enviado.' });
      }
      const agora = new Date();
      try {
        if (req.file.path) {
          fs.utimesSync(req.file.path, agora, agora);
        }
      } catch {}
      const versao = await appVersionRepo.obterVersao();
      const arquivos = apkStorageService.listarApks(versao?.urlDownload);
      const importado = arquivos.find((a) => a.nomeArquivo === req.file?.filename);
      res.json({
        sucesso: true,
        arquivo: importado,
        mensagem: `Arquivo ${req.file.filename} importado com sucesso!`,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Escanear e importar APKs de pasta local no servidor ou tratar links do Google Drive
  app.post('/api/app-version/escanear-pasta', authMiddleware, async (req: Request, res: Response) => {
    try {
      const { caminhoOuUrl } = req.body;
      if (!caminhoOuUrl || typeof caminhoOuUrl !== 'string') {
        return res.status(400).json({ error: 'Informe um caminho de pasta ou URL válida.' });
      }

      const termo = caminhoOuUrl.trim();

      // Se for link do Google Drive de pasta (/drive/folders/):
      if (termo.includes('drive.google.com') && termo.includes('/folders/')) {
        return res.status(400).json({
          error:
            'A pasta do Google Drive informada bloqueia leitura automatizada direta (exige login com conta Google). Para utilizar o arquivo do Google Drive: abra a pasta no Google Drive, clique com botão direito no arquivo .apk desejado ➔ Compartilhar ➔ Mude para "Qualquer pessoa com o link" ➔ Copiar Link do Arquivo. Ou informe a pasta local do servidor onde o APK foi compilado.',
        });
      }

      // Se for caminho local no servidor:
      const resultado = apkStorageService.escanearEImportarDePastaLocal(termo);
      const versao = await appVersionRepo.obterVersao();
      const listaCompleta = apkStorageService.listarApks(versao?.urlDownload);

      res.json({
        sucesso: true,
        mensagem: `${resultado.importados.length} arquivo(s) APK encontrado(s) e importado(s) com sucesso da pasta!`,
        importados: resultado.importados,
        erros: resultado.erros,
        arquivos: listaCompleta,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Download público do arquivo APK para instalação nos dispositivos
  app.get('/api/app-version/download/:nomeArquivo', (req: Request, res: Response) => {
    const { nomeArquivo } = req.params;
    const caminho = apkStorageService.getCaminhoArquivo(nomeArquivo);
    if (!caminho) {
      return res.status(404).send('Arquivo APK não encontrado no servidor.');
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${nomeArquivo}"`);
    res.sendFile(caminho);
  });

  // Excluir arquivo APK antigo da pasta do servidor
  app.delete('/api/app-version/arquivos/:nomeArquivo', authMiddleware, (req: Request, res: Response) => {
    try {
      const { nomeArquivo } = req.params;
      const sucesso = apkStorageService.excluirApk(nomeArquivo);
      if (!sucesso) {
        return res.status(404).json({ error: 'Arquivo não encontrado.' });
      }
      res.json({ sucesso: true, mensagem: `Arquivo ${nomeArquivo} excluído com sucesso.` });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Iniciar compilação nativa de novo APK Android com incremento automático de versão
  app.post('/api/app-version/compilar', authMiddleware, async (req: Request, res: Response) => {
    try {
      const { versaoNome, versaoCodigo } = req.body;
      if (!versaoNome || !versaoCodigo) {
        return res.status(400).json({ error: 'Informe versaoNome e versaoCodigo para a compilação.' });
      }
      await apkBuildService.iniciarCompilacao(versaoNome, Number(versaoCodigo));
      res.json({
        sucesso: true,
        mensagem: 'Compilação iniciada com sucesso.',
        status: apkBuildService.getStatus(),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Obter status da compilação do APK em tempo real
  app.get('/api/app-version/compilar/status', authMiddleware, (_req: Request, res: Response) => {
    res.json(apkBuildService.getStatus());
  });

  // Imagem de produto (pública — usada por tags <img>)
  app.get('/api/crud/produto/:codProd/imagem', (req, res) => controllers.crudController.produtoImagem(req, res));

  // Middlewares de permissão por módulo
  const permSaida = createPermissionMiddleware(permissoesRepo, 'conferencia_saida');
  const permRecebimento = createPermissionMiddleware(permissoesRepo, ['conferencia_entrada', 'gestao_recebimento']);
  const permSeparacao = createPermissionMiddleware(permissoesRepo, 'separacao');
  const permReabastecimento = createPermissionMiddleware(permissoesRepo, 'reabastecimento');
  const permEnderecamento = createPermissionMiddleware(permissoesRepo, ['enderecamento_visualizar', 'enderecamento_manipular']);
  const permProdutos = createPermissionMiddleware(permissoesRepo, 'consulta_produtos');
  const permAdmin = createPermissionMiddleware(permissoesRepo, 'gerenciar_acessos');

  // Rotas protegidas
  app.use('/api/conferencias', authMiddleware, permSaida, createConferenciasRoutes(controllers.conferenciasController));
  app.use(
    '/api/recebimento',
    authMiddleware,
    permRecebimento,
    createConferenciaEntradaRoutes(
      controllers.conferenciaEntradaController,
      controllers.ocorrenciasRecebimentoController,
      permissoesRepo
    )
  );
  app.use('/api/separacao', authMiddleware, permSeparacao, createSeparacaoRoutes(controllers.separacaoController, permissoesRepo));
  if (controllers.reabastecimentoController) {
    app.use(
      '/api/reabastecimento',
      authMiddleware,
      permReabastecimento,
      createReabastecimentoRoutes(controllers.reabastecimentoController, permissoesRepo)
    );
  }
  if (controllers.enderecamentoController) {
    app.use(
      '/api/enderecamento',
      authMiddleware,
      permEnderecamento,
      createEnderecamentoRoutes(controllers.enderecamentoController, permissoesRepo)
    );
  }
  app.use('/api/crud', authMiddleware, createCrudRoutes(controllers.crudController));
  app.use('/api/produtos', authMiddleware, permProdutos, createProdutoRoutes(controllers.produtoController));
  app.use('/api/acessos', authMiddleware, createAcessosRoutes(controllers.acessosController, permAdmin));
  app.use('/api/configuracoes/telas', authMiddleware, permAdmin, createConfiguracaoTelasRoutes(controllers.configuracaoTelasController));
  app.use('/api/configuracoes/sistema', authMiddleware, permAdmin, createConfiguracaoSistemaRoutes(controllers.configuracaoSistemaController));
  app.use('/api/database', authMiddleware, permAdmin, createDatabaseRoutes(controllers.databaseExplorerController));
  app.use('/api', authMiddleware, createApiRoutes(controllers.apiProxyController));

  // Health check
  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      timestamp: new Date().toISOString(),
    });
  });

  // 404
  app.use((req: Request, res: Response) => {
    res.status(404).json({
      error: 'Rota não encontrada',
      path: req.path,
      method: req.method,
    });
  });
}
