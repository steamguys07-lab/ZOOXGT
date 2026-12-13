import type { CarPowerupKind, Vec3 } from './types.ts';

export interface TrackControlNode {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
}

export interface TrackSample {
  idx: number;
  s: number; // cumulative arc distance in meters
  t: number; // normalized [0, 1) around main lap (mapped monotonically on branch)
  pos: Vec3;
  dir: Vec3; // unit forward tangent along track
  right: Vec3; // unit right normal in XZ plane
  halfWidth: number;
  slopeY: number; // vertical derivative dy/ds
}

export interface TrackBoostPad {
  id: string;
  pos: Vec3;
  yaw: number;
  slopeY: number;
  radius: number;
}

export interface TrackRampDef {
  id: string;
  pos: Vec3;
  yaw: number;
  slopeY: number;
  width: number;
  length: number;
  launchVelY: number;
  boostSpeed: number;
}

export interface TrackObstacleProp {
  id: string;
  kind: 'bumper_pillar' | 'crate_pile' | 'cone_cluster' | 'rock_boulder';
  pos: Vec3;
  radius: number;
  moveAxis?: 'x' | 'z';
  moveRange?: number;
  moveSpeed?: number;
  phase?: number;
  color: string;
}

export interface CircuitItemBoxDef {
  id: string;
  defaultKind: CarPowerupKind;
  pos: Vec3;
}

export interface CircuitMudZone {
  id: string;
  onAlt: boolean;
  startIdx: number;
  endIdx: number;
  minLatRatio: number; // -1..1 normalized across halfWidth
  maxLatRatio: number;
}


