'use client';

import React, { useState, useEffect } from 'react';
import {
  Activity,
  Compass,
  Flame,
  HeartPulse,
  Menu,
  X,
  CheckCircle2,
  Watch,
  Trophy,
  User,
  LogOut,
  LayoutDashboard,
  Sparkles,
  Sun,
  Moon,
  Monitor,
  Award,
} from 'lucide-react';
import { UserSessionPayload } from '@/lib/auth';
import { Button } from '@/components/ui/button';

type AppTab = 'dashboard' | 'coach' | 'biometrics' | 'routes' | 'events' | 'activities';

interface NavbarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  streakDays: number;
  todayCompleted: boolean;
  onOpenSync: (tab?: 'garmin' | 'coros' | 'igpsport' | 'strava') => void;
  currentUser?: UserSessionPayload | null;
  onOpenAuth?: (mode?: 'login' | 'register') => void;
  onLogout?: () => void;
  onOpenTutorial?: () => void;
  onOpenReport?: () => void;
}

export function Navbar({
  activeTab,
  onSelectTab,
  streakDays,
  todayCompleted,
  onOpenSync,
  currentUser,
  onOpenAuth,
  onLogout,
  onOpenTutorial,
  onOpenReport,
}: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<'system' | 'dark' | 'light'>('system');

  useEffect(() => {
    try {
      const stored = localStorage.getItem('pulse_theme') as 'system' | 'dark' | 'light' | null;
      if (stored) {
        setTheme(stored);
        applyTheme(stored);
      } else {
        setTheme('system');
        applyTheme('system');
      }
    } catch {
      // Ignorar en SSR
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      const currentStored = localStorage.getItem('pulse_theme');
      if (!currentStored || currentStored === 'system') {
        applyTheme('system');
      }
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  const applyTheme = (targetTheme: 'system' | 'dark' | 'light') => {
    const root = document.documentElement;
    let isDark = false;
    if (targetTheme === 'dark') isDark = true;
    else if (targetTheme === 'light') isDark = false;
    else isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

    if (isDark) {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
    }
  };

  const handleToggleTheme = () => {
    const nextTheme: 'system' | 'dark' | 'light' =
      theme === 'system' ? 'dark' : theme === 'dark' ? 'light' : 'system';
    setTheme(nextTheme);
    try {
      localStorage.setItem('pulse_theme', nextTheme);
    } catch {
      // Ignorar
    }
    applyTheme(nextTheme);
  };

  const navItems: { id: AppTab; label: string; mobileLabel: string; icon: React.ElementType }[] = [
    { id: 'routes', label: 'Explorar', mobileLabel: 'Explorar', icon: Compass },
    { id: 'dashboard', label: 'Hoy', mobileLabel: 'Hoy', icon: LayoutDashboard },
    { id: 'coach', label: 'Coach', mobileLabel: 'Coach', icon: Flame },
    { id: 'biometrics', label: 'EvoLab', mobileLabel: 'EvoLab', icon: HeartPulse },
    { id: 'events', label: 'Eventos', mobileLabel: 'Eventos', icon: Trophy },
    { id: 'activities', label: 'Actividad', mobileLabel: 'Actividad', icon: Activity },
  ];

  // Barra inferior móvil de 5 destinos principales estilo AllTrails iOS
  const mobileBottomTabs = navItems.filter((item) => item.id !== 'biometrics');

  const handleSelect = (tab: AppTab) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-card/90 backdrop-blur-md border-b border-border/60 shadow-2xs pt-safe transition-colors">
        <div className="max-w-[1400px] mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-14 sm:h-16 gap-2">
            {/* Logo & Marca */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => handleSelect('dashboard')}
                className="flex items-center gap-2 text-left focus:outline-hidden rounded-xl"
              >
                <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                  <img
                    src="/logo.png"
                    alt="Pulse Coach Logo"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="whitespace-nowrap">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-base tracking-tight text-foreground leading-tight">
                      Pulse Coach
                    </span>
                    <span className="hidden 2xl:inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground border border-border/60">
                      Outdoor
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground font-medium hidden xl:block">
                    Rutas de Montaña &amp; EvoLab
                  </p>
                </div>
              </button>
            </div>

            {/* Navegación Desktop estilo Pill */}
            <nav className="hidden md:flex items-center gap-0.5 lg:gap-1 bg-muted/60 p-1 rounded-full border border-border/50 shrink-0">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleSelect(item.id)}
                    className={`flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-150 min-h-[36px] ${
                      isActive
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground hover:bg-card/80 active:scale-[0.98]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 stroke-[1.75] shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Acciones de la derecha */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={handleToggleTheme}
                className="w-9 h-9 rounded-full border border-border/60 bg-background/80 text-muted-foreground hover:text-foreground hover:bg-accent transition-all flex items-center justify-center shrink-0"
                title={`Tema actual: ${theme === 'system' ? 'Automático' : theme === 'dark' ? 'Modo Oscuro' : 'Modo Claro'}`}
                aria-label="Cambiar tema de color"
              >
                {theme === 'dark' ? (
                  <Moon className="w-4 h-4 text-primary" />
                ) : theme === 'light' ? (
                  <Sun className="w-4 h-4 text-amber-600" />
                ) : (
                  <Monitor className="w-4 h-4 text-primary" />
                )}
              </button>

              {/* Racha Non-Zero */}
              <div
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-xs font-semibold tabular-nums whitespace-nowrap min-h-[36px] shrink-0 ${
                  todayCompleted
                    ? 'bg-secondary text-primary border-primary/25'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
                }`}
                title={todayCompleted ? 'Día completado. Racha activa.' : 'Entreno de hoy pendiente'}
              >
                {todayCompleted ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-primary stroke-[2] shrink-0" />
                ) : (
                  <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 stroke-[2] shrink-0" />
                )}
                <span>{streakDays}d</span>
              </div>

              {/* Botón Sincronizar Reloj (Desktop) */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => onOpenSync('coros')}
                className="hidden lg:inline-flex rounded-full min-h-[36px] text-xs px-2.5 xl:px-3"
                title="Vincular relojes COROS, Garmin, ciclocomputadores iGPSPORT y Strava"
              >
                <Watch className="w-3.5 h-3.5 text-primary stroke-[1.75]" />
                <span className="hidden xl:inline">Reloj / GPS</span>
              </Button>

              {onOpenTutorial && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onOpenTutorial}
                  className="hidden lg:inline-flex rounded-full min-h-[36px] text-xs px-2.5"
                  title="Ver Tutorial Guiado"
                  aria-label="Ver Tutorial Guiado"
                >
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  <span className="hidden 2xl:inline">Guía</span>
                </Button>
              )}

              {onOpenReport && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onOpenReport}
                  className="hidden xl:inline-flex rounded-full min-h-[36px] text-xs px-2.5"
                  title="Generar Informe Ejecutivo PDF"
                  aria-label="Generar Informe Ejecutivo PDF"
                >
                  <Award className="w-3.5 h-3.5 stroke-[2]" />
                  <span className="hidden 2xl:inline">Informe PDF</span>
                </Button>
              )}

              {/* Estado de Usuario / Auth */}
              {currentUser ? (
                <div className="hidden sm:flex items-center gap-1.5 pl-1.5 border-l border-border/60">
                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-muted/70 border border-border/60 text-xs text-foreground">
                    <User className="w-3.5 h-3.5 text-primary" />
                    <span className="font-semibold max-w-[85px] truncate">{currentUser.name}</span>
                    <span className="text-[11px] uppercase font-semibold text-muted-foreground bg-card px-1.5 py-0.5 rounded-full border border-border/50">
                      {currentUser.primaryDevice}
                    </span>
                  </div>
                  {onLogout && (
                    <button
                      onClick={onLogout}
                      className="w-10 h-10 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-full transition-all"
                      title="Cerrar sesión"
                      aria-label="Cerrar sesión"
                    >
                      <LogOut className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : (
                onOpenAuth && (
                  <div className="hidden sm:flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenAuth('login')}
                      className="rounded-full min-h-[38px] text-xs"
                    >
                      Entrar
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => onOpenAuth('register')}
                      className="rounded-full min-h-[38px] text-xs"
                    >
                      Registro
                    </Button>
                  </div>
                )
              )}

              {/* Botón Menú Secundario Móvil */}
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="md:hidden flex items-center justify-center w-10 h-10 rounded-full text-foreground hover:bg-accent active:scale-95 transition-all"
                aria-label="Abrir menú de cuenta y herramientas"
              >
                {mobileMenuOpen ? <X className="w-5 h-5 stroke-[2]" /> : <Menu className="w-5 h-5 stroke-[2]" />}
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Barra Inferior Móvil estilo AllTrails iOS */}
      <nav
        aria-label="Navegación principal móvil"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-card/95 backdrop-blur-md border-t border-border/60 pb-safe px-1 pt-1 shadow-[0_-4px_20px_rgba(20,34,27,0.08)]"
      >
        <div className="grid grid-cols-5 gap-1">
          {mobileBottomTabs.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleSelect(item.id)}
                className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl min-h-[48px] transition-all active:scale-95 ${
                  isActive
                    ? 'text-primary font-bold bg-secondary/70'
                    : 'text-muted-foreground hover:text-foreground font-medium'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
                <span className="text-[11px] mt-0.5 leading-none">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Drawer Secundario Móvil */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-foreground/40 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative ml-auto w-full max-w-xs bg-card text-foreground h-full shadow-2xl flex flex-col p-5 z-10 pt-safe pb-safe border-l border-border/60 overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-border/60">
              <div className="flex items-center gap-2">
                <HeartPulse className="w-5 h-5 text-primary stroke-[2]" />
                <span className="font-bold text-foreground text-base">Opciones &amp; Cuenta</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="w-10 h-10 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-accent"
                aria-label="Cerrar menú"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Selector de Tema */}
            <div className="py-3 border-b border-border/60">
              <span className="text-xs font-semibold text-muted-foreground block mb-2">
                Tema de Visualización
              </span>
              <div className="grid grid-cols-3 gap-1.5 bg-muted p-1 rounded-xl border border-border/60 text-xs">
                <button
                  onClick={() => {
                    setTheme('system');
                    try { localStorage.setItem('pulse_theme', 'system'); } catch {}
                    applyTheme('system');
                  }}
                  className={`py-2 px-2 rounded-lg font-medium flex items-center justify-center gap-1 transition-all ${
                    theme === 'system' ? 'bg-card text-primary shadow-2xs font-semibold' : 'text-muted-foreground'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>Auto</span>
                </button>
                <button
                  onClick={() => {
                    setTheme('dark');
                    try { localStorage.setItem('pulse_theme', 'dark'); } catch {}
                    applyTheme('dark');
                  }}
                  className={`py-2 px-2 rounded-lg font-medium flex items-center justify-center gap-1 transition-all ${
                    theme === 'dark' ? 'bg-card text-primary shadow-2xs font-semibold' : 'text-muted-foreground'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Oscuro</span>
                </button>
                <button
                  onClick={() => {
                    setTheme('light');
                    try { localStorage.setItem('pulse_theme', 'light'); } catch {}
                    applyTheme('light');
                  }}
                  className={`py-2 px-2 rounded-lg font-medium flex items-center justify-center gap-1 transition-all ${
                    theme === 'light' ? 'bg-card text-amber-600 shadow-2xs font-semibold' : 'text-muted-foreground'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Claro</span>
                </button>
              </div>
            </div>

            {/* Acceso directo a Biometría EvoLab + Secciones */}
            <div className="py-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleSelect(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors touch-target ${
                      isActive
                        ? 'bg-primary text-primary-foreground'
                        : 'text-foreground hover:bg-accent'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Acciones Inferiores */}
            <div className="mt-auto pt-4 border-t border-border/60 space-y-2.5">
              {currentUser ? (
                <div className="p-3.5 bg-muted/60 rounded-2xl border border-border/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <User className="w-4 h-4 text-primary" />
                      <span className="text-xs font-bold text-foreground">{currentUser.name}</span>
                    </div>
                    <span className="text-[11px] uppercase font-semibold text-muted-foreground bg-card px-2 py-0.5 rounded-full border border-border/60">
                      {currentUser.primaryDevice}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground block truncate">{currentUser.email}</span>
                  {onLogout && (
                    <Button
                      variant="destructive"
                      size="touch"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Cerrar Sesión</span>
                    </Button>
                  )}
                </div>
              ) : (
                onOpenAuth && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      size="touch"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenAuth('login');
                      }}
                    >
                      Entrar
                    </Button>
                    <Button
                      size="touch"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenAuth('register');
                      }}
                    >
                      Registro
                    </Button>
                  </div>
                )
              )}

              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  size="touch"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenSync('coros');
                  }}
                  className="text-xs"
                >
                  <Watch className="w-4 h-4" />
                  <span>COROS / iGPS</span>
                </Button>
                <Button
                  variant="outline"
                  size="touch"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenSync('garmin');
                  }}
                  className="text-xs"
                >
                  <Watch className="w-4 h-4" />
                  <span>Garmin / Strava</span>
                </Button>
              </div>

              {onOpenTutorial && (
                <Button
                  variant="outline"
                  size="touch"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenTutorial();
                  }}
                  className="w-full text-xs"
                >
                  <Sparkles className="w-4 h-4 text-primary" />
                  <span>Ver Tutorial Guiado</span>
                </Button>
              )}

              {onOpenReport && (
                <Button
                  variant="secondary"
                  size="touch"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenReport();
                  }}
                  className="w-full text-xs"
                >
                  <Award className="w-4 h-4" />
                  <span>Informe Ejecutivo PDF</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
