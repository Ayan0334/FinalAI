// FinalAI — Shared TypeScript Types

export interface Point {
  x: number;
  y: number;
}

export interface GraphNode {
  id: string;
  pos: Point;
  kind: "intersection" | "hospital" | "endpoint";
  label: string;
  available: boolean;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  length: number;
  speed_limit: number;
  lanes: number;
  direction: number;
  available: boolean;
}

export interface CameraSensor {
  id: string;
  intersection_id: string;
  approach_from: string;
  edge_id: string;
  mount_x: number;
  mount_y: number;
  direction: number;
  fov_range: number;
  fov_start_progress: number;
  fov_end_progress: number;
  shared_lanes: number;
  lane_movements: string[];
}

export interface GraphData {
  nodes: Record<string, GraphNode>;
  edges: Record<string, GraphEdge>;
  cameras?: CameraSensor[];
}

export type VehicleType = "car" | "motorcycle" | "bus" | "truck" | "ambulance";
export type VehicleState = "moving" | "stopping" | "stopped" | "turning" | "arrived";
export type SignalState = "red" | "yellow" | "green";

export interface Vehicle {
  id: string;
  type: VehicleType;
  x: number;
  y: number;
  angle: number;
  speed: number;
  state: VehicleState;
  lane_offset: number;
  sub_lane?: number;
  emergency_lights: boolean;
  is_ambulance: boolean;
  color: string;
  width: number;
  height: number;
  edge_progress: number;
  current_edge: string | null;
  is_detected?: boolean;
  detected_node_id?: string | null;
  confidence?: number;
  wait_time?: number;
}

export interface SignalHead {
  approach_from: string;
  approach_to: string;
  state: SignalState;
  time_in_state: number;
}

export interface ApproachMetrics {
  edge_id: string;
  approaching: number;
  queued: number;
  lane1: number;
  lane2: number;
  avg_wait: number;
  severity: "NORMAL" | "MODERATE" | "CRITICAL / INADEQUATE";
  max_clearable: number;
}

export interface IntersectionController {
  intersection_id: string;
  current_phase: number;
  phase_state: string;
  phase_timer: number;
  phase_remaining?: number;
  allocated_green?: number;
  adaptive_reason?: string;
  control_mode?: "adaptive" | "fixed";
  emergency_override: boolean;
  emergency_movement: string | null;
  signal_inadequate?: boolean;
  adequacy_score?: number;
  inadequacy_reason?: string;
  inadequate_approaches?: string[];
  approaches?: Record<string, ApproachMetrics>;
  signal_heads: Record<string, SignalHead>;
  queue_lengths: Record<string, number>;
}

export interface RouteResult {
  success: boolean;
  ambulance_id: string;
  from_node: string;
  to_hospital: string;
  hospital_name: string;
  path_nodes: string[];
  path_edges: string[];
  total_distance: number;
  estimated_time: number;
  message: string;
  waypoints: Array<{ node_id: string; x: number; y: number; kind: string }>;
}

export type EmergencyStage =
  | "SOS Received"
  | "Finding Nearest Hospital"
  | "Calculating Route"
  | "Coordinating Signals"
  | "Green Corridor Active"
  | "Ambulance En Route"
  | "Hospital Reached"
  | "Emergency Cancelled"
  | "Emergency Failed";

export interface EmergencyRecord {
  id: string;
  ambulance_id: string;
  start_time: number;
  stage: EmergencyStage;
  hospital_id: string;
  hospital_name: string;
  eta_seconds: number;
  elapsed_seconds: number;
  intersections_cleared: string[];
  signal_activations: number;
  route_recalculations: number;
  cancelled: boolean;
  completion_message: string;
  current_node_idx: number;
  next_intersection: string;
  route: RouteResult | null;
}

export interface EdgeTelemetry {
  vehicle_count: number;
  capacity: number;
  avg_speed: number;
  density_pct: number;
}

export interface Analytics {
  total_vehicles: number;
  avg_speed: number;
  avg_wait_time?: number;
  throughput?: number;
  inadequate_nodes_count?: number;
  queue_spillover_pct?: number;
  overall_congestion: number;
  congestion_label: "LOW" | "MODERATE" | "HIGH" | "SEVERE";
  intersection_congestion: Record<string, { score: number; label: string }>;
  edge_vehicle_counts: Record<string, number>;
  edge_telemetry?: Record<string, EdgeTelemetry>;
}

export interface CameraDetectionEvent {
  vehicle_id: string;
  type: VehicleType;
  confidence: number;
  lane: number;
  approach: string;
  edge_id: string;
  ts: number;
}

export interface CameraApproachTelemetry {
  sensed_total: number;
  lane1_sensed: number;
  lane2_sensed: number;
  live_in_fov: number;
  lane1_live: number;
  lane2_live: number;
  pulse: number;
}

export interface NodeCameraTelemetry {
  live_in_fov: number;
  total_sensed: number;
  approaches: Record<string, CameraApproachTelemetry>;
  recent_detections: CameraDetectionEvent[];
}

export interface SimulationState {
  status: "idle" | "running" | "paused" | "stopped";
  sim_time: number;
  tick: number;
  control_mode?: "adaptive" | "fixed";
  speed_multiplier?: number;
  target_vehicle_count?: number;
  vehicles: Vehicle[];
  signals: Record<string, IntersectionController>;
  emergency: {
    active: EmergencyRecord | null;
    total_emergencies: number;
  };
  ambulance: Vehicle | null;
  ambulance_placed: boolean;
  analytics: Analytics;
  camera_telemetry?: Record<string, NodeCameraTelemetry>;
  hospitals?: Record<string, { id: string; label: string; available: boolean }>;
  graph: GraphData | null;
}