// ============================================================================
// RALLY — MOUNTAIN DESCENT (point-to-point stage, ~7.5 km, ~520 m of continuous descent)
// Nodes 0..349  = the special stage (summit start -> valley finish).
// Nodes 350..453 = hidden service link that only closes the loop for the engine; it is never
//                rendered and never driven (the race ends when the finish line is crossed once).
// ============================================================================
const MAIN_LOOP_CONTROLS: TrackControlNode[] = [
  { x: 0, y: 542.54, z: -1000, halfWidth: 8.0 },
  { x: 0.0, y: 541.24, z: -967.5, halfWidth: 8.0 },
  { x: 0.0, y: 539.94, z: -935.0, halfWidth: 8.0 },
  { x: 0.0, y: 538.64, z: -902.5, halfWidth: 8.0 },
  { x: 0.0, y: 537.34, z: -870.0, halfWidth: 8.0 },
  { x: 2.4, y: 536.61, z: -851.9, halfWidth: 8.0 },
  { x: 9.4, y: 535.88, z: -835.0, halfWidth: 8.0 },
  { x: 20.5, y: 535.15, z: -820.5, halfWidth: 8.0 },
  { x: 35.0, y: 534.42, z: -809.4, halfWidth: 8.0 },
  { x: 51.9, y: 533.69, z: -802.4, halfWidth: 8.0 },
  { x: 70.0, y: 532.95, z: -800.0, halfWidth: 8.0 },
  { x: 93.3, y: 532.02, z: -800.0, halfWidth: 8.2 },
  { x: 116.7, y: 531.09, z: -800.0, halfWidth: 8.2 },
  { x: 140.0, y: 530.15, z: -800.0, halfWidth: 8.2 },
  { x: 172.5, y: 528.85, z: -800.0, halfWidth: 8.2 },
  { x: 205.0, y: 527.55, z: -800.0, halfWidth: 8.2 },
  { x: 221.0, y: 526.91, z: -800.6, halfWidth: 8.2 },
  { x: 237.0, y: 526.27, z: -802.2, halfWidth: 8.2 },
  { x: 252.8, y: 525.63, z: -805.0, halfWidth: 8.2 },
  { x: 268.4, y: 524.99, z: -808.9, halfWidth: 8.2 },
  { x: 293.4, y: 523.95, z: -816.1, halfWidth: 8.2 },
  { x: 318.4, y: 522.91, z: -823.2, halfWidth: 8.2 },
  { x: 336.2, y: 522.17, z: -827.6, halfWidth: 8.2 },
  { x: 354.3, y: 521.44, z: -830.5, halfWidth: 8.2 },
  { x: 372.6, y: 520.7, z: -832.0, halfWidth: 8.2 },
  { x: 391.0, y: 519.97, z: -832.0, halfWidth: 8.2 },
  { x: 409.2, y: 519.24, z: -830.5, halfWidth: 8.2 },
  { x: 427.4, y: 518.5, z: -827.6, halfWidth: 8.2 },
  { x: 445.2, y: 517.77, z: -823.2, halfWidth: 8.2 },
  { x: 470.2, y: 516.73, z: -816.1, halfWidth: 8.2 },
  { x: 495.2, y: 515.69, z: -808.9, halfWidth: 8.2 },
  { x: 510.7, y: 515.05, z: -805.0, halfWidth: 8.2 },
  { x: 526.5, y: 514.4, z: -802.2, halfWidth: 8.2 },
  { x: 542.5, y: 513.76, z: -800.6, halfWidth: 8.2 },
  { x: 558.6, y: 513.12, z: -800.0, halfWidth: 8.2 },
  { x: 578.1, y: 512.34, z: -800.0, halfWidth: 8.2 },
  { x: 597.6, y: 511.56, z: -800.0, halfWidth: 8.2 },
  { x: 627.6, y: 510.36, z: -800.0, halfWidth: 8.2 },
  { x: 645.7, y: 509.63, z: -797.6, halfWidth: 8.2 },
  { x: 662.6, y: 508.9, z: -790.6, halfWidth: 8.2 },
  { x: 677.1, y: 508.17, z: -779.5, halfWidth: 8.2 },
  { x: 688.2, y: 507.44, z: -765.0, halfWidth: 8.2 },
  { x: 695.2, y: 506.71, z: -748.1, halfWidth: 8.2 },
  { x: 697.6, y: 505.97, z: -730.0, halfWidth: 8.2 },
  { x: 695.2, y: 505.24, z: -711.9, halfWidth: 8.2 },
  { x: 688.2, y: 504.51, z: -695.0, halfWidth: 8.2 },
  { x: 677.1, y: 503.78, z: -680.5, halfWidth: 8.2 },
  { x: 662.6, y: 503.05, z: -669.4, halfWidth: 8.2 },
  { x: 645.7, y: 502.32, z: -662.4, halfWidth: 8.2 },
  { x: 627.6, y: 501.59, z: -660.0, halfWidth: 8.2 },
  { x: 597.6, y: 500.09, z: -660.0, halfWidth: 8.2 },
  { x: 567.6, y: 498.59, z: -660.0, halfWidth: 8.2 },
  { x: 540.1, y: 497.21, z: -660.0, halfWidth: 8.2 },
  { x: 512.6, y: 495.84, z: -660.0, halfWidth: 8.2 },
  { x: 495.1, y: 494.97, z: -659.5, halfWidth: 8.2 },
  { x: 477.7, y: 494.09, z: -658.0, halfWidth: 8.2 },
  { x: 460.5, y: 493.22, z: -655.4, halfWidth: 8.2 },
  { x: 438.8, y: 492.12, z: -651.6, halfWidth: 8.2 },
  { x: 417.1, y: 491.02, z: -647.8, halfWidth: 8.2 },
  { x: 399.9, y: 490.15, z: -645.3, halfWidth: 8.2 },
  { x: 382.5, y: 489.28, z: -643.8, halfWidth: 8.2 },
  { x: 365.0, y: 488.4, z: -643.2, halfWidth: 8.2 },
  { x: 347.6, y: 487.53, z: -643.8, halfWidth: 8.2 },
  { x: 330.2, y: 486.66, z: -645.3, halfWidth: 8.2 },
  { x: 312.9, y: 485.79, z: -647.8, halfWidth: 8.2 },
  { x: 291.3, y: 484.69, z: -651.6, halfWidth: 8.2 },
  { x: 269.6, y: 483.59, z: -655.4, halfWidth: 8.2 },
  { x: 252.3, y: 482.71, z: -658.0, halfWidth: 8.2 },
  { x: 235.0, y: 481.84, z: -659.5, halfWidth: 8.2 },
  { x: 217.5, y: 480.97, z: -660.0, halfWidth: 8.2 },
  { x: 184.5, y: 479.32, z: -660.0, halfWidth: 8.2 },
  { x: 164.5, y: 478.32, z: -660.0, halfWidth: 8.2 },
  { x: 147.2, y: 476.63, z: -656.0, halfWidth: 6.4 },
  { x: 133.2, y: 474.94, z: -644.9, halfWidth: 6.4 },
  { x: 125.5, y: 473.24, z: -628.9, halfWidth: 6.4 },
  { x: 125.5, y: 471.55, z: -611.1, halfWidth: 6.4 },
  { x: 133.2, y: 469.86, z: -595.1, halfWidth: 6.4 },
  { x: 147.2, y: 468.17, z: -584.0, halfWidth: 6.4 },
  { x: 164.5, y: 466.48, z: -580.0, halfWidth: 6.4 },
  { x: 194.5, y: 463.63, z: -580.0, halfWidth: 6.4 },
  { x: 224.5, y: 460.78, z: -580.0, halfWidth: 6.4 },
  { x: 254.5, y: 457.93, z: -580.0, halfWidth: 6.4 },
  { x: 284.5, y: 455.08, z: -580.0, halfWidth: 6.4 },
  { x: 314.5, y: 452.23, z: -580.0, halfWidth: 6.4 },
  { x: 344.5, y: 449.38, z: -580.0, halfWidth: 6.4 },
  { x: 374.5, y: 446.53, z: -580.0, halfWidth: 6.4 },
  { x: 391.6, y: 444.83, z: -574.5, halfWidth: 6.4 },
  { x: 402.1, y: 443.12, z: -560.0, halfWidth: 6.4 },
  { x: 402.1, y: 441.42, z: -542.0, halfWidth: 6.4 },
  { x: 391.6, y: 439.72, z: -527.5, halfWidth: 6.4 },
  { x: 374.5, y: 438.02, z: -522.0, halfWidth: 6.4 },
  { x: 342.0, y: 434.93, z: -522.0, halfWidth: 6.4 },
  { x: 309.5, y: 431.84, z: -522.0, halfWidth: 6.4 },
  { x: 277.0, y: 428.75, z: -522.0, halfWidth: 6.4 },
  { x: 244.5, y: 425.67, z: -522.0, halfWidth: 6.4 },
  { x: 212.0, y: 422.58, z: -522.0, halfWidth: 6.4 },
  { x: 179.5, y: 419.49, z: -522.0, halfWidth: 6.4 },
  { x: 147.0, y: 416.4, z: -522.0, halfWidth: 6.4 },
  { x: 114.5, y: 413.32, z: -522.0, halfWidth: 6.4 },
  { x: 98.5, y: 411.74, z: -517.7, halfWidth: 6.4 },
  { x: 86.8, y: 410.17, z: -506.0, halfWidth: 6.4 },
  { x: 82.5, y: 408.6, z: -490.0, halfWidth: 6.4 },
  { x: 86.8, y: 407.02, z: -474.0, halfWidth: 6.4 },
  { x: 98.5, y: 405.45, z: -462.3, halfWidth: 6.4 },
  { x: 114.5, y: 403.88, z: -458.0, halfWidth: 6.4 },
  { x: 148.5, y: 400.65, z: -458.0, halfWidth: 6.4 },
  { x: 182.5, y: 397.42, z: -458.0, halfWidth: 6.4 },
  { x: 216.5, y: 394.19, z: -458.0, halfWidth: 6.4 },
  { x: 250.5, y: 390.96, z: -458.0, halfWidth: 6.4 },
  { x: 284.5, y: 387.73, z: -458.0, halfWidth: 6.4 },
  { x: 302.2, y: 385.96, z: -452.3, halfWidth: 6.4 },
  { x: 313.0, y: 384.2, z: -437.3, halfWidth: 6.4 },
  { x: 313.0, y: 382.44, z: -418.7, halfWidth: 6.4 },
  { x: 302.2, y: 380.68, z: -403.7, halfWidth: 6.4 },
  { x: 284.5, y: 378.92, z: -398.0, halfWidth: 6.4 },
  { x: 251.7, y: 375.8, z: -398.0, halfWidth: 6.4 },
  { x: 218.8, y: 372.68, z: -398.0, halfWidth: 6.4 },
  { x: 185.9, y: 369.55, z: -398.0, halfWidth: 6.4 },
  { x: 153.1, y: 366.43, z: -398.0, halfWidth: 6.4 },
  { x: 120.2, y: 363.31, z: -398.0, halfWidth: 6.4 },
  { x: 87.4, y: 360.19, z: -398.0, halfWidth: 6.4 },
  { x: 54.5, y: 357.07, z: -398.0, halfWidth: 6.4 },
  { x: 38.1, y: 355.42, z: -392.7, halfWidth: 6.4 },
  { x: 27.9, y: 353.78, z: -378.7, halfWidth: 6.4 },
  { x: 27.9, y: 352.14, z: -361.3, halfWidth: 6.4 },
  { x: 38.1, y: 350.49, z: -347.3, halfWidth: 6.4 },
  { x: 54.5, y: 348.85, z: -342.0, halfWidth: 6.4 },
  { x: 84.5, y: 346.0, z: -342.0, halfWidth: 6.4 },
  { x: 114.5, y: 343.15, z: -342.0, halfWidth: 6.4 },
  { x: 144.5, y: 340.3, z: -342.0, halfWidth: 6.4 },
  { x: 174.5, y: 337.45, z: -342.0, halfWidth: 6.4 },
  { x: 204.5, y: 334.6, z: -342.0, halfWidth: 6.4 },
  { x: 221.0, y: 332.98, z: -337.6, halfWidth: 6.4 },
  { x: 233.1, y: 331.35, z: -325.5, halfWidth: 6.4 },
  { x: 237.5, y: 329.73, z: -309.0, halfWidth: 6.4 },
  { x: 233.1, y: 328.11, z: -292.5, halfWidth: 6.4 },
  { x: 221.0, y: 326.48, z: -280.4, halfWidth: 6.4 },
  { x: 204.5, y: 324.86, z: -276.0, halfWidth: 6.4 },
  { x: 171.2, y: 321.69, z: -276.0, halfWidth: 6.4 },
  { x: 137.9, y: 318.53, z: -276.0, halfWidth: 6.4 },
  { x: 104.5, y: 315.36, z: -276.0, halfWidth: 6.4 },
  { x: 71.2, y: 312.19, z: -276.0, halfWidth: 6.4 },
  { x: 37.9, y: 309.03, z: -276.0, halfWidth: 6.4 },
  { x: 4.5, y: 305.86, z: -276.0, halfWidth: 6.4 },
  { x: -10.0, y: 305.12, z: -273.0, halfWidth: 6.8 },
  { x: -22.0, y: 304.38, z: -264.3, halfWidth: 6.8 },
  { x: -29.6, y: 303.64, z: -251.6, halfWidth: 6.8 },
  { x: -31.3, y: 302.9, z: -236.9, halfWidth: 6.8 },
  { x: -28.7, y: 301.4, z: -207.0, halfWidth: 6.8 },
  { x: -26.1, y: 299.9, z: -177.1, halfWidth: 6.8 },
  { x: -23.5, y: 298.4, z: -147.2, halfWidth: 6.8 },
  { x: -20.9, y: 296.9, z: -117.3, halfWidth: 6.8 },
  { x: -20.4, y: 296.46, z: -104.8, halfWidth: 6.6 },
  { x: -21.3, y: 296.02, z: -92.2, halfWidth: 6.6 },
  { x: -25.4, y: 294.85, z: -59.2, halfWidth: 6.6 },
  { x: -29.5, y: 293.69, z: -26.1, halfWidth: 6.6 },
  { x: -33.5, y: 292.52, z: 7.0, halfWidth: 6.6 },
  { x: -34.4, y: 292.08, z: 19.5, halfWidth: 6.6 },
  { x: -34.0, y: 291.64, z: 32.1, halfWidth: 6.6 },
  { x: -31.3, y: 289.84, z: 62.0, halfWidth: 7.0 },
  { x: -28.7, y: 288.04, z: 91.9, halfWidth: 7.0 },
  { x: -24.7, y: 287.03, z: 108.2, halfWidth: 7.0 },
  { x: -15.9, y: 286.02, z: 122.6, halfWidth: 7.0 },
  { x: -3.2, y: 285.01, z: 133.6, halfWidth: 7.0 },
  { x: 12.2, y: 284.0, z: 140.3, halfWidth: 7.0 },
  { x: 28.9, y: 282.99, z: 142.0, halfWidth: 7.0 },
  { x: 53.9, y: 281.49, z: 140.7, halfWidth: 7.0 },
  { x: 78.9, y: 279.99, z: 139.4, halfWidth: 7.0 },
  { x: 112.2, y: 278.16, z: 137.6, halfWidth: 7.0 },
  { x: 145.5, y: 276.32, z: 135.9, halfWidth: 7.0 },
  { x: 178.7, y: 274.49, z: 134.2, halfWidth: 7.0 },
  { x: 212.0, y: 272.66, z: 132.4, halfWidth: 7.0 },
  { x: 245.3, y: 270.82, z: 130.7, halfWidth: 7.0 },
  { x: 278.6, y: 268.99, z: 128.9, halfWidth: 7.0 },
  { x: 298.6, y: 267.89, z: 127.9, halfWidth: 7.0 },
  { x: 318.6, y: 266.79, z: 126.8, halfWidth: 7.0 },
  { x: 336.4, y: 265.81, z: 127.9, halfWidth: 7.0 },
  { x: 353.6, y: 264.82, z: 132.9, halfWidth: 7.0 },
  { x: 369.3, y: 263.84, z: 141.6, halfWidth: 7.0 },
  { x: 382.6, y: 262.85, z: 153.6, halfWidth: 7.0 },
  { x: 392.9, y: 261.86, z: 168.3, halfWidth: 7.0 },
  { x: 399.7, y: 260.88, z: 184.9, halfWidth: 7.0 },
  { x: 402.6, y: 259.89, z: 202.5, halfWidth: 7.0 },
  { x: 401.6, y: 258.91, z: 220.4, halfWidth: 7.0 },
  { x: 396.5, y: 257.92, z: 237.6, halfWidth: 7.0 },
  { x: 387.8, y: 256.94, z: 253.3, halfWidth: 7.0 },
  { x: 375.8, y: 255.95, z: 266.6, halfWidth: 7.0 },
  { x: 361.2, y: 254.97, z: 276.9, halfWidth: 7.0 },
  { x: 344.6, y: 253.98, z: 283.7, halfWidth: 7.0 },
  { x: 326.9, y: 253.0, z: 286.6, halfWidth: 7.0 },
  { x: 307.0, y: 251.3, z: 287.7, halfWidth: 6.2 },
  { x: 287.0, y: 249.6, z: 288.7, halfWidth: 6.2 },
  { x: 275.9, y: 248.65, z: 287.7, halfWidth: 6.2 },
  { x: 265.5, y: 247.7, z: 283.7, halfWidth: 6.2 },
  { x: 248.0, y: 246.0, z: 274.0, halfWidth: 6.2 },
  { x: 230.5, y: 244.3, z: 264.3, halfWidth: 6.2 },
  { x: 217.0, y: 243.1, z: 260.2, halfWidth: 6.2 },
  { x: 203.0, y: 241.9, z: 261.9, halfWidth: 6.2 },
  { x: 184.0, y: 240.2, z: 268.4, halfWidth: 6.2 },
  { x: 165.1, y: 238.5, z: 275.0, halfWidth: 6.2 },
  { x: 151.7, y: 237.35, z: 276.4, halfWidth: 6.2 },
  { x: 139.0, y: 236.21, z: 271.8, halfWidth: 6.2 },
  { x: 122.3, y: 234.51, z: 260.9, halfWidth: 6.2 },
  { x: 105.5, y: 232.81, z: 250.0, halfWidth: 6.2 },
  { x: 90.3, y: 231.44, z: 244.9, halfWidth: 6.2 },
  { x: 74.5, y: 230.08, z: 247.8, halfWidth: 6.2 },
  { x: 56.4, y: 228.38, z: 256.3, halfWidth: 6.2 },
  { x: 38.3, y: 226.68, z: 264.7, halfWidth: 6.2 },
  { x: 24.3, y: 225.46, z: 268.1, halfWidth: 6.2 },
  { x: 10.2, y: 224.24, z: 265.7, halfWidth: 6.2 },
  { x: -8.5, y: 222.54, z: 258.5, halfWidth: 6.2 },
  { x: -27.2, y: 220.84, z: 251.4, halfWidth: 6.2 },
  { x: -40.8, y: 219.66, z: 248.7, halfWidth: 6.2 },
  { x: -54.5, y: 218.48, z: 250.9, halfWidth: 6.2 },
  { x: -82.9, y: 215.93, z: 260.6, halfWidth: 6.2 },
  { x: -95.7, y: 214.8, z: 264.3, halfWidth: 6.2 },
  { x: -108.7, y: 213.68, z: 266.5, halfWidth: 6.2 },
  { x: -122.0, y: 212.55, z: 267.2, halfWidth: 6.2 },
  { x: -140.7, y: 210.95, z: 269.2, halfWidth: 6.2 },
  { x: -158.6, y: 209.35, z: 275.0, halfWidth: 6.2 },
  { x: -174.9, y: 207.75, z: 284.4, halfWidth: 6.2 },
  { x: -188.9, y: 206.15, z: 297.0, halfWidth: 6.2 },
  { x: -199.9, y: 204.55, z: 312.2, halfWidth: 6.2 },
  { x: -207.6, y: 202.95, z: 329.4, halfWidth: 6.2 },
  { x: -211.5, y: 201.35, z: 347.8, halfWidth: 6.2 },
  { x: -211.5, y: 199.76, z: 366.6, halfWidth: 6.2 },
  { x: -207.6, y: 198.16, z: 385.0, halfWidth: 6.2 },
  { x: -199.9, y: 196.56, z: 402.2, halfWidth: 6.2 },
  { x: -188.9, y: 194.96, z: 417.4, halfWidth: 6.2 },
  { x: -174.9, y: 193.36, z: 430.0, halfWidth: 6.2 },
  { x: -158.6, y: 191.76, z: 439.4, halfWidth: 6.2 },
  { x: -140.7, y: 190.16, z: 445.2, halfWidth: 6.2 },
  { x: -122.0, y: 188.56, z: 447.2, halfWidth: 6.2 },
  { x: -92.0, y: 186.82, z: 447.2, halfWidth: 7.8 },
  { x: -62.0, y: 185.08, z: 447.2, halfWidth: 7.8 },
  { x: -32.0, y: 183.34, z: 447.2, halfWidth: 7.8 },
  { x: -2.0, y: 181.6, z: 447.2, halfWidth: 7.8 },
  { x: 16.2, y: 180.55, z: 446.4, halfWidth: 7.8 },
  { x: 34.1, y: 179.5, z: 443.9, halfWidth: 7.8 },
  { x: 51.8, y: 178.44, z: 439.8, halfWidth: 7.8 },
  { x: 69.0, y: 177.39, z: 434.1, halfWidth: 7.8 },
  { x: 85.7, y: 176.34, z: 426.9, halfWidth: 7.8 },
  { x: 112.7, y: 174.6, z: 413.8, halfWidth: 7.8 },
  { x: 139.6, y: 172.86, z: 400.6, halfWidth: 7.8 },
  { x: 166.6, y: 171.12, z: 387.5, halfWidth: 7.8 },
  { x: 193.6, y: 169.38, z: 374.3, halfWidth: 7.8 },
  { x: 209.8, y: 168.35, z: 367.1, halfWidth: 7.8 },
  { x: 226.6, y: 167.31, z: 361.2, halfWidth: 7.8 },
  { x: 243.8, y: 166.28, z: 356.4, halfWidth: 7.8 },
  { x: 261.2, y: 165.25, z: 353.0, halfWidth: 7.8 },
  { x: 278.9, y: 164.22, z: 350.9, halfWidth: 7.8 },
  { x: 296.7, y: 163.18, z: 350.1, halfWidth: 7.8 },
  { x: 314.5, y: 162.15, z: 350.6, halfWidth: 7.8 },
  { x: 332.2, y: 161.12, z: 352.4, halfWidth: 7.8 },
  { x: 361.9, y: 159.38, z: 356.6, halfWidth: 7.8 },
  { x: 391.6, y: 157.64, z: 360.7, halfWidth: 7.8 },
  { x: 421.3, y: 155.9, z: 364.9, halfWidth: 7.8 },
  { x: 451.0, y: 154.16, z: 369.1, halfWidth: 7.8 },
  { x: 467.0, y: 153.22, z: 370.7, halfWidth: 7.8 },
  { x: 483.2, y: 152.29, z: 371.1, halfWidth: 7.8 },
  { x: 499.3, y: 151.35, z: 370.3, halfWidth: 7.8 },
  { x: 515.2, y: 150.42, z: 368.2, halfWidth: 7.8 },
  { x: 531.0, y: 149.48, z: 364.9, halfWidth: 7.8 },
  { x: 549.0, y: 148.42, z: 361.6, halfWidth: 7.8 },
  { x: 567.3, y: 147.36, z: 360.4, halfWidth: 7.8 },
  { x: 597.3, y: 145.62, z: 360.4, halfWidth: 7.8 },
  { x: 627.3, y: 143.88, z: 360.4, halfWidth: 7.8 },
  { x: 645.6, y: 142.82, z: 362.0, halfWidth: 7.8 },
  { x: 663.2, y: 141.76, z: 366.8, halfWidth: 7.8 },
  { x: 679.8, y: 140.7, z: 374.5, halfWidth: 7.8 },
  { x: 694.8, y: 139.63, z: 385.0, halfWidth: 7.8 },
  { x: 707.8, y: 138.57, z: 397.9, halfWidth: 7.8 },
  { x: 718.3, y: 137.51, z: 412.9, halfWidth: 7.8 },
  { x: 726.0, y: 136.45, z: 429.5, halfWidth: 7.8 },
  { x: 730.7, y: 135.39, z: 447.2, halfWidth: 7.8 },
  { x: 732.3, y: 134.33, z: 465.4, halfWidth: 7.8 },
  { x: 730.7, y: 133.26, z: 483.7, halfWidth: 7.8 },
  { x: 726.0, y: 132.2, z: 501.3, halfWidth: 7.8 },
  { x: 718.3, y: 131.14, z: 517.9, halfWidth: 7.8 },
  { x: 707.8, y: 130.08, z: 532.9, halfWidth: 7.8 },
  { x: 694.8, y: 129.02, z: 545.9, halfWidth: 7.8 },
  { x: 679.8, y: 127.96, z: 556.4, halfWidth: 7.8 },
  { x: 663.2, y: 126.89, z: 564.1, halfWidth: 7.8 },
  { x: 645.6, y: 125.83, z: 568.8, halfWidth: 7.8 },
  { x: 627.3, y: 124.77, z: 570.4, halfWidth: 7.8 },
  { x: 597.3, y: 122.67, z: 570.4, halfWidth: 6.8 },
  { x: 567.3, y: 120.57, z: 570.4, halfWidth: 6.8 },
  { x: 537.3, y: 118.47, z: 570.4, halfWidth: 6.8 },
  { x: 507.3, y: 116.37, z: 570.4, halfWidth: 6.8 },
  { x: 491.6, y: 115.25, z: 573.5, halfWidth: 6.8 },
  { x: 478.1, y: 114.13, z: 582.2, halfWidth: 6.8 },
  { x: 468.9, y: 113.01, z: 595.4, halfWidth: 6.8 },
  { x: 465.3, y: 111.88, z: 611.0, halfWidth: 6.8 },
  { x: 464.3, y: 109.78, z: 641.0, halfWidth: 6.8 },
  { x: 463.2, y: 107.68, z: 670.9, halfWidth: 6.8 },
  { x: 459.5, y: 106.51, z: 687.3, halfWidth: 6.8 },
  { x: 449.8, y: 105.33, z: 701.0, halfWidth: 6.8 },
  { x: 435.8, y: 104.16, z: 710.2, halfWidth: 6.8 },
  { x: 419.3, y: 102.98, z: 713.4, halfWidth: 6.8 },
  { x: 391.8, y: 100.23, z: 713.4, halfWidth: 6.4 },
  { x: 364.3, y: 97.48, z: 713.4, halfWidth: 6.4 },
  { x: 348.5, y: 95.88, z: 716.2, halfWidth: 6.4 },
  { x: 334.7, y: 94.29, z: 724.2, halfWidth: 6.4 },
  { x: 313.6, y: 91.54, z: 741.8, halfWidth: 6.4 },
  { x: 292.6, y: 88.79, z: 759.5, halfWidth: 6.4 },
  { x: 277.2, y: 87.08, z: 767.1, halfWidth: 6.4 },
  { x: 260.1, y: 85.36, z: 766.7, halfWidth: 6.4 },
  { x: 233.6, y: 82.61, z: 759.6, halfWidth: 6.4 },
  { x: 207.0, y: 79.86, z: 752.5, halfWidth: 6.4 },
  { x: 192.3, y: 78.39, z: 751.8, halfWidth: 6.4 },
  { x: 178.7, y: 76.92, z: 757.5, halfWidth: 6.4 },
  { x: 156.2, y: 74.17, z: 773.2, halfWidth: 6.4 },
  { x: 133.6, y: 71.42, z: 789.0, halfWidth: 6.4 },
  { x: 119.4, y: 69.86, z: 795.3, halfWidth: 6.4 },
  { x: 103.7, y: 68.3, z: 795.6, halfWidth: 6.4 },
  { x: 74.2, y: 65.3, z: 790.4, halfWidth: 6.4 },
  { x: 44.7, y: 62.3, z: 785.2, halfWidth: 6.4 },
  { x: 15.1, y: 59.3, z: 780.0, halfWidth: 6.4 },
  { x: -7.9, y: 56.62, z: 776.0, halfWidth: 7.2 },
  { x: -30.8, y: 53.93, z: 771.9, halfWidth: 7.2 },
  { x: -53.8, y: 51.25, z: 767.9, halfWidth: 7.2 },
  { x: -71.6, y: 49.11, z: 762.5, halfWidth: 7.2 },
  { x: -87.7, y: 46.98, z: 753.2, halfWidth: 7.2 },
  { x: -101.2, y: 44.84, z: 740.5, halfWidth: 7.2 },
  { x: -116.2, y: 42.16, z: 722.6, halfWidth: 7.2 },
  { x: -131.2, y: 39.47, z: 704.7, halfWidth: 7.2 },
  { x: -146.2, y: 36.79, z: 686.9, halfWidth: 7.2 },
  { x: -158.4, y: 34.86, z: 675.4, halfWidth: 7.2 },
  { x: -173.0, y: 32.94, z: 667.2, halfWidth: 7.2 },
  { x: -189.2, y: 31.01, z: 662.7, halfWidth: 7.2 },
  { x: -205.9, y: 29.08, z: 662.1, halfWidth: 7.2 },
  { x: -229.2, y: 26.4, z: 664.2, halfWidth: 7.2 },
  { x: -252.4, y: 23.72, z: 666.2, halfWidth: 7.2 },
  { x: -275.7, y: 21.03, z: 668.2, halfWidth: 7.2 },
  { x: -291.3, y: 19.23, z: 668.1, halfWidth: 7.2 },
  { x: -306.7, y: 17.43, z: 664.8, halfWidth: 7.2 },
  { x: -321.1, y: 15.62, z: 658.7, halfWidth: 7.2 },
  { x: -334.1, y: 13.82, z: 649.8, halfWidth: 7.2 },
  { x: -346.9, y: 12.01, z: 640.8, halfWidth: 7.2 },
  { x: -361.1, y: 10.21, z: 634.2, halfWidth: 7.2 },
  { x: -376.3, y: 8.41, z: 630.1, halfWidth: 7.2 },
  { x: -391.9, y: 6.6, z: 628.8, halfWidth: 7.2 },
  { x: -421.9, y: 5.7, z: 628.8, halfWidth: 9.0 },
  { x: -451.9, y: 4.8, z: 628.8, halfWidth: 9.0 },
  { x: -481.9, y: 3.9, z: 628.8, halfWidth: 9.0 },
  { x: -511.9, y: 3.0, z: 628.8, halfWidth: 9.0 },
  { x: -541.9, y: 2.1, z: 628.8, halfWidth: 9.0 },
  { x: -565.2, y: 1.4, z: 628.8, halfWidth: 9.0 },
  { x: -588.6, y: 0.7, z: 628.8, halfWidth: 9.0 },
  { x: -611.9, y: 0.0, z: 628.8, halfWidth: 9.0 },
  { x: -639.4, y: 0.0, z: 628.8, halfWidth: 8.0 },
  { x: -666.9, y: 0.0, z: 628.8, halfWidth: 8.0 },
  { x: -694.4, y: 0.0, z: 628.8, halfWidth: 8.0 },
  { x: -721.9, y: 0.0, z: 628.8, halfWidth: 8.0 },
  { x: -751.9, y: 0.0, z: 628.8, halfWidth: 8.0 },
  { x: -770.5, y: 0.03, z: 625.8, halfWidth: 8.0 },
  { x: -787.2, y: 0.2, z: 617.3, halfWidth: 8.0 },
  { x: -800.5, y: 0.52, z: 604.0, halfWidth: 8.0 },
  { x: -809.0, y: 1.0, z: 587.3, halfWidth: 8.0 },
  { x: -811.9, y: 1.62, z: 568.8, halfWidth: 8.0 },
  { x: -811.9, y: 3.09, z: 535.4, halfWidth: 8.0 },
  { x: -811.9, y: 5.01, z: 502.0, halfWidth: 8.0 },
  { x: -811.9, y: 7.37, z: 468.6, halfWidth: 8.0 },
  { x: -811.9, y: 10.15, z: 435.3, halfWidth: 8.0 },
  { x: -811.9, y: 13.35, z: 401.9, halfWidth: 8.0 },
  { x: -811.9, y: 16.95, z: 368.5, halfWidth: 8.0 },
  { x: -811.9, y: 20.95, z: 335.1, halfWidth: 8.0 },
  { x: -811.9, y: 25.31, z: 301.8, halfWidth: 8.0 },
  { x: -811.9, y: 30.05, z: 268.4, halfWidth: 8.0 },
  { x: -811.9, y: 35.14, z: 235.0, halfWidth: 8.0 },
  { x: -811.9, y: 40.58, z: 201.6, halfWidth: 8.0 },
  { x: -811.9, y: 46.32, z: 168.3, halfWidth: 8.0 },
  { x: -811.9, y: 52.41, z: 134.9, halfWidth: 8.0 },
  { x: -811.9, y: 58.79, z: 101.5, halfWidth: 8.0 },
  { x: -811.9, y: 65.47, z: 68.1, halfWidth: 8.0 },
  { x: -811.9, y: 72.42, z: 34.8, halfWidth: 8.0 },
  { x: -811.9, y: 79.65, z: 1.4, halfWidth: 8.0 },
  { x: -811.9, y: 87.13, z: -32.0, halfWidth: 8.0 },
  { x: -811.9, y: 94.87, z: -65.4, halfWidth: 8.0 },
  { x: -811.9, y: 102.81, z: -98.7, halfWidth: 8.0 },
  { x: -811.9, y: 110.99, z: -132.1, halfWidth: 8.0 },
  { x: -811.9, y: 119.38, z: -165.5, halfWidth: 8.0 },
  { x: -811.9, y: 127.97, z: -198.9, halfWidth: 8.0 },
  { x: -811.9, y: 136.72, z: -232.2, halfWidth: 8.0 },
  { x: -811.9, y: 145.67, z: -265.6, halfWidth: 8.0 },
  { x: -811.9, y: 154.77, z: -299.0, halfWidth: 8.0 },
  { x: -811.9, y: 164.02, z: -332.4, halfWidth: 8.0 },
  { x: -811.9, y: 173.38, z: -365.7, halfWidth: 8.0 },
  { x: -811.9, y: 182.89, z: -399.1, halfWidth: 8.0 },
  { x: -811.9, y: 192.51, z: -432.5, halfWidth: 8.0 },
  { x: -811.9, y: 202.23, z: -465.9, halfWidth: 8.0 },
  { x: -811.9, y: 212.01, z: -499.2, halfWidth: 8.0 },
  { x: -811.9, y: 221.89, z: -532.6, halfWidth: 8.0 },
  { x: -811.9, y: 231.83, z: -566.0, halfWidth: 8.0 },
  { x: -811.9, y: 241.83, z: -599.4, halfWidth: 8.0 },
  { x: -811.9, y: 251.83, z: -632.7, halfWidth: 8.0 },
  { x: -811.9, y: 261.88, z: -666.1, halfWidth: 8.0 },
  { x: -811.9, y: 271.96, z: -699.5, halfWidth: 8.0 },
  { x: -811.9, y: 282.03, z: -732.9, halfWidth: 8.0 },
  { x: -811.9, y: 292.06, z: -766.2, halfWidth: 8.0 },
  { x: -811.9, y: 302.1, z: -799.6, halfWidth: 8.0 },
  { x: -811.9, y: 312.11, z: -833.0, halfWidth: 8.0 },
  { x: -811.9, y: 322.06, z: -866.4, halfWidth: 8.0 },
  { x: -811.9, y: 331.93, z: -899.7, halfWidth: 8.0 },
  { x: -811.9, y: 341.76, z: -933.1, halfWidth: 8.0 },
  { x: -811.9, y: 351.5, z: -966.5, halfWidth: 8.0 },
  { x: -811.9, y: 361.15, z: -999.9, halfWidth: 8.0 },
  { x: -811.9, y: 370.66, z: -1033.2, halfWidth: 8.0 },
  { x: -811.9, y: 380.08, z: -1066.6, halfWidth: 8.0 },
  { x: -811.9, y: 389.37, z: -1100.0, halfWidth: 8.0 },
  { x: -810.8, y: 394.35, z: -1118.1, halfWidth: 8.0 },
  { x: -807.6, y: 399.28, z: -1135.9, halfWidth: 8.0 },
  { x: -802.2, y: 404.17, z: -1153.2, halfWidth: 8.0 },
  { x: -794.7, y: 409.01, z: -1169.7, halfWidth: 8.0 },
  { x: -785.4, y: 413.79, z: -1185.2, halfWidth: 8.0 },
  { x: -774.2, y: 418.54, z: -1199.5, halfWidth: 8.0 },
  { x: -761.4, y: 423.22, z: -1212.3, halfWidth: 8.0 },
  { x: -747.1, y: 427.84, z: -1223.4, halfWidth: 8.0 },
  { x: -731.6, y: 432.41, z: -1232.8, halfWidth: 8.0 },
  { x: -715.1, y: 436.92, z: -1240.3, halfWidth: 8.0 },
  { x: -697.8, y: 441.36, z: -1245.6, halfWidth: 8.0 },
  { x: -680.0, y: 445.74, z: -1248.9, halfWidth: 8.0 },
  { x: -661.9, y: 450.07, z: -1250.0, halfWidth: 8.0 },
  { x: -629.9, y: 457.53, z: -1250.0, halfWidth: 8.0 },
  { x: -597.9, y: 464.76, z: -1250.0, halfWidth: 8.0 },
  { x: -565.9, y: 471.77, z: -1250.0, halfWidth: 8.0 },
  { x: -533.9, y: 478.53, z: -1250.0, halfWidth: 8.0 },
  { x: -501.9, y: 485.04, z: -1250.0, halfWidth: 8.0 },
  { x: -469.9, y: 491.28, z: -1250.0, halfWidth: 8.0 },
  { x: -438.0, y: 497.23, z: -1250.0, halfWidth: 8.0 },
  { x: -406.0, y: 502.91, z: -1250.0, halfWidth: 8.0 },
  { x: -374.0, y: 508.3, z: -1250.0, halfWidth: 8.0 },
  { x: -342.0, y: 513.37, z: -1250.0, halfWidth: 8.0 },
  { x: -310.0, y: 518.13, z: -1250.0, halfWidth: 8.0 },
  { x: -278.0, y: 522.56, z: -1250.0, halfWidth: 8.0 },
  { x: -246.0, y: 526.65, z: -1250.0, halfWidth: 8.0 },
  { x: -214.0, y: 530.39, z: -1250.0, halfWidth: 8.0 },
  { x: -182.0, y: 533.77, z: -1250.0, halfWidth: 8.0 },
  { x: -150.0, y: 536.78, z: -1250.0, halfWidth: 8.0 },
  { x: -131.9, y: 538.32, z: -1248.9, halfWidth: 8.0 },
  { x: -114.1, y: 539.72, z: -1245.6, halfWidth: 8.0 },
  { x: -96.8, y: 541.0, z: -1240.3, halfWidth: 8.0 },
  { x: -80.3, y: 542.16, z: -1232.8, halfWidth: 8.0 },
  { x: -64.8, y: 543.18, z: -1223.4, halfWidth: 8.0 },
  { x: -50.5, y: 544.08, z: -1212.3, halfWidth: 8.0 },
  { x: -37.7, y: 544.83, z: -1199.5, halfWidth: 8.0 },
  { x: -26.6, y: 545.45, z: -1185.2, halfWidth: 8.0 },
  { x: -17.2, y: 545.94, z: -1169.7, halfWidth: 8.0 },
  { x: -9.7, y: 546.28, z: -1153.2, halfWidth: 8.0 },
  { x: -4.4, y: 546.48, z: -1135.9, halfWidth: 8.0 },
  { x: -1.1, y: 546.54, z: -1118.1, halfWidth: 8.0 },
  { x: 0.0, y: 546.54, z: -1100.0, halfWidth: 8.0 },
  { x: 0.0, y: 546.54, z: -1070.0, halfWidth: 8.0 },
  { x: 0.0, y: 546.54, z: -1040.0, halfWidth: 8.0 },
];
export const CIRCUIT_POINT_TO_POINT = true;
export const RALLY_FEATURES = {
  finishNode: 349,
  startNode: 3,
  hiddenFromIdx: 352 * 16,
  hiddenToIdx: 451 * 16,
  hairpins: [71, 143] as [number, number],
  precipiceNode: 147,
  bridge: [153, 156] as [number, number],
  tunnel: [167, 173] as [number, number],
  blindNode: 292,
  dirt: [[190, 218], [299, 318]] as Array<[number, number]>,
  mudNode: 314,
  forkU: [37, 49] as [number, number],
};


