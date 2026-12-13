import React from 'react';

interface BootLoading3DProps {
  exiting?: boolean;
}

export const BootLoading3D: React.FC<BootLoading3DProps> = ({ exiting = false }) => {
  return (
    <div
      className={`fixed inset-0 z-[200] overflow-hidden bg-[radial-gradient(ellipse_80%_70%_at_50%_46%,#1D4ED8_0%,#0B2268_55%,#050E2D_100%)] flex flex-col items-center justify-center transition-opacity duration-250 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Kinetic speed streaks */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-45">
        <div className="veltrix-streak absolute top-[18%] left-[-30%] w-[55%] h-1 rounded-full bg-gradient-to-r from-transparent via-cyan-300 to-transparent" />
        <div className="veltrix-streak veltrix-streak-delay-1 absolute top-[34%] left-[-35%] w-[65%] h-1.5 rounded-full bg-gradient-to-r from-transparent via-amber-300 to-transparent" />
        <div className="veltrix-streak veltrix-streak-delay-2 absolute bottom-[30%] left-[-25%] w-[50%] h-1 rounded-full bg-gradient-to-r from-transparent via-sky-300 to-transparent" />
        <div className="veltrix-streak veltrix-streak-delay-3 absolute bottom-[18%] left-[-40%] w-[60%] h-1.5 rounded-full bg-gradient-to-r from-transparent via-yellow-300 to-transparent" />
      </div>

      {/* Main VELTRIX Emblem */}
      <div className="relative z-10 flex flex-col items-center justify-center px-6">
        <div className="veltrix-logo-pop relative flex flex-col items-center">
          {/* Top Checkered Racing Ribbon */}
          <div className="mb-3 flex items-center gap-1.5">
            {Array.from({ length: 10 }, (_, idx) => (
              <span
                key={idx}
                className={`h-2 w-4 -skew-x-12 rounded-[2px] border border-[#07153D] ${
                  idx % 2 === 0 ? 'bg-amber-300' : 'bg-white'
                }`}
              />
            ))}
          </div>

          {/* Bold VELTRIX Title */}
          <div className="relative px-4 py-1">
            <h1 className="font-display text-5xl min-[420px]:text-6xl sm:text-8xl font-extrabold italic tracking-wider text-white text-stroke-lg drop-shadow-[0_8px_0_#07153D] select-none">
              <span className="text-amber-300">V</span>
              EL
              <span className="text-cyan-300">T</span>
              RI
              <span className="text-amber-300">X</span>
            </h1>
            <div className="veltrix-shine-sweep pointer-events-none absolute inset-y-0 w-16 bg-gradient-to-r from-transparent via-white/35 to-transparent -skew-x-12" />
          </div>

          <p className="mt-1 font-display text-xs sm:text-sm font-extrabold uppercase tracking-[0.34em] text-sky-200 text-stroke-sm">
            GRAND PRIX RACING
          </p>
        </div>

        {/* Sleek Animated Progress Track */}
        <div className="mt-7 w-56 sm:w-64 h-3 rounded-full bg-[#06133A] border-2 border-[#38BDF8]/70 p-0.5 shadow-[0_4px_0_#07153D] overflow-hidden">
          <div className="veltrix-progress-fill h-full rounded-full bg-gradient-to-r from-cyan-400 via-amber-300 to-yellow-400" />
        </div>
      </div>
    </div>
  );
};
