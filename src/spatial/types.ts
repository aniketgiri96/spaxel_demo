/** Core SPAXEL data types. All spatial quantities are millimetres, all times are nanoseconds of simulation time. */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface GridIndex {
  readonly i: number;
  readonly j: number;
  readonly k: number;
}

export type Level = 0 | 1 | 2 | 3 | 4 | 5;
export type Occupancy = 'free' | 'occupied' | 'unknown';
export type CellVisualState = 'empty' | 'occupied' | 'selected' | 'entered' | 'exited';
export type EntityId = 'human' | 'robot';
export type OccupancyEvent = 'ENTERED' | 'OCCUPIED' | 'EXITED';

export interface Spaxel {
  readonly id: string;
  readonly level: Level;
  readonly resolutionMm: number;
  readonly index: GridIndex;
  readonly centerMm: Vec3;
  readonly occupancy: Occupancy;
  readonly confidence: number;
  readonly state: CellVisualState;
  readonly entityIds: readonly string[];
  readonly parentId: string | null;
  readonly childIds: readonly string[];
}

export interface SpatialObservation {
  readonly timestampNs: number;
  readonly frameId: number;
  readonly entityId: string;
  readonly spaxelId: string;
  readonly index: GridIndex;
  readonly worldPositionMm: Vec3;
  readonly occupancy: Occupancy;
  readonly velocityMmPerSec: number;
  readonly robotDistanceMm: number;
  readonly event: OccupancyEvent;
}

export type SpatialEventType =
  | 'MOVEMENT_START'
  | 'SEPARATED'
  | 'APPROACHING'
  | 'INTERACTION_REGION'
  | 'NEAR_ROBOT'
  | 'CRITICAL_PROXIMITY'
  | 'CONTACT_CANDIDATE'
  | 'RETRACTION';

export interface SpatialEvent {
  readonly eventId: string;
  readonly type: SpatialEventType;
  readonly entityId: string;
  readonly timestampNs: number;
  readonly frameId: number;
  readonly distanceMm: number;
  readonly spaxelIndex: GridIndex | null;
}

export type ProximityState =
  | 'separated'
  | 'approaching'
  | 'interaction'
  | 'near'
  | 'critical'
  | 'contact';