function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function buildClosedSamples(controls: TrackControlNode[], subPerSeg = 16): {
  samples: TrackSample[];
  totalLength: number;
} {
  const n = controls.length;
  const raw: { pos: Vec3; halfWidth: number }[] = [];
  for (let i = 0; i < n; i++) {
    const c0 = controls[(i - 1 + n) % n];
    const c1 = controls[i];
    const c2 = controls[(i + 1) % n];
    const c3 = controls[(i + 2) % n];
    for (let j = 0; j < subPerSeg; j++) {
      const u = j / subPerSeg;
      raw.push({
        pos: {
          x: catmullRom(c0.x, c1.x, c2.x, c3.x, u),
          y: catmullRom(c0.y, c1.y, c2.y, c3.y, u),
          z: catmullRom(c0.z, c1.z, c2.z, c3.z, u),
        },
        halfWidth: c1.halfWidth + (c2.halfWidth - c1.halfWidth) * u,
      });
    }
  }

  let totalLength = 0;
  const cumS: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1].pos;
    const b = raw[i].pos;
    totalLength += Math.hypot(b.x - a.x, b.z - a.z);
    cumS.push(totalLength);
  }
  const closeDist = Math.hypot(
    raw[0].pos.x - raw[raw.length - 1].pos.x,
    raw[0].pos.z - raw[raw.length - 1].pos.z,
  );
  totalLength += closeDist;

  const samples: TrackSample[] = [];
  for (let i = 0; i < raw.length; i++) {
    const prev = raw[(i - 1 + raw.length) % raw.length].pos;
    const next = raw[(i + 1) % raw.length].pos;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const xzLen = Math.max(0.001, Math.hypot(dx, dz));
    const dirX = dx / xzLen;
    const dirZ = dz / xzLen;
    const rightX = -dirZ;
    const rightZ = dirX;
    samples.push({
      idx: i,
      s: cumS[i],
      t: cumS[i] / totalLength,
      pos: raw[i].pos,
      dir: { x: dirX, y: dy / xzLen, z: dirZ },
      right: { x: rightX, y: 0, z: rightZ },
      halfWidth: raw[i].halfWidth,
      slopeY: dy / xzLen,
    });
  }

  return { samples, totalLength };
}

