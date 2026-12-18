import React, { useState, useEffect, useCallback } from 'react';
import { Lock, Eye, EyeOff, AlertCircle, ArrowLeft, ShieldCheck, RefreshCw, WifiOff } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';

export function AdminLoginView({ onBackToClient, onSuccessLogin }) {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isServerError, setIsServerError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [serverStatus, setServerStatus] = useState('checking'); // 'checking' | 'online' | 'offline'

  const checkServerConnection = useCallback(async () => {
    setServerStatus('checking');
    const result = await api.wakeUp();
    if (result.ok) {
      setServerStatus('online');
      setIsServerError(false);
    } else {
      setServerStatus('offline');
    }
    return result.ok;
  }, []);

  // Acorda o servidor assim que a tela de login abre
  useEffect(() => {
    let active = true;
    api.wakeUp().then((result) => {
      if (!active) return;
      setServerStatus(result.ok ? 'online' : 'offline');
    });

    const handleOnline = () => {
      checkServerConnection();
    };
    window.addEventListener('online', handleOnline);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
    };
  }, [checkServerConnection]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setIsServerError(false);
    setLoading(true);
    setStatusMessage('Entrando no Painel...');

    try {
      await login(email.trim(), password, {
        onRetry: ({ attempt, maxAttempts }) => {
          setStatusMessage(`Conectando ao servidor (${attempt}/${maxAttempts})...`);
        }
      });
      setServerStatus('online');
      if (onSuccessLogin) {
        onSuccessLogin();
      }
    } catch (err) {
      console.error('Erro de autenticação:', err);
      const unavailable = Boolean(err?.isNetworkError || err?.isUnavailable || err?.isTimeout);
      setIsServerError(unavailable);
      if (unavailable) {
        setServerStatus('offline');
      }
      setError(err.message || 'E-mail ou senha inválidos. Por favor, tente novamente.');
    } finally {
      setLoading(false);
      setStatusMessage('');
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#FAF6F4] flex flex-col justify-between p-4 sm:p-6 selection:bg-[#CCA08F] selection:text-white">
      {/* Top Bar com Botão de Voltar ao Site */}
      <header className="max-w-md w-full mx-auto flex items-center justify-between py-2 gap-2">
        <button
          onClick={onBackToClient}
          className="inline-flex items-center gap-2 text-xs font-semibold text-stone-600 hover:text-stone-900 bg-white/80 hover:bg-white px-3.5 py-2 rounded-xl border border-[#EBDCD5] shadow-sm transition-all active:scale-95"
        >
          <ArrowLeft className="w-4 h-4 text-[#B87F6C]" />
          <span>Voltar ao Site de Clientes</span>
        </button>

        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#7E4E40] bg-[#F5ECE8] px-2.5 py-1 rounded-full shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-[#B87F6C]" />
          <span>Acesso Restrito</span>
        </div>
      </header>

      {/* Main Login Card */}
      <main className="max-w-md w-full mx-auto my-auto py-6">
        <div className="bg-white rounded-3xl shadow-xl border border-[#EBDCD5] p-6 sm:p-8 relative overflow-hidden">
          
          {/* Decoração sutil de fundo */}
          <div className="absolute -top-12 -right-12 w-32 h-32 rounded-full bg-[#FAF6F4] border border-[#EBDCD5]/60 pointer-events-none" />

          {/* Logo & Título */}
          <div className="text-center mb-6 relative">
            <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-[#EBDCD5] bg-[#FEF1E8] mx-auto mb-3 shadow-md">
              <img src="/logo-circle.png" alt="Studio Letícia Oliveira" className="w-full h-full object-cover" />
            </div>
            
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-900">
              Studio Letícia Oliveira
            </h1>
            <p className="text-xs uppercase tracking-widest text-[#B87F6C] font-bold mt-1">
              Portal de Gestão & Administração
            </p>
            <p className="text-xs text-stone-500 mt-2 max-w-xs mx-auto">
              Acesso exclusivo para gerenciar agenda, escala mensal de trabalho, preços e configurações do Studio.
            </p>
          </div>

          {/* Aviso de servidor indisponível detectado no pré-carregamento */}
          {serverStatus === 'offline' && !error && (
            <div className="mb-5 p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium flex items-start gap-2.5 animate-fadeIn">
              <WifiOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="flex-1 space-y-2">
                <p className="leading-relaxed">
                  O servidor está acordando ou passando por uma instabilidade temporária. Aguarde alguns instantes e tente novamente.
                </p>
                <button
                  type="button"
                  onClick={checkServerConnection}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-[11px] transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Verificar conexão</span>
                </button>
              </div>
            </div>
          )}

          {/* Mensagem de Erro */}
          {error && (
            <div className="mb-5 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5 animate-fadeIn">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="flex-1 space-y-2">
                <p className="leading-relaxed">{error}</p>
                {isServerError && (
                  <button
                    type="button"
                    onClick={checkServerConnection}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold text-[11px] transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Testar conexão com o servidor</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Formulário de Login */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1.5">
                E-mail da Dona
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="seu-email@dominio.com"
                autoComplete="email"
                inputMode="email"
                className="w-full px-4 py-3 rounded-2xl border border-[#DDBFB2] text-sm text-stone-800 placeholder-stone-400 bg-[#FAF6F4]/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B87F6C]/30 focus:border-[#B87F6C] transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1.5">
                Senha
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="w-full px-4 py-3 pr-11 rounded-2xl border border-[#DDBFB2] text-sm text-stone-800 placeholder-stone-400 bg-[#FAF6F4]/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B87F6C]/30 focus:border-[#B87F6C] transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 p-1"
                  title={showPassword ? 'Ocultar senha' : 'Ver senha'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3.5 px-4 rounded-2xl bg-[#B87F6C] hover:bg-[#A06654] active:scale-[0.99] text-white font-bold text-sm shadow-md shadow-[#B87F6C]/25 hover:shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>{statusMessage || 'Entrando no Painel...'}</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 text-amber-200" />
                  <span>Entrar no Painel</span>
                </>
              )}
            </button>
          </form>

          {/* Dica de Segurança e Rodapé */}
          <div className="mt-6 pt-4 border-t border-stone-100 text-center px-2">
            <span className="text-[11px] text-stone-400 font-medium leading-relaxed block">
              Conexão protegida & criptografada • Studio Letícia Oliveira
            </span>
          </div>

        </div>
      </main>

      {/* Footer simples */}
      <footer className="max-w-md w-full mx-auto text-center py-2 text-xs text-stone-400">
        &copy; {new Date().getFullYear()} Studio Letícia Oliveira. Todos os direitos reservados.
      </footer>
    </div>
  );
}
