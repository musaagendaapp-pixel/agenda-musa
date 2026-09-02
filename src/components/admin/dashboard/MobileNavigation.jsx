import React from 'react';
import { Menu, X, Bell } from 'lucide-react';
import SidebarContent from './SidebarContent';
import { 
  Calendar, 
  Store, 
  DollarSign, 
  Settings, 
  TrendingUp,
  Users,
  Plus,
  Clock,
  CreditCard,
  ClipboardList
} from 'lucide-react';

export const MobileTopbar = ({ onMenuClick, title, onNotificationsClick, hasUnreadNotifications, menuOpen = false }) => (
  <header className="md:hidden flex items-center justify-between px-6 py-4 bg-white border-b-2 border-pink-200 sticky top-0 z-40 shadow-sm">
    <div className="flex items-center gap-4">
      <button 
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onMenuClick();
        }}
        aria-label="Abrir menu"
        aria-controls="mobile-admin-menu"
        aria-expanded={menuOpen}
        className="p-2 -ml-2 text-gray-500 hover:text-pink-600 transition-colors"
      >
        <Menu size={24} />
      </button>
      <h2 className="text-xl font-black tracking-tighter bg-gradient-to-r from-pink-600 to-rose-500 bg-clip-text text-transparent" style={{ textShadow: '0 0 1px rgba(219, 39, 119, 0.2)' }}>
        {title}
      </h2>
    </div>

    <button 
      type="button"
      onClick={onNotificationsClick}
      aria-label="Notificações"
      className={`p-2 rounded-xl transition-all relative ${hasUnreadNotifications ? 'text-pink-600' : 'text-gray-400'}`}
    >
      <Bell size={24} fill={hasUnreadNotifications ? "currentColor" : "none"} />
      {hasUnreadNotifications && (
        <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-rose-500 rounded-full border-2 border-white animate-pulse" />
      )}
    </button>
  </header>
);

const menuItems = [
  { id: 'overview', label: 'Início', icon: TrendingUp },
  { id: 'agenda', label: 'Agenda', icon: Calendar },
  { id: 'comissoes', label: 'Comissões', icon: DollarSign, hideForAdmin: true },
  { id: 'clientes', label: 'Clientes', icon: Users, hideForStaff: true },
  { id: 'servicos', label: 'Serviços', icon: Plus, hideForStaff: true },
  { id: 'horarios', label: 'Horários', icon: Clock, hideForStaff: true },
  { id: 'lembretes', label: 'Lembretes', icon: Bell },
  { id: 'minisite', label: 'Site', icon: Store, hideForStaff: true },
  { id: 'anamnese', label: 'Fichas', icon: ClipboardList },
  { id: 'equipe', label: 'Equipe', icon: Users, hideForStaff: true },
  { id: 'financas', label: 'Finanças', icon: DollarSign, hideForStaff: true },
  { id: 'config', label: 'Configurações', icon: Settings },
  { id: 'assinatura', label: 'Assinatura', icon: CreditCard, hideForStaff: true }
];

export const MobileDrawer = ({ isOpen, onClose, ...sidebarProps }) => (
  <div className={`md:hidden ${isOpen ? '' : 'pointer-events-none'}`} aria-hidden={!isOpen}>
        <div
          onClick={onClose}
          className={`fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[60] transition-opacity duration-200 ${isOpen ? 'opacity-100' : 'opacity-0'}`}
        />

        <aside
          id="mobile-admin-menu"
          aria-label="Menu administrativo"
          className={`fixed inset-y-0 left-0 w-[280px] bg-white z-[70] shadow-2xl overflow-hidden transition-transform duration-200 ease-out ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}
        >
          <button 
            type="button"
            onClick={onClose}
            aria-label="Fechar menu"
            className="absolute top-4 right-4 p-2 text-gray-400 hover:text-pink-600 z-10 transition-colors"
          >
            <X size={20} />
          </button>
          
          <div className="h-full" onClick={(e) => {
            // Se clicar em um item de menu (botão), fecha o drawer
            if (e.target.closest('button')) {
              onClose();
            }
          }}>
            <SidebarContent menuItems={menuItems} {...sidebarProps} />
          </div>
        </aside>
  </div>
);