const SUB_PER_SEG = 16;
const builtMain = buildClosedSamples(MAIN_LOOP_CONTROLS, SUB_PER_SEG);
export const CIRCUIT_SAMPLES: TrackSample[] = builtMain.samples;
export const CIRCUIT_TOTAL_LENGTH: number = builtMain.totalLength;

// Control point 1 is at idx = SUB_PER_SEG -> z = 0 (Start / Finish line)
export const CIRCUIT_FINISH_SAMPLE_IDX = 349 * SUB_PER_SEG;
export const CIRCUIT_FINISH_T = CIRCUIT_SAMPLES[CIRCUIT_FINISH_SAMPLE_IDX].t;

// ============================================================================
// ALTERNATE BRANCHING ROAD: CANYON & MUD ROUTE
// Splits at Node 9 (idx = 9 * SUB_PER_SEG) and merges back at Node 16 (idx = 16 * SUB_PER_SEG)
// ============================================================================
export const CIRCUIT_ALT_SPLIT_MAIN_IDX = 36 * SUB_PER_SEG;
export const CIRCUIT_ALT_MERGE_MAIN_IDX = 53 * SUB_PER_SEG;

// "Taglio dello sterrato": a narrow dirt shortcut that cuts inside the first wide hairpin.
const ALT_BRANCH_NODES: TrackControlNode[] = [
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_SPLIT_MAIN_IDX - 6].pos, halfWidth: 7.0 },
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_SPLIT_MAIN_IDX].pos, halfWidth: 6.4 },
  { x: 622.6, y: 507.71, z: -775.0, halfWidth: 5.6 },
  { x: 589.6, y: 503.86, z: -732.0, halfWidth: 5.6 },
  { x: 539.6, y: 500.01, z: -692.0, halfWidth: 5.6 },
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_MERGE_MAIN_IDX].pos, halfWidth: 6.4 },
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_MERGE_MAIN_IDX + 6].pos, halfWidth: 6.8 },
];

