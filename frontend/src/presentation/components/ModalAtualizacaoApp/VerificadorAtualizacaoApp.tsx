import React, { useEffect, useState } from 'react';
import { appUpdateService, InfoAtualizacaoApp } from '../../../application/services/AppUpdateService';
import { ModalAtualizacaoApp } from './ModalAtualizacaoApp';

export const VerificadorAtualizacaoApp: React.FC = () => {
  const [atualizacaoPendente, setAtualizacaoPendente] = useState<InfoAtualizacaoApp | null>(null);

  useEffect(() => {
    let cancelado = false;

    async function verificar() {
      try {
        const info = await appUpdateService.checarAtualizacao();
        if (!cancelado && info && info.temAtualizacao) {
          console.log('[AppUpdate] Nova versão disponível detectada:', info);
          setAtualizacaoPendente(info);
        }
      } catch (err) {
        console.warn('[AppUpdate] Não foi possível verificar atualização:', err);
      }
    }

    // 1. Checagem imediata na montagem
    verificar();

    // 2. Checagem ao voltar ao foco (quando o operador destrava a tela ou alterna de aplicativo)
    const handleVisibilidade = () => {
      if (document.visibilityState === 'visible') {
        verificar();
      }
    };
    const handleFoco = () => {
      verificar();
    };

    window.addEventListener('focus', handleFoco);
    document.addEventListener('visibilitychange', handleVisibilidade);

    // 3. Checagem em tempo real via WebSocket (quando o gestor clica em Ativar e Liberar no painel)
    const handleAlertaAtualizacao = () => {
      console.log('[AppUpdate] Evento WebSocket de nova versão recebido! Verificando imediatamente...');
      verificar();
    };
    window.addEventListener('confercheck:versao_atualizada', handleAlertaAtualizacao);

    return () => {
      cancelado = true;
      window.removeEventListener('focus', handleFoco);
      document.removeEventListener('visibilitychange', handleVisibilidade);
      window.removeEventListener('confercheck:versao_atualizada', handleAlertaAtualizacao);
    };
  }, []);

  if (!atualizacaoPendente) {
    return null;
  }

  return (
    <ModalAtualizacaoApp
      info={atualizacaoPendente}
      onClose={() => setAtualizacaoPendente(null)}
    />
  );
};
