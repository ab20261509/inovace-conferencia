import React, { useState } from 'react';
import { appUpdateService, InfoAtualizacaoApp } from '../../../application/services/AppUpdateService';
import './ModalAtualizacaoApp.css';

interface ModalAtualizacaoAppProps {
  info: InfoAtualizacaoApp;
  onClose: () => void;
}

export const ModalAtualizacaoApp: React.FC<ModalAtualizacaoAppProps> = ({ info, onClose }) => {
  const [baixando, setBaixando] = useState(false);
  const [instalando, setInstalando] = useState(false);
  const [progresso, setProgresso] = useState<number>(0);
  const [statusTexto, setStatusTexto] = useState<string>('');
  const [erro, setErro] = useState<string | null>(null);

  const iniciarAtualizacao = async () => {
    try {
      setErro(null);
      setBaixando(true);
      setInstalando(false);
      setProgresso(0);
      setStatusTexto('Iniciando download do pacote...');

      await appUpdateService.baixarEInstalar(info.urlDownload, (percentual) => {
        setProgresso(percentual);
        if (percentual < 100) {
          setStatusTexto(`Baixando atualização (${percentual}%)...`);
        } else {
          setStatusTexto('Download concluído! Abrindo instalador do sistema Android...');
        }
      });

      setBaixando(false);
      setInstalando(true);
      setStatusTexto('Instalador aberto no sistema! Toque em "Instalar" ou "Atualizar" na tela do Android para concluir.');
    } catch (err: any) {
      console.error('Erro ao atualizar app:', err);
      setErro(err?.message || 'Falha ao baixar o arquivo de atualização. Verifique a conexão com a rede.');
      setBaixando(false);
      setInstalando(false);
    }
  };

  const permitirFechar = (!info.obrigatoria || instalando) && !baixando;

  return (
    <div className="modal-atualizacao-overlay">
      <div className="modal-atualizacao-card">
        {/* Header */}
        <div className="modal-atualizacao-header">
          <div className="modal-atualizacao-header-info">
            <div className="modal-atualizacao-icone-wrapper">
              🚀
            </div>
            <div className="modal-atualizacao-titulos">
              <h3>Atualização Disponível</h3>
              <div className="modal-atualizacao-versao-tag">
                <span>Versão {info.versaoNome}</span>
                {info.obrigatoria && <span>• Obrigatória</span>}
              </div>
            </div>
          </div>
          {permitirFechar && (
            <button
              type="button"
              className="modal-atualizacao-btn-fechar"
              onClick={onClose}
              title="Fechar"
            >
              ✕
            </button>
          )}
        </div>

        {/* Body */}
        <div className="modal-atualizacao-body">
          {/* Comparativo de Versões */}
          <div className="modal-atualizacao-comparativo">
            <div className="modal-atualizacao-comparativo-col">
              <span className="modal-atualizacao-comparativo-rotulo">Sua Versão Atual</span>
              <span className="modal-atualizacao-comparativo-val">
                v{info.versaoLocalNome}{' '}
                <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                  (Código {info.versaoLocalCodigo})
                </span>
              </span>
            </div>
            <span className="modal-atualizacao-seta">➔</span>
            <div className="modal-atualizacao-comparativo-col" style={{ textAlign: 'right' }}>
              <span className="modal-atualizacao-comparativo-rotulo">Nova Versão Disponível</span>
              <span className="modal-atualizacao-comparativo-val" style={{ color: '#2563eb' }}>
                v{info.versaoNome}{' '}
                <span style={{ fontSize: '0.78rem', color: '#2563eb', fontWeight: 600 }}>
                  (Código {info.versaoCodigo})
                </span>
              </span>
            </div>
          </div>

          {/* Aviso se for obrigatória */}
          {info.obrigatoria && (
            <div className="modal-atualizacao-aviso-obrigatorio">
              <span>⚠️</span>
              <div>
                <strong>Atualização Mandatória:</strong> Esta atualização contém melhorias críticas de sincronização e segurança. É necessário atualizar para continuar utilizando o aplicativo.
              </div>
            </div>
          )}

          {/* Notas da Versão / Novidades */}
          {info.notas && (
            <div className="modal-atualizacao-notas-box">
              <h4>📋 O que há de novo:</h4>
              <div className="modal-atualizacao-notas-conteudo">
                {info.notas}
              </div>
            </div>
          )}

          {/* Barra de Progresso durante o Download */}
          {baixando && (
            <div className="modal-atualizacao-progresso-container">
              <div className="modal-atualizacao-progresso-info">
                <span>Progresso do Download</span>
                <span>{progresso}%</span>
              </div>
              <div className="modal-atualizacao-barra-bg">
                <div
                  className="modal-atualizacao-barra-fill"
                  style={{ width: `${Math.min(100, Math.max(0, progresso))}%` }}
                />
              </div>
              <p className="modal-atualizacao-status-msg">
                {statusTexto || 'Transferindo pacote...'}
              </p>
            </div>
          )}

          {/* Exibição de Erro */}
          {erro && (
            <div className="modal-atualizacao-erro-box">
              <strong>Não foi possível concluir a atualização:</strong>
              <span>{erro}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="modal-atualizacao-footer">
          {permitirFechar && (
            <button
              type="button"
              className="modal-atualizacao-btn-cancelar"
              onClick={onClose}
            >
              Depois
            </button>
          )}

          <button
            type="button"
            className="modal-atualizacao-btn-instalar"
            onClick={iniciarAtualizacao}
            disabled={baixando}
          >
            {baixando ? (
              <>⏳ Baixando...</>
            ) : erro ? (
              <>↺ Tentar Novamente</>
            ) : (
              <>⬇️ Baixar e Instalar Agora</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