function buildOpenBranchSamples(
  controls: TrackControlNode[],
  startMainT: number,
  endMainT: number,
  subPerSeg = 18,
): { samples: TrackSample[]; totalLength: number } {
  const raw: { pos: Vec3; halfWidth: number }[] = [];
  // Segment i from controls[i] to controls[i+1], skipping phantom lead-in/out segments (0->1 and last-1->last)
  for (let i = 1; i < controls.length - 2; i++) {
    const c0 = controls[i - 1];
    const c1 = controls[i];
    const c2 = controls[i + 1];
    const c3 = controls[i + 2];
    const count = i === controls.length - 3 ? subPerSeg + 1 : subPerSeg;
    for (let j = 0; j < count; j++) {
      const u = j / subPerSeg;
      raw.push({
        pos: {
          x: catmullRom(c0.x, c1.x, c2.x, c3.x, u),
          y: catmullRom(c0.y, c1.y, c2.y, c3.y, u),
          z: catmullRom(c0.z, c1.z, c2.z, c3.z, u),
        },
        halfWidth: c1.halfWidth + (c2.halfWidth - c1.halfWidth) * u,
      });
    }
  }

  let totalLength = 0;
  const cumS: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1].pos;
    const b = raw[i].pos;
    totalLength += Math.hypot(b.x - a.x, b.z - a.z);
    cumS.push(totalLength);
  }
  const safeLen = Math.max(1, totalLength);
  const deltaT = ((endMainT - startMainT) % 1 + 1) % 1;

  const samples: TrackSample[] = [];
  for (let i = 0; i < raw.length; i++) {
    const prev = raw[Math.max(0, i - 1)].pos;
    const next = raw[Math.min(raw.length - 1, i + 1)].pos;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const xzLen = Math.max(0.001, Math.hypot(dx, dz));
    const dirX = dx / xzLen;
    const dirZ = dz / xzLen;
    const rightX = -dirZ;
    const rightZ = dirX;
    const frac = cumS[i] / safeLen;
    samples.push({
      idx: i,
      s: cumS[i],
      t: (startMainT + deltaT * frac) % 1,
      pos: raw[i].pos,
      dir: { x: dirX, y: dy / xzLen, z: dirZ },
      right: { x: rightX, y: 0, z: rightZ },
      halfWidth: raw[i].halfWidth,
      slopeY: dy / xzLen,
    });
  }
  return { samples, totalLength };
}

