import React, { useState, useEffect, useCallback } from 'react';
import { AuthProvider } from './contexts/AuthContext';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { ServicesSection } from './components/ServicesSection';
import { AboutSection } from './components/AboutSection';
import { PortfolioSection } from './components/PortfolioSection';
import { BonusSection } from './components/BonusSection';
import { Footer } from './components/Footer';
import { BookingModal } from './components/BookingModal';
import { AdminPanel } from './components/Admin/AdminPanel';
import { InstallPwaModal } from './components/InstallPwaModal';
import { api } from './services/api';
import { MessageCircle, Calendar, Download, RefreshCw, AlertCircle } from 'lucide-react';

const PUBLIC_CACHE_KEY = 'studio_public_cache_v1';

function readPublicCache() {
  try {
    const raw = localStorage.getItem(PUBLIC_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writePublicCache(data) {
  try {
    // Evita exceder cota do localStorage removendo data URLs base64 grandes do cache local
    const sanitizeUrl = (url) => (typeof url === 'string' && url.startsWith('data:') && url.length > 50000 ? '' : url);
    const payload = {
      services: Array.isArray(data.services) ? data.services : [],
      stylists: Array.isArray(data.stylists)
        ? data.stylists.map((s) => ({ ...s, photoUrl: sanitizeUrl(s.photoUrl) }))
        : [],
      portfolioItems: Array.isArray(data.portfolioItems)
        ? data.portfolioItems
            .filter((item) => !String(item.imageUrl || '').startsWith('data:') || String(item.imageUrl).length <= 50000)
            .slice(0, 24)
        : [],
      updatedAt: Date.now()
    };
    localStorage.setItem(PUBLIC_CACHE_KEY, JSON.stringify(payload));
  } catch {}
}

export default function App() {
  const [services, setServices] = useState(() => readPublicCache()?.services || []);
  const [stylists, setStylists] = useState(() => readPublicCache()?.stylists || []);
  const [portfolioItems, setPortfolioItems] = useState(() => readPublicCache()?.portfolioItems || []);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Modais de Clientes
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [selectedServiceForBooking, setSelectedServiceForBooking] = useState(null);

  // Instalação PWA
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);

  // Roteamento de visualização: 'client' | 'admin'
  const isAdminPath = (path, hash) => {
    const p = (path || '').toLowerCase();
    const h = (hash || '').toLowerCase();
    return (
      p === '/admin' ||
      p === '/admin/' ||
      p.startsWith('/admin') ||
      p === '/gestao' ||
      p === '/gestao/' ||
      p.startsWith('/gestao') ||
      p === '/login' ||
      h === '#admin' ||
      h === '#gestao' ||
      h === '#painel'
    );
  };

  const [currentView, setCurrentView] = useState(() => {
    return isAdminPath(window.location.pathname, window.location.hash) ? 'admin' : 'client';
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [servicesRes, stylistsRes, portfolioRes] = await Promise.allSettled([
        api.getServices(),
        api.getStylists(),
        api.getPortfolio()
      ]);

      let nextServices = null;
      let nextStylists = null;
      let nextPortfolio = null;

      if (servicesRes.status === 'fulfilled' && Array.isArray(servicesRes.value)) {
        nextServices = servicesRes.value;
        setServices(nextServices);
      }
      if (stylistsRes.status === 'fulfilled' && Array.isArray(stylistsRes.value)) {
        nextStylists = stylistsRes.value;
        setStylists(nextStylists);
      }
      if (portfolioRes.status === 'fulfilled' && Array.isArray(portfolioRes.value)) {
        nextPortfolio = portfolioRes.value;
        setPortfolioItems(nextPortfolio);
      }

      if (nextServices || nextStylists || nextPortfolio) {
        const currentCache = readPublicCache() || {};
        writePublicCache({
          services: nextServices ?? currentCache.services ?? [],
          stylists: nextStylists ?? currentCache.stylists ?? [],
          portfolioItems: nextPortfolio ?? currentCache.portfolioItems ?? []
        });
      }

      const allFailed =
        servicesRes.status === 'rejected' &&
        stylistsRes.status === 'rejected' &&
        portfolioRes.status === 'rejected';

      if (allFailed) {
        const firstErr = servicesRes.reason || stylistsRes.reason || portfolioRes.reason;
        console.error('Erro ao carregar dados do estúdio:', firstErr);
        setLoadError(
          firstErr?.message ||
            'Não foi possível conectar ao servidor no momento. Tente novamente em instantes.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();

    // Sincronizar rota da página
    const syncRoute = () => {
      const isRouteAdmin = isAdminPath(window.location.pathname, window.location.hash);
      setCurrentView(isRouteAdmin ? 'admin' : 'client');
      document.title = isRouteAdmin
        ? 'Studio Letícia Oliveira | Painel da Dona'
        : 'Letícia Oliveira | Studio de Beleza & Sobrancelhas';
    };

    syncRoute();
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);

    // Eventos de PWA para instalação no Android e dispositivos móveis
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsInstalled(true);
      setInstallModalOpen(false);
      console.log('App instalado com sucesso no dispositivo!');
    };

    if (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    ) {
      setIsInstalled(true);
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    // Se o usuário acessar com atalho de agendar (?action=agendar)
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'agendar') {
      setBookingModalOpen(true);
    }

    const handleOnline = () => {
      loadData();
    };
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('online', handleOnline);
    };
  }, [loadData]);

  const navigateTo = (view) => {
    setCurrentView(view);
    if (view === 'admin') {
      window.history.pushState(null, '', '/admin');
      document.title = 'Studio Letícia Oliveira | Painel da Dona';
    } else {
      window.history.pushState(null, '', '/');
      document.title = 'Letícia Oliveira | Studio de Beleza & Sobrancelhas';
    }
  };

  const handleOpenBooking = (service = null) => {
    setSelectedServiceForBooking(service);
    setBookingModalOpen(true);
  };

  return (
    <AuthProvider>
      {currentView === 'admin' ? (
        /* PAINEL TOTALMENTE SEPARADO (SEM POPUP) PARA A DONA NO CELULAR E COMPUTADOR */
        <AdminPanel
          isOpen={true}
          onClose={() => navigateTo('client')}
          onRefreshServices={loadData}
        />
      ) : (
        /* SITE PÚBLICO DAS CLIENTES TOTALMENTE OTIMIZADO PARA MOBILE */
        <div className="min-h-screen flex flex-col bg-[#FAF6F4] text-stone-800 selection:bg-[#CCA08F] selection:text-white overflow-x-hidden">
          
          {/* Barra de Navegação com botão para instalar app e acesso da dona */}
          <Navbar
            onOpenBooking={() => handleOpenBooking(null)}
            onOpenAdmin={() => navigateTo('admin')}
            onOpenInstall={!isInstalled ? () => setInstallModalOpen(true) : null}
          />

          {/* Banner discreto caso o servidor esteja iniciando ou instável */}
          {loadError && (
            <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5">
              <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                <div className="flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{loadError}</span>
                </div>
                <button
                  type="button"
                  onClick={loadData}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-200/80 hover:bg-amber-300 text-amber-950 font-bold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>{loading ? 'Reconectando...' : 'Tentar novamente'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Conteúdo Principal */}
          <main className="flex-1">
            <Hero onOpenBooking={() => handleOpenBooking(null)} stylist={stylists[0]} />

            {/* Seção Dinâmica de Bônus & Promoções */}
            <BonusSection onOpenBooking={() => handleOpenBooking(null)} />

            <ServicesSection
              services={services}
              loading={loading && services.length === 0}
              loadError={loadError}
              onRetry={loadData}
              onSelectService={(service) => handleOpenBooking(service)}
            />

            <AboutSection onOpenBooking={() => handleOpenBooking(null)} stylist={stylists[0]} />

            <PortfolioSection
              portfolioItems={portfolioItems}
              services={services}
              onSelectService={(service) => handleOpenBooking(service)}
            />
          </main>

          {/* Rodapé com link discreto para a Área da Dona */}
          <Footer onOpenAdmin={() => navigateTo('admin')} stylist={stylists[0]} />

          {/* Modal de Agendamento Passo a Passo */}
          <BookingModal
            isOpen={bookingModalOpen}
            onClose={() => {
              setBookingModalOpen(false);
              setSelectedServiceForBooking(null);
            }}
            services={services}
            stylists={stylists}
            initialService={selectedServiceForBooking}
          />

          {/* Modal de Instalação do Aplicativo (Android / iOS) */}
          <InstallPwaModal
            isOpen={installModalOpen}
            onClose={() => setInstallModalOpen(false)}
            deferredPrompt={deferredPrompt}
            onInstalled={() => setIsInstalled(true)}
          />

          {/* Botão Flutuante de WhatsApp (Mobile & Desktop) */}
          <a
            href={`https://wa.me/${(stylists[0]?.phone || '5551995037223').replace(/\D/g, '')}?text=${encodeURIComponent("Olá! Gostaria de agendar um horário no Studio Letícia Oliveira.")}`}
            target="_blank"
            rel="noopener noreferrer"
            className="fixed bottom-5 right-5 z-30 w-13 h-13 sm:w-14 sm:h-14 bg-emerald-600 hover:bg-emerald-700 text-white rounded-full flex items-center justify-center shadow-xl hover:shadow-2xl transition-all transform hover:scale-105 active:scale-95 group"
            title="Fale conosco no WhatsApp"
          >
            <MessageCircle className="w-7 h-7" />
            <span className="sr-only">WhatsApp</span>
          </a>

          {/* Botões Flutuantes Rápidos em Telas Móveis */}
          <div className="fixed bottom-5 left-5 z-30 flex items-center gap-2 sm:hidden">
            <button
              onClick={() => handleOpenBooking(null)}
              className="flex items-center gap-2 px-4 py-3 bg-[#B87F6C] text-white rounded-full font-bold text-xs shadow-xl active:scale-95 cursor-pointer"
            >
              <Calendar className="w-4 h-4 text-amber-200" />
              <span>Agendar</span>
            </button>

            {!isInstalled && (
              <button
                onClick={() => setInstallModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-3 bg-white text-[#7E4E40] border border-[#EBDCD5] rounded-full font-bold text-xs shadow-xl active:scale-95 cursor-pointer"
                title="Instalar App no celular"
              >
                <Download className="w-4 h-4 text-[#B87F6C]" />
                <span>Instalar App</span>
              </button>
            )}
          </div>

        </div>
      )}
    </AuthProvider>
  );
}
