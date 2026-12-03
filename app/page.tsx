'use client';

import React, { useState, useEffect } from 'react';
import { Navbar } from '@/components/Navbar';
import { BiometricOverview } from '@/components/BiometricOverview';
import { DailyCoachSection } from '@/components/DailyCoachSection';
import { NonZeroTracker } from '@/components/NonZeroTracker';
import { RouteExplorer } from '@/components/RouteExplorer';
import { EventsExplorer } from '@/components/EventsExplorer';
import { ActivityFeed } from '@/components/ActivityFeed';
import { SyncModal } from '@/components/SyncModal';
import { AuthModal } from '@/components/AuthModal';
import { CorosDashboard } from '@/components/CorosDashboard';
import { WelcomeHero } from '@/components/WelcomeHero';
import { GuidedTutorial } from '@/components/GuidedTutorial';
import { PerformanceReportModal } from '@/components/PerformanceReportModal';
import { FuelingCalculatorModal } from '@/components/FuelingCalculatorModal';
import { UserSessionPayload } from '@/lib/auth';
import { INITIAL_BIOMETRICS, INITIAL_NON_ZERO_HABIT, RECENT_ACTIVITIES } from '@/lib/mock-data';
import { SportType, NonZeroHabit, BiometricMetrics, ActivitySession, PopularEvent } from '@/types';
import { Sparkles, ArrowRight, UserPlus, LogIn } from 'lucide-react';

