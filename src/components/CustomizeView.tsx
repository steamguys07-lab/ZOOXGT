import React from 'react';
import { CarConfig, CharacterSkin, GraphicsQuality, PlayerProfile } from '../shared/types.ts';
import { CarGaragePanel } from './CarGaragePanel.tsx';

interface CustomizeViewProps {
  profile: PlayerProfile;
  quality?: GraphicsQuality;
  onUpdateSkin: (skin: CharacterSkin) => Promise<void>;
  onUpdateCar: (car: CarConfig) => Promise<void>;
  onUnlockItem: (itemId: string) => Promise<void>;
  onBack: () => void;
}

export const CustomizeView: React.FC<CustomizeViewProps> = ({
  profile,
  quality,
  onUpdateSkin,
  onUpdateCar,
  onUnlockItem,
  onBack,
}) => {
  return (
    <div className="h-full w-full overflow-hidden">
      <CarGaragePanel
        carConfig={profile.equippedCar}
        skin={profile.equippedSkin}
        coins={profile.coins}
        unlockedCosmetics={profile.unlockedCosmetics}
        quality={quality}
        onSaveCar={onUpdateCar}
        onUpdateSkin={onUpdateSkin}
        onUnlockItem={onUnlockItem}
        onClose={onBack}
        title="GARAGE"
      />
    </div>
  );
};
