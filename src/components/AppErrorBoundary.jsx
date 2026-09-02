import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default class AppErrorBoundary extends React.Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    // Não incluímos dados de cliente. O detalhe fica disponível apenas no console
    // técnico para suporte durante esta fase, sem interromper a aplicação.
    console.error('[Musa Agenda] Erro de renderização recuperado.', {
      message: error?.message,
      componentStack: info?.componentStack,
    });
  }

  handleRetry = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <main className="min-h-screen bg-gradient-to-b from-pink-50 via-white to-white px-5 flex items-center justify-center">
        <section className="w-full max-w-md rounded-[2rem] border border-pink-100 bg-white p-8 text-center shadow-xl shadow-pink-100/60">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <AlertTriangle size={26} />
          </div>
          <h1 className="text-xl font-black text-slate-900">Não foi possível abrir esta tela</h1>
          <p className="mt-3 text-sm font-medium leading-relaxed text-slate-500">
            Seus dados não foram alterados. Tente recarregar a página; se o problema continuar, entre em contato com o suporte.
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-pink-600 px-5 py-3 text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-pink-200 transition hover:bg-pink-700 active:scale-95"
          >
            <RefreshCw size={16} />
            Tentar novamente
          </button>
        </section>
      </main>
    );
  }
}
