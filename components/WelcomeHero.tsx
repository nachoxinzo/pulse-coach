'use client';

import React from 'react';
import { 
  ShieldCheck, 
  Flame, 
  TrendingUp, 
  Trophy, 
  Compass, 
  Watch, 
  ArrowRight, 
  Lock, 
  Activity, 
  Zap, 
  CheckCircle2, 
  Gauge, 
  Layers,
  Sparkles,
  Eye
} from 'lucide-react';

interface WelcomeHeroProps {
  onOpenRegister: () => void;
  onOpenLogin: () => void;
  onExploreDemo: () => void;
}

export function WelcomeHero({
  onOpenRegister,
  onOpenLogin,
  onExploreDemo,
}: WelcomeHeroProps) {
  return (
    <div className="space-y-12 py-4 sm:py-8">
      
      {/* ============================================================== */}
      {/* 1. HERO PRINCIPAL EDITORIAL OUTDOOR ESTILO ALLTRAILS */}
      {/* ============================================================== */}
      <section className="relative overflow-hidden rounded-3xl bg-card border border-border/60 p-6 sm:p-10 lg:p-14 text-foreground shadow-sm">
        {/* Acuarela ambiental suave en tonos bosque */}
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-secondary rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-4xl mx-auto text-center space-y-6">
          
          {/* Badge superior */}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-secondary border border-primary/20 text-primary text-xs font-semibold tracking-wide">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span>Ecosistema Outdoor, Rutas de Monte &amp; EvoLab</span>
          </div>

          {/* Logotipo Central */}
          <div className="flex justify-center my-2">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-secondary border border-primary/25 p-3 shadow-xs flex items-center justify-center">
              <img 
                src="/logo.png" 
                alt="Pulse Coach" 
                className="w-full h-full object-contain" 
              />
            </div>
          </div>

          {/* Título de Impacto */}
          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-foreground leading-tight">
            Tu Guía de Rutas de Montaña &amp; Rendimiento Deportivo
          </h1>

          {/* Subtítulo */}
          <p className="text-base sm:text-lg text-muted-foreground font-normal max-w-2xl mx-auto leading-relaxed">
            Genera rutas reales por pistas de monte y senderos sin salientes, analiza subidas estilo <strong className="text-foreground font-semibold">ClimbPro</strong>, calcula tu carga <strong className="text-foreground font-semibold">EvoLab</strong> y sincroniza directamente con Garmin, COROS, Strava e iGPSPORT.
          </p>

          {/* Llamadas a la Acción Principales */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 pt-4 max-w-md mx-auto sm:max-w-none">
            <button
              onClick={onOpenRegister}
              className="w-full sm:w-auto px-7 py-3.5 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-sm tracking-wide shadow-sm transition-all transform active:scale-[0.98] flex items-center justify-center gap-2 touch-target"
            >
              <span>Crear Cuenta Gratuita</span>
              <ArrowRight className="w-4 h-4 stroke-[2.2]" />
            </button>

            <button
              onClick={onOpenLogin}
              className="w-full sm:w-auto px-6 py-3.5 rounded-full bg-background hover:bg-accent text-foreground font-semibold text-sm border border-border shadow-2xs transition-all active:scale-[0.98] flex items-center justify-center gap-2 touch-target"
            >
              <Lock className="w-4 h-4 text-primary" />
              <span>Iniciar Sesión</span>
            </button>

            <button
              onClick={onExploreDemo}
              className="w-full sm:w-auto px-5 py-3.5 rounded-full bg-secondary/70 hover:bg-secondary text-secondary-foreground font-semibold text-xs transition-all flex items-center justify-center gap-1.5 touch-target"
            >
              <Eye className="w-4 h-4 text-primary" />
              <span>Explorar Modo Demo</span>
            </button>
          </div>

          {/* Dispositivos compatibles */}
          <div className="pt-6 border-t border-border/60 flex flex-wrap items-center justify-center gap-3 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">Compatible con:</span>
            <div className="flex items-center gap-2 bg-muted/60 px-3 py-1.5 rounded-full border border-border/60 text-foreground">
              <Watch className="w-3.5 h-3.5 text-primary" />
              <span>Garmin Connect</span>
            </div>
            <div className="flex items-center gap-2 bg-muted/60 px-3 py-1.5 rounded-full border border-border/60 text-foreground">
              <Activity className="w-3.5 h-3.5 text-amber-600" />
              <span>Strava</span>
            </div>
            <div className="flex items-center gap-2 bg-muted/60 px-3 py-1.5 rounded-full border border-border/60 text-foreground">
              <Gauge className="w-3.5 h-3.5 text-primary" />
              <span>COROS Training Hub</span>
            </div>
            <div className="flex items-center gap-2 bg-muted/60 px-3 py-1.5 rounded-full border border-border/60 text-foreground">
              <Zap className="w-3.5 h-3.5 text-sky-600" />
              <span>iGPSPORT</span>
            </div>
          </div>

        </div>
      </section>

      {/* ============================================================== */}
      {/* 2. LOS 4 PILARES DE VALOR TÉCNICO */}
      {/* ============================================================== */}
      <section className="space-y-6">
        <div className="text-center space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
            Todo lo que necesitas para explorar y entrenar mejor
          </h2>
          <p className="text-sm text-muted-foreground max-w-xl mx-auto">
            Ciencia deportiva aplicada directamente a tus datos reales y a cada sendero de montaña.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          
          {/* Pilar 1 */}
          <div className="bg-card rounded-2xl border border-border/60 p-5 sm:p-6 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-xl bg-secondary text-primary flex items-center justify-center">
              <TrendingUp className="w-5 h-5 stroke-[2]" />
            </div>
            <h3 className="text-base font-semibold text-foreground">
              Curva de Carga EvoLab (PMC)
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Calcula tu Forma Base (CTL a 42 días) y Fatiga Inmediata (ATL a 7 días). Conoce tu Balance de Frescura (TSB) para rendir en tu punto óptimo.
            </p>
          </div>

          {/* Pilar 2 */}
          <div className="bg-card rounded-2xl border border-border/60 p-5 sm:p-6 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center">
              <Trophy className="w-5 h-5 stroke-[2]" />
            </div>
            <h3 className="text-base font-semibold text-foreground">
              Predictor de Competición
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Pronósticos de tiempos y ritmos exactos para 5K, 10K, Media Maratón y Maratón basados en tu VO2max real y economía aeróbica.
            </p>
          </div>

          {/* Pilar 3 */}
          <div className="bg-card rounded-2xl border border-border/60 p-5 sm:p-6 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-xl bg-secondary text-primary flex items-center justify-center">
              <Compass className="w-5 h-5 stroke-[2]" />
            </div>
            <h3 className="text-base font-semibold text-foreground">
              Senderos Off-Road &amp; GPX
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Trazados reales por pistas forestales y senderos para MTB o Trail Running de 3 a 300 km con puertos ClimbPro y envío directo a Garmin Connect.
            </p>
          </div>

          {/* Pilar 4 */}
          <div className="bg-card rounded-2xl border border-border/60 p-5 sm:p-6 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-xl bg-secondary text-primary flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 stroke-[2]" />
            </div>
            <h3 className="text-base font-semibold text-foreground">
              Privacidad &amp; Cuentas Aisladas
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Cada deportista dispone de sus propios datos cifrados y almacenamiento aislado. Compatible con Garmin, Strava, COROS e iGPSPORT.
            </p>
          </div>

        </div>
      </section>

      {/* ============================================================== */}
      {/* 3. LLAMADA FINAL A LA ACCIÓN */}
      {/* ============================================================== */}
      <section className="rounded-2xl bg-secondary/70 border border-primary/20 text-foreground p-6 sm:p-10 flex flex-col sm:flex-row items-center justify-between gap-6">
        <div className="space-y-1.5 text-center sm:text-left">
          <h3 className="text-xl sm:text-2xl font-bold tracking-tight">
            ¿Listo para explorar nuevas rutas y entrenar con precisión?
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Regístrate en menos de 30 segundos y sincroniza tu dispositivo al instante.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={onOpenRegister}
            className="px-6 py-3 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs tracking-wide transition-all active:scale-[0.98] shadow-sm touch-target"
          >
            Registrarse Ahora
          </button>
          <button
            onClick={onOpenLogin}
            className="px-5 py-3 rounded-full bg-card hover:bg-accent text-foreground font-semibold text-xs border border-border transition-all active:scale-[0.98] touch-target"
          >
            Ya tengo cuenta
          </button>
        </div>
      </section>

    </div>
  );
}