const builtAlt = buildOpenBranchSamples(
  ALT_BRANCH_NODES,
  CIRCUIT_SAMPLES[CIRCUIT_ALT_SPLIT_MAIN_IDX].t,
  CIRCUIT_SAMPLES[CIRCUIT_ALT_MERGE_MAIN_IDX].t,
  16,
);

export const CIRCUIT_ALT_SAMPLES: TrackSample[] = builtAlt.samples;
export const CIRCUIT_ALT_LENGTH: number = builtAlt.totalLength;
export const CIRCUIT_SHORTCUT_SAMPLES: TrackSample[] = CIRCUIT_ALT_SAMPLES;

// Determine which side (+1 or -1 along main.right) the alternate road exits/enters on
function computeJunctionSide(mainIdx: number, altIdx: number): 1 | -1 {
  const ms = CIRCUIT_SAMPLES[mainIdx];
  const as = CIRCUIT_ALT_SAMPLES[altIdx];
  const dot = (as.pos.x - ms.pos.x) * ms.right.x + (as.pos.z - ms.pos.z) * ms.right.z;
  return dot >= 0 ? 1 : -1;
}

export const CIRCUIT_FORK_SPLIT_SIDE: 1 | -1 = computeJunctionSide(
  CIRCUIT_ALT_SPLIT_MAIN_IDX + 5,
  Math.min(CIRCUIT_ALT_SAMPLES.length - 1, 7),
);
export const CIRCUIT_FORK_MERGE_SIDE: 1 | -1 = computeJunctionSide(
  CIRCUIT_ALT_MERGE_MAIN_IDX - 5,
  Math.max(0, CIRCUIT_ALT_SAMPLES.length - 8),
);

// Muddy road zones ("strada fangosa") on both the alternate canyon road and lakeside bend on main road
// Mud patches: a wet gully on the shortcut and a rutted mud section on the last dirt stretch
export const CIRCUIT_MUD_ZONES: CircuitMudZone[] = [
  {
    id: 'mud_alt_gully',
    onAlt: true,
    startIdx: Math.floor(CIRCUIT_ALT_SAMPLES.length * 0.30),
    endIdx: Math.floor(CIRCUIT_ALT_SAMPLES.length * 0.62),
    minLatRatio: -0.95,
    maxLatRatio: 0.95,
  },
  {
    id: 'mud_main_ruts',
    onAlt: false,
    startIdx: 313 * SUB_PER_SEG,
    endIdx: 317 * SUB_PER_SEG,
    minLatRatio: -0.85,
    maxLatRatio: 0.55,
  },
];

// Precomputed minimap bounds and polyline points (including both main & alternate roads)
let minX = Infinity;
let maxX = -Infinity;
let minZ = Infinity;
let maxZ = -Infinity;
for (const sp of [...CIRCUIT_SAMPLES.filter((q) => q.idx <= RALLY_FEATURES.hiddenFromIdx || q.idx >= RALLY_FEATURES.hiddenToIdx ? q.idx <= RALLY_FEATURES.hiddenFromIdx : false), ...CIRCUIT_ALT_SAMPLES]) {
  if (sp.pos.x < minX) minX = sp.pos.x;
  if (sp.pos.x > maxX) maxX = sp.pos.x;
  if (sp.pos.z < minZ) minZ = sp.pos.z;
  if (sp.pos.z > maxZ) maxZ = sp.pos.z;
}
export const CIRCUIT_BOUNDS = {
  minX: minX - 42,
  maxX: maxX + 42,
  minZ: minZ - 42,
  maxZ: maxZ + 42,
};

