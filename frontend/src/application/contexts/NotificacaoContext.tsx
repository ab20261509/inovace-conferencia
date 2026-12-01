import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { notificacaoService, AlertaOperacional, OperacaoAtiva } from '../services/NotificacaoService';

interface NotificacaoContextData {
  conectado: boolean;
  reconectando: boolean;
  alertaAtivo: AlertaOperacional | null;
  fecharAlerta: () => void;
  operacoesAtivas: OperacaoAtiva[];
  solicitarOperacoesAtivas: () => void;
}

const NotificacaoContext = createContext<NotificacaoContextData>({} as NotificacaoContextData);

export const NotificacaoProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, permissoes, isAuthenticated } = useAuth();
  const [conectado, setConectado] = useState(false);
  const [reconectando, setReconectando] = useState(false);
  const [alertaAtivo, setAlertaAtivo] = useState<AlertaOperacional | null>(null);
  const [operacoesAtivas, setOperacoesAtivas] = useState<OperacaoAtiva[]>([]);

  // Monitorar conexão com base na autenticação do usuário
  useEffect(() => {
    if (isAuthenticated && user) {
      const listaPerfis: string[] = [];
      if (permissoes) {
        Object.entries(permissoes).forEach(([chave, valor]) => {
          if (valor) listaPerfis.push(chave.toLowerCase());
        });
      }

      const ADMINS_PADRAO = ['SUP', 'ANTONY', 'ANTONY.B'];
      if (user.nomeUsu && ADMINS_PADRAO.includes(user.nomeUsu.toUpperCase())) {
        listaPerfis.push('admin', 'supervisor');
      }
      if (permissoes?.gerenciar_acessos) {
        listaPerfis.push('admin', 'supervisor');
      }

      notificacaoService.conectar({
        codusu: user.codUsu,
        nome: user.nomeUsu,
        perfis: listaPerfis,
      });
    } else {
      notificacaoService.desconectar();
    }
  }, [isAuthenticated, user, permissoes]);

  // Ouvir mudanças de status de conexão
  useEffect(() => {
    const unsubStatus = notificacaoService.onStatusChange((isConectado, isReconectando) => {
      setConectado(isConectado);
      setReconectando(isReconectando);
    });

    const unsubAlerta = notificacaoService.onAlerta((novoAlerta) => {
      setAlertaAtivo(novoAlerta);
    });

    const unsubOperacoes = notificacaoService.onOperacoesAtivasChange((lista) => {
      setOperacoesAtivas(lista);
    });

    return () => {
      unsubStatus();
      unsubAlerta();
      unsubOperacoes();
    };
  }, []);

  // Fechar o alerta ativo
  const fecharAlerta = () => {
    setAlertaAtivo(null);
  };

  // Auto-fechar o alerta após 7 segundos caso não haja interação
  useEffect(() => {
    if (!alertaAtivo) return;
    const timer = setTimeout(() => {
      setAlertaAtivo(null);
    }, 7000);
    return () => clearTimeout(timer);
  }, [alertaAtivo]);

  const solicitarOperacoesAtivas = () => {
    notificacaoService.solicitarOperacoesAtivas();
  };

  const value = useMemo(
    () => ({
      conectado,
      reconectando,
      alertaAtivo,
      fecharAlerta,
      operacoesAtivas,
      solicitarOperacoesAtivas,
    }),
    [conectado, reconectando, alertaAtivo, operacoesAtivas],
  );

  return <NotificacaoContext.Provider value={value}>{children}</NotificacaoContext.Provider>;
};

export function useNotificacao() {
  const context = useContext(NotificacaoContext);
  if (!context) {
    throw new Error('useNotificacao deve ser usado dentro de um NotificacaoProvider');
  }
  return context;
}
