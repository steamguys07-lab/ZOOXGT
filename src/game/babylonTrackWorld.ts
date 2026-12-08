import type { Scene, ShadowGenerator, Vector3 } from '@babylonjs/core';
import { CIRCUIT_TRACK_ID } from '../shared/trackMap.ts';
import type {
  CarChaosMatchState,
  CircuitTimeOfDay,
  CircuitWeather,
  GraphicsQuality,
} from '../shared/types.ts';
import { BabylonCandyWorldBuilder } from './babylonCandyWorld.ts';
import { BabylonCircuitWorldBuilder } from './babylonCircuitWorld.ts';
import { BabylonRallyWorldBuilder } from './babylonRallyWorld.ts';

export class BabylonTrackWorldBuilder {
  private circuitBuilder = new BabylonCircuitWorldBuilder();
  private candyBuilder = new BabylonCandyWorldBuilder();
  private rallyBuilder = new BabylonRallyWorldBuilder();
  private activeKind: 'circuit' | 'candy' | 'rally' = 'circuit';

  public async buildCircuitWorldAsync(
    scene: Scene,
    quality: GraphicsQuality,
    isSoftwareGl: boolean,
    shadowGen?: ShadowGenerator | null,
    envOptions?: {
      weather?: CircuitWeather;
      timeOfDay?: CircuitTimeOfDay;
      budgetMs?: number;
      isCancelled?: () => boolean;
      onProgress?: (pct: number) => void;
    },
  ): Promise<void> {
    this.dispose(scene);
    this.activeKind =
      CIRCUIT_TRACK_ID === 'rally'
        ? 'rally'
        : CIRCUIT_TRACK_ID === 'candy'
          ? 'candy'
          : 'circuit';
    if (this.activeKind === 'rally') {
      await this.rallyBuilder.buildCircuitWorldAsync(
        scene,
        quality,
        isSoftwareGl,
        shadowGen,
        envOptions,
      );
      return;
    }
    if (this.activeKind === 'candy') {
      await this.candyBuilder.buildCircuitWorldAsync(
        scene,
        quality,
        isSoftwareGl,
        shadowGen,
        envOptions,
      );
      return;
    }
    await this.circuitBuilder.buildCircuitWorldAsync(
      scene,
      quality,
      isSoftwareGl,
      shadowGen,
      envOptions,
    );
  }

  public async prebuildPowerupPoolAsync(
    itemBoxes: CarChaosMatchState['itemBoxes'],
    isCancelled?: () => boolean,
  ): Promise<void> {
    if (this.activeKind === 'rally') {
      await this.rallyBuilder.prebuildPowerupPoolAsync(itemBoxes, isCancelled);
      return;
    }
    if (this.activeKind === 'candy') {
      await this.candyBuilder.prebuildPowerupPoolAsync(itemBoxes, isCancelled);
      return;
    }
    await this.circuitBuilder.prebuildPowerupPoolAsync(itemBoxes, isCancelled);
  }

  public updateDynamicCircuitState(
    carChaos: CarChaosMatchState | undefined,
    elapsed: number,
    countdownSec = 0,
    cameraPos?: Vector3,
  ): void {
    if (this.activeKind === 'rally') {
      this.rallyBuilder.updateDynamicCircuitState(carChaos, elapsed, countdownSec, cameraPos);
      return;
    }
    if (this.activeKind === 'candy') {
      this.candyBuilder.updateDynamicCircuitState(carChaos, elapsed, countdownSec, cameraPos);
      return;
    }
    this.circuitBuilder.updateDynamicCircuitState(carChaos, elapsed, countdownSec, cameraPos);
  }

  public triggerFinishCelebration(rank = 1): void {
    if (this.activeKind === 'rally') {
      this.rallyBuilder.triggerFinishCelebration(rank);
      return;
    }
    if (this.activeKind === 'candy') {
      this.candyBuilder.triggerFinishCelebration(rank);
      return;
    }
    this.circuitBuilder.triggerFinishCelebration(rank);
  }

  public dispose(scene?: Scene): void {
    this.circuitBuilder.dispose(scene);
    this.candyBuilder.dispose(scene);
    this.rallyBuilder.dispose(scene);
  }
}