let altMinX = Infinity;
let altMaxX = -Infinity;
let altMinZ = Infinity;
let altMaxZ = -Infinity;
for (const sp of CIRCUIT_ALT_SAMPLES) {
  if (sp.pos.x < altMinX) altMinX = sp.pos.x;
  if (sp.pos.x > altMaxX) altMaxX = sp.pos.x;
  if (sp.pos.z < altMinZ) altMinZ = sp.pos.z;
  if (sp.pos.z > altMaxZ) altMaxZ = sp.pos.z;
}
export const CIRCUIT_ALT_BOUNDS = {
  minX: altMinX - 48,
  maxX: altMaxX + 48,
  minZ: altMinZ - 48,
  maxZ: altMaxZ + 48,
};

export const CIRCUIT_MINIMAP_POINTS: { x: number; z: number }[] = CIRCUIT_SAMPLES.filter(
  (_, idx) => idx % 3 === 0 && idx <= RALLY_FEATURES.hiddenFromIdx,
).map((sp) => ({ x: sp.pos.x, z: sp.pos.z }));

export const CIRCUIT_ALT_MINIMAP_POINTS: { x: number; z: number }[] = CIRCUIT_ALT_SAMPLES.filter(
  (_, idx) => idx % 2 === 0 || idx === CIRCUIT_ALT_SAMPLES.length - 1,
).map((sp) => ({ x: sp.pos.x, z: sp.pos.z }));

export function getMainSampleAtT(tNorm: number): TrackSample {
  const wrapped = ((tNorm % 1) + 1) % 1;
  const idx = Math.floor(wrapped * CIRCUIT_SAMPLES.length) % CIRCUIT_SAMPLES.length;
  return CIRCUIT_SAMPLES[idx];
}

export function getAltSampleAtFrac(frac: number): TrackSample {
  const clamped = Math.max(0, Math.min(0.9999, frac));
  const idx = Math.floor(clamped * CIRCUIT_ALT_SAMPLES.length);
  return CIRCUIT_ALT_SAMPLES[idx];
}

export interface TrackProjection {
  onShortcut: boolean;
  sample: TrackSample;
  signedLateral: number;
  absLateral: number;
  halfWidth: number;
  groundY: number;
  lapProgressT: number;
}

function closestOnSegment(
  px: number,
  pz: number,
  a: TrackSample,
  b: TrackSample,
): { u: number; distSq: number } {
  const vx = b.pos.x - a.pos.x;
  const vz = b.pos.z - a.pos.z;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return { u: 0, distSq: (px - a.pos.x) ** 2 + (pz - a.pos.z) ** 2 };
  const u = Math.max(0, Math.min(1, ((px - a.pos.x) * vx + (pz - a.pos.z) * vz) / lenSq));
  const qx = a.pos.x + vx * u;
  const qz = a.pos.z + vz * u;
  return { u, distSq: (px - qx) ** 2 + (pz - qz) ** 2 };
}

