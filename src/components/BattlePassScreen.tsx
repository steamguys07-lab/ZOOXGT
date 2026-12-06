import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Car,
  Check,
  Coins,
  Disc,
  Flame,
  Gift,
  Lock,
  Palette,
  Sparkles,
  Star,
  Trophy,
  User,
} from 'lucide-react';
import { soundEngine } from '../game/audio.ts';
import { useAnimalThumbnail, useCarThumbnail } from '../game/studioThumbnails.ts';
import { api, ApiNetworkError } from '../services/api.ts';
import { BattlePassBox3D } from './BattlePassBox3D.tsx';
import {
  BATTLE_PASS_TIERS,
  BattlePassTier,
  CAR_RARITY_META,
  CarModelId,
  CarRarity,
  CosmeticCatalogEntry,
  CosmeticCategory,
  getAllCosmeticEntries,
  getBattlePassPoints,
  getCosmeticCatalogEntry,
  PlayerProfile,
  TEST_UNLOCK_ALL,
} from '../shared/types.ts';

interface BattlePassScreenProps {
  profile: PlayerProfile;
  onProfileChange: (p: PlayerProfile, offline?: boolean) => void;
  onEquipItem?: (itemId: string) => Promise<void>;
  onEquipSkin?: (characterId: string) => Promise<void>;
  onBack: () => void;
}

const RARITY_ORDER: Record<CarRarity, number> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
};

function CategoryIcon({
  category,
  className = 'w-8 h-8',
}: {
  category?: CosmeticCategory;
  className?: string;
}) {
  if (category === 'car') return <Car className={className} />;
  if (category === 'animal') return <User className={className} />;
  if (category === 'color' || category === 'finish') return <Palette className={className} />;
  if (category === 'wheel' || category === 'rim') return <Disc className={className} />;
  if (category === 'trail') return <Flame className={className} />;
  return <Sparkles className={className} />;
}

const TierCarThumb = React.memo(function TierCarThumb({
  modelId,
  accentColor,
}: {
  modelId: CarModelId;
  accentColor: string;
}) {
  const thumb = useCarThumbnail(modelId, accentColor, 'gloss');
  if (!thumb) return <Car className="w-9 h-9 text-white drop-shadow-[0_2px_0_#07153D]" />;
  return <img src={thumb} alt={modelId} className="w-16 h-10 object-contain drop-shadow" draggable={false} />;
});

const TierAnimalThumb = React.memo(function TierAnimalThumb({
  characterId,
  name,
}: {
  characterId: string;
  name: string;
}) {
  const thumb = useAnimalThumbnail(characterId);
  if (!thumb) return <User className="w-9 h-9 text-white drop-shadow-[0_2px_0_#07153D]" />;
  return <img src={thumb} alt={name} className="w-12 h-12 object-contain drop-shadow" draggable={false} />;
});

const CATEGORY_LABEL_IT: Record<CosmeticCategory, string> = {
  car: 'Nuova Auto Sbloccata!',
  animal: 'Nuovo Pilota Sbloccato!',
  color: 'Nuova Vernice Sbloccata!',
  finish: 'Nuova Finitura Sbloccata!',
  wheel: 'Nuove Ruote Sbloccate!',
  rim: 'Nuovo Colore Cerchi Sbloccato!',
  spoiler: 'Nuovo Alettone Sbloccato!',
  decal: 'Nuovo Adesivo Sbloccato!',
  trail: 'Nuova Scia Turbo Sbloccata!',
};

interface RewardModalState {
  tier: number;
  rewardType: 'coins' | 'cosmetic' | 'mystery_box';
  coinsGranted: number;
  unlockedItemId?: string;
  rarity: CarRarity;
  label: string;
}