export default function Home() {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'coach' | 'biometrics' | 'routes' | 'events' | 'activities'>('dashboard');
  const [metrics, setMetrics] = useState<BiometricMetrics>(INITIAL_BIOMETRICS);
  const [habit, setHabit] = useState<NonZeroHabit>(INITIAL_NON_ZERO_HABIT);
  const [activities, setActivities] = useState<ActivitySession[]>(RECENT_ACTIVITIES);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncModalTab, setSyncModalTab] = useState<'garmin' | 'coros' | 'igpsport' | 'strava'>('coros');
  const [activeTargetEvent, setActiveTargetEvent] = useState<PopularEvent | null>(null);

  const handleOpenSync = (tab: 'garmin' | 'coros' | 'igpsport' | 'strava' = 'coros') => {
    setSyncModalTab(tab);
    setIsSyncModalOpen(true);
  };

  // Estados de Autenticación, Demo y Tutorial Guiado
  const [currentUser, setCurrentUser] = useState<UserSessionPayload | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isFuelingModalOpen, setIsFuelingModalOpen] = useState(false);

  // Limpiar almacenamiento local sensible al cerrar o cambiar de cuenta (conservando pulse_theme)
  const clearClientUserStorage = () => {
    try {
      const userScopedKeys = [
        'pulse_coach_habit',
        'pulse_gear_items',
        'pulse_club_members',
        'pulse_user_weight_kg',
        'pulse_food_strategy',
        'pulse_user_ftp',
        'pulse_user_prs',
        'pulse_saved_routes',
        'pulse_target_event',
      ];
      userScopedKeys.forEach((key) => localStorage.removeItem(key));
    } catch {
      // Ignorar errores de acceso a localStorage
    }
    try {
      if (typeof window !== 'undefined' && window.indexedDB) {
        window.indexedDB.deleteDatabase('pulse_heatmap_db');
      }
    } catch {
      // Ignorar errores al limpiar IndexedDB
    }
  };

  // Cargar datos del usuario autenticado desde el servidor
  const loadUserData = async () => {
    try {
      const res = await fetch('/api/user/data');
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated && data.user) {
          setCurrentUser(data.user);
          if (data.metrics) setMetrics(data.metrics);
          if (data.activities) setActivities(data.activities);
          if (data.habit) setHabit(data.habit);
        } else {
          if (data.activities && data.activities.length > 0) {
            setActivities(data.activities);
          }
          if (data.metrics) setMetrics(data.metrics);
          try {
            const savedHabit = localStorage.getItem('pulse_coach_habit');
            if (savedHabit) {
              setHabit(JSON.parse(savedHabit));
            }
          } catch {
            // Ignorar si falla lectura
          }
        }
      }
    } catch (err) {
      console.warn('Error cargando datos de usuario:', err);
    }
  };

  useEffect(() => {
    loadUserData();
    try {
      const savedTarget = localStorage.getItem('pulse_target_event');
      if (savedTarget) {
        setActiveTargetEvent(JSON.parse(savedTarget));
      }
    } catch {
      // Ignorar
    }
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error('Error al cerrar sesión:', err);
    } finally {
      clearClientUserStorage();
      setCurrentUser(null);
      setIsDemoMode(false);
      setMetrics(INITIAL_BIOMETRICS);
      setActivities(RECENT_ACTIVITIES);
      setHabit(INITIAL_NON_ZERO_HABIT);
    }
  };

  const handleOpenAuth = (mode: 'login' | 'register' = 'login') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  };

  const handleAuthSuccess = (user: UserSessionPayload, isNewUser?: boolean) => {
    if (currentUser?.userId !== user.userId) {
      clearClientUserStorage();
    }
    setCurrentUser(user);
    setIsDemoMode(false);
    loadUserData();

    // Si es registro nuevo o primer acceso, activar el tutorial guiado
    if (isNewUser) {
      setIsTutorialOpen(true);
      try {
        localStorage.setItem(`pulse_tutorial_seen_${user.userId}`, 'true');
      } catch {
        // Ignorar
      }
    }
  };

  // Estados de ruta seleccionada desde el Coach o Heatmap
  const [routeSport, setRouteSport] = useState<SportType>('trail');
  const [routeDistanceKm, setRouteDistanceKm] = useState<number>(14);
  const [routeMode, setRouteMode] = useState<'loop' | 'database' | 'heatmap'>('loop');

  const saveHabitState = (newHabit: NonZeroHabit) => {
    setHabit(newHabit);
    if (currentUser) {
      fetch('/api/user/habits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newHabit),
      }).catch((err) => console.warn('Aviso guardando hábito en servidor:', err));
      return;
    }
    try {
      localStorage.setItem('pulse_coach_habit', JSON.stringify(newHabit));
    } catch {
      // Ignorar
    }
  };

  // Completar entrenamiento propuesto
  const handleCompleteWorkout = (workoutTitle: string) => {
    const updated: NonZeroHabit = {
      ...habit,
      todayCompleted: true,
      todayCompletedWorkoutTitle: workoutTitle,
      currentStreakDays: habit.todayCompleted ? habit.currentStreakDays : habit.currentStreakDays + 1,
    };
    saveHabitState(updated);
  };

  // Registrar Micro-dosis de rescate (Non-Zero)
  const handleLogQuickRescue = () => {
    handleCompleteWorkout('Micro-Dosis Non-Zero: 12 min Movilidad & Core');
  };

  // Actualizar recordatorio
  const handleUpdateReminder = (enabled: boolean, time: string) => {
    const updated: NonZeroHabit = {
      ...habit,
      reminderEnabled: enabled,
      reminderTime: time,
    };
    saveHabitState(updated);
  };

  // Salto directo desde el Coach a las Rutas
  const handleSelectRouteForWorkout = (sport: SportType, distanceKm: number) => {
    setRouteMode('loop');
    setRouteSport(sport);
    setRouteDistanceKm(distanceKm);
    setActiveTab('routes');
  };

  // Salto directo desde Dashboard a cualquier modo de Rutas (Bucle, Senderos o Heatmap)
  const handleNavigateRoutes = (mode: 'loop' | 'database' | 'heatmap', sport?: SportType, distanceKm?: number) => {
    setRouteMode(mode);
    if (sport) setRouteSport(sport);
    if (distanceKm) setRouteDistanceKm(distanceKm);
    setActiveTab('routes');
  };

  const handleSetTargetEvent = (ev: PopularEvent) => {
    setActiveTargetEvent(ev);
    try {
      localStorage.setItem('pulse_target_event', JSON.stringify(ev));
    } catch {
      // Ignorar
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground transition-colors">
      
      {/* Barra de Navegación Superior, Barra Inferior Móvil y Drawer */}
      <Navbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        streakDays={habit.currentStreakDays}
        todayCompleted={habit.todayCompleted}
        onOpenSync={handleOpenSync}
        currentUser={currentUser}
        onOpenAuth={handleOpenAuth}
        onLogout={handleLogout}
        onOpenTutorial={() => setIsTutorialOpen(true)}
        onOpenReport={() => setIsReportModalOpen(true)}
      />

      {/* Banner de Aviso en Modo Demo */}
      {!currentUser && isDemoMode && (
        <div className="bg-secondary/80 border-b border-border/60 py-2 px-3 sm:px-4">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-1.5 sm:gap-2 text-xs">
            <div className="flex items-center gap-2 text-foreground text-center sm:text-left">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping shrink-0" />
              <span>
                <strong>Modo Demo Activo:</strong> Estás explorando con telemetría de muestra.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleOpenAuth('register')}
                className="font-semibold text-primary hover:underline"
              >
                Crear Cuenta Gratuita
              </button>
              <span className="text-border">|</span>
              <button
                onClick={() => setIsDemoMode(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                Volver a Portada
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Contenido Principal */}
      <main
        className={`flex-1 w-full mx-auto pb-24 md:pb-10 space-y-8 ${
          activeTab === 'routes' && (currentUser || isDemoMode)
            ? 'max-w-[1400px] px-3 sm:px-6 lg:px-8 py-4 sm:py-6'
            : 'max-w-7xl px-4 sm:px-6 lg:px-8 py-6 sm:py-8'
        }`}
      >
        
        {/* CASO 1: VISITANTE NO AUTENTICADO Y NO EN DEMO -> PORTADA HERO BIENVENIDA */}
        {!currentUser && !isDemoMode ? (
          <WelcomeHero
            onOpenRegister={() => handleOpenAuth('register')}
            onOpenLogin={() => handleOpenAuth('login')}
            onExploreDemo={() => setIsDemoMode(true)}
          />
        ) : (
          /* CASO 2: USUARIO REGISTRADO / AUTENTICADO O EN MODO DEMO */
          <>
            {/* PESTAÑA PRINCIPAL: DASHBOARD RESUMEN ESTILO EVOLAB + ALLTRAILS */}
            {activeTab === 'dashboard' && (
              <CorosDashboard
                metrics={metrics}
                activities={activities}
                habit={habit}
                onNavigateTab={(tab) => setActiveTab(tab)}
                onNavigateRoutes={handleNavigateRoutes}
                onOpenSync={handleOpenSync}
                onRefreshData={loadUserData}
                onOpenNutrition={() => setIsFuelingModalOpen(true)}
                activeTargetEvent={activeTargetEvent}
                currentUser={currentUser}
              />
            )}

            {/* PESTAÑA 2: COACH DIARIO */}
            {activeTab === 'coach' && (
              <div className="space-y-8">
                <DailyCoachSection
                  metrics={metrics}
                  onSelectRouteForWorkout={handleSelectRouteForWorkout}
                  onCompleteWorkout={handleCompleteWorkout}
                  todayCompleted={habit.todayCompleted}
                  completedWorkoutTitle={habit.todayCompletedWorkoutTitle}
                  activeTargetEvent={activeTargetEvent}
                />

                {/* Tarjeta de Hábitos y Recordatorio Integrada */}
                <NonZeroTracker
                  habit={habit}
                  onUpdateReminder={handleUpdateReminder}
                  onLogQuickRescue={handleLogQuickRescue}
                />
              </div>
            )}

            {/* PESTAÑA 3: BIOMETRÍA & FATIGA */}
            {activeTab === 'biometrics' && (
              <div className="space-y-8">
                <BiometricOverview metrics={metrics} />
              </div>
            )}

            {/* PESTAÑA 4: RUTAS CERCA DE MÍ */}
            {activeTab === 'routes' && (
              <div className="space-y-6">
                <RouteExplorer
                  initialSport={routeSport}
                  initialDistanceKm={routeDistanceKm}
                  initialMode={routeMode}
                />
              </div>
            )}

            {/* PESTAÑA 5: EVENTOS POPULARES & RETOS */}
            {activeTab === 'events' && (
              <div className="space-y-8">
                <EventsExplorer
                  metrics={metrics}
                  onSetTargetEvent={handleSetTargetEvent}
                  isAuthenticated={Boolean(currentUser)}
                  onPracticeRoute={(sport, distanceKm) => {
                    setRouteSport(sport);
                    setRouteDistanceKm(Math.max(3, Math.round(distanceKm)));
                    setRouteMode('loop');
                    setActiveTab('routes');
                  }}
                />
              </div>
            )}

            {/* PESTAÑA 6: HISTORIAL ACTIVIDADES */}
            {activeTab === 'activities' && (
              <div className="space-y-8">
                <ActivityFeed activities={activities} />
              </div>
            )}
          </>
        )}

      </main>

      {/* Modal de Conexión de Cuentas */}
      <SyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        initialTab={syncModalTab}
        isAuthenticated={Boolean(currentUser)}
        onOpenAuth={() => {
          setIsSyncModalOpen(false);
          setAuthModalMode('login');
          setIsAuthModalOpen(true);
        }}
        onSyncSuccess={() => loadUserData()}
      />

      {/* Modal de Autenticación y Registro Multi-usuario */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
        initialMode={authModalMode}
      />

      {/* Tutorial Guiado de Bienvenida y Onboarding */}
      <GuidedTutorial
        isOpen={isTutorialOpen}
        onClose={() => setIsTutorialOpen(false)}
        userName={currentUser?.name}
      />

      {/* Informe Ejecutivo de Rendimiento Imprimible / PDF */}
      <PerformanceReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        metrics={metrics}
        activities={activities}
        habit={habit}
        currentUser={currentUser}
      />

      {/* Modal de Nutrición Deportiva & Comida Real (Guayaba, Sándwiches, Hidratación) */}
      <FuelingCalculatorModal
        isOpen={isFuelingModalOpen}
        onClose={() => setIsFuelingModalOpen(false)}
        eventTitle="Salida de Entrenamiento & Fondo"
      />

      {/* Footer Discreto */}
      <footer className="border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] py-6 text-center text-xs text-slate-500 dark:text-slate-400 pb-safe">
        <p className="max-w-7xl mx-auto px-4">
          <strong>Pulse Coach</strong> — Plataforma de Entrenamiento Adaptativo. Fusión biométrica de Garmin Connect™ y telemetría de Strava™.
        </p>
      </footer>

    </div>
  );
}