function projectToSpline(
  x: number,
  z: number,
  samples: TrackSample[],
  closed: boolean,
  hintIdx?: number,
): {
  sample: TrackSample;
  signedLateral: number;
  absLateral: number;
  halfWidth: number;
  groundY: number;
  distSq: number;
  interpT: number;
} {
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIdx !== undefined && Number.isFinite(hintIdx)) {
    const center = closed
      ? ((Math.round(hintIdx) % n) + n) % n
      : Math.max(0, Math.min(n - 1, Math.round(hintIdx)));
    for (let off = -18; off <= 24; off++) {
      const i = closed ? (center + off + n) % n : center + off;
      if (i < 0 || i >= n) continue;
      const sp = samples[i].pos;
      const d2 = (x - sp.x) * (x - sp.x) + (z - sp.z) * (z - sp.z);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  if (bestDistSq > 260) {
    bestIdx = 0;
    bestDistSq = Infinity;
    const stride = n > 256 ? 16 : 1;
    let coarseIdx = 0;
    for (let i = 0; i < n; i += stride) {
      const sp = samples[i].pos;
      const d2 = (x - sp.x) * (x - sp.x) + (z - sp.z) * (z - sp.z);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        coarseIdx = i;
      }
    }
    bestIdx = coarseIdx;
    if (stride > 1) {
      for (let off = -18; off <= 18; off++) {
        const i = closed ? (coarseIdx + off + n) % n : coarseIdx + off;
        if (i < 0 || i >= n) continue;
        const sp = samples[i].pos;
        const d2 = (x - sp.x) * (x - sp.x) + (z - sp.z) * (z - sp.z);
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }
  }

  const prevIdx = closed ? (bestIdx - 1 + n) % n : Math.max(0, bestIdx - 1);
  const nextIdx = closed ? (bestIdx + 1) % n : Math.min(n - 1, bestIdx + 1);
  const candA =
    prevIdx !== bestIdx
      ? closestOnSegment(x, z, samples[prevIdx], samples[bestIdx])
      : { u: 0, distSq: Infinity };
  const candB =
    nextIdx !== bestIdx
      ? closestOnSegment(x, z, samples[bestIdx], samples[nextIdx])
      : { u: 0, distSq: Infinity };

  const useA = candA.distSq <= candB.distSq;
  const sA = useA ? samples[prevIdx] : samples[bestIdx];
  const sB = useA ? samples[bestIdx] : samples[nextIdx];
  const u = useA ? candA.u : candB.u;
  const minDistSq = Math.min(candA.distSq, candB.distSq);

  const px = sA.pos.x + (sB.pos.x - sA.pos.x) * u;
  const py = sA.pos.y + (sB.pos.y - sA.pos.y) * u;
  const pz = sA.pos.z + (sB.pos.z - sA.pos.z) * u;

  const dx = sA.dir.x + (sB.dir.x - sA.dir.x) * u;
  const dy = sA.dir.y + (sB.dir.y - sA.dir.y) * u;
  const dz = sA.dir.z + (sB.dir.z - sA.dir.z) * u;
  const xzLen = Math.max(0.001, Math.hypot(dx, dz));
  const dirX = dx / xzLen;
  const dirZ = dz / xzLen;
  const rightX = -dirZ;
  const rightZ = dirX;
  const halfWidth = sA.halfWidth + (sB.halfWidth - sA.halfWidth) * u;

  const segDeltaT = ((sB.t - sA.t) % 1 + 1) % 1;
  const interpT = ((sA.t + segDeltaT * u) % 1 + 1) % 1;

  const sample: TrackSample = {
    idx: bestIdx,
    s: sA.s + Math.max(0, sB.s - sA.s) * u,
    t: interpT,
    pos: { x: px, y: py, z: pz },
    dir: { x: dirX, y: dy / xzLen, z: dirZ },
    right: { x: rightX, y: 0, z: rightZ },
    halfWidth,
    slopeY: dy / xzLen,
  };

  const lat = (x - px) * rightX + (z - pz) * rightZ;

  return {
    sample,
    signedLateral: lat,
    absLateral: Math.abs(lat),
    halfWidth,
    groundY: py,
    distSq: minDistSq,
    interpT,
  };
}

export function projectToCircuit(
  x: number,
  z: number,
  prevWasShortcut = false,
  hintIdx?: number,
): TrackProjection {
  const mainProj = projectToSpline(
    x,
    z,
    CIRCUIT_SAMPLES,
    true,
    prevWasShortcut ? undefined : hintIdx,
  );

  // Check alternate Canyon/Mud route only when reasonably near its bounding box
  let useAlt = false;
  let altProj: ReturnType<typeof projectToSpline> | null = null;
  if (
    x >= CIRCUIT_ALT_BOUNDS.minX &&
    x <= CIRCUIT_ALT_BOUNDS.maxX &&
    z >= CIRCUIT_ALT_BOUNDS.minZ &&
    z <= CIRCUIT_ALT_BOUNDS.maxZ
  ) {
    altProj = projectToSpline(
      x,
      z,
      CIRCUIT_ALT_SAMPLES,
      false,
      prevWasShortcut ? hintIdx : undefined,
    );
    // Away from exact junction ends, pick whichever spline is closer.
    // Near the Y-junction apron (<4.5m difference), apply mild hysteresis so steering cleanly locks onto chosen branch.
    const nearJunction = altProj.sample.idx <= 5 || altProj.sample.idx >= CIRCUIT_ALT_SAMPLES.length - 6;
    if (nearJunction) {
      if (prevWasShortcut) {
        useAlt = altProj.distSq <= mainProj.distSq * 1.15 && altProj.sample.idx > 1 && altProj.sample.idx < CIRCUIT_ALT_SAMPLES.length - 2;
      } else {
        useAlt = altProj.distSq < mainProj.distSq * 0.78;
      }
    } else {
      useAlt = altProj.distSq < mainProj.distSq * (prevWasShortcut ? 1.1 : 0.96);
    }
  }

  const chosen = useAlt && altProj ? altProj : mainProj;
  return {
    onShortcut: useAlt,
    sample: chosen.sample,
    signedLateral: chosen.signedLateral,
    absLateral: chosen.absLateral,
    halfWidth: chosen.halfWidth,
    groundY: chosen.groundY,
    lapProgressT: ((chosen.interpT - CIRCUIT_FINISH_T) % 1 + 1) % 1,
  };
}

export function isForkJunctionOpen(
  onShortcut: boolean,
  sampleIdx: number,
  sideSign: number,
): boolean {
  if (onShortcut) {
    return sampleIdx <= 8 || sampleIdx >= CIRCUIT_ALT_SAMPLES.length - 9;
  }
  const nearSplit =
    sampleIdx >= CIRCUIT_ALT_SPLIT_MAIN_IDX - 2 &&
    sampleIdx <= CIRCUIT_ALT_SPLIT_MAIN_IDX + 11 &&
    sideSign === CIRCUIT_FORK_SPLIT_SIDE;
  const nearMerge =
    sampleIdx >= CIRCUIT_ALT_MERGE_MAIN_IDX - 11 &&
    sampleIdx <= CIRCUIT_ALT_MERGE_MAIN_IDX + 2 &&
    sideSign === CIRCUIT_FORK_MERGE_SIDE;
  return nearSplit || nearMerge;
}

export interface CircuitSurfaceInfo {
  proj: TrackProjection;
  gripMult: number;
  dragMult: number;
  onCurb: boolean;
  onVerge: boolean;
  onMud: boolean;
}

export function isDirtSample(onAlt: boolean, idx: number): boolean {
  if (onAlt) return true;
  for (const [a, b] of RALLY_FEATURES.dirt) if (idx >= a * SUB_PER_SEG && idx <= b * SUB_PER_SEG) return true;
  return false;
}

export function sampleCircuitSurface(
  x: number,
  z: number,
  prevWasShortcut = false,
  hintIdx?: number,
): CircuitSurfaceInfo {
  const proj = projectToCircuit(x, z, prevWasShortcut, hintIdx);
  const absLat = proj.absLateral;
  const asphaltEdge = Math.max(3.0, proj.halfWidth - 2.35);
  const curbEdge = Math.max(3.5, proj.halfWidth - 1.55);
  const onVerge = absLat > curbEdge;
  const onCurb = !onVerge && absLat > asphaltEdge;

  let onMud = false;
  const latRatio = proj.signedLateral / Math.max(1, proj.halfWidth);
  for (const mz of CIRCUIT_MUD_ZONES) {
    if (
      mz.onAlt === proj.onShortcut &&
      proj.sample.idx >= mz.startIdx &&
      proj.sample.idx <= mz.endIdx &&
      latRatio >= mz.minLatRatio &&
      latRatio <= mz.maxLatRatio
    ) {
      onMud = true;
      break;
    }
  }

  let gripMult = onVerge ? 0.68 : onCurb ? 0.85 : 1.0;
  let dragMult = onVerge ? 1.32 : onCurb ? 1.07 : 1.0;
  if (isDirtSample(proj.onShortcut, proj.sample.idx)) {
    gripMult *= 0.88;
    dragMult *= 1.06;
  }
  if (onMud) {
    gripMult = Math.min(gripMult, 0.62);
    dragMult = Math.max(dragMult, 1.38);
  }

  return { proj, gripMult, dragMult, onCurb, onVerge, onMud };
}

// ============================================================================
// BOOST PADS, LAUNCH RAMPS & 3D POWERUP PICKUPS
// ============================================================================
function sampleAtMainFrac(
  frac: number,
  latOffset = 0,
): { pos: Vec3; yaw: number; slopeY: number } {
  const s = getMainSampleAtT(frac);
  return {
    pos: {
      x: s.pos.x + s.right.x * latOffset,
      y: s.pos.y,
      z: s.pos.z + s.right.z * latOffset,
    },
    yaw: Math.atan2(s.dir.x, s.dir.z),
    slopeY: s.slopeY,
  };
}

function sampleAtAltFrac(
  frac: number,
  latOffset = 0,
): { pos: Vec3; yaw: number; slopeY: number } {
  const s = getAltSampleAtFrac(frac);
  return {
    pos: {
      x: s.pos.x + s.right.x * latOffset,
      y: s.pos.y,
      z: s.pos.z + s.right.z * latOffset,
    },
    yaw: Math.atan2(s.dir.x, s.dir.z),
    slopeY: s.slopeY,
  };
}

/** Main-loop sample at a control-node index (+ optional lateral offset). */
function atNode(nodeF: number, latOffset = 0): { pos: Vec3; yaw: number; slopeY: number } {
  const len = CIRCUIT_SAMPLES.length;
  const idx = ((Math.round(nodeF * SUB_PER_SEG) % len) + len) % len;
  const s = CIRCUIT_SAMPLES[idx];
  return {
    pos: { x: s.pos.x + s.right.x * latOffset, y: s.pos.y, z: s.pos.z + s.right.z * latOffset },
    yaw: Math.atan2(s.dir.x, s.dir.z),
    slopeY: s.slopeY,
  };
}

// Rally: no boost pads or launch ramps; deterministic solid rockslide boulders on wider sections.
export const CIRCUIT_BOOST_PADS: TrackBoostPad[] = [];
export const CIRCUIT_RAMPS: TrackRampDef[] = [];
const RALLY_ROAD_ROCK_DEFS: Array<[number, number, number]> = [
  [20, 2.2, 1.2],
  [62, -2.5, 1.25],
  [161, 1.9, 1.15],
  [196, -1.7, 1.1],
  [210, 1.6, 1.15],
  [234, -2.3, 1.3],
  [258, 2.1, 1.2],
  [282, -2.2, 1.25],
  [304, 1.8, 1.15],
  [334, -2.1, 1.2],
];
export const CIRCUIT_OBSTACLES: TrackObstacleProp[] = RALLY_ROAD_ROCK_DEFS.map(([node, latOff, radius], i) => ({
  id: `rally_rock_${i}`,
  kind: 'rock_boulder',
  pos: atNode(node, latOff).pos,
  radius,
  color: '#7c786e',
}));

export function getObstaclePropPos(obs: TrackObstacleProp, _elapsed: number): Vec3 {
  return obs.pos;
}

const BOX_KINDS: CarPowerupKind[] = [
  'homing_missile', 'turbo', 'bomb', 'shield', 'lightning', 'wrench', 'shockwave',
];
const MAIN_BOX_ROWS = [8, 56, 147, 177, 219, 245, 271, 297, 323];
const ALT_BOX_ROWS = [0.35, 0.65];
export const CIRCUIT_ITEM_BOXES: CircuitItemBoxDef[] = [
  ...MAIN_BOX_ROWS.flatMap((n, r) =>
    [-2.8, 0, 2.8].map((lat, c) => ({
      id: `box_r${r + 1}_${c}`,
      defaultKind: BOX_KINDS[(r * 3 + c) % BOX_KINDS.length],
      pos: atNode(n, lat).pos,
    })),
  ),
  ...ALT_BOX_ROWS.flatMap((f, r) =>
    [-1.6, 1.6].map((lat, c) => ({
      id: `box_alt_${r + 1}_${c}`,
      defaultKind: BOX_KINDS[(r * 2 + c + 1) % BOX_KINDS.length],
      pos: sampleAtAltFrac(f, lat).pos,
    })),
  ),
];

export function getStartGridSlot(slotIdx: number): { pos: Vec3; yaw: number } {
  const row = Math.floor(slotIdx / 2);
  const col = slotIdx % 2 === 0 ? -1 : 1;
  // Rally spline has ~1.46m per sample; space rows by 7 samples (~10.2m) and columns by 6.2m.
  const s =
    CIRCUIT_SAMPLES[
      (RALLY_FEATURES.startNode * SUB_PER_SEG - 4 - row * 7 + CIRCUIT_SAMPLES.length) % CIRCUIT_SAMPLES.length
    ];
  const lat = col * 3.1;
  return {
    pos: {
      x: s.pos.x + s.right.x * lat,
      y: s.pos.y + 0.08,
      z: s.pos.z + s.right.z * lat,
    },
    yaw: Math.atan2(s.dir.x, s.dir.z),
  };
}

export function getFinishParkingSlot(slotIdx: number): { pos: Vec3; yaw: number } {
  const row = Math.floor(Math.max(0, slotIdx) / 2);
  const col = slotIdx % 2 === 0 ? -1 : 1;
  const sampleOffset = 3 + row * 2;
  const s = CIRCUIT_SAMPLES[(CIRCUIT_FINISH_SAMPLE_IDX + sampleOffset) % CIRCUIT_SAMPLES.length];
  const lat = col * Math.min(7.8, Math.max(5.8, s.halfWidth - 3.6));
  const baseYaw = Math.atan2(s.dir.x, s.dir.z);
  return {
    pos: {
      x: s.pos.x + s.right.x * lat,
      y: s.pos.y + 0.08,
      z: s.pos.z + s.right.z * lat,
    },
    yaw: baseYaw - col * 0.22,
  };
}