const BattlePassScreenInner: React.FC<BattlePassScreenProps> = ({
  profile,
  onProfileChange,
  onEquipItem,
  onEquipSkin,
  onBack,
}) => {
  const [claimingTier, setClaimingTier] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [rewardModal, setRewardModal] = useState<RewardModalState | null>(null);
  const [claimStage, setClaimStage] = useState<'closed' | 'shaking' | 'revealed'>('closed');
  const openTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (openTimerRef.current !== null) {
        window.clearTimeout(openTimerRef.current);
      }
    };
  }, []);

  const claimedSet = new Set(profile.claimedPassTiers || []);
  const maxPoints = BATTLE_PASS_TIERS[BATTLE_PASS_TIERS.length - 1]?.pointsRequired || 780;
  const rawPoints = getBattlePassPoints(profile);
  const currentPoints = TEST_UNLOCK_ALL ? Math.max(rawPoints, maxPoints) : rawPoints;
  const nextLocked = BATTLE_PASS_TIERS.find((t) => currentPoints < t.pointsRequired);
  const trackPct = Math.min(100, Math.round((currentPoints / maxPoints) * 100));

  const claimLocally = (tier: BattlePassTier): RewardModalState => {
    const owned = new Set(profile.unlockedCosmetics || []);
    let coinsGranted = 0;
    let unlockedItemId: string | undefined;
    let resolvedRarity: CarRarity = tier.rarity;
    let label = tier.label;

    if (tier.rewardType === 'coins') {
      coinsGranted = tier.coinsAmount || 60;
    } else if (tier.rewardType === 'cosmetic' && tier.itemId) {
      if (!owned.has(tier.itemId)) {
        owned.add(tier.itemId);
        unlockedItemId = tier.itemId;
      } else {
        coinsGranted = tier.coinsAmount || 120;
      }
    } else if (tier.rewardType === 'mystery_box') {
      const minOrder = RARITY_ORDER[tier.minRarity || 'uncommon'];
      const lockedPool = getAllCosmeticEntries().filter(
        (e) => e.price > 0 && !owned.has(e.id) && RARITY_ORDER[e.rarity] >= minOrder,
      );
      const fallbackPool = getAllCosmeticEntries().filter((e) => e.price > 0 && !owned.has(e.id));
      const pool = lockedPool.length > 0 ? lockedPool : fallbackPool;
      if (pool.length > 0) {
        const picked = pool[Math.floor(Math.random() * pool.length)];
        owned.add(picked.id);
        unlockedItemId = picked.id;
        resolvedRarity = picked.rarity;
        label = picked.name;
      } else {
        coinsGranted = tier.coinsAmount || 180;
      }
    }

    const nextProfile: PlayerProfile = {
      ...profile,
      coins: profile.coins + coinsGranted,
      unlockedCosmetics: Array.from(owned),
      claimedPassTiers: Array.from(new Set([...(profile.claimedPassTiers || []), tier.tier])),
    };
    onProfileChange(nextProfile, true);
    return {
      tier: tier.tier,
      rewardType: tier.rewardType,
      coinsGranted,
      unlockedItemId,
      rarity: resolvedRarity,
      label,
    };
  };

  const openBoxModal = (state: RewardModalState) => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    setClaimStage('closed');
    setRewardModal(state);
  };

  const handleTriggerOpenBox = () => {
    if (claimStage !== 'closed') return;
    setClaimStage('shaking');
    soundEngine.playCarBox();
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setClaimStage('revealed');
      soundEngine.playVictory();
    }, 950);
  };

  const handleClaim = async (tier: BattlePassTier) => {
    setError('');
    setClaimingTier(tier.tier);
    try {
      if (profile.id.startsWith('local_')) {
        openBoxModal(claimLocally(tier));
        return;
      }
      const res = await api.claimBattlePass(tier.tier);
      onProfileChange(res.profile);
      const unlockedId = res.unlockedItemId || res.unlockedSkinId;
      openBoxModal({
        tier: tier.tier,
        rewardType: res.rewardType,
        coinsGranted: res.coinsGranted,
        unlockedItemId: unlockedId,
        rarity: res.rarity || tier.rarity,
        label: res.label || tier.label,
      });
    } catch (err) {
      if (err instanceof ApiNetworkError) {
        openBoxModal(claimLocally(tier));
      } else {
        setError(err instanceof Error ? err.message : 'Impossibile riscattare la ricompensa.');
      }
    } finally {
      setClaimingTier(null);
    }
  };

  const unlockedEntry: CosmeticCatalogEntry | undefined = rewardModal?.unlockedItemId
    ? getCosmeticCatalogEntry(rewardModal.unlockedItemId)
    : undefined;

  const modalRarityMeta = rewardModal ? CAR_RARITY_META[rewardModal.rarity] : CAR_RARITY_META.common;

  return (
    <div className="h-full w-full flex flex-col game-backdrop text-white overflow-hidden">
      {/* Top Bar */}
      <header className="shrink-0 game-topbar px-safe px-3 sm:px-5 pt-safe compact-h:pt-1 pb-2 compact-h:pb-1 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="game-btn game-btn-red w-10 h-9 sm:w-12 sm:h-10 compact-h:w-9 compact-h:h-8 rounded-xl flex items-center justify-center shrink-0"
          aria-label="Indietro"
        >
          <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6 compact-h:w-4 compact-h:h-4 stroke-[3]" />
        </button>

        <h1 className="font-display text-lg sm:text-2xl compact-h:text-base font-extrabold uppercase tracking-wide text-stroke-md truncate">
          Battle Pass
        </h1>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="game-badge-dark rounded-full px-2.5 sm:px-3 py-1 flex items-center gap-1 font-mono-num text-xs font-extrabold">
            <Coins className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{profile.coins}</span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col justify-between px-safe px-3 sm:px-6 py-2.5 sm:py-3 compact-h:py-1.5 pb-safe compact-h:pb-1.5 gap-2.5 sm:gap-3 compact-h:gap-1.5 max-w-[1080px] w-full mx-auto">
        {/* Season Progress Banner */}
        <section className="shrink-0 game-panel rounded-2xl overflow-hidden">
          <div className="game-panel-header px-4 compact-h:px-3 py-2 compact-h:py-1 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-300 shrink-0" />
              <span className="font-display text-sm sm:text-base compact-h:text-xs font-extrabold uppercase tracking-wide text-stroke-sm">
                Stagione Gran Premio
              </span>
            </div>

            <div className="flex items-center gap-3 text-xs compact-h:text-[11px] font-mono-num font-extrabold">
              <span className="flex items-center gap-1 text-amber-300">
                <Trophy className="w-3.5 h-3.5" />
                {profile.wins} Trofei
              </span>
              <span className="text-sky-200/70">·</span>
              <span className="flex items-center gap-1 text-yellow-200">
                <Star className="w-3.5 h-3.5 fill-yellow-300 text-yellow-300" />
                Livello {profile.level}
              </span>
            </div>
          </div>

          <div className="p-3 sm:p-4 compact-h:px-3 compact-h:py-1.5 flex flex-col gap-2 compact-h:gap-1">
            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm compact-h:text-[11px] font-extrabold">
              <span className="text-sky-50 text-stroke-sm">
                Punti Pass:{' '}
                <span className="font-mono-num text-amber-300">{currentPoints}</span>
                <span className="text-sky-200/80 font-mono-num"> / {maxPoints}</span>
              </span>

              <span className="text-[11px] sm:text-xs compact-h:text-[10px] font-bold text-sky-100">
                {nextLocked
                  ? `Prossimo sblocco a ${nextLocked.pointsRequired} pt`
                  : 'Percorso completato!'}
              </span>
            </div>

            <div className="h-4 compact-h:h-3 w-full rounded-full bg-[#06133A] border-2 border-[#07153D] p-0.5 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 via-cyan-300 to-amber-300 transition-all duration-300 shadow-[inset_0_2px_0_rgba(255,255,255,0.45)]"
                style={{ width: `${Math.max(6, trackPct)}%` }}
              />
            </div>

            <p className="text-[11px] font-semibold text-sky-100/90 compact-h:hidden">
              Sali di livello per sbloccare auto, piloti, vernici, ruote, alettoni, scie turbo e casse di rarità crescente.
            </p>
          </div>
        </section>

        {error && (
          <div className="shrink-0 game-btn game-btn-red px-4 py-2 rounded-xl font-display text-xs font-extrabold text-center text-stroke-sm">
            {error}
          </div>
        )}

        {/* Horizontal Illustrated Reward Path */}
        <div className="flex-1 min-h-[160px] flex items-center">
          <div className="w-full overflow-x-auto no-scrollbar pb-2 compact-h:pb-1 pt-1">
            <div className="inline-flex items-stretch gap-3 sm:gap-4 compact-h:gap-2.5 px-1 min-w-full">
              {BATTLE_PASS_TIERS.map((tier, idx) => {
                const isUnlocked = TEST_UNLOCK_ALL || currentPoints >= tier.pointsRequired;
                const isClaimed = claimedSet.has(tier.tier);
                const canClaim = isUnlocked && !isClaimed;
                const rMeta = CAR_RARITY_META[tier.rarity];
                const presetEntry = tier.itemId ? getCosmeticCatalogEntry(tier.itemId) : undefined;

                return (
                  <div key={tier.tier} className="relative flex items-center shrink-0">
                    {idx > 0 && (
                      <div
                        className={`w-4 sm:w-6 h-2.5 -ml-3 sm:-ml-4 mr-0 border-y-2 border-[#07153D] ${
                          isUnlocked
                            ? 'bg-gradient-to-r from-sky-400 to-cyan-300'
                            : 'bg-[#06133A]/85'
                        }`}
                      />
                    )}

                    <article
                      className={`w-[156px] sm:w-[176px] compact-h:w-[138px] rounded-2xl border-[2.5px] border-[#07153D] overflow-hidden flex flex-col justify-between transition-transform ${
                        canClaim
                          ? 'bg-gradient-to-b from-amber-300 via-yellow-400 to-amber-500 shadow-[0_6px_0_#07153D] -translate-y-1'
                          : isClaimed
                            ? 'bg-gradient-to-b from-emerald-600/90 to-emerald-800/95 shadow-[0_4px_0_#07153D]'
                            : isUnlocked
                              ? 'bg-gradient-to-b from-sky-500 to-blue-700 shadow-[0_4px_0_#07153D]'
                              : 'bg-gradient-to-b from-[#122D7A]/90 to-[#06133A]/95 shadow-[0_4px_0_#07153D] opacity-90'
                      }`}
                    >
                      {/* Tier Header */}
                      <div className="bg-[#06133A] px-2.5 compact-h:px-2 py-1.5 compact-h:py-1 flex items-center justify-between border-b-2 border-[#07153D]">
                        <span className="font-display text-xs sm:text-sm compact-h:text-[11px] font-extrabold text-sky-300 text-stroke-sm">
                          Soglia {tier.tier}
                        </span>
                        <span className="font-mono-num text-[10px] compact-h:text-[9.5px] font-extrabold text-sky-100">
                          {tier.pointsRequired} pt
                        </span>
                      </div>

                      {/* Illustrated Reward Graphic */}
                      <div className="p-2 sm:p-2.5 compact-h:p-1.5 flex flex-col items-center justify-center text-center gap-1.5 compact-h:gap-1 flex-1">
                        <span
                          className="px-2 py-0.5 rounded-md font-display text-[8.5px] compact-h:text-[7.5px] font-extrabold uppercase tracking-wide"
                          style={{
                            backgroundColor: rMeta.bg,
                            color: rMeta.text,
                            border: `1.5px solid ${rMeta.border}`,
                          }}
                        >
                          {rMeta.label}
                        </span>

                        <div
                          className="relative w-16 h-16 sm:w-20 sm:h-20 compact-h:w-11 compact-h:h-11 rounded-2xl compact-h:rounded-xl border-[2.5px] border-[#07153D] flex items-center justify-center shadow-[inset_0_2px_0_rgba(255,255,255,0.3),0_3px_0_#07153D]"
                          style={{
                            background:
                              tier.rewardType === 'coins'
                                ? 'linear-gradient(135deg, #FDE047 0%, #F59E0B 55%, #0284C7 100%)'
                                : `linear-gradient(135deg, ${rMeta.bg} 0%, #0F172A 100%)`,
                            boxShadow: `0 0 12px ${rMeta.glow}, 0 3px 0 #07153D`,
                          }}
                        >
                          {tier.rewardType === 'coins' ? (
                            <Coins className="w-9 h-9 compact-h:w-6 compact-h:h-6 text-white drop-shadow-[0_2px_0_#07153D] stroke-[2.3]" />
                          ) : tier.rewardType === 'mystery_box' ? (
                            <div className="flex flex-col items-center">
                              <Gift className="w-9 h-9 compact-h:w-6 compact-h:h-6 text-amber-200 drop-shadow-[0_2px_0_#07153D] stroke-[2.3]" />
                              <span className="mt-0.5 font-display text-[8.5px] compact-h:text-[7px] font-extrabold uppercase bg-[#06133A] text-amber-300 px-1.5 rounded">
                                Sorpresa
                              </span>
                            </div>
                          ) : presetEntry?.category === 'car' ? (
                            <TierCarThumb
                              modelId={presetEntry.value as CarModelId}
                              accentColor={presetEntry.accentColor || '#38BDF8'}
                            />
                          ) : presetEntry?.category === 'animal' ? (
                            <TierAnimalThumb characterId={presetEntry.value} name={presetEntry.name} />
                          ) : presetEntry?.category === 'color' || presetEntry?.category === 'rim' ? (
                            <span
                              className="w-9 h-9 compact-h:w-6 compact-h:h-6 rounded-xl border-2 border-white shadow"
                              style={{ backgroundColor: presetEntry.accentColor || presetEntry.value }}
                            />
                          ) : (
                            <CategoryIcon
                              category={presetEntry?.category}
                              className="w-8 h-8 compact-h:w-5 compact-h:h-5 text-white drop-shadow-[0_2px_0_#07153D]"
                            />
                          )}

                          {!isUnlocked && (
                            <div className="absolute inset-0 rounded-[13px] compact-h:rounded-[9px] bg-black/52 flex items-center justify-center">
                              <Lock className="w-6 h-6 compact-h:w-4 compact-h:h-4 text-sky-100 drop-shadow-[0_2px_0_#07153D]" />
                            </div>
                          )}
                        </div>

                        <div>
                          <p className="font-display text-xs sm:text-sm compact-h:text-[11px] font-extrabold text-white text-stroke-sm leading-tight">
                            {tier.label}
                          </p>
                          <p className="text-[10px] font-bold text-sky-100/90 mt-0.5 compact-h:hidden">
                            {tier.rewardType === 'mystery_box'
                              ? 'Oggetto casuale garantito'
                              : tier.rewardType === 'cosmetic'
                                ? 'Ricompensa esclusiva'
                                : 'Monete per il garage'}
                          </p>
                        </div>
                      </div>

                      {/* Footer Action */}
                      <div className="px-2.5 compact-h:px-2 pb-2.5 compact-h:pb-1.5">
                        {isClaimed ? (
                          <div className="w-full py-2 compact-h:py-1 rounded-xl bg-[#06133A]/80 border-2 border-[#07153D] font-display text-xs compact-h:text-[11px] font-extrabold uppercase text-emerald-300 flex items-center justify-center gap-1">
                            <Check className="w-4 h-4 compact-h:w-3.5 compact-h:h-3.5 stroke-[3]" />
                            <span>Riscattato</span>
                          </div>
                        ) : canClaim ? (
                          <button
                            type="button"
                            disabled={claimingTier !== null}
                            onClick={() => void handleClaim(tier)}
                            className="game-btn game-btn-yellow w-full py-2 compact-h:py-1 rounded-xl font-display text-xs sm:text-sm compact-h:text-[11px] font-extrabold uppercase text-stroke-sm disabled:opacity-60"
                          >
                            {claimingTier === tier.tier ? 'Attendi...' : 'Riscatta!'}
                          </button>
                        ) : (
                          <div className="w-full py-2 compact-h:py-1 rounded-xl bg-[#06133A]/75 border-2 border-[#07153D] font-display text-[11px] compact-h:text-[10px] font-extrabold uppercase text-sky-200/80 flex items-center justify-center gap-1">
                            <Lock className="w-3.5 h-3.5 compact-h:w-3 compact-h:h-3" />
                            <span>{Math.max(0, tier.pointsRequired - currentPoints)} pt</span>
                          </div>
                        )}
                      </div>
                    </article>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Animated Loot Box & Reward Reveal Modal */}
      {rewardModal && (
        <div className="fixed inset-0 z-50 bg-black/82 flex items-center justify-center p-4">
          <div
            className="w-full max-w-[380px] game-panel rounded-2xl overflow-hidden text-center"
            style={{ boxShadow: `0 0 36px ${modalRarityMeta.glow}, 0 6px 0 #07153D` }}
          >
            <div className="game-panel-header px-4 py-2.5 flex items-center justify-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-300" />
              <h2 className="font-display text-lg font-extrabold uppercase text-stroke-sm">
                Cassa Soglia {rewardModal.tier}
              </h2>
            </div>

            <div className="p-5 space-y-4">
              {claimStage !== 'revealed' ? (
                <>
                  <div className="flex flex-col items-center gap-1">
                    <span
                      className="px-2.5 py-0.5 rounded-lg font-display text-[10px] font-extrabold uppercase tracking-wider"
                      style={{
                        backgroundColor: modalRarityMeta.bg,
                        color: modalRarityMeta.text,
                        border: `1.5px solid ${modalRarityMeta.border}`,
                      }}
                    >
                      Rarità {modalRarityMeta.label}
                    </span>

                    <BattlePassBox3D
                      rarity={rewardModal.rarity}
                      stage={claimStage}
                      onOpenClick={handleTriggerOpenBox}
                    />
                  </div>

                  <p className="font-display text-sm font-extrabold text-amber-200 uppercase tracking-wide text-stroke-sm">
                    {claimStage === 'shaking'
                      ? 'Apertura in corso...'
                      : 'Tocca la cassa 3D per aprirla!'}
                  </p>
                </>
              ) : unlockedEntry ? (
                <>
                  <span
                    className="inline-block px-3 py-0.5 rounded-lg font-display text-[10px] font-extrabold uppercase tracking-wider"
                    style={{
                      backgroundColor: modalRarityMeta.bg,
                      color: modalRarityMeta.text,
                      border: `1.5px solid ${modalRarityMeta.border}`,
                    }}
                  >
                    {modalRarityMeta.label}
                  </span>

                  <div
                    className="w-28 h-28 mx-auto rounded-2xl border-[3px] border-[#07153D] flex flex-col items-center justify-center shadow-[0_5px_0_#07153D] p-2"
                    style={{
                      background: `radial-gradient(circle, ${modalRarityMeta.border}44 0%, ${modalRarityMeta.bg} 100%)`,
                      boxShadow: `0 0 24px ${modalRarityMeta.glow}, 0 5px 0 #07153D`,
                    }}
                  >
                    {unlockedEntry.category === 'car' ? (
                      <TierCarThumb
                        modelId={unlockedEntry.value as CarModelId}
                        accentColor={unlockedEntry.accentColor || '#38BDF8'}
                      />
                    ) : unlockedEntry.category === 'animal' ? (
                      <TierAnimalThumb characterId={unlockedEntry.value} name={unlockedEntry.name} />
                    ) : unlockedEntry.category === 'color' || unlockedEntry.category === 'rim' ? (
                      <span
                        className="w-14 h-14 rounded-2xl border-[3px] border-white shadow-lg"
                        style={{ backgroundColor: unlockedEntry.accentColor || unlockedEntry.value }}
                      />
                    ) : (
                      <CategoryIcon category={unlockedEntry.category} className="w-14 h-14 text-white drop-shadow" />
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-extrabold uppercase text-amber-200">
                      {CATEGORY_LABEL_IT[unlockedEntry.category]}
                    </p>
                    <h3 className="font-display text-2xl font-extrabold text-white text-stroke-md mt-0.5">
                      {unlockedEntry.name}
                    </h3>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (onEquipItem) {
                          await onEquipItem(unlockedEntry.id);
                        } else if (unlockedEntry.category === 'animal' && onEquipSkin) {
                          await onEquipSkin(unlockedEntry.value);
                        }
                        setRewardModal(null);
                      }}
                      className="game-btn game-btn-green flex-1 py-2.5 rounded-xl font-display text-sm font-extrabold uppercase text-stroke-sm"
                    >
                      Equipaggia Subito
                    </button>
                    <button
                      type="button"
                      onClick={() => setRewardModal(null)}
                      className="game-btn game-btn-yellow flex-1 py-2.5 rounded-xl font-display text-sm font-extrabold uppercase text-stroke-sm"
                    >
                      OK
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-24 h-24 mx-auto rounded-2xl border-[3px] border-[#07153D] bg-gradient-to-br from-yellow-300 to-sky-500 flex items-center justify-center shadow-[0_5px_0_#07153D]">
                    <Coins className="w-12 h-12 text-white drop-shadow-[0_2px_0_#07153D]" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold uppercase text-amber-200">
                      Monete Ottenute
                    </p>
                    <h3 className="font-display text-3xl font-extrabold text-amber-300 text-stroke-md mt-0.5">
                      +{rewardModal.coinsGranted}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRewardModal(null)}
                    className="game-btn game-btn-yellow w-full py-2.5 rounded-xl font-display text-base font-extrabold uppercase text-stroke-sm"
                  >
                    Fantastico!
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const BattlePassScreen = React.memo(BattlePassScreenInner);
