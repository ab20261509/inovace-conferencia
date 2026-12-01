import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useNotificacao } from '../../../application/contexts/NotificacaoContext';
import './BannerNotificacao.css';

export const BannerNotificacao: React.FC = () => {
  const { alertaAtivo, fecharAlerta } = useNotificacao();
  const navigate = useNavigate();

  if (!alertaAtivo) return null;

  const obterIconeModulo = (modulo: string) => {
    switch (modulo) {
      case 'REABASTECIMENTO':
        return '🚜';
      case 'SEPARACAO':
        return '📦';
      case 'CONFERENCIA':
        return '📋';
      case 'ENDERECAMENTO':
        return '📍';
      default:
        return '⚡';
    }
  };

  const handleNavegar = (e: React.MouseEvent) => {
    e.stopPropagation();
    fecharAlerta();

    if (alertaAtivo.modulo === 'REABASTECIMENTO') {
      navigate('/reabastecimento');
    } else if (alertaAtivo.modulo === 'SEPARACAO') {
      navigate('/separacao');
    } else if (alertaAtivo.modulo === 'ENDERECAMENTO') {
      navigate('/enderecamento');
    } else if (alertaAtivo.modulo === 'CONFERENCIA') {
      navigate('/recebimento');
    }
  };

  return (
    <div className="banner-notificacao-container">
      <div className="banner-notificacao-card" onClick={handleNavegar}>
        <div className="banner-notificacao-icone-wrapper">
          <span>{obterIconeModulo(alertaAtivo.modulo)}</span>
        </div>

        <div className="banner-notificacao-conteudo">
          <div className="banner-notificacao-linha-topo">
            <span className="banner-notificacao-titulo">{alertaAtivo.titulo}</span>
            <span className="banner-notificacao-tempo">Agora</span>
          </div>
          <span className="banner-notificacao-mensagem">{alertaAtivo.mensagem}</span>
        </div>

        <div className="banner-notificacao-acoes">
          <button type="button" className="banner-notificacao-btn-acao" onClick={handleNavegar}>
            Ver
          </button>
          <button
            type="button"
            className="banner-notificacao-btn-fechar"
            onClick={(e) => {
              e.stopPropagation();
              fecharAlerta();
            }}
            title="Dispensar alerta"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
};

export const IndicadorConexaoAlertas: React.FC = () => {
  const { conectado, reconectando } = useNotificacao();

  if (reconectando) {
    return (
      <span className="conexao-status-pill compacta" title="Reconectando ao servidor de alertas...">
        <span className="conexao-status-dot reconectando" />
      </span>
    );
  }

  if (conectado) {
    return (
      <span className="conexao-status-pill compacta" title="Alertas em tempo real conectados">
        <span className="conexao-status-dot online" />
      </span>
    );
  }

  return (
    <span className="conexao-status-pill compacta" title="Servidor de alertas desconectado">
      <span className="conexao-status-dot offline" />
    </span>
  );
};
