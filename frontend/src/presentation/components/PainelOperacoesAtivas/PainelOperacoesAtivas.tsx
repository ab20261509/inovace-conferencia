import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useNotificacao } from '../../../application/contexts/NotificacaoContext';
import { useAuth } from '../../../application/contexts/AuthContext';
import { OperacaoAtiva, notificacaoService } from '../../../application/services/NotificacaoService';
import './PainelOperacoesAtivas.css';

export const PainelOperacoesAtivas: React.FC = () => {
  const { operacoesAtivas } = useNotificacao();
  const { temPermissao, user } = useAuth();
  const navigate = useNavigate();
  const [aberto, setAberto] = useState(false);

  // Exibir apenas para gestores (admin, supervisor ou permissão dedicada)
  const ADMINS_PADRAO = ['SUP', 'ANTONY', 'ANTONY.B'];
  const ehGestor =
    (user?.nomeUsu && ADMINS_PADRAO.includes(user.nomeUsu.toUpperCase())) ||
    temPermissao('gerenciar_acessos') ||
    temPermissao('monitorar_operacoes_ativas');

  if (!ehGestor) {
    return null;
  }

  const ativas = operacoesAtivas.filter((op) => op.status === 'EM_ANDAMENTO' || op.status === 'PAUSADA');
  const totalAtivas = ativas.length;

  const handleDispensar = (id: string) => {
    notificacaoService.dispensarOperacao(id);
  };

  const handleNavegar = (op: OperacaoAtiva) => {
    setAberto(false);
    if (op.modulo === 'CONFERENCIA') {
      const match = op.documento.match(/\d+/);
      const busca = match ? match[0] : '';
      navigate(`/recebimento/gestao?aba=conferencias${busca ? `&busca=${encodeURIComponent(busca)}` : ''}`);
    }
  };

  const formatarHora = (isoStr: string) => {
    try {
      const d = new Date(isoStr);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch {
      return '--:--';
    }
  };

  return (
    <div className="painel-operacoes-wrapper">
      <button
        type="button"
        className={`painel-operacoes-btn-gatilho ${totalAtivas > 0 ? 'com-ativas' : ''}`}
        onClick={() => setAberto(!aberto)}
        title="Operações em tempo real (Conferências e Separações)"
      >
        <span>📊 Operações</span>
        <span className="painel-operacoes-badge-contador">{totalAtivas}</span>
      </button>

      {aberto && (
        <>
          <div className="painel-operacoes-backdrop" onClick={() => setAberto(false)} />
          <div className="painel-operacoes-dropdown">
            <div className="painel-operacoes-header">
              <div className="painel-operacoes-titulo-bloco">
                <span style={{ fontSize: '1.1rem' }}>📊</span>
                <h3 className="painel-operacoes-titulo">Operações em Andamento</h3>
                <span className="painel-operacoes-subtitulo-badge">
                  {totalAtivas} {totalAtivas === 1 ? 'ativa' : 'ativas'}
                </span>
              </div>
              <button
                type="button"
                className="painel-operacoes-btn-fechar"
                onClick={() => setAberto(false)}
                title="Fechar painel"
              >
                ✕
              </button>
            </div>

            <div className="painel-operacoes-lista">
              {operacoesAtivas.length === 0 ? (
                <div className="painel-operacoes-vazio">
                  <div className="painel-operacoes-vazio-icon">📦</div>
                  <p>Nenhuma conferência ou separação ativa no momento.</p>
                </div>
              ) : (
                operacoesAtivas.map((op) => {
                  const concluida = op.status === 'CONCLUIDA';
                  const pausada = op.status === 'PAUSADA';
                  const moduloClasse =
                    op.modulo === 'SEPARACAO'
                      ? 'separacao'
                      : op.modulo === 'CONFERENCIA'
                      ? 'conferencia'
                      : 'saida';

                  const moduloLabel =
                    op.modulo === 'SEPARACAO'
                      ? 'Separação'
                      : op.modulo === 'CONFERENCIA'
                      ? 'Entrada'
                      : 'Saída';

                  // 4 steps segmentados
                  const step1 = op.percentual >= 10;
                  const step2 = op.percentual >= 35;
                  const step3 = op.percentual >= 70;
                  const step4 = op.percentual >= 100;

                  return (
                    <div key={op.id} className={`operacao-card ${concluida ? 'concluida' : ''} ${pausada ? 'pausada' : ''}`}>
                      <div className="operacao-card-topo">
                        <span className={`operacao-tag-modulo ${moduloClasse}`}>{moduloLabel}</span>
                        <div className="operacao-card-topo-direita">
                          {concluida ? (
                            <span className="operacao-badge-ritmo concluido">✅ Concluído</span>
                          ) : pausada ? (
                            <span className="operacao-badge-ritmo pausada">⏸️ Pausada</span>
                          ) : op.ritmoItensPorMin >= 1.0 ? (
                            <span className="operacao-badge-ritmo rapido">⚡ No Ritmo</span>
                          ) : (
                            <span className="operacao-badge-ritmo normal">⏳ Em Andamento</span>
                          )}
                          {concluida && (
                            <button
                              type="button"
                              className="operacao-card-btn-fechar-discreto"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDispensar(op.id);
                              }}
                              title="Dispensar alerta"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="operacao-card-corpo">
                        <div className="operacao-card-documento">{op.documento}</div>
                        <div className="operacao-card-operador">
                          <span>
                            👤 {op.operador}
                            {op.iniciadoPor && op.iniciadoPor.trim() !== '' && op.iniciadoPor !== op.operador && (
                              <span style={{ fontSize: '0.75rem', color: '#64748b', marginLeft: 4 }}>
                                (Iniciado por: {op.iniciadoPor})
                              </span>
                            )}
                          </span>
                          <span className="operacao-card-percentual">
                            {Number.isInteger(op.itensBipados) ? op.itensBipados : Number(op.itensBipados.toFixed(2))}/
                            {Number.isInteger(op.totalItens) ? op.totalItens : Number(op.totalItens.toFixed(2))} un ({op.percentual}%)
                          </span>
                        </div>
                      </div>

                      {/* Barra de Progresso Segmentada (Estilo 99) */}
                      <div className="operacao-barra-segmentada">
                        <div className={`operacao-barra-step ${step1 ? 'ativo' : ''}`} />
                        <div className={`operacao-barra-step ${step2 ? 'ativo' : ''}`} />
                        <div className={`operacao-barra-step ${step3 ? 'ativo' : ''}`} />
                        <div className={`operacao-barra-step ${step4 ? 'ativo' : ''}`} />
                      </div>

                      {/* Linha de Métricas de Tempo */}
                      <div className="operacao-card-metricas">
                        <span>🕒 Início: {formatarHora(op.iniciadoEm)} ({op.tempoDecorridoMin} min)</span>
                        {op.previsaoTermino && !concluida && !pausada && (
                          <span>🎯 Previsão: ~{op.previsaoTermino}</span>
                        )}
                        {pausada && (
                          <span style={{ color: '#d97706', fontWeight: 600 }}>⏸️ Aguardando retorno</span>
                        )}
                      </div>

                      <div className="operacao-card-rodape">
                        {op.modulo === 'CONFERENCIA' && (
                          <button
                            type="button"
                            className="operacao-btn-acompanhar"
                            onClick={() => handleNavegar(op)}
                          >
                            {pausada ? 'Retomar ➔' : 'Acompanhar ➔'}
                          </button>
                        )}
                        {concluida && (
                          <button
                            type="button"
                            className="operacao-btn-dispensar-discreto"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDispensar(op.id);
                            }}
                            title="Remover alerta concluído"
                          >
                            ✕ Fechar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
