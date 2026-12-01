import { useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../../application/contexts/AuthContext';
import { appUpdateService, VersaoAppLocal } from '../../../application/services/AppUpdateService';
import './AppDrawer.css';

interface AppDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onAbrirConsultaProduto?: () => void;
}

export function AppDrawer({ isOpen, onClose, onAbrirConsultaProduto }: AppDrawerProps) {
  const { user, logout, temPermissao } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [versaoLocal, setVersaoLocal] = useState<VersaoAppLocal | null>(null);

  useEffect(() => {
    appUpdateService.obterVersaoLocal().then(setVersaoLocal).catch(() => {});
  }, []);

  // Fechar ao pressionar ESC
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  function handleLogout() {
    onClose();
    logout();
    navigate('/login');
  }

  function handleNavegar(rota: string) {
    onClose();
    navigate(rota);
  }

  function handleConsultaClick() {
    onClose();
    if (onAbrirConsultaProduto) {
      onAbrirConsultaProduto();
    }
  }

  const inicialNome = user?.nomeUsu ? user.nomeUsu.charAt(0).toUpperCase() : 'U';

  const isInicioAtivo = location.pathname === '/' || location.pathname === '/hub';
  const isSaidaAtiva = location.pathname.startsWith('/conferencias');
  const isSeparacaoAtiva = location.pathname.startsWith('/separacao');
  const isReabastecimentoAtiva = location.pathname.startsWith('/reabastecimento');
  const isEnderecamentoAtivo = location.pathname.startsWith('/enderecamento');
  const isEntradaAtiva =
    location.pathname === '/recebimento' || location.pathname.startsWith('/recebimento/conferencia');
  const isGestaoAtiva = location.pathname.startsWith('/recebimento/gestao');
  const isAcessosAtivo = location.pathname.startsWith('/configuracoes/acessos');
  const isBancoAtivo = location.pathname.startsWith('/configuracoes/banco');

  return (
    <>
      {/* Backdrop */}
      <div
        className={`app-drawer-backdrop ${isOpen ? 'open' : ''}`}
        onClick={onClose}
        aria-hidden={!isOpen}
      />

      {/* Sidebar Drawer */}
      <aside className={`app-drawer ${isOpen ? 'open' : ''}`} aria-hidden={!isOpen}>
        {/* Header */}
        <div className="app-drawer-header">
          <div className="app-drawer-header-top">
            <div className="app-drawer-brand">
              <span className="app-drawer-brand-badge">C</span>
              <span>ConferCheck</span>
            </div>
            <button
              type="button"
              className="app-drawer-close-btn"
              onClick={onClose}
              title="Fechar menu"
              aria-label="Fechar menu"
            >
              ✕
            </button>
          </div>

          <div className="app-drawer-user">
            <div className="app-drawer-avatar">{inicialNome}</div>
            <div className="app-drawer-user-info">
              <span className="app-drawer-user-name" title={user?.nomeUsu}>
                {user?.nomeUsu || 'Usuário'}
              </span>
              <span className="app-drawer-user-code">
                CODUSU: {user?.codUsu || '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Navigation list */}
        <nav className="app-drawer-nav">
          <Link
            to="/hub"
            className={`app-drawer-item ${isInicioAtivo ? 'active' : ''}`}
            onClick={() => handleNavegar('/hub')}
          >
            <span className="app-drawer-item-icon">🏠</span>
            <span>Início / Módulos</span>
          </Link>

          <span className="app-drawer-section-title">Módulos Operacionais</span>

          {temPermissao('conferencia_saida') && (
            <Link
              to="/conferencias"
              className={`app-drawer-item ${isSaidaAtiva ? 'active' : ''}`}
              onClick={() => handleNavegar('/conferencias')}
            >
              <span className="app-drawer-item-icon">📦</span>
              <span>Conferência de Saída</span>
            </Link>
          )}

          {temPermissao('separacao') && (
            <Link
              to="/separacao"
              className={`app-drawer-item ${isSeparacaoAtiva ? 'active' : ''}`}
              onClick={() => handleNavegar('/separacao')}
            >
              <span className="app-drawer-item-icon">🚚</span>
              <span>Separação</span>
              <span className="app-drawer-item-badge">Cargas</span>
            </Link>
          )}

          {temPermissao('reabastecimento') && (
            <Link
              to="/reabastecimento"
              className={`app-drawer-item ${isReabastecimentoAtiva ? 'active' : ''}`}
              onClick={() => handleNavegar('/reabastecimento')}
            >
              <span className="app-drawer-item-icon">🚜</span>
              <span>Reabastecimento</span>
              <span className="app-drawer-item-badge">Pulmão</span>
            </Link>
          )}

          {(temPermissao('enderecamento') || temPermissao('enderecamento_visualizar') || temPermissao('gerenciar_acessos')) && (
            <Link
              to="/enderecamento"
              className={`app-drawer-item ${isEnderecamentoAtivo ? 'active' : ''}`}
              onClick={() => handleNavegar('/enderecamento')}
            >
              <span className="app-drawer-item-icon">📍</span>
              <span>Endereçamento</span>
              <span className="app-drawer-item-badge">WMS</span>
            </Link>
          )}

          {temPermissao('conferencia_entrada') && (
            <Link
              to="/recebimento"
              className={`app-drawer-item ${isEntradaAtiva ? 'active' : ''}`}
              onClick={() => handleNavegar('/recebimento')}
            >
              <span className="app-drawer-item-icon">📥</span>
              <span>Conferência de Entrada</span>
              <span className="app-drawer-item-badge">Bipagem</span>
            </Link>
          )}

          {temPermissao('gestao_recebimento') && (
            <Link
              to="/recebimento/gestao"
              className={`app-drawer-item ${isGestaoAtiva ? 'active' : ''}`}
              onClick={() => handleNavegar('/recebimento/gestao')}
            >
              <span className="app-drawer-item-icon">📋</span>
              <span>Gestão de Recebimento</span>
              <span className="app-drawer-item-badge">Divergências</span>
            </Link>
          )}

          {temPermissao('consulta_produtos') && (
            <button
              type="button"
              className="app-drawer-item"
              onClick={handleConsultaClick}
            >
              <span className="app-drawer-item-icon">🔍</span>
              <span>Consultar Produto</span>
            </button>
          )}

          {temPermissao('gerenciar_acessos') && (
            <>
              <span className="app-drawer-section-title">Administração</span>
              <Link
                to="/configuracoes/acessos"
                className={`app-drawer-item ${isAcessosAtivo ? 'active' : ''}`}
                onClick={() => handleNavegar('/configuracoes/acessos')}
              >
                <span className="app-drawer-item-icon">⚙️</span>
                <span>Gestão de Acessos</span>
              </Link>
              <Link
                to="/configuracoes/banco"
                className={`app-drawer-item ${isBancoAtivo ? 'active' : ''}`}
                onClick={() => handleNavegar('/configuracoes/banco')}
              >
                <span className="app-drawer-item-icon">🗄️</span>
                <span>Banco de Dados</span>
              </Link>
            </>
          )}

          <span className="app-drawer-section-title">Ajuda & Segurança</span>
          <a
            href="/instalar.html"
            target="_blank"
            rel="noopener noreferrer"
            className="app-drawer-item"
            onClick={onClose}
            title="Abrir página de instalação do certificado HTTPS"
          >
            <span className="app-drawer-item-icon">🛡️</span>
            <span>Certificado HTTPS</span>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ marginLeft: 'auto', opacity: 0.5 }}
              aria-hidden="true"
            >
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
              <polyline points="15 3 21 3 21 9"></polyline>
              <line x1="10" y1="14" x2="21" y2="3"></line>
            </svg>
          </a>
        </nav>

        {/* Footer */}
        <div className="app-drawer-footer">
          <button type="button" className="app-drawer-logout-btn" onClick={handleLogout}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
              <polyline points="16 17 21 12 16 7"></polyline>
              <line x1="21" y1="12" x2="9" y2="12"></line>
            </svg>
            <span>Sair do Sistema</span>
          </button>

          {versaoLocal && (
            <div
              style={{
                marginTop: '12px',
                textAlign: 'center',
                fontSize: '0.74rem',
                color: '#94a3b8',
                fontWeight: 600,
                letterSpacing: '0.3px',
              }}
            >
              ConferCheck v{versaoLocal.versionName}{' '}
              <span style={{ opacity: 0.75 }}>(Código: {versaoLocal.versionCode})</span>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
