import React from 'react';
import { useAnimalThumbnail } from '../game/studioThumbnails.ts';
import { CharacterSkin, DEFAULT_SKIN, getAnimalDef } from '../shared/types.ts';

interface SkinAvatarProps {
  skin?: CharacterSkin;
  sizeClass?: string;
  online?: boolean;
  showStatusDot?: boolean;
}

export const SkinAvatar: React.FC<SkinAvatarProps> = ({
  skin,
  sizeClass = 'w-11 h-11 sm:w-12 sm:h-12',
  online = false,
  showStatusDot = false,
}) => {
  const charId = skin?.characterId || DEFAULT_SKIN.characterId;
  const def = getAnimalDef(charId);
  const thumbUrl = useAnimalThumbnail(def.id);

  return (
    <div className={`relative shrink-0 ${sizeClass}`}>
      <div
        className="w-full h-full rounded-xl border-2 border-[#07153D] overflow-hidden flex items-center justify-center shadow-[0_2px_0_#07153D]"
        style={{
          background: `radial-gradient(circle at 50% 35%, ${def.accentColor}EE 0%, #07153D 100%)`,
        }}
      >
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={def.name}
            className="w-full h-full object-cover scale-110 select-none pointer-events-none"
            draggable={false}
          />
        ) : (
          <span className="font-display text-xs sm:text-sm font-extrabold text-white text-stroke-sm">
            {def.name.slice(0, 2).toUpperCase()}
          </span>
        )}
      </div>

      {showStatusDot && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#07153D] ${
            online ? 'bg-emerald-400' : 'bg-slate-500'
          }`}
          title={online ? 'Online' : 'Offline'}
        />
      )}
    </div>
  );
};
